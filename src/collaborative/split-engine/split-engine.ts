import { BadRequestException } from '@nestjs/common';
import { AdditionalChargeAllocation, SplitMethod } from '@prisma/client';

export interface ParticipantRef {
  userId?: string | null;
  guestIdentityId?: string | null;
}

export interface NormalizedParticipantRef {
  userId: string | null;
  guestIdentityId: string | null;
  participantKey: string;
}

export interface PayerInput extends ParticipantRef {
  paidAmountMinor: bigint;
}

export interface NormalizedPayer extends NormalizedParticipantRef {
  paidAmountMinor: bigint;
}

export interface SplitParticipantInput extends ParticipantRef {
  exactAmountMinor?: bigint;
  /** Scaled by 10,000 so 100% = 1_000_000 and 33.3333% = 333_333. */
  percentageScaled?: number;
  shares?: number;
  adjustmentMinor?: bigint;
  explicitAdditionalMinor?: bigint;
}

export interface ItemAllocationInput extends ParticipantRef {
  shares?: number;
}

export interface ExpenseItemInput {
  name: string;
  unitPriceMinor: bigint;
  quantity: number;
  totalPriceMinor?: bigint;
  allocations: ItemAllocationInput[];
}

export interface ComputedItemAllocation extends NormalizedParticipantRef {
  shares: number;
  allocatedMinor: bigint;
}

export interface ComputedItem {
  name: string;
  unitPriceMinor: bigint;
  quantity: number;
  totalPriceMinor: bigint;
  sortOrder: number;
  allocations: ComputedItemAllocation[];
}

export interface ComputedSplit extends NormalizedParticipantRef {
  owedAmountMinor: bigint;
  exactAmountMinor: bigint | null;
  percentageScaled: number | null;
  shares: number | null;
  adjustmentMinor: bigint | null;
}

export interface NetPosition extends NormalizedParticipantRef {
  paidAmountMinor: bigint;
  owedAmountMinor: bigint;
  netPositionMinor: bigint;
}

export interface SplitCalculationInput {
  totalAmountMinor: bigint;
  splitMethod: SplitMethod;
  payers: PayerInput[];
  participants?: SplitParticipantInput[];
  items?: ExpenseItemInput[];
  additionalChargeAllocation?: AdditionalChargeAllocation;
  taxMinor?: bigint;
  tipMinor?: bigint;
  serviceChargeMinor?: bigint;
  discountMinor?: bigint;
}

export interface SplitCalculationResult {
  totalAmountMinor: bigint;
  splitMethod: SplitMethod;
  payers: NormalizedPayer[];
  splits: ComputedSplit[];
  items: ComputedItem[];
  netPositions: NetPosition[];
  taxMinor: bigint;
  tipMinor: bigint;
  serviceChargeMinor: bigint;
  discountMinor: bigint;
  additionalChargeAllocation: AdditionalChargeAllocation;
}

export const PERCENTAGE_SCALE_TOTAL = 1_000_000;

export function toParticipantRef(ref: ParticipantRef): NormalizedParticipantRef {
  const userId = ref.userId?.trim() || null;
  const guestIdentityId = ref.guestIdentityId?.trim() || null;

  if ((userId ? 1 : 0) + (guestIdentityId ? 1 : 0) !== 1) {
    throw new BadRequestException({
      errorCode: 'INVALID_PARTICIPANT',
      message:
        'Each participant must specify exactly one of userId or guestIdentityId.',
    });
  }

  return {
    userId,
    guestIdentityId,
    participantKey: userId ? `u:${userId}` : `g:${guestIdentityId}`,
  };
}

/**
 * Parses a decimal percentage string/number (e.g. "33.33", 50, "12.3456") into
 * an integer scaled by 10,000 (100% = 1_000_000) without floating-point drift.
 */
export function parsePercentageToScaled(raw: string | number): number {
  const str = typeof raw === 'number' ? raw.toString() : raw.trim();
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(str)) {
    throw new BadRequestException({
      errorCode: 'INVALID_PERCENTAGE',
      message: `Invalid percentage "${str}". Up to 4 decimal places are supported.`,
    });
  }
  const [wholePart, fracPart = ''] = str.split('.');
  const scaled =
    Number(wholePart) * 10_000 + Number(fracPart.padEnd(4, '0'));
  if (scaled < 0 || scaled > PERCENTAGE_SCALE_TOTAL) {
    throw new BadRequestException({
      errorCode: 'INVALID_PERCENTAGE',
      message: 'Each percentage must be between 0 and 100.',
    });
  }
  return scaled;
}

/**
 * Deterministic Hamilton (largest-remainder) allocation of `total` across
 * weighted buckets. Ties in remainder are broken by `key` ascending.
 */
export function allocateByWeights<T extends { key: string; weight: bigint }>(
  total: bigint,
  buckets: T[],
): Map<string, bigint> {
  if (buckets.length === 0) {
    throw new BadRequestException({
      errorCode: 'NO_PARTICIPANTS',
      message: 'At least one participant is required.',
    });
  }

  const totalWeight = buckets.reduce((acc, b) => acc + b.weight, 0n);
  if (totalWeight <= 0n) {
    throw new BadRequestException({
      errorCode: 'INVALID_SPLIT_WEIGHTS',
      message: 'Total split weight must be positive.',
    });
  }

  const isNegative = total < 0n;
  const absTotal = isNegative ? -total : total;

  const sorted = [...buckets].sort((a, b) => a.key.localeCompare(b.key));
  const quotas = sorted.map((b) => {
    const numerator = absTotal * b.weight;
    return {
      key: b.key,
      base: numerator / totalWeight,
      remainder: numerator % totalWeight,
    };
  });

  const allocatedSum = quotas.reduce((acc, q) => acc + q.base, 0n);
  let remaining = absTotal - allocatedSum;

  const byRemainder = [...quotas].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder > a.remainder ? 1 : -1;
    }
    return a.key.localeCompare(b.key);
  });

  const result = new Map<string, bigint>();
  for (const q of quotas) {
    result.set(q.key, q.base);
  }

  for (let i = 0; remaining > 0n && i < byRemainder.length; i++) {
    const k = byRemainder[i].key;
    result.set(k, (result.get(k) ?? 0n) + 1n);
    remaining -= 1n;
  }

  if (isNegative) {
    for (const [k, v] of result.entries()) {
      result.set(k, -v);
    }
  }

  return result;
}

function allocateEqually(
  total: bigint,
  keys: string[],
): Map<string, bigint> {
  return allocateByWeights(
    total,
    keys.map((key) => ({ key, weight: 1n })),
  );
}

export function calculateSplits(
  input: SplitCalculationInput,
): SplitCalculationResult {
  const { totalAmountMinor, splitMethod } = input;

  if (totalAmountMinor <= 0n) {
    throw new BadRequestException({
      errorCode: 'INVALID_EXPENSE_AMOUNT',
      message: 'Total expense amount must be greater than zero.',
    });
  }

  // 1. Validate & normalize payers
  if (!input.payers || input.payers.length === 0) {
    throw new BadRequestException({
      errorCode: 'PAYERS_REQUIRED',
      message: 'At least one payer is required.',
    });
  }

  const seenPayers = new Set<string>();
  const payers: NormalizedPayer[] = [];
  let paidSum = 0n;

  for (const p of input.payers) {
    const norm = toParticipantRef(p);
    if (seenPayers.has(norm.participantKey)) {
      throw new BadRequestException({
        errorCode: 'DUPLICATE_PAYER',
        message: 'Duplicate payer in expense.',
      });
    }
    if (p.paidAmountMinor <= 0n) {
      throw new BadRequestException({
        errorCode: 'INVALID_PAYER_AMOUNT',
        message: 'Each payer amount must be positive.',
      });
    }
    seenPayers.add(norm.participantKey);
    paidSum += p.paidAmountMinor;
    payers.push({ ...norm, paidAmountMinor: p.paidAmountMinor });
  }

  if (paidSum !== totalAmountMinor) {
    throw new BadRequestException({
      errorCode: 'PAYER_TOTAL_MISMATCH',
      message: `Sum of payer amounts (${paidSum}) must equal expense total (${totalAmountMinor}).`,
    });
  }

  const taxMinor = input.taxMinor ?? 0n;
  const tipMinor = input.tipMinor ?? 0n;
  const serviceChargeMinor = input.serviceChargeMinor ?? 0n;
  const discountMinor = input.discountMinor ?? 0n;
  const additionalChargeAllocation =
    input.additionalChargeAllocation ?? AdditionalChargeAllocation.PROPORTIONAL;

  if (
    taxMinor < 0n ||
    tipMinor < 0n ||
    serviceChargeMinor < 0n ||
    discountMinor < 0n
  ) {
    throw new BadRequestException({
      errorCode: 'INVALID_ADDITIONAL_CHARGES',
      message: 'Taxes, tips, service charges, and discounts must be non-negative.',
    });
  }

  const splits: ComputedSplit[] = [];
  const computedItems: ComputedItem[] = [];

  if (splitMethod === SplitMethod.ITEMIZED) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException({
        errorCode: 'ITEMS_REQUIRED',
        message: 'At least one item is required for an ITEMIZED split.',
      });
    }

    const participantSubtotals = new Map<string, NormalizedParticipantRef & { subtotal: bigint }>();
    let itemsTotal = 0n;

    input.items.forEach((item, idx) => {
      if (!item.name || !item.name.trim()) {
        throw new BadRequestException({
          errorCode: 'INVALID_ITEM',
          message: `Item at index ${idx} must have a name.`,
        });
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new BadRequestException({
          errorCode: 'INVALID_ITEM_QUANTITY',
          message: `Item "${item.name}" must have an integer quantity >= 1.`,
        });
      }
      if (item.unitPriceMinor < 0n) {
        throw new BadRequestException({
          errorCode: 'INVALID_ITEM_PRICE',
          message: `Item "${item.name}" unit price must be non-negative.`,
        });
      }
      const expectedTotal = item.unitPriceMinor * BigInt(item.quantity);
      if (
        item.totalPriceMinor !== undefined &&
        item.totalPriceMinor !== expectedTotal
      ) {
        throw new BadRequestException({
          errorCode: 'ITEM_TOTAL_MISMATCH',
          message: `Item "${item.name}" totalPriceMinor must equal unitPriceMinor * quantity.`,
        });
      }
      if (!item.allocations || item.allocations.length === 0) {
        throw new BadRequestException({
          errorCode: 'ITEM_ALLOCATIONS_REQUIRED',
          message: `Item "${item.name}" must be allocated to at least one participant.`,
        });
      }

      const seenItemParticipants = new Set<string>();
      const normAllocs: Array<NormalizedParticipantRef & { shares: number }> = [];

      for (const a of item.allocations) {
        const norm = toParticipantRef(a);
        if (seenItemParticipants.has(norm.participantKey)) {
          throw new BadRequestException({
            errorCode: 'DUPLICATE_ITEM_PARTICIPANT',
            message: `Duplicate participant on item "${item.name}".`,
          });
        }
        const shares = a.shares ?? 1;
        if (!Number.isInteger(shares) || shares < 1) {
          throw new BadRequestException({
            errorCode: 'INVALID_ITEM_SHARES',
            message: `Item "${item.name}" allocation shares must be positive integers.`,
          });
        }
        seenItemParticipants.add(norm.participantKey);
        normAllocs.push({ ...norm, shares });
      }

      const itemAllocMap = allocateByWeights(
        expectedTotal,
        normAllocs.map((a) => ({
          key: a.participantKey,
          weight: BigInt(a.shares),
        })),
      );

      const finalAllocs: ComputedItemAllocation[] = normAllocs.map((a) => {
        const allocatedMinor = itemAllocMap.get(a.participantKey) ?? 0n;
        const existing = participantSubtotals.get(a.participantKey);
        if (existing) {
          existing.subtotal += allocatedMinor;
        } else {
          participantSubtotals.set(a.participantKey, {
            userId: a.userId,
            guestIdentityId: a.guestIdentityId,
            participantKey: a.participantKey,
            subtotal: allocatedMinor,
          });
        }
        return {
          userId: a.userId,
          guestIdentityId: a.guestIdentityId,
          participantKey: a.participantKey,
          shares: a.shares,
          allocatedMinor,
        };
      });

      itemsTotal += expectedTotal;
      computedItems.push({
        name: item.name.trim(),
        unitPriceMinor: item.unitPriceMinor,
        quantity: item.quantity,
        totalPriceMinor: expectedTotal,
        sortOrder: idx,
        allocations: finalAllocs,
      });
    });

    const grossAdditions = taxMinor + tipMinor + serviceChargeMinor;
    const netAdditional = grossAdditions - discountMinor;
    if (itemsTotal + netAdditional !== totalAmountMinor) {
      throw new BadRequestException({
        errorCode: 'ITEMIZED_TOTAL_MISMATCH',
        message: `Items total (${itemsTotal}) + net additional charges (${netAdditional}) must equal expense total (${totalAmountMinor}).`,
      });
    }

    const keys = [...participantSubtotals.keys()].sort();
    let additionsMap: Map<string, bigint>;
    let discountsMap: Map<string, bigint>;

    if (additionalChargeAllocation === AdditionalChargeAllocation.EXPLICIT) {
      const explicitInput = input.participants ?? [];
      const explicitMap = new Map<string, bigint>();
      let explicitSum = 0n;
      for (const p of explicitInput) {
        const norm = toParticipantRef(p);
        const val = p.explicitAdditionalMinor ?? 0n;
        explicitMap.set(norm.participantKey, val);
        explicitSum += val;
        if (!participantSubtotals.has(norm.participantKey)) {
          participantSubtotals.set(norm.participantKey, {
            ...norm,
            subtotal: 0n,
          });
          keys.push(norm.participantKey);
        }
      }
      if (explicitSum !== netAdditional) {
        throw new BadRequestException({
          errorCode: 'EXPLICIT_ADDITIONAL_MISMATCH',
          message: `Explicit additional allocations (${explicitSum}) must equal net additional charges (${netAdditional}).`,
        });
      }
      additionsMap = explicitMap;
      discountsMap = new Map();
    } else if (
      additionalChargeAllocation === AdditionalChargeAllocation.EQUAL ||
      itemsTotal === 0n
    ) {
      additionsMap = allocateEqually(grossAdditions, keys);
      discountsMap = allocateEqually(discountMinor, keys);
    } else {
      const weights = keys.map((k) => ({
        key: k,
        weight: participantSubtotals.get(k)!.subtotal,
      }));
      additionsMap = allocateByWeights(grossAdditions, weights);
      discountsMap = allocateByWeights(discountMinor, weights);
    }

    keys.sort();
    for (const k of keys) {
      const entry = participantSubtotals.get(k)!;
      const owed =
        entry.subtotal +
        (additionsMap.get(k) ?? 0n) -
        (discountsMap.get(k) ?? 0n);
      if (owed < 0n) {
        throw new BadRequestException({
          errorCode: 'NEGATIVE_SPLIT_AMOUNT',
          message:
            'Discount or adjustment resulted in a negative participant share.',
        });
      }
      splits.push({
        userId: entry.userId,
        guestIdentityId: entry.guestIdentityId,
        participantKey: entry.participantKey,
        owedAmountMinor: owed,
        exactAmountMinor: null,
        percentageScaled: null,
        shares: null,
        adjustmentMinor: null,
      });
    }
  } else {
    // Non-itemized split methods require participants[]
    const rawParticipants = input.participants ?? [];
    if (rawParticipants.length === 0) {
      throw new BadRequestException({
        errorCode: 'NO_PARTICIPANTS',
        message: 'At least one participant is required.',
      });
    }

    const seenParticipants = new Set<string>();
    const normalized = rawParticipants.map((p) => {
      const norm = toParticipantRef(p);
      if (seenParticipants.has(norm.participantKey)) {
        throw new BadRequestException({
          errorCode: 'DUPLICATE_PARTICIPANT',
          message: 'Duplicate participant in split.',
        });
      }
      seenParticipants.add(norm.participantKey);
      return { ...norm, raw: p };
    });

    const sortedKeys = normalized.map((n) => n.participantKey).sort();

    if (splitMethod === SplitMethod.EQUAL) {
      const alloc = allocateEqually(totalAmountMinor, sortedKeys);
      for (const n of normalized) {
        splits.push({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          owedAmountMinor: alloc.get(n.participantKey)!,
          exactAmountMinor: null,
          percentageScaled: null,
          shares: null,
          adjustmentMinor: null,
        });
      }
    } else if (splitMethod === SplitMethod.EXACT) {
      let exactSum = 0n;
      for (const n of normalized) {
        const amt = n.raw.exactAmountMinor;
        if (amt === undefined || amt < 0n) {
          throw new BadRequestException({
            errorCode: 'INVALID_EXACT_AMOUNT',
            message:
              'Each participant must have a non-negative exactAmountMinor for EXACT split.',
          });
        }
        exactSum += amt;
        splits.push({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          owedAmountMinor: amt,
          exactAmountMinor: amt,
          percentageScaled: null,
          shares: null,
          adjustmentMinor: null,
        });
      }
      if (exactSum !== totalAmountMinor) {
        throw new BadRequestException({
          errorCode: 'EXACT_SPLIT_MISMATCH',
          message: `Sum of exact amounts (${exactSum}) must equal expense total (${totalAmountMinor}).`,
        });
      }
    } else if (splitMethod === SplitMethod.PERCENTAGE) {
      let pctSum = 0;
      const buckets: Array<{ key: string; weight: bigint }> = [];
      for (const n of normalized) {
        const pct = n.raw.percentageScaled;
        if (pct === undefined || !Number.isInteger(pct) || pct < 0) {
          throw new BadRequestException({
            errorCode: 'INVALID_PERCENTAGE',
            message:
              'Each participant must have a non-negative integer percentageScaled (100% = 1_000_000).',
          });
        }
        pctSum += pct;
        buckets.push({ key: n.participantKey, weight: BigInt(pct) });
      }
      if (pctSum !== PERCENTAGE_SCALE_TOTAL) {
        throw new BadRequestException({
          errorCode: 'PERCENTAGE_TOTAL_MISMATCH',
          message: `Percentages must sum to 100% (${PERCENTAGE_SCALE_TOTAL} scaled units), got ${pctSum}.`,
        });
      }
      const alloc = allocateByWeights(totalAmountMinor, buckets);
      for (const n of normalized) {
        splits.push({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          owedAmountMinor: alloc.get(n.participantKey)!,
          exactAmountMinor: null,
          percentageScaled: n.raw.percentageScaled!,
          shares: null,
          adjustmentMinor: null,
        });
      }
    } else if (splitMethod === SplitMethod.SHARES) {
      const buckets: Array<{ key: string; weight: bigint }> = [];
      for (const n of normalized) {
        const s = n.raw.shares;
        if (s === undefined || !Number.isInteger(s) || s <= 0) {
          throw new BadRequestException({
            errorCode: 'INVALID_SHARES',
            message: 'Each participant must have a positive integer shares value.',
          });
        }
        buckets.push({ key: n.participantKey, weight: BigInt(s) });
      }
      const alloc = allocateByWeights(totalAmountMinor, buckets);
      for (const n of normalized) {
        splits.push({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          owedAmountMinor: alloc.get(n.participantKey)!,
          exactAmountMinor: null,
          percentageScaled: null,
          shares: n.raw.shares!,
          adjustmentMinor: null,
        });
      }
    } else if (splitMethod === SplitMethod.ADJUSTMENT) {
      let adjustmentSum = 0n;
      for (const n of normalized) {
        adjustmentSum += n.raw.adjustmentMinor ?? 0n;
      }
      const basePool = totalAmountMinor - adjustmentSum;
      if (basePool < 0n) {
        throw new BadRequestException({
          errorCode: 'ADJUSTMENT_EXCEEDS_TOTAL',
          message:
            'Sum of participant adjustments cannot exceed the total expense amount.',
        });
      }
      const baseAlloc = allocateEqually(basePool, sortedKeys);
      for (const n of normalized) {
        const adj = n.raw.adjustmentMinor ?? 0n;
        const owed = baseAlloc.get(n.participantKey)! + adj;
        if (owed < 0n) {
          throw new BadRequestException({
            errorCode: 'NEGATIVE_SPLIT_AMOUNT',
            message:
              'Adjustment resulted in a negative participant share.',
          });
        }
        splits.push({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          owedAmountMinor: owed,
          exactAmountMinor: null,
          percentageScaled: null,
          shares: null,
          adjustmentMinor: adj,
        });
      }
    }
  }

  // Reconcile splits sum === totalAmountMinor
  const splitSum = splits.reduce((acc, s) => acc + s.owedAmountMinor, 0n);
  if (splitSum !== totalAmountMinor) {
    throw new BadRequestException({
      errorCode: 'SPLIT_RECONCILIATION_FAILED',
      message: `Computed splits (${splitSum}) do not equal total (${totalAmountMinor}).`,
    });
  }

  // Compute net positions & verify zero-sum invariant
  const positionMap = new Map<string, NetPosition>();
  for (const p of payers) {
    positionMap.set(p.participantKey, {
      userId: p.userId,
      guestIdentityId: p.guestIdentityId,
      participantKey: p.participantKey,
      paidAmountMinor: p.paidAmountMinor,
      owedAmountMinor: 0n,
      netPositionMinor: p.paidAmountMinor,
    });
  }
  for (const s of splits) {
    const existing = positionMap.get(s.participantKey);
    if (existing) {
      existing.owedAmountMinor += s.owedAmountMinor;
      existing.netPositionMinor =
        existing.paidAmountMinor - existing.owedAmountMinor;
    } else {
      positionMap.set(s.participantKey, {
        userId: s.userId,
        guestIdentityId: s.guestIdentityId,
        participantKey: s.participantKey,
        paidAmountMinor: 0n,
        owedAmountMinor: s.owedAmountMinor,
        netPositionMinor: -s.owedAmountMinor,
      });
    }
  }

  const netPositions = [...positionMap.values()].sort((a, b) =>
    a.participantKey.localeCompare(b.participantKey),
  );
  const netSum = netPositions.reduce((acc, n) => acc + n.netPositionMinor, 0n);
  if (netSum !== 0n) {
    throw new Error(`Zero-sum invariant violated: netSum=${netSum}`);
  }

  return {
    totalAmountMinor,
    splitMethod,
    payers,
    splits,
    items: computedItems,
    netPositions,
    taxMinor,
    tipMinor,
    serviceChargeMinor,
    discountMinor,
    additionalChargeAllocation,
  };
}
