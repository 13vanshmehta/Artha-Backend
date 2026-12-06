import { simplifyDebts } from '../balances/debt-simplifier';
import {
  ContextPosition,
  partitionExact,
  routeAcrossContexts,
  sliceRoutes,
  SolverBalance,
  solveDirectOnly,
  solveMinTransfers,
} from './settlement-solver';

const bal = (entries: Record<string, number>): SolverBalance[] =>
  Object.entries(entries).map(([key, v]) => ({ key, netMinor: BigInt(v) }));

function applyTransfers(
  balances: SolverBalance[],
  transfers: Array<{ fromKey: string; toKey: string; amountMinor: bigint }>,
) {
  const m = new Map(balances.map((b) => [b.key, b.netMinor]));
  for (const t of transfers) {
    expect(t.amountMinor > 0n).toBe(true);
    m.set(t.fromKey, (m.get(t.fromKey) ?? 0n) + t.amountMinor);
    m.set(t.toKey, (m.get(t.toKey) ?? 0n) - t.amountMinor);
  }
  return m;
}

/** Independent reference: classic backtracking minimum (no DP, no peeling). */
function bruteForceMin(values: bigint[]): number {
  const v = values.filter((x) => x !== 0n);
  const dfs = (i: number): number => {
    while (i < v.length && v[i] === 0n) i++;
    if (i === v.length) return 0;
    let best = Infinity;
    for (let j = i + 1; j < v.length; j++) {
      if ((v[i] < 0n) !== (v[j] < 0n)) {
        v[j] += v[i];
        best = Math.min(best, 1 + dfs(i + 1));
        v[j] -= v[i];
      }
    }
    return best;
  };
  return dfs(0);
}

/** Deterministic PRNG so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomBalances(rand: () => number, n: number, amounts: number[]): SolverBalance[] {
  const vals: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = amounts[Math.floor(rand() * amounts.length)];
    vals.push(rand() < 0.5 ? -a : a);
  }
  vals.push(-vals.reduce((s, x) => s + x, 0));
  return vals.map((v, i) => ({ key: `p${String(i).padStart(2, '0')}`, netMinor: BigInt(v) }));
}

describe('solveMinTransfers', () => {
  it('beats the v1 greedy (exact-match + largest-first) on a real counter-example', () => {
    // Found by randomized comparison: v1 needs 5 payments, optimum is 4
    // ({−800,+500,+300} and {−200,−400,+600} are disjoint zero-sum groups).
    const b = bal({ A: -800, B: 600, C: -200, D: 500, E: -400, F: 300 });
    const v1 = simplifyDebts(
      b.map((x) => ({ participantKey: x.key, userId: null, guestIdentityId: null, netBalanceMinor: x.netMinor })),
    );
    expect(v1).toHaveLength(5);
    const res = solveMinTransfers(b);
    expect(res.transfers).toHaveLength(4);
    expect(res.optimality).toBe('OPTIMAL');
    expect(res.lowerBoundTransferCount).toBe(4);
    for (const v of applyTransfers(b, res.transfers).values()) expect(v).toBe(0n);
  });

  it('finds hidden zero-sum groups greedy misses (two disjoint triples)', () => {
    const b = bal({ A: -7, B: -3, C: 5, D: 5, E: -2, F: 2 });
    // groups {−7,+5,+2}, {−3,+5,−2}: 6 − 2 = 4.
    const res = solveMinTransfers(b);
    expect(res.transfers.length).toBe(bruteForceMin(b.map((x) => x.netMinor)));
  });

  it('prefers familiar people when several optimal plans exist', () => {
    // D owes 10, C1 and C2 are owed 10 each by someone; D has history with C2 only.
    const b = bal({ D1: -10, D2: -10, C1: 10, C2: 10 });
    const affinity = (a: string, c: string) =>
      (a === 'D1' && c === 'C2') || (a === 'D2' && c === 'C1') ? 2 : 0;
    const res = solveMinTransfers(b, affinity);
    const pairs = res.transfers.map((t) => `${t.fromKey}->${t.toKey}`).sort();
    expect(pairs).toEqual(['D1->C2', 'D2->C1']);
  });

  it('is deterministic', () => {
    const b = bal({ A: -30, B: -20, C: 10, D: 15, E: 25 });
    expect(solveMinTransfers(b)).toEqual(solveMinTransfers(b));
  });

  it('rejects non-zero-sum input and handles empty input', () => {
    expect(() => solveMinTransfers(bal({ A: -1, B: 2 }))).toThrow();
    expect(solveMinTransfers([]).transfers).toEqual([]);
  });

  it('matches brute force on 400 random instances (≤ 9 people)', () => {
    const rand = rng(42);
    for (let iter = 0; iter < 400; iter++) {
      const n = 2 + Math.floor(rand() * 8);
      const b = randomBalances(rand, n, [100, 200, 300, 500, 700, 1000]);
      const res = solveMinTransfers(b, () => Math.floor(rand() * 3));
      const final = applyTransfers(b, res.transfers);
      for (const v of final.values()) expect(v).toBe(0n);
      expect(res.transfers.length).toBe(bruteForceMin(b.map((x) => x.netMinor)));
      expect(res.optimality).toBe('OPTIMAL');
      // Never moves more money than the minimum possible (Σ positive nets).
      const moved = res.transfers.reduce((s, t) => s + t.amountMinor, 0n);
      const minMove = b.filter((x) => x.netMinor > 0n).reduce((s, x) => s + x.netMinor, 0n);
      expect(moved).toBe(minMove);
    }
  });

  it('handles 20 people exactly within a reasonable time', () => {
    const rand = rng(7);
    const b = randomBalances(rand, 20, [101, 257, 333, 499, 811, 977, 1201]);
    const t0 = Date.now();
    const res = solveMinTransfers(b);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(res.optimality).toBe('OPTIMAL');
    for (const v of applyTransfers(b, res.transfers).values()) expect(v).toBe(0n);
  });

  it('falls back to a correct heuristic above the exact limit', () => {
    const rand = rng(99);
    const b = randomBalances(rand, 40, [100, 200, 300, 400]);
    const res = solveMinTransfers(b);
    for (const v of applyTransfers(b, res.transfers).values()) expect(v).toBe(0n);
    const nonZero = b.filter((x) => x.netMinor !== 0n).length;
    expect(res.transfers.length).toBeLessThanOrEqual(nonZero - 1);
  });

  it('partitionExact returns null beyond the limit', () => {
    expect(partitionExact(Array.from({ length: 21 }, (_, i) => ({ key: `${i}`, netMinor: 1n })))).toBeNull();
  });
});

describe('solveDirectOnly', () => {
  it('nets each pair across contexts and never introduces strangers', () => {
    const t = solveDirectOnly([
      { fromKey: 'A', toKey: 'B', amountMinor: 500n },
      { fromKey: 'B', toKey: 'A', amountMinor: 200n },
      { fromKey: 'B', toKey: 'C', amountMinor: 100n },
    ]);
    expect(t).toEqual([
      { fromKey: 'A', toKey: 'B', amountMinor: 300n },
      { fromKey: 'B', toKey: 'C', amountMinor: 100n },
    ]);
  });
});

describe('routeAcrossContexts', () => {
  const pos = (ctx: string, entries: Record<string, number>): ContextPosition[] =>
    Object.entries(entries).map(([participantKey, v]) => ({
      contextKey: ctx,
      participantKey,
      netMinor: BigInt(v),
    }));

  /** Apply all bookings (payments' legs + netting legs) and assert every context clears. */
  function assertAllContextsClear(positions: ContextPosition[], result: ReturnType<typeof routeAcrossContexts>) {
    const m = new Map(positions.map((p) => [`${p.contextKey}|${p.participantKey}`, p.netMinor]));
    const book = (ctx: string, from: string, to: string, amt: bigint) => {
      m.set(`${ctx}|${from}`, (m.get(`${ctx}|${from}`) ?? 0n) + amt);
      m.set(`${ctx}|${to}`, (m.get(`${ctx}|${to}`) ?? 0n) - amt);
    };
    for (const t of result.transfers) {
      const routedSum = t.routes.reduce((s, r) => s + r.amountMinor, 0n);
      expect(routedSum).toBe(t.amountMinor);
      for (const r of t.routes) {
        expect(r.legs[0].fromKey).toBe(t.fromKey);
        expect(r.legs[r.legs.length - 1].toKey).toBe(t.toKey);
        for (const l of r.legs) book(l.contextKey, l.fromKey, l.toKey, r.amountMinor);
      }
    }
    for (const c of result.nettingCycles) {
      expect(c.legs[0].fromKey).toBe(c.legs[c.legs.length - 1].toKey);
      for (const l of c.legs) book(l.contextKey, l.fromKey, l.toKey, c.amountMinor);
    }
    for (const [k, v] of m) expect([k, v]).toEqual([k, 0n]);
  }

  it('books a single-group payment as one direct settlement', () => {
    const positions = pos('group:g1', { A: 300, B: -200, C: -100 });
    const res = routeAcrossContexts(positions, [
      { fromKey: 'B', toKey: 'A', amountMinor: 200n },
      { fromKey: 'C', toKey: 'A', amountMinor: 100n },
    ]);
    expect(res.fallbackTransferCount).toBe(0);
    expect(res.nettingCycles).toEqual([]);
    expect(res.transfers.every((t) => t.routes.every((r) => r.legs.length === 1))).toBe(true);
    assertAllContextsClear(positions, res);
  });

  it('bridges a cross-group payment through the shared member (novation)', () => {
    // Goa: D owes J 500. Flat: J owes K 500. Globally D owes K 500, J is even.
    const positions = [...pos('group:goa', { D: -500, J: 500 }), ...pos('group:flat', { J: -500, K: 500 })];
    const res = routeAcrossContexts(positions, [{ fromKey: 'D', toKey: 'K', amountMinor: 500n }]);
    expect(res.transfers).toHaveLength(1);
    expect(res.transfers[0].routes[0].legs).toEqual([
      { contextKey: 'group:goa', fromKey: 'D', toKey: 'J' },
      { contextKey: 'group:flat', fromKey: 'J', toKey: 'K' },
    ]);
    assertAllContextsClear(positions, res);
  });

  it('turns opposite debts in two groups into zero-cash netting', () => {
    const positions = [...pos('group:goa', { A: -500, B: 500 }), ...pos('group:flat', { B: -500, A: 500 })];
    const res = routeAcrossContexts(positions, []);
    expect(res.transfers).toEqual([]);
    expect(res.nettingCycles).toHaveLength(1);
    expect(res.nettingCycles[0].amountMinor).toBe(500n);
    assertAllContextsClear(positions, res);
  });

  it('falls back to a routable pair when the chosen pair is disconnected', () => {
    // Two independent groups; the solver (blind to contexts) pairs across them.
    const positions = [...pos('group:x', { A: -10, B: 10 }), ...pos('group:y', { C: -10, D: 10 })];
    const res = routeAcrossContexts(positions, [
      { fromKey: 'A', toKey: 'D', amountMinor: 10n },
      { fromKey: 'C', toKey: 'B', amountMinor: 10n },
    ]);
    expect(res.transfers.map((t) => `${t.fromKey}->${t.toKey}`).sort()).toEqual(['A->B', 'C->D']);
    expect(res.fallbackTransferCount).toBe(2);
    assertAllContextsClear(positions, res);
  });

  it('clears every context on 300 random multi-group instances', () => {
    const rand = rng(2026);
    for (let iter = 0; iter < 300; iter++) {
      const people = ['A', 'B', 'C', 'D', 'E', 'F'].slice(0, 3 + Math.floor(rand() * 4));
      const positions: ContextPosition[] = [];
      const groups = 1 + Math.floor(rand() * 4);
      for (let g = 0; g < groups; g++) {
        const members = people.filter(() => rand() < 0.7);
        if (members.length < 2) continue;
        const vals = members.slice(0, -1).map(() => (Math.floor(rand() * 9) - 4) * 100);
        vals.push(-vals.reduce((s, v) => s + v, 0));
        members.forEach((m, i) => positions.push({ contextKey: `g${g}`, participantKey: m, netMinor: BigInt(vals[i]) }));
      }
      const global = new Map<string, bigint>();
      for (const p of positions) global.set(p.participantKey, (global.get(p.participantKey) ?? 0n) + p.netMinor);
      const solved = solveMinTransfers([...global].map(([key, netMinor]) => ({ key, netMinor })));
      const res = routeAcrossContexts(positions, solved.transfers);
      assertAllContextsClear(positions, res);
    }
  });
});

describe('sliceRoutes', () => {
  const routes = [
    { amountMinor: 300n, legs: [{ contextKey: 'g1', fromKey: 'A', toKey: 'B' }] },
    {
      amountMinor: 200n,
      legs: [
        { contextKey: 'g1', fromKey: 'A', toKey: 'J' },
        { contextKey: 'g2', fromKey: 'J', toKey: 'B' },
      ],
    },
  ];

  it('consumes routes sequentially across partial payments', () => {
    expect(sliceRoutes(routes, 0n, 100n)).toEqual([{ contextKey: 'g1', fromKey: 'A', toKey: 'B', amountMinor: 100n }]);
    const second = sliceRoutes(routes, 100n, 300n);
    expect(second).toEqual([
      { contextKey: 'g1', fromKey: 'A', toKey: 'B', amountMinor: 200n },
      { contextKey: 'g1', fromKey: 'A', toKey: 'J', amountMinor: 100n },
      { contextKey: 'g2', fromKey: 'J', toKey: 'B', amountMinor: 100n },
    ]);
    expect(() => sliceRoutes(routes, 400n, 200n)).toThrow();
  });
});
