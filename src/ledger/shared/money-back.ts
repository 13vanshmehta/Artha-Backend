import { Prisma, TransactionType } from '@prisma/client';

/**
 * Where money that comes back counts.
 *
 * A refund or reimbursement linked to an expense undoes that expense, so it
 * reduces spending on the day (and month, and category) of the expense, not
 * the day the money arrived: shoes bought for someone in December and repaid
 * in January cost nothing in December. It can undo at most what was spent;
 * anything beyond that stays on the day it was received.
 *
 * Money back with no expense (or whose expense is gone) counts on the day it
 * was received. Account balances always use the real cash dates.
 */
export interface MoneyBackPlacement {
  /** The expense it is linked to. */
  expenseId: string;
  expenseAt: Date;
  expenseCategoryId: string | null;
  /** Part that undoes the expense; counts on the expense's date. */
  appliedMinor: bigint;
  /** Part beyond the expense's cost; counts on the date received. */
  excessMinor: bigint;
}

interface DatedAmount {
  id: string;
  amountMinor: bigint;
  occurredAt: Date;
}

/** Uses up `costMinor` in the order the money arrived. Deterministic. */
export function applyMoneyBack(
  costMinor: bigint,
  rows: DatedAmount[],
): Map<string, { appliedMinor: bigint; excessMinor: bigint }> {
  const ordered = [...rows].sort(
    (a, b) =>
      a.occurredAt.getTime() - b.occurredAt.getTime() ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const out = new Map<string, { appliedMinor: bigint; excessMinor: bigint }>();
  let left = costMinor > 0n ? costMinor : 0n;
  for (const r of ordered) {
    const applied = r.amountMinor < left ? r.amountMinor : left;
    left -= applied;
    out.set(r.id, {
      appliedMinor: applied,
      excessMinor: r.amountMinor - applied,
    });
  }
  return out;
}

const SPEND_REDUCING: TransactionType[] = [
  TransactionType.REFUND,
  TransactionType.REIMBURSEMENT,
];

/**
 * Money-back rows that matter to a window: received in it, or undoing an
 * expense made in it (however much later the money arrived).
 */
export function moneyBackTouching(range: {
  startUtc: Date;
  endUtc: Date;
}): Prisma.TransactionWhereInput {
  const inRange = { gte: range.startUtc, lt: range.endUtc };
  return {
    type: { in: SPEND_REDUCING },
    OR: [
      { occurredAt: inRange },
      { relatedTransaction: { is: { occurredAt: inRange } } },
    ],
  };
}

/**
 * Placement of each linked refund/reimbursement among `rows`, keyed by its id.
 * Considers every live refund of the expense, including ones outside `rows`,
 * and treats a purchase paid from several accounts as one cost.
 */
export async function placeMoneyBack(
  db: Pick<Prisma.TransactionClient, 'transaction'>,
  userId: string,
  rows: Array<{ type: string; relatedTransactionId: string | null }>,
): Promise<Map<string, MoneyBackPlacement>> {
  const linkedIds = [
    ...new Set(
      rows
        .filter((r) => r.type === 'REFUND' || r.type === 'REIMBURSEMENT')
        .map((r) => r.relatedTransactionId)
        .filter((id): id is string => id !== null),
    ),
  ];
  const placements = new Map<string, MoneyBackPlacement>();
  if (linkedIds.length === 0) return placements;

  const select = {
    id: true,
    amountMinor: true,
    occurredAt: true,
    categoryId: true,
    entryGroupId: true,
  } as const;
  const live = { userId, type: TransactionType.EXPENSE, deletedAt: null };
  const linked = await db.transaction.findMany({
    where: { ...live, id: { in: linkedIds } },
    select,
  });
  const entryIds = [
    ...new Set(
      linked.map((e) => e.entryGroupId).filter((id): id is string => !!id),
    ),
  ];
  const parts = entryIds.length
    ? await db.transaction.findMany({
        where: { ...live, entryGroupId: { in: entryIds } },
        select,
      })
    : [];
  const expenses = new Map([...linked, ...parts].map((e) => [e.id, e]));
  const refunds = await db.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      type: { in: SPEND_REDUCING },
      relatedTransactionId: { in: [...expenses.keys()] },
    },
    select: {
      id: true,
      amountMinor: true,
      occurredAt: true,
      relatedTransactionId: true,
    },
  });

  // One purchase = one entry (or a single row).
  const purchases = new Map<
    string,
    { cost: bigint; refunds: typeof refunds }
  >();
  const keyOf = (e: { id: string; entryGroupId: string | null }) =>
    e.entryGroupId ?? e.id;
  for (const e of expenses.values()) {
    const p = purchases.get(keyOf(e)) ?? { cost: 0n, refunds: [] };
    p.cost += e.amountMinor;
    purchases.set(keyOf(e), p);
  }
  for (const r of refunds) {
    const e = expenses.get(r.relatedTransactionId as string)!;
    purchases.get(keyOf(e))!.refunds.push(r);
  }
  for (const p of purchases.values()) {
    const applied = applyMoneyBack(p.cost, p.refunds);
    for (const r of p.refunds) {
      const e = expenses.get(r.relatedTransactionId as string)!;
      placements.set(r.id, {
        expenseId: e.id,
        expenseAt: e.occurredAt,
        expenseCategoryId: e.categoryId,
        ...applied.get(r.id)!,
      });
    }
  }
  return placements;
}
