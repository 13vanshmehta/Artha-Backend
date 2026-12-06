import {
  SmartSettleEdgeStatus,
  SmartSettlePlanStatus,
  SmartSettleScopeType,
} from '@prisma/client';
import { formatMinorToMajorString } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { simplifyDebts } from '../balances/debt-simplifier';
import {
  ContextPosition,
  PairRelationship,
  relationshipOf,
  RouteLeg,
  routeAcrossContexts,
  SolverOptimality,
  solveDirectOnly,
  solveMinTransfers,
  TransferRoute,
} from './settlement-solver';

export const SMART_SETTLE_ALGORITHM_VERSION = 'artha-opt-v2';

export type SmartSettleStrategy = 'MIN_TRANSFERS' | 'DIRECT_ONLY';

/** One booking into one group / direct context. */
export interface EngineBookingLeg {
  contextKey: string;
  contextLabel: string;
  fromMemberId: string;
  fromDisplayName: string;
  toMemberId: string;
  toDisplayName: string;
  amountMinor: string;
}

/** Zero-cash netting: per-context debts that cancel across groups. */
export interface EngineNettingEntry {
  id: string;
  amountMinor: string;
  currency: string;
  participantKeys: string[];
  participantUserIds: string[];
  legs: EngineBookingLeg[];
  description: string;
}

export interface EngineStoredRoute {
  amountMinor: string;
  legs: RouteLeg[];
}

export interface EngineParticipant {
  participantKey: string;
  userId: string | null;
  guestIdentityId: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export interface EngineExpenseRef {
  expenseId: string;
  title: string;
  amountMinor: bigint;
  occurredAt: string;
}

export interface EngineObligationInput {
  obligationId: string;
  contextKey: string;
  fromKey: string;
  toKey: string;
  amountMinor: bigint;
  supportingExpenseRefs: EngineExpenseRef[];
}

export interface EngineAllocationRecord {
  obligationId: string;
  contextKey: string;
  fromParticipantKey: string;
  toParticipantKey: string;
  originalObligationMinor: bigint;
  allocatedMinor: bigint;
  remainingAfterMinor: bigint;
}

export interface EngineChainStep {
  fromDisplayName: string;
  toDisplayName: string;
  originalAmountMinor: string;
  contributedMinor: string;
}

export interface EnginePaymentExplanation {
  edgeId: string;
  summaryText: string;
  recipientSelectionReason: string;
  chainSteps: EngineChainStep[];
  beforeBalances: Array<{ displayName: string; balanceMinor: string }>;
  afterBalances: Array<{ displayName: string; balanceMinor: string }>;
  relationship: PairRelationship;
  /** Where this payment is booked, per group / direct context. */
  bookings: EngineBookingLeg[];
  /** Ordered routes; partial payments consume them sequentially. */
  routes: EngineStoredRoute[];
  authorizedExpenseRefs: Array<{
    expenseId: string;
    title: string;
    amountMinor: string;
    occurredAt: string;
  }>;
}

export interface EngineEdge {
  id: string;
  fromMemberId: string;
  fromUserId: string | null;
  fromDisplayName: string;
  toMemberId: string;
  toUserId: string | null;
  toDisplayName: string;
  amountMinor: string;
  remainingAmountMinor: string;
  currency: string;
  isOptimized: boolean;
  status: SmartSettleEdgeStatus;
  supportingObligationIds: string[];
  explanation?: EnginePaymentExplanation;
  /** Recorded payments awaiting the recipient's confirmation (persisted plans only). */
  pendingConfirmations?: Array<{
    settlementId: string;
    amountMinor: string;
    recordedAt: string;
  }>;
}

export interface EngineCycle {
  id: string;
  cycleMemberNames: string[];
  cycleParticipantKeys: string[];
  amountMinor: string;
  currency: string;
  description: string;
  requiresAuthorization: boolean;
  isNetted: boolean;
}

export interface EngineTransformationStep {
  stepNumber: number;
  type:
    | 'ORIGINAL_GRAPH'
    | 'HIGHLIGHT_OBLIGATIONS'
    | 'REVEAL_NET_BALANCES'
    | 'HIGHLIGHT_OFFSETTING'
    | 'DIRECT_NETTING'
    | 'HIGHLIGHT_CHAIN'
    | 'CIRCULAR_DEBT_CANCELLATION'
    | 'ZERO_SUM_GROUPING'
    | 'CROSS_GROUP_NETTING'
    | 'TRANSFORM_TO_OPTIMIZED'
    | 'FINAL_PLAN'
    | 'SUMMARY_REDUCTION';
  title: string;
  description: string;
  highlightedNodeIds: string[];
  highlightedEdgeIds: string[];
  activeEdges: EngineEdge[];
}

export interface EngineNode {
  memberId: string;
  userId: string | null;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  netBalanceMinor: string;
  totalOwedMinor: string;
  totalReceivableMinor: string;
  isSettled: boolean;
}

export interface EngineMetrics {
  originalTransferCount: number;
  optimizedTransferCount: number;
  transferReductionCount: number;
  originalMoneyMovementMinor: string;
  optimizedMoneyMovementMinor: string;
  movementReductionMinor: string;
  improvementPercent: number;
  affectedMemberCount: number;
  totalOwedMinor: string;
  totalReceivableMinor: string;
  strategy: SmartSettleStrategy;
  /** OPTIMAL = proven minimum number of payments. */
  optimality: SolverOptimality;
  lowerBoundTransferCount: number;
  /** What the previous largest-first greedy would need (for comparison). */
  baselineGreedyTransferCount: number;
  /** Payments needed if everyone only pays people they directly owe. */
  directOnlyTransferCount: number;
  newConnectionPaymentCount: number;
  contextCount: number;
  fallbackTransferCount: number;
  nettingCycleCount: number;
  nettingAmountMinor: string;
}

export interface EngineOptimizationResult {
  algorithmVersion: string;
  scopeType: SmartSettleScopeType;
  scopeLabel: string;
  currency: string;
  status: SmartSettlePlanStatus;
  nodes: EngineNode[];
  originalEdges: EngineEdge[];
  optimizedEdges: EngineEdge[];
  circularCycles: EngineCycle[];
  nettingEntries: EngineNettingEntry[];
  transformationSteps: EngineTransformationStep[];
  metrics: EngineMetrics;
  allocationsByEdgeId: Map<string, EngineAllocationRecord[]>;
}

interface WorkingObligation {
  obligationId: string;
  contextKey: string;
  fromKey: string;
  toKey: string;
  originalMinor: bigint;
  remainingMinor: bigint;
  supportingExpenseRefs: EngineExpenseRef[];
}

export function runDebtOptimization(params: {
  scopeType: SmartSettleScopeType;
  scopeLabel: string;
  currency: string;
  participants: EngineParticipant[];
  obligations: EngineObligationInput[];
  strategy?: SmartSettleStrategy;
  /** Human labels for context keys (group names). */
  contextLabels?: Record<string, string>;
}): EngineOptimizationResult {
  const { scopeType, scopeLabel, currency, participants } = params;
  const participantMap = new Map(
    participants.map((p) => [p.participantKey, p]),
  );

  // Filter positive obligations and sort deterministically
  const working: WorkingObligation[] = params.obligations
    .filter((o) => o.amountMinor > 0n && o.fromKey !== o.toKey)
    .sort((a, b) => a.obligationId.localeCompare(b.obligationId))
    .map((o) => ({
      obligationId: o.obligationId,
      contextKey: o.contextKey,
      fromKey: o.fromKey,
      toKey: o.toKey,
      originalMinor: o.amountMinor,
      remainingMinor: o.amountMinor,
      supportingExpenseRefs: o.supportingExpenseRefs,
    }));

  // Compute original per-participant totals & net positions
  const totalOwedMap = new Map<string, bigint>();
  const totalRecMap = new Map<string, bigint>();
  for (const p of participants) {
    totalOwedMap.set(p.participantKey, 0n);
    totalRecMap.set(p.participantKey, 0n);
  }
  for (const w of working) {
    totalOwedMap.set(
      w.fromKey,
      (totalOwedMap.get(w.fromKey) ?? 0n) + w.originalMinor,
    );
    totalRecMap.set(
      w.toKey,
      (totalRecMap.get(w.toKey) ?? 0n) + w.originalMinor,
    );
  }

  const netMap = new Map<string, bigint>();
  let netSum = 0n;
  for (const p of participants) {
    const rec = totalRecMap.get(p.participantKey) ?? 0n;
    const owed = totalOwedMap.get(p.participantKey) ?? 0n;
    const net = rec - owed;
    netMap.set(p.participantKey, net);
    netSum += net;
  }
  if (netSum !== 0n) {
    throw new Error(`Optimization invariant violated: netSum=${netSum}`);
  }

  const nodes: EngineNode[] = participants
    .slice()
    .sort((a, b) => a.participantKey.localeCompare(b.participantKey))
    .map((p) => {
      const owed = totalOwedMap.get(p.participantKey) ?? 0n;
      const rec = totalRecMap.get(p.participantKey) ?? 0n;
      const net = rec - owed;
      return {
        memberId: p.participantKey,
        userId: p.userId,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        isGuest: p.guestIdentityId !== null,
        netBalanceMinor: minorToString(net),
        totalOwedMinor: minorToString(owed),
        totalReceivableMinor: minorToString(rec),
        isSettled: net === 0n,
      };
    });

  const originalEdges: EngineEdge[] = working.map((w) => {
    const fromP = participantMap.get(w.fromKey);
    const toP = participantMap.get(w.toKey);
    return {
      id: w.obligationId,
      fromMemberId: w.fromKey,
      fromUserId: fromP?.userId ?? null,
      fromDisplayName: fromP?.displayName ?? w.fromKey,
      toMemberId: w.toKey,
      toUserId: toP?.userId ?? null,
      toDisplayName: toP?.displayName ?? w.toKey,
      amountMinor: minorToString(w.originalMinor),
      remainingAmountMinor: minorToString(w.originalMinor),
      currency,
      isOptimized: false,
      status: SmartSettleEdgeStatus.PROPOSED,
      supportingObligationIds: [w.obligationId],
    };
  });

  const steps: EngineTransformationStep[] = [];
  let stepCounter = 1;

  steps.push({
    stepNumber: stepCounter++,
    type: 'ORIGINAL_GRAPH',
    title: 'Original Obligations',
    description: `${originalEdges.length} outstanding obligation(s) totaling ${formatMinorToMajorString(
      working.reduce((a, w) => a + w.originalMinor, 0n),
      currency,
    )} ${currency}.`,
    highlightedNodeIds: nodes.filter((n) => !n.isSettled).map((n) => n.memberId),
    highlightedEdgeIds: originalEdges.map((e) => e.id),
    activeEdges: originalEdges,
  });

  steps.push({
    stepNumber: stepCounter++,
    type: 'REVEAL_NET_BALANCES',
    title: 'Net Participant Positions',
    description:
      'Calculated each participant’s net position (Receivable − Payable). Total sum of net positions is 0.',
    highlightedNodeIds: nodes.filter((n) => !n.isSettled).map((n) => n.memberId),
    highlightedEdgeIds: [],
    activeEdges: originalEdges,
  });

  // Phase A: Direct Reciprocal Netting
  const pairKeys = new Set<string>();
  for (const w of working) {
    const [a, b] =
      w.fromKey < w.toKey ? [w.fromKey, w.toKey] : [w.toKey, w.fromKey];
    pairKeys.add(`${a}|${b}`);
  }

  for (const pk of [...pairKeys].sort()) {
    const [a, b] = pk.split('|');
    const forward = working.filter(
      (w) => w.fromKey === a && w.toKey === b && w.remainingMinor > 0n,
    );
    const backward = working.filter(
      (w) => w.fromKey === b && w.toKey === a && w.remainingMinor > 0n,
    );
    const fSum = forward.reduce((s, w) => s + w.remainingMinor, 0n);
    const bSum = backward.reduce((s, w) => s + w.remainingMinor, 0n);
    const offset = fSum < bSum ? fSum : bSum;

    if (offset > 0n) {
      let remF = offset;
      for (const w of forward) {
        const take = w.remainingMinor < remF ? w.remainingMinor : remF;
        w.remainingMinor -= take;
        remF -= take;
        if (remF === 0n) break;
      }
      let remB = offset;
      for (const w of backward) {
        const take = w.remainingMinor < remB ? w.remainingMinor : remB;
        w.remainingMinor -= take;
        remB -= take;
        if (remB === 0n) break;
      }

      const nameA = participantMap.get(a)?.displayName ?? a;
      const nameB = participantMap.get(b)?.displayName ?? b;
      steps.push({
        stepNumber: stepCounter++,
        type: 'DIRECT_NETTING',
        title: 'Direct Reciprocal Netting',
        description: `Offset ${formatMinorToMajorString(offset, currency)} ${currency} of mutual debt between ${nameA} and ${nameB}.`,
        highlightedNodeIds: [a, b],
        highlightedEdgeIds: [...forward, ...backward].map((w) => w.obligationId),
        activeEdges: originalEdges,
      });
    }
  }

  // Phase B: Circular Debt Cancellation (deterministic cycle detection)
  const circularCycles: EngineCycle[] = [];
  let cycleIndex = 1;

  while (true) {
    const cycle = findDeterministicCycle(working);
    if (!cycle) break;

    let minCap = cycle[0].remainingMinor;
    for (const edge of cycle) {
      if (edge.remainingMinor < minCap) {
        minCap = edge.remainingMinor;
      }
    }
    if (minCap <= 0n) break;

    for (const edge of cycle) {
      edge.remainingMinor -= minCap;
    }

    const cycleKeys = cycle.map((e) => e.fromKey);
    const cycleNames = cycleKeys.map(
      (k) => participantMap.get(k)?.displayName ?? k,
    );
    const cycleId = `cycle-${cycleIndex++}`;
    const formatted = formatMinorToMajorString(minCap, currency);

    circularCycles.push({
      id: cycleId,
      cycleMemberNames: cycleNames,
      cycleParticipantKeys: cycleKeys,
      amountMinor: minorToString(minCap),
      currency,
      description: `Zero-cash cycle (${cycleNames.join(' → ')} → ${cycleNames[0]}) of ${formatted} ${currency}.`,
      requiresAuthorization: true,
      isNetted: false,
    });

    steps.push({
      stepNumber: stepCounter++,
      type: 'CIRCULAR_DEBT_CANCELLATION',
      title: 'Circular Debt Detected',
      description: `Cancelled ${formatted} ${currency} along cycle ${cycleNames.join(' → ')} → ${cycleNames[0]} with zero cash movement.`,
      highlightedNodeIds: cycleKeys,
      highlightedEdgeIds: cycle.map((e) => e.obligationId),
      activeEdges: originalEdges,
    });
  }

  // Phase C: optimal payment selection (artha-opt-v2).
  //   1. exact minimum-transfer solver over global net positions, with
  //      relationship-aware pairing inside each zero-sum group;
  //   2. hub-network routing so every payment books correctly into each
  //      group / direct context it clears;
  //   3. leftover per-context circulation -> zero-cash netting entries.
  const strategy: SmartSettleStrategy = params.strategy ?? 'MIN_TRANSFERS';
  const contextLabel = (ck: string) => params.contextLabels?.[ck] ?? ck;

  const directHistory = new Set<string>();
  const contextsOf = new Map<string, Set<string>>();
  for (const w of working) {
    directHistory.add(pairKey(w.fromKey, w.toKey));
    for (const k of [w.fromKey, w.toKey]) {
      const set = contextsOf.get(k) ?? new Set<string>();
      set.add(w.contextKey);
      contextsOf.set(k, set);
    }
  }
  const affinity = (a: string, b: string): number => {
    if (directHistory.has(pairKey(a, b))) return 2;
    const ca = contextsOf.get(a);
    const cb = contextsOf.get(b);
    if (ca && cb) for (const c of ca) if (cb.has(c)) return 1;
    return 0;
  };

  const positionMap = new Map<string, bigint>();
  for (const w of working) {
    const fk = `${w.contextKey}\u0000${w.fromKey}`;
    const tk = `${w.contextKey}\u0000${w.toKey}`;
    positionMap.set(fk, (positionMap.get(fk) ?? 0n) - w.originalMinor);
    positionMap.set(tk, (positionMap.get(tk) ?? 0n) + w.originalMinor);
  }
  const positions: ContextPosition[] = [...positionMap.entries()]
    .filter(([, v]) => v !== 0n)
    .map(([k, netMinor]) => {
      const [contextKey, participantKey] = k.split('\u0000');
      return { contextKey, participantKey, netMinor };
    });

  const globalBalances = participants.map((p) => ({
    key: p.participantKey,
    netMinor: netMap.get(p.participantKey) ?? 0n,
  }));
  const solved = solveMinTransfers(globalBalances, affinity);
  const chosen =
    strategy === 'DIRECT_ONLY'
      ? solveDirectOnly(
          working.map((w) => ({
            fromKey: w.fromKey,
            toKey: w.toKey,
            amountMinor: w.originalMinor,
          })),
        )
      : solved.transfers;
  const routing = routeAcrossContexts(positions, chosen);
  const directOnlyCount = solveDirectOnly(
    working.map((w) => ({ fromKey: w.fromKey, toKey: w.toKey, amountMinor: w.originalMinor })),
  ).length;
  const baselineGreedyCount = simplifyDebts(
    globalBalances.map((b) => ({
      participantKey: b.key,
      userId: null,
      guestIdentityId: null,
      netBalanceMinor: b.netMinor,
    })),
  ).length;

  const nameOf = (k: string) => participantMap.get(k)?.displayName ?? k;
  const legView = (l: RouteLeg, amountMinor: bigint): EngineBookingLeg => ({
    contextKey: l.contextKey,
    contextLabel: contextLabel(l.contextKey),
    fromMemberId: l.fromKey,
    fromDisplayName: nameOf(l.fromKey),
    toMemberId: l.toKey,
    toDisplayName: nameOf(l.toKey),
    amountMinor: minorToString(amountMinor),
  });

  const plannedTransfers: Array<{
    from: EngineParticipant;
    to: EngineParticipant;
    amountMinor: bigint;
    routes: TransferRoute[];
  }> = routing.transfers.map((t) => ({
    from: participantMap.get(t.fromKey)!,
    to: participantMap.get(t.toKey)!,
    amountMinor: t.amountMinor,
    routes: t.routes,
  }));

  const nettingEntries: EngineNettingEntry[] = routing.nettingCycles.map((cyc, i) => {
    const names = cyc.legs.map((l) => nameOf(l.fromKey));
    const formatted = formatMinorToMajorString(cyc.amountMinor, currency);
    return {
      id: `net-${i + 1}`,
      amountMinor: minorToString(cyc.amountMinor),
      currency,
      participantKeys: [...new Set(cyc.legs.flatMap((l) => [l.fromKey, l.toKey]))],
      participantUserIds: [
        ...new Set(
          cyc.legs
            .flatMap((l) => [participantMap.get(l.fromKey)?.userId, participantMap.get(l.toKey)?.userId])
            .filter((x): x is string => Boolean(x)),
        ),
      ],
      legs: cyc.legs.map((l) => legView(l, cyc.amountMinor)),
      description: `${names.join(' → ')} → ${names[0]}: ${formatted} ${currency} of debts in different groups cancel out. No money moves.`,
    };
  });

  if (solved.zeroSumGroups.length > 0 && strategy === 'MIN_TRANSFERS') {
    steps.push({
      stepNumber: stepCounter++,
      type: 'ZERO_SUM_GROUPING',
      title: 'Independent Settlement Circles',
      description: `Found ${solved.zeroSumGroups.length} group(s) of people whose balances cancel among themselves. Each circle of k people needs only k − 1 payments, so the plan needs ${solved.lowerBoundTransferCount} payment(s)${solved.optimality === 'OPTIMAL' ? ' — proven minimal' : ''}.`,
      highlightedNodeIds: solved.zeroSumGroups.flat(),
      highlightedEdgeIds: [],
      activeEdges: originalEdges,
    });
  }

  if (nettingEntries.length > 0) {
    steps.push({
      stepNumber: stepCounter++,
      type: 'CROSS_GROUP_NETTING',
      title: 'Cross-Group Netting',
      description: `${nettingEntries.length} set(s) of debts across different groups cancel each other out. They can be cleared without anyone sending money.`,
      highlightedNodeIds: [...new Set(nettingEntries.flatMap((n) => n.participantKeys))],
      highlightedEdgeIds: [],
      activeEdges: originalEdges,
    });
  }

  // Trace provenance & allocate residual obligation capacities for each planned transfer
  const runningBalances = new Map(netMap);
  const optimizedEdges: EngineEdge[] = [];
  const allocationsByEdgeId = new Map<string, EngineAllocationRecord[]>();

  plannedTransfers.forEach((t, idx) => {
    const edgeId = `opt-${idx + 1}-${t.from.participantKey.slice(0, 18)}-${t.to.participantKey.slice(0, 18)}`;
    const allocations: EngineAllocationRecord[] = [];
    const chainSteps: EngineChainStep[] = [];
    const expenseRefsMap = new Map<string, EngineExpenseRef>();
    const supportingIds = new Set<string>();

    // Decompose t.amountMinor along directed paths from t.from -> t.to in residual working obligations
    let remainingToExplain = t.amountMinor;
    while (remainingToExplain > 0n) {
      const path = findShortestDirectedPath(
        working,
        t.from.participantKey,
        t.to.participantKey,
      );
      if (!path || path.length === 0) break;

      let bottleneck = remainingToExplain;
      for (const edge of path) {
        if (edge.remainingMinor < bottleneck) {
          bottleneck = edge.remainingMinor;
        }
      }
      if (bottleneck <= 0n) break;

      for (const edge of path) {
        edge.remainingMinor -= bottleneck;
        supportingIds.add(edge.obligationId);
        allocations.push({
          obligationId: edge.obligationId,
          contextKey: edge.contextKey,
          fromParticipantKey: edge.fromKey,
          toParticipantKey: edge.toKey,
          originalObligationMinor: edge.originalMinor,
          allocatedMinor: bottleneck,
          remainingAfterMinor: edge.remainingMinor,
        });
        chainSteps.push({
          fromDisplayName:
            participantMap.get(edge.fromKey)?.displayName ?? edge.fromKey,
          toDisplayName:
            participantMap.get(edge.toKey)?.displayName ?? edge.toKey,
          originalAmountMinor: minorToString(edge.originalMinor),
          contributedMinor: minorToString(bottleneck),
        });
        for (const ref of edge.supportingExpenseRefs) {
          expenseRefsMap.set(ref.expenseId, ref);
        }
      }
      remainingToExplain -= bottleneck;
    }

    // Fallback: if any portion could not be traced along a single directed path
    // (e.g. multi-component residual net matching), attach remaining obligations from debtor
    if (remainingToExplain > 0n) {
      const debtorEdges = working.filter(
        (w) => w.fromKey === t.from.participantKey && w.remainingMinor > 0n,
      );
      for (const edge of debtorEdges) {
        const take =
          edge.remainingMinor < remainingToExplain
            ? edge.remainingMinor
            : remainingToExplain;
        if (take <= 0n) continue;
        edge.remainingMinor -= take;
        supportingIds.add(edge.obligationId);
        allocations.push({
          obligationId: edge.obligationId,
          contextKey: edge.contextKey,
          fromParticipantKey: edge.fromKey,
          toParticipantKey: edge.toKey,
          originalObligationMinor: edge.originalMinor,
          allocatedMinor: take,
          remainingAfterMinor: edge.remainingMinor,
        });
        chainSteps.push({
          fromDisplayName:
            participantMap.get(edge.fromKey)?.displayName ?? edge.fromKey,
          toDisplayName:
            participantMap.get(edge.toKey)?.displayName ?? edge.toKey,
          originalAmountMinor: minorToString(edge.originalMinor),
          contributedMinor: minorToString(take),
        });
        for (const ref of edge.supportingExpenseRefs) {
          expenseRefsMap.set(ref.expenseId, ref);
        }
        remainingToExplain -= take;
        if (remainingToExplain === 0n) break;
      }
    }

    const beforeFrom = runningBalances.get(t.from.participantKey) ?? 0n;
    const beforeTo = runningBalances.get(t.to.participantKey) ?? 0n;
    const afterFrom = beforeFrom + t.amountMinor;
    const afterTo = beforeTo - t.amountMinor;
    runningBalances.set(t.from.participantKey, afterFrom);
    runningBalances.set(t.to.participantKey, afterTo);

    const formatted = formatMinorToMajorString(t.amountMinor, currency);
    const explanation: EnginePaymentExplanation = {
      edgeId,
      summaryText: `${t.from.displayName} pays ${t.to.displayName} ${formatted} ${currency}`,
      recipientSelectionReason: selectionReason(
        t.from.displayName,
        t.to.displayName,
        relationshipOf(affinity(t.from.participantKey, t.to.participantKey)),
        chainSteps.length,
        t.routes,
        nameOf,
        contextLabel,
      ),
      chainSteps,
      beforeBalances: [
        { displayName: t.from.displayName, balanceMinor: minorToString(beforeFrom) },
        { displayName: t.to.displayName, balanceMinor: minorToString(beforeTo) },
      ],
      afterBalances: [
        { displayName: t.from.displayName, balanceMinor: minorToString(afterFrom) },
        { displayName: t.to.displayName, balanceMinor: minorToString(afterTo) },
      ],
      relationship: relationshipOf(affinity(t.from.participantKey, t.to.participantKey)),
      bookings: aggregateBookings(t.routes).map((b) => legView(b, b.amountMinor)),
      routes: t.routes.map((r) => ({
        amountMinor: minorToString(r.amountMinor),
        legs: r.legs.map((l) => ({ ...l })),
      })),
      authorizedExpenseRefs: [...expenseRefsMap.values()].map((r) => ({
        expenseId: r.expenseId,
        title: r.title,
        amountMinor: minorToString(r.amountMinor),
        occurredAt: r.occurredAt,
      })),
    };

    allocationsByEdgeId.set(edgeId, allocations);
    optimizedEdges.push({
      id: edgeId,
      fromMemberId: t.from.participantKey,
      fromUserId: t.from.userId,
      fromDisplayName: t.from.displayName,
      toMemberId: t.to.participantKey,
      toUserId: t.to.userId,
      toDisplayName: t.to.displayName,
      amountMinor: minorToString(t.amountMinor),
      remainingAmountMinor: minorToString(t.amountMinor),
      currency,
      isOptimized: true,
      status: SmartSettleEdgeStatus.PROPOSED,
      supportingObligationIds: [...supportingIds],
      explanation,
    });
  });

  if (optimizedEdges.length > 0) {
    steps.push({
      stepNumber: stepCounter++,
      type: 'TRANSFORM_TO_OPTIMIZED',
      title: 'Chain Compression & Matching',
      description: `Compressed obligations into ${optimizedEdges.length} direct repayment(s).`,
      highlightedNodeIds: optimizedEdges.flatMap((e) => [
        e.fromMemberId,
        e.toMemberId,
      ]),
      highlightedEdgeIds: optimizedEdges.map((e) => e.id),
      activeEdges: optimizedEdges,
    });
  }

  const origMovement = working.reduce((a, w) => a + w.originalMinor, 0n);
  const optMovement = plannedTransfers.reduce((a, t) => a + t.amountMinor, 0n);
  const movementReduction =
    origMovement > optMovement ? origMovement - optMovement : 0n;
  const transferReduction = Math.max(
    0,
    originalEdges.length - optimizedEdges.length,
  );
  const improvementPercent =
    origMovement > 0n
      ? Number((movementReduction * 10_000n) / origMovement) / 100
      : 0;

  const totalPositiveNet = [...netMap.values()]
    .filter((v) => v > 0n)
    .reduce((a, b) => a + b, 0n);

  const metrics: EngineMetrics = {
    originalTransferCount: originalEdges.length,
    optimizedTransferCount: optimizedEdges.length,
    transferReductionCount: transferReduction,
    originalMoneyMovementMinor: minorToString(origMovement),
    optimizedMoneyMovementMinor: minorToString(optMovement),
    movementReductionMinor: minorToString(movementReduction),
    improvementPercent,
    affectedMemberCount: nodes.filter((n) => !n.isSettled).length,
    totalOwedMinor: minorToString(totalPositiveNet),
    totalReceivableMinor: minorToString(totalPositiveNet),
    strategy,
    optimality:
      strategy === 'MIN_TRANSFERS' && routing.fallbackTransferCount === 0
        ? solved.optimality
        : 'HEURISTIC',
    lowerBoundTransferCount: solved.lowerBoundTransferCount,
    baselineGreedyTransferCount: baselineGreedyCount,
    directOnlyTransferCount: directOnlyCount,
    newConnectionPaymentCount: optimizedEdges.filter(
      (e) => e.explanation?.relationship === 'NEW_CONNECTION',
    ).length,
    contextCount: new Set(working.map((w) => w.contextKey)).size,
    fallbackTransferCount: routing.fallbackTransferCount,
    nettingCycleCount: nettingEntries.length,
    nettingAmountMinor: minorToString(
      routing.nettingCycles.reduce((a, c) => a + c.amountMinor, 0n),
    ),
  };
  if (
    metrics.optimality === 'HEURISTIC' &&
    optimizedEdges.length === metrics.lowerBoundTransferCount
  ) {
    metrics.optimality = 'OPTIMAL';
  }

  steps.push({
    stepNumber: stepCounter++,
    type: 'FINAL_PLAN',
    title: 'Optimized Repayment Plan',
    description: `Reduced from ${originalEdges.length} obligation(s) to ${optimizedEdges.length} payment(s) (${improvementPercent.toFixed(1)}% gross movement reduction).`,
    highlightedNodeIds: nodes.filter((n) => !n.isSettled).map((n) => n.memberId),
    highlightedEdgeIds: optimizedEdges.map((e) => e.id),
    activeEdges: optimizedEdges,
  });

  return {
    algorithmVersion: SMART_SETTLE_ALGORITHM_VERSION,
    scopeType,
    scopeLabel,
    currency,
    status:
      optimizedEdges.length === 0 && nettingEntries.length === 0
        ? SmartSettlePlanStatus.COMPLETED
        : SmartSettlePlanStatus.PENDING_AUTHORIZATION,
    nodes,
    originalEdges,
    optimizedEdges,
    circularCycles,
    nettingEntries,
    transformationSteps: steps,
    metrics,
    allocationsByEdgeId,
  };
}

function findDeterministicCycle(
  edges: WorkingObligation[],
): WorkingObligation[] | null {
  const active = edges.filter((e) => e.remainingMinor > 0n);
  if (active.length === 0) return null;

  const adj = new Map<string, WorkingObligation[]>();
  const nodes = new Set<string>();
  for (const e of active) {
    nodes.add(e.fromKey);
    const list = adj.get(e.fromKey) ?? [];
    list.push(e);
    adj.set(e.fromKey, list);
  }
  for (const list of adj.values()) {
    list.sort((a, b) => a.toKey.localeCompare(b.toKey));
  }

  const visited = new Set<string>();
  const onStack = new Set<string>();
  const edgeStack: WorkingObligation[] = [];

  function dfs(u: string): WorkingObligation[] | null {
    visited.add(u);
    onStack.add(u);

    for (const e of adj.get(u) ?? []) {
      const v = e.toKey;
      if (!visited.has(v)) {
        edgeStack.push(e);
        const found = dfs(v);
        if (found) return found;
        edgeStack.pop();
      } else if (onStack.has(v)) {
        // Extract cycle from v
        const idx = edgeStack.findIndex((se) => se.fromKey === v);
        if (idx >= 0) {
          return [...edgeStack.slice(idx), e];
        }
        return [e];
      }
    }

    onStack.delete(u);
    return null;
  }

  for (const start of [...nodes].sort()) {
    if (!visited.has(start)) {
      const found = dfs(start);
      if (found) return found;
    }
  }

  return null;
}

function findShortestDirectedPath(
  edges: WorkingObligation[],
  start: string,
  target: string,
): WorkingObligation[] | null {
  const adj = new Map<string, WorkingObligation[]>();
  for (const e of edges) {
    if (e.remainingMinor <= 0n) continue;
    const list = adj.get(e.fromKey) ?? [];
    list.push(e);
    adj.set(e.fromKey, list);
  }
  for (const list of adj.values()) {
    list.sort((a, b) => a.toKey.localeCompare(b.toKey));
  }

  const queue: string[] = [start];
  const parentEdge = new Map<string, WorkingObligation>();
  const seen = new Set<string>([start]);

  while (queue.length > 0) {
    const u = queue.shift()!;
    if (u === target) {
      const path: WorkingObligation[] = [];
      let curr = target;
      while (curr !== start) {
        const pe = parentEdge.get(curr)!;
        path.push(pe);
        curr = pe.fromKey;
      }
      return path.reverse();
    }

    for (const e of adj.get(u) ?? []) {
      if (!seen.has(e.toKey)) {
        seen.add(e.toKey);
        parentEdge.set(e.toKey, e);
        queue.push(e.toKey);
      }
    }
  }

  return null;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function aggregateBookings(routes: TransferRoute[]): Array<RouteLeg & { amountMinor: bigint }> {
  const agg = new Map<string, RouteLeg & { amountMinor: bigint }>();
  for (const r of routes) {
    for (const l of r.legs) {
      const k = `${l.contextKey}|${l.fromKey}|${l.toKey}`;
      const cur = agg.get(k) ?? { ...l, amountMinor: 0n };
      cur.amountMinor += r.amountMinor;
      agg.set(k, cur);
    }
  }
  return [...agg.values()];
}

function selectionReason(
  fromName: string,
  toName: string,
  relationship: PairRelationship,
  chainLength: number,
  routes: TransferRoute[],
  nameOf: (k: string) => string,
  contextLabel: (ck: string) => string,
): string {
  const bridges = [
    ...new Set(routes.flatMap((r) => r.legs.slice(0, -1).map((l) => l.toKey))),
  ].map(nameOf);
  const contexts = [...new Set(routes.flatMap((r) => r.legs.map((l) => l.contextKey)))].map(
    contextLabel,
  );
  const parts: string[] = [];
  if (relationship === 'DIRECT_HISTORY') {
    parts.push(`${fromName} and ${toName} already share expenses, so this keeps money between people who know each other.`);
  } else if (relationship === 'SHARED_CONTEXT') {
    parts.push(`${fromName} and ${toName} are in the same group. Paying ${toName} directly avoids extra hops.`);
  } else {
    parts.push(`No plan with this few payments avoids pairing ${fromName} with ${toName}.`);
  }
  if (chainLength > 1) {
    parts.push(`It replaces a chain of ${chainLength} debts with one payment.`);
  }
  if (bridges.length > 0) {
    parts.push(
      `${bridges.join(', ')}'s debts are passed along, so ${bridges.length === 1 ? 'they send' : 'they each send'} nothing and receive nothing.`,
    );
  }
  if (contexts.length > 1) {
    parts.push(`Clears balances in: ${contexts.join(', ')}.`);
  }
  return parts.join(' ');
}
