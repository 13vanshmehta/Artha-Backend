/**
 * Artha Smart Settle — settlement solver (artha-opt-v2).
 *
 * Pure, deterministic, BigInt-exact. No I/O. See docs/SMART_SETTLE_ALGORITHM.md
 * for the derivations behind each stage.
 *
 *  1. solveMinTransfers   — fewest payments that clear every net balance.
 *       Min #payments = n − (max number of disjoint zero-sum groups), where n is
 *       the number of non-zero balances (NP-hard: reduces from subset-sum).
 *       a. Peel exact (+x, −x) pairs (provably safe, exchange argument).
 *       b. Exact bitmask DP over the remainder when it is small (≤ 20 nodes).
 *       c. Otherwise peel zero-sum triples, then settle the rest greedily.
 *     Inside a zero-sum group of size k, ANY debtor→creditor pairing order yields
 *     ≤ k−1 payments (each payment zeroes at least one side, the last zeroes
 *     both). So the order is free, and we spend it on social acceptability:
 *     prefer pairs with direct history, then pairs sharing a group, and only
 *     then strangers.
 *
 *  2. routeAcrossContexts — turn global payments into per-context bookings.
 *       Each context (group / direct pair) is a hub: debtors of the context
 *       flow into it, creditors flow out of it. A payment d→k is routed along
 *       d → H(c1) → j → H(c2) → k, which books "d settles j in c1" and
 *       "j settles k in c2"; j's cash is net zero (debt novation). Anything that
 *       cannot be routed for the chosen pair falls back to flow decomposition,
 *       which always succeeds (see proof in docs). Whatever capacity remains
 *       afterwards is a pure circulation: it is decomposed into zero-cash
 *       netting cycles, executable after all participants approve.
 */

export type PairRelationship = 'DIRECT_HISTORY' | 'SHARED_CONTEXT' | 'NEW_CONNECTION';

export type SolverOptimality = 'OPTIMAL' | 'HEURISTIC';

export interface SolverBalance {
  key: string;
  netMinor: bigint;
}

export interface SolverTransfer {
  fromKey: string;
  toKey: string;
  amountMinor: bigint;
}

export interface SolverResult {
  transfers: SolverTransfer[];
  /** Proven minimum when optimality = OPTIMAL, otherwise max(#debtors, #creditors). */
  lowerBoundTransferCount: number;
  optimality: SolverOptimality;
  zeroSumGroups: string[][];
}

/** Score where larger is better: 2 direct history, 1 shared context, 0 stranger. */
export type AffinityFn = (a: string, b: string) => number;

export const MAX_EXACT_NODES = 20;

const abs = (v: bigint) => (v < 0n ? -v : v);
const minBig = (a: bigint, b: bigint) => (a < b ? a : b);

// ---------------------------------------------------------------------------
// 1. Minimum-transfer solver
// ---------------------------------------------------------------------------

export function solveMinTransfers(
  balances: SolverBalance[],
  affinity: AffinityFn = () => 0,
): SolverResult {
  const nonZero = balances
    .filter((b) => b.netMinor !== 0n)
    .slice()
    .sort((a, b) => a.key.localeCompare(b.key));

  const total = nonZero.reduce((s, b) => s + b.netMinor, 0n);
  if (total !== 0n) {
    throw new Error(`Cannot settle non-zero-sum balances: sum=${total}`);
  }
  if (nonZero.length === 0) {
    return {
      transfers: [],
      lowerBoundTransferCount: 0,
      optimality: 'OPTIMAL',
      zeroSumGroups: [],
    };
  }

  const groups: SolverBalance[][] = [];

  // (a) Peel exact opposite pairs. Prefer pairs with the strongest relationship.
  const remaining = peelExactPairs(nonZero, affinity, groups);

  // (b)/(c) Partition the rest.
  let optimal = true;
  if (remaining.length > 0) {
    const exact =
      remaining.length <= MAX_EXACT_NODES && fitsInFloat(remaining)
        ? partitionExact(remaining)
        : null;
    if (exact) {
      groups.push(...exact);
    } else {
      optimal = false;
      groups.push(...partitionHeuristic(remaining));
    }
  }

  const transfers: SolverTransfer[] = [];
  for (const g of groups) {
    transfers.push(...settleGroup(g, affinity));
  }

  const debtors = nonZero.filter((b) => b.netMinor < 0n).length;
  const creditors = nonZero.length - debtors;
  const trivialLowerBound = Math.max(debtors, creditors);
  const lowerBound = optimal ? nonZero.length - groups.length : trivialLowerBound;

  return {
    transfers,
    lowerBoundTransferCount: lowerBound,
    optimality: optimal || transfers.length === trivialLowerBound ? 'OPTIMAL' : 'HEURISTIC',
    zeroSumGroups: groups.map((g) => g.map((b) => b.key)),
  };
}

function peelExactPairs(
  nodes: SolverBalance[],
  affinity: AffinityFn,
  out: SolverBalance[][],
): SolverBalance[] {
  const byAmount = new Map<string, { debtors: SolverBalance[]; creditors: SolverBalance[] }>();
  for (const n of nodes) {
    const k = abs(n.netMinor).toString();
    const e = byAmount.get(k) ?? { debtors: [], creditors: [] };
    (n.netMinor < 0n ? e.debtors : e.creditors).push(n);
    byAmount.set(k, e);
  }
  const used = new Set<string>();
  for (const k of [...byAmount.keys()].sort()) {
    const { debtors, creditors } = byAmount.get(k)!;
    // Greedy by affinity among equal amounts (all choices are equally optimal).
    const pairs: Array<[SolverBalance, SolverBalance, number]> = [];
    for (const d of debtors) for (const c of creditors) pairs.push([d, c, affinity(d.key, c.key)]);
    pairs.sort(
      (x, y) =>
        y[2] - x[2] ||
        x[0].key.localeCompare(y[0].key) ||
        x[1].key.localeCompare(y[1].key),
    );
    for (const [d, c] of pairs) {
      if (used.has(d.key) || used.has(c.key)) continue;
      used.add(d.key);
      used.add(c.key);
      out.push([d, c]);
    }
  }
  return nodes.filter((n) => !used.has(n.key));
}

/** Every subset sum must be exactly representable as a float64. */
function fitsInFloat(nodes: SolverBalance[]): boolean {
  const sumAbs = nodes.reduce((s, n) => s + abs(n.netMinor), 0n);
  return sumAbs <= BigInt(Number.MAX_SAFE_INTEGER);
}

/**
 * Exact maximum partition into zero-sum subsets.
 * dp[mask] = max over i∈mask of dp[mask∖i] (+1 if sum(mask) = 0).
 * Walking any argmax chain from the full mask down to ∅, the zero-sum masks on
 * the chain delimit the groups. O(n·2ⁿ) time, 9·2ⁿ bytes.
 */
export function partitionExact(nodes: SolverBalance[]): SolverBalance[][] | null {
  const n = nodes.length;
  if (n === 0) return [];
  if (n > MAX_EXACT_NODES) return null;
  const vals = nodes.map((x) => Number(x.netMinor));
  const size = 1 << n;
  const sum = new Float64Array(size);
  const dp = new Int8Array(size);

  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    const i = 31 - Math.clz32(low);
    sum[mask] = sum[mask ^ low] + vals[i];
    let best = 0;
    for (let m = mask; m !== 0; m &= m - 1) {
      const bit = m & -m;
      const v = dp[mask ^ bit];
      if (v > best) best = v;
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }

  const groups: SolverBalance[][] = [];
  let mask = size - 1;
  let current: SolverBalance[] = [];
  while (mask !== 0) {
    const target = dp[mask] - (sum[mask] === 0 ? 1 : 0);
    let chosen = -1;
    for (let i = 0; i < n; i++) {
      const bit = 1 << i;
      if ((mask & bit) !== 0 && dp[mask ^ bit] === target) {
        chosen = i;
        break;
      }
    }
    if (chosen < 0) throw new Error('Zero-sum partition reconstruction failed');
    mask ^= 1 << chosen;
    current.push(nodes[chosen]);
    if (sum[mask] === 0) {
      groups.push(current);
      current = [];
    }
  }
  return groups;
}

/** Large instances: peel zero-sum triples (O(n²) with a hash), rest is one group. */
function partitionHeuristic(nodes: SolverBalance[]): SolverBalance[][] {
  const groups: SolverBalance[][] = [];
  let pool = nodes.slice();
  let progress = true;
  while (progress && pool.length >= 3) {
    progress = false;
    const index = new Map<string, number[]>();
    pool.forEach((p, i) => {
      const k = p.netMinor.toString();
      index.set(k, [...(index.get(k) ?? []), i]);
    });
    outer: for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const need = (-(pool[i].netMinor + pool[j].netMinor)).toString();
        const ks = (index.get(need) ?? []).filter((k) => k !== i && k !== j);
        if (ks.length > 0) {
          const k = ks[0];
          groups.push([pool[i], pool[j], pool[k]]);
          const drop = new Set([i, j, k]);
          pool = pool.filter((_, idx) => !drop.has(idx));
          progress = true;
          break outer;
        }
      }
    }
  }
  if (pool.length > 0) groups.push(pool);
  return groups;
}

/**
 * Settle one zero-sum group. Any order gives ≤ |group|−1 payments, so we pick
 * pairs by (exact match, relationship strength, larger amount, key order).
 */
export function settleGroup(group: SolverBalance[], affinity: AffinityFn): SolverTransfer[] {
  const debtors = group
    .filter((g) => g.netMinor < 0n)
    .map((g) => ({ key: g.key, rem: -g.netMinor }));
  const creditors = group
    .filter((g) => g.netMinor > 0n)
    .map((g) => ({ key: g.key, rem: g.netMinor }));
  const out: SolverTransfer[] = [];

  while (true) {
    let best: { d: (typeof debtors)[0]; c: (typeof creditors)[0]; score: [number, number, bigint] } | null = null;
    for (const d of debtors) {
      if (d.rem === 0n) continue;
      for (const c of creditors) {
        if (c.rem === 0n) continue;
        const score: [number, number, bigint] = [
          d.rem === c.rem ? 1 : 0,
          affinity(d.key, c.key),
          minBig(d.rem, c.rem),
        ];
        if (!best || compareScore(score, best.score, d.key, c.key, best.d.key, best.c.key) > 0) {
          best = { d, c, score };
        }
      }
    }
    if (!best) break;
    const amt = minBig(best.d.rem, best.c.rem);
    out.push({ fromKey: best.d.key, toKey: best.c.key, amountMinor: amt });
    best.d.rem -= amt;
    best.c.rem -= amt;
  }
  return out;
}

function compareScore(
  a: [number, number, bigint],
  b: [number, number, bigint],
  ad: string,
  ac: string,
  bd: string,
  bc: string,
): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  if (a[2] !== b[2]) return a[2] > b[2] ? 1 : -1;
  // Deterministic tie-break: lexicographically smaller pair wins.
  const ka = `${ad}|${ac}`;
  const kb = `${bd}|${bc}`;
  return ka < kb ? 1 : ka > kb ? -1 : 0;
}

/**
 * Pairwise-only plan: every pair nets its mutual obligations across contexts
 * and settles directly. Nobody pays a person they never dealt with.
 */
export function solveDirectOnly(
  obligations: Array<{ fromKey: string; toKey: string; amountMinor: bigint }>,
): SolverTransfer[] {
  const pair = new Map<string, bigint>();
  for (const o of obligations) {
    if (o.fromKey === o.toKey || o.amountMinor <= 0n) continue;
    const [a, b] = o.fromKey < o.toKey ? [o.fromKey, o.toKey] : [o.toKey, o.fromKey];
    const sign = o.fromKey === a ? 1n : -1n; // + means a owes b
    pair.set(`${a}|${b}`, (pair.get(`${a}|${b}`) ?? 0n) + sign * o.amountMinor);
  }
  const out: SolverTransfer[] = [];
  for (const k of [...pair.keys()].sort()) {
    const v = pair.get(k)!;
    if (v === 0n) continue;
    const [a, b] = k.split('|');
    out.push(v > 0n ? { fromKey: a, toKey: b, amountMinor: v } : { fromKey: b, toKey: a, amountMinor: -v });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Cross-context routing & zero-cash netting
// ---------------------------------------------------------------------------

/** Net position of one participant inside one context (+ receives, − owes). */
export interface ContextPosition {
  contextKey: string;
  participantKey: string;
  netMinor: bigint;
}

export interface RouteLeg {
  contextKey: string;
  fromKey: string;
  toKey: string;
}

export interface TransferRoute {
  amountMinor: bigint;
  legs: RouteLeg[];
}

export interface RoutedTransfer extends SolverTransfer {
  routes: TransferRoute[];
}

export interface NettingCycle {
  amountMinor: bigint;
  legs: RouteLeg[];
}

export interface RoutingResult {
  transfers: RoutedTransfer[];
  /** Transfers added because a chosen pair could not be routed. */
  fallbackTransferCount: number;
  nettingCycles: NettingCycle[];
}

class HubNetwork {
  // participant → context → remaining amount it owes in that context
  readonly owes = new Map<string, Map<string, bigint>>();
  // context → participant → remaining amount it is owed in that context
  readonly owed = new Map<string, Map<string, bigint>>();

  constructor(positions: ContextPosition[]) {
    for (const p of positions) {
      if (p.netMinor < 0n) {
        const m = this.owes.get(p.participantKey) ?? new Map<string, bigint>();
        m.set(p.contextKey, (m.get(p.contextKey) ?? 0n) - p.netMinor);
        this.owes.set(p.participantKey, m);
      } else if (p.netMinor > 0n) {
        const m = this.owed.get(p.contextKey) ?? new Map<string, bigint>();
        m.set(p.participantKey, (m.get(p.participantKey) ?? 0n) + p.netMinor);
        this.owed.set(p.contextKey, m);
      }
    }
  }

  globalNet(key: string): bigint {
    let net = 0n;
    for (const v of this.owes.get(key)?.values() ?? []) net -= v;
    for (const m of this.owed.values()) net += m.get(key) ?? 0n;
    return net;
  }

  participants(): string[] {
    const s = new Set<string>(this.owes.keys());
    for (const m of this.owed.values()) for (const k of m.keys()) s.add(k);
    return [...s].sort();
  }

  /**
   * BFS over participants (hubs are implicit). Returns the fewest-leg path from
   * `start` to the first participant accepted by `isTarget`.
   */
  findPath(start: string, isTarget: (k: string, depth: number) => boolean): RouteLeg[] | null {
    const parent = new Map<string, RouteLeg>();
    const seen = new Set<string>([start]);
    let frontier = [start];
    let depth = 0;
    while (frontier.length > 0) {
      depth++;
      const next: string[] = [];
      for (const u of frontier) {
        const ctxs = [...(this.owes.get(u)?.entries() ?? [])]
          .filter(([, v]) => v > 0n)
          .map(([c]) => c)
          .sort();
        for (const ctx of ctxs) {
          const receivers = [...(this.owed.get(ctx)?.entries() ?? [])]
            .filter(([, v]) => v > 0n)
            .map(([k]) => k)
            .sort();
          for (const v of receivers) {
            const leg = { contextKey: ctx, fromKey: u, toKey: v };
            if (isTarget(v, depth)) {
              const path = [leg];
              let cur = u;
              while (cur !== start) {
                const pl = parent.get(cur)!;
                path.unshift(pl);
                cur = pl.fromKey;
              }
              return path;
            }
            if (!seen.has(v)) {
              seen.add(v);
              parent.set(v, leg);
              next.push(v);
            }
          }
        }
      }
      frontier = next;
    }
    return null;
  }

  capacity(path: RouteLeg[]): bigint {
    let cap: bigint | null = null;
    for (const l of path) {
      const a = this.owes.get(l.fromKey)?.get(l.contextKey) ?? 0n;
      const b = this.owed.get(l.contextKey)?.get(l.toKey) ?? 0n;
      const m = minBig(a, b);
      cap = cap === null ? m : minBig(cap, m);
    }
    return cap ?? 0n;
  }

  consume(path: RouteLeg[], amt: bigint) {
    for (const l of path) {
      const o = this.owes.get(l.fromKey)!;
      o.set(l.contextKey, o.get(l.contextKey)! - amt);
      const r = this.owed.get(l.contextKey)!;
      r.set(l.toKey, r.get(l.toKey)! - amt);
    }
  }

  hasResidual(): boolean {
    for (const m of this.owes.values()) for (const v of m.values()) if (v > 0n) return true;
    return false;
  }
}

export function routeAcrossContexts(
  positions: ContextPosition[],
  transfers: SolverTransfer[],
): RoutingResult {
  const net = new HubNetwork(positions);
  const routed = new Map<string, RoutedTransfer>();
  const order: string[] = [];
  const getRouted = (from: string, to: string) => {
    const k = `${from}|${to}`;
    let r = routed.get(k);
    if (!r) {
      r = { fromKey: from, toKey: to, amountMinor: 0n, routes: [] };
      routed.set(k, r);
      order.push(k);
    }
    return r;
  };

  // Pass 1: route the solver's chosen pairs along fewest-leg paths.
  for (const t of transfers) {
    let rem = t.amountMinor;
    while (rem > 0n) {
      const path = net.findPath(t.fromKey, (k) => k === t.toKey);
      if (!path) break;
      const amt = minBig(rem, net.capacity(path));
      if (amt <= 0n) break;
      net.consume(path, amt);
      const r = getRouted(t.fromKey, t.toKey);
      r.amountMinor += amt;
      r.routes.push({ amountMinor: amt, legs: path });
      rem -= amt;
    }
  }

  // Pass 2: flow-decomposition fallback for anything unrouted. Always terminates:
  // from any node with outstanding global debt a path to a node with outstanding
  // global credit exists in the residual network (flow conservation).
  let fallbackTransferCount = 0;
  const pendingNet = new Map(net.participants().map((k) => [k, net.globalNet(k)]));
  for (const start of [...pendingNet.keys()].sort()) {
    while ((pendingNet.get(start) ?? 0n) < 0n) {
      const path = net.findPath(start, (k) => (pendingNet.get(k) ?? 0n) > 0n);
      if (!path) throw new Error(`Routing invariant violated for ${start}`);
      const end = path[path.length - 1].toKey;
      const amt = minBig(
        minBig(net.capacity(path), -(pendingNet.get(start) ?? 0n)),
        pendingNet.get(end) ?? 0n,
      );
      net.consume(path, amt);
      pendingNet.set(start, (pendingNet.get(start) ?? 0n) + amt);
      pendingNet.set(end, (pendingNet.get(end) ?? 0n) - amt);
      const existed = routed.has(`${start}|${end}`);
      const r = getRouted(start, end);
      if (!existed) fallbackTransferCount++;
      r.amountMinor += amt;
      r.routes.push({ amountMinor: amt, legs: path });
    }
  }

  // Pass 3: the residual is a circulation → zero-cash netting cycles.
  const nettingCycles: NettingCycle[] = [];
  let guard = 0;
  while (net.hasResidual()) {
    if (guard++ > 10_000) throw new Error('Netting decomposition did not converge');
    const start = [...net.owes.entries()]
      .filter(([, m]) => [...m.values()].some((v) => v > 0n))
      .map(([k]) => k)
      .sort()[0];
    const path = net.findPath(start, (k) => k === start);
    if (!path) throw new Error(`Circulation invariant violated at ${start}`);
    const amt = net.capacity(path);
    net.consume(path, amt);
    nettingCycles.push({ amountMinor: amt, legs: path });
  }

  return {
    transfers: order.map((k) => routed.get(k)!).filter((t) => t.amountMinor > 0n),
    fallbackTransferCount,
    nettingCycles,
  };
}

/**
 * Sequentially consume `amount` of a transfer's routes starting at `offset`
 * (= amount already paid). Returns per-leg bookings aggregated by
 * (context, from, to). Deterministic, so partial payments replay exactly.
 */
export function sliceRoutes(
  routes: TransferRoute[],
  offset: bigint,
  amount: bigint,
): Array<RouteLeg & { amountMinor: bigint }> {
  const agg = new Map<string, RouteLeg & { amountMinor: bigint }>();
  let cursor = 0n;
  let toTake = amount;
  for (const r of routes) {
    if (toTake <= 0n) break;
    const start = cursor;
    const end = cursor + r.amountMinor;
    cursor = end;
    if (end <= offset) continue;
    const from = start > offset ? start : offset;
    const piece = minBig(end - from, toTake);
    if (piece <= 0n) continue;
    toTake -= piece;
    for (const l of r.legs) {
      const k = `${l.contextKey}|${l.fromKey}|${l.toKey}`;
      const cur = agg.get(k) ?? { ...l, amountMinor: 0n };
      cur.amountMinor += piece;
      agg.set(k, cur);
    }
  }
  if (toTake > 0n) throw new Error('Payment exceeds routed amount');
  return [...agg.values()];
}

export function relationshipOf(score: number): PairRelationship {
  return score >= 2 ? 'DIRECT_HISTORY' : score === 1 ? 'SHARED_CONTEXT' : 'NEW_CONNECTION';
}
