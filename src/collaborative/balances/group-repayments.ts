import {
  SolverOptimality,
  solveMinTransfers,
} from '../smart-settle/settlement-solver';
import {
  derivePairwiseEdges,
  netPairwise,
  PairwiseExpenseInput,
  PairwiseSettlementInput,
} from './pairwise-obligations';

export interface Repayment {
  fromKey: string;
  toKey: string;
  amountMinor: bigint;
}

export interface CurrencyRepayments {
  currency: string;
  /** Who actually owes whom, netted per pair. */
  raw: Repayment[];
  /** Fewest payments (artha-opt-v2 solver), preferring pairs with history. */
  simplified: Repayment[];
  /** What the group should act on: simplified when the group opted in, else raw. */
  suggested: Repayment[];
  optimality: SolverOptimality;
}

export function pairKeyOf(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Repayment suggestions for one group, per currency. Pure: the caller loads
 * the group's projections, live expenses and completed settlements.
 */
export function computeGroupRepayments(input: {
  simplifyDebts: boolean;
  projections: Array<{ participantKey: string; currency: string; netBalanceMinor: bigint }>;
  expenses: Array<PairwiseExpenseInput & { currency: string }>;
  settlements: Array<PairwiseSettlementInput & { currency: string }>;
}): Map<string, CurrencyRepayments> {
  const out = new Map<string, CurrencyRepayments>();
  const currencies = new Set(input.projections.map((p) => p.currency));
  for (const currency of currencies) {
    const { edges } = derivePairwiseEdges(
      input.expenses.filter((e) => e.currency === currency),
      input.settlements.filter((st) => st.currency === currency),
    );
    const raw: Repayment[] = netPairwise(edges.values()).map((e) => ({
      fromKey: e.fromKey,
      toKey: e.toKey,
      amountMinor: e.amountMinor,
    }));
    const history = new Set(raw.map((e) => pairKeyOf(e.fromKey, e.toKey)));
    // Inside one group everyone shares a context, so the floor score is 1.
    const solved = solveMinTransfers(
      input.projections
        .filter((p) => p.currency === currency)
        .map((p) => ({ key: p.participantKey, netMinor: p.netBalanceMinor })),
      (a, b) => (history.has(pairKeyOf(a, b)) ? 2 : 1),
    );
    const simplified = solved.transfers.map((t) => ({
      fromKey: t.fromKey,
      toKey: t.toKey,
      amountMinor: t.amountMinor,
    }));
    out.set(currency, {
      currency,
      raw,
      simplified,
      suggested: input.simplifyDebts ? simplified : raw,
      optimality: solved.optimality,
    });
  }
  return out;
}
