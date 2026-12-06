/**
 * Pairwise "who owes whom" derivation, shared by group balances, the people
 * hub and Smart Settle.
 *
 * Each expense is reduced to its own net positions (paid − owed), and its
 * debtors are matched to its creditors in key order. Completed settlements then
 * reduce the payer→recipient edge in the same context; any excess flips the
 * edge. Every participant's sum of edges equals their ledger net position in
 * that context, so the result is consistent with BalanceProjection.
 */

export interface PairwiseExpenseInput {
  id: string;
  title: string;
  expenseDate: Date;
  groupId: string | null;
  directPairKey: string | null;
  payers: Array<{ participantKey: string; paidAmountMinor: bigint }>;
  splits: Array<{ participantKey: string; owedAmountMinor: bigint }>;
}

export interface PairwiseSettlementInput {
  groupId: string | null;
  directPairKey: string | null;
  payerKey: string;
  recipientKey: string;
  amountMinor: bigint;
}

export interface PairwiseExpenseRef {
  expenseId: string;
  title: string;
  amountMinor: bigint;
  occurredAt: string;
}

export interface PairwiseEdge {
  contextKey: string;
  fromKey: string;
  toKey: string;
  amountMinor: bigint;
  refs: PairwiseExpenseRef[];
}

export function contextKeyOf(row: {
  groupId: string | null;
  directPairKey: string | null;
}): string {
  return row.groupId ? `group:${row.groupId}` : `direct:${row.directPairKey}`;
}

/**
 * Returns directed edges keyed `${contextKey}|${fromKey}|${toKey}`. Edges may
 * have amount 0 after settlements; callers skip those. Both directions of a
 * pair can exist; use {@link netPairwise} for one net edge per pair.
 */
export function derivePairwiseEdges(
  expenses: PairwiseExpenseInput[],
  settlements: PairwiseSettlementInput[],
): { edges: Map<string, PairwiseEdge>; participantKeys: Set<string> } {
  const edges = new Map<string, PairwiseEdge>();
  const participantKeys = new Set<string>();

  for (const exp of expenses) {
    const contextKey = contextKeyOf(exp);
    const netMap = new Map<string, bigint>();
    for (const p of exp.payers) {
      participantKeys.add(p.participantKey);
      netMap.set(p.participantKey, (netMap.get(p.participantKey) ?? 0n) + p.paidAmountMinor);
    }
    for (const s of exp.splits) {
      participantKeys.add(s.participantKey);
      netMap.set(s.participantKey, (netMap.get(s.participantKey) ?? 0n) - s.owedAmountMinor);
    }

    const debtors = [...netMap.entries()]
      .filter(([, v]) => v < 0n)
      .map(([k, v]) => ({ key: k, rem: -v }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const creditors = [...netMap.entries()]
      .filter(([, v]) => v > 0n)
      .map(([k, v]) => ({ key: k, rem: v }))
      .sort((a, b) => a.key.localeCompare(b.key));

    let di = 0;
    let ci = 0;
    while (di < debtors.length && ci < creditors.length) {
      const d = debtors[di];
      const c = creditors[ci];
      const amt = d.rem < c.rem ? d.rem : c.rem;
      if (amt > 0n) {
        const key = `${contextKey}|${d.key}|${c.key}`;
        const cur = edges.get(key) ?? {
          contextKey,
          fromKey: d.key,
          toKey: c.key,
          amountMinor: 0n,
          refs: [],
        };
        cur.amountMinor += amt;
        cur.refs.push({
          expenseId: exp.id,
          title: exp.title,
          amountMinor: amt,
          occurredAt: exp.expenseDate.toISOString(),
        });
        edges.set(key, cur);
      }
      d.rem -= amt;
      c.rem -= amt;
      if (d.rem === 0n) di++;
      if (c.rem === 0n) ci++;
    }
  }

  for (const st of settlements) {
    participantKeys.add(st.payerKey);
    participantKeys.add(st.recipientKey);
    const contextKey = contextKeyOf(st);
    // payer → recipient money first reduces what the payer owed the recipient.
    const forward = edges.get(`${contextKey}|${st.payerKey}|${st.recipientKey}`);
    let rem = st.amountMinor;
    if (forward && forward.amountMinor > 0n) {
      const reduce = forward.amountMinor < rem ? forward.amountMinor : rem;
      forward.amountMinor -= reduce;
      rem -= reduce;
    }
    if (rem > 0n) {
      const reverseKey = `${contextKey}|${st.recipientKey}|${st.payerKey}`;
      const rev = edges.get(reverseKey) ?? {
        contextKey,
        fromKey: st.recipientKey,
        toKey: st.payerKey,
        amountMinor: 0n,
        refs: [],
      };
      rev.amountMinor += rem;
      edges.set(reverseKey, rev);
    }
  }

  return { edges, participantKeys };
}

/** One edge per (context, unordered pair): A→B and B→A cancel. */
export function netPairwise(edges: Iterable<PairwiseEdge>): PairwiseEdge[] {
  const byPair = new Map<string, PairwiseEdge>();
  for (const e of edges) {
    if (e.amountMinor === 0n) continue;
    const [lo, hi] = e.fromKey < e.toKey ? [e.fromKey, e.toKey] : [e.toKey, e.fromKey];
    const key = `${e.contextKey}|${lo}|${hi}`;
    // Signed amount: positive means lo owes hi.
    const signed = e.fromKey === lo ? e.amountMinor : -e.amountMinor;
    const cur = byPair.get(key) ?? {
      contextKey: e.contextKey,
      fromKey: lo,
      toKey: hi,
      amountMinor: 0n,
      refs: [],
    };
    cur.amountMinor += signed;
    cur.refs.push(...e.refs);
    byPair.set(key, cur);
  }
  const out: PairwiseEdge[] = [];
  for (const e of byPair.values()) {
    if (e.amountMinor === 0n) continue;
    out.push(
      e.amountMinor > 0n
        ? e
        : { ...e, fromKey: e.toKey, toKey: e.fromKey, amountMinor: -e.amountMinor },
    );
  }
  return out.sort(
    (a, b) =>
      a.contextKey.localeCompare(b.contextKey) ||
      a.fromKey.localeCompare(b.fromKey) ||
      a.toKey.localeCompare(b.toKey),
  );
}
