import { SmartSettleScopeType } from '@prisma/client';
import {
  EngineObligationInput,
  EngineParticipant,
  runDebtOptimization,
} from './optimization-engine';

function makeParticipants(names: string[]): EngineParticipant[] {
  return names.map((name) => ({
    participantKey: `u:${name}`,
    userId: name,
    guestIdentityId: null,
    displayName: name,
    avatarUrl: null,
  }));
}

describe('Explainable Debt Optimization Engine', () => {
  it('solves the §6 chain example with full provenance (D->A 7000, B->C 3000, C->D 5000)', () => {
    const participants = makeParticipants(['A', 'B', 'C', 'D']);
    const obligations: EngineObligationInput[] = [
      {
        obligationId: 'ob-1',
        contextKey: 'group:g1',
        fromKey: 'u:D',
        toKey: 'u:A',
        amountMinor: 700_000n,
        supportingExpenseRefs: [
          { expenseId: 'e1', title: 'Hotel', amountMinor: 700_000n, occurredAt: '2026-12-01T00:00:00Z' },
        ],
      },
      {
        obligationId: 'ob-2',
        contextKey: 'group:g1',
        fromKey: 'u:B',
        toKey: 'u:C',
        amountMinor: 300_000n,
        supportingExpenseRefs: [
          { expenseId: 'e2', title: 'Cab', amountMinor: 300_000n, occurredAt: '2026-12-01T00:00:00Z' },
        ],
      },
      {
        obligationId: 'ob-3',
        contextKey: 'group:g1',
        fromKey: 'u:C',
        toKey: 'u:D',
        amountMinor: 500_000n,
        supportingExpenseRefs: [
          { expenseId: 'e3', title: 'Dinner', amountMinor: 500_000n, occurredAt: '2026-12-01T00:00:00Z' },
        ],
      },
    ];

    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Trip',
      currency: 'INR',
      participants,
      obligations,
    });

    // Net positions: A +7000, B -3000, C -2000, D -2000
    const netByUser = new Map(res.nodes.map((n) => [n.memberId, n.netBalanceMinor]));
    expect(netByUser.get('u:A')).toBe('700000');
    expect(netByUser.get('u:B')).toBe('-300000');
    expect(netByUser.get('u:C')).toBe('-200000');
    expect(netByUser.get('u:D')).toBe('-200000');

    // Optimized edges: B->A 3000, C->A 2000, D->A 2000
    expect(res.optimizedEdges).toHaveLength(3);
    const bToA = res.optimizedEdges.find((e) => e.fromMemberId === 'u:B' && e.toMemberId === 'u:A');
    expect(bToA?.amountMinor).toBe('300000');
    expect(bToA?.explanation?.chainSteps).toHaveLength(3);
    expect(bToA?.explanation?.chainSteps.map((s) => `${s.fromDisplayName}->${s.toDisplayName}:${s.contributedMinor}`)).toEqual([
      'B->C:300000',
      'C->D:300000',
      'D->A:300000',
    ]);

    expect(res.metrics.originalMoneyMovementMinor).toBe('1500000');
    expect(res.metrics.optimizedMoneyMovementMinor).toBe('700000');
    expect(res.metrics.movementReductionMinor).toBe('800000');
  });

  it('performs direct reciprocal netting', () => {
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Pair',
      currency: 'INR',
      participants: makeParticipants(['A', 'B']),
      obligations: [
        {
          obligationId: 'ob-1',
          contextKey: 'group:g1',
          fromKey: 'u:A',
          toKey: 'u:B',
          amountMinor: 5000n,
          supportingExpenseRefs: [],
        },
        {
          obligationId: 'ob-2',
          contextKey: 'group:g1',
          fromKey: 'u:B',
          toKey: 'u:A',
          amountMinor: 2000n,
          supportingExpenseRefs: [],
        },
      ],
    });

    expect(res.optimizedEdges).toHaveLength(1);
    expect(res.optimizedEdges[0].fromMemberId).toBe('u:A');
    expect(res.optimizedEdges[0].toMemberId).toBe('u:B');
    expect(res.optimizedEdges[0].amountMinor).toBe('3000');
    expect(
      res.transformationSteps.some((s) => s.type === 'DIRECT_NETTING'),
    ).toBe(true);
  });

  it('detects and cancels circular debt with zero external cash movement', () => {
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Cycle',
      currency: 'INR',
      participants: makeParticipants(['A', 'B', 'C']),
      obligations: [
        { obligationId: 'ob-1', contextKey: 'group:g1', fromKey: 'u:A', toKey: 'u:B', amountMinor: 100_000n, supportingExpenseRefs: [] },
        { obligationId: 'ob-2', contextKey: 'group:g1', fromKey: 'u:B', toKey: 'u:C', amountMinor: 100_000n, supportingExpenseRefs: [] },
        { obligationId: 'ob-3', contextKey: 'group:g1', fromKey: 'u:C', toKey: 'u:A', amountMinor: 100_000n, supportingExpenseRefs: [] },
      ],
    });

    expect(res.optimizedEdges).toHaveLength(0);
    expect(res.circularCycles).toHaveLength(1);
    expect(res.circularCycles[0].amountMinor).toBe('100000');
    expect(res.metrics.optimizedMoneyMovementMinor).toBe('0');
  });

  it('handles overlapping cycles, disconnected components, and large BigInt amounts', () => {
    const big = 9_007_199_254_740_995n; // > Number.MAX_SAFE_INTEGER
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Big & Disconnected',
      currency: 'JPY',
      participants: makeParticipants(['A', 'B', 'C', 'D', 'E']),
      obligations: [
        { obligationId: 'ob-1', contextKey: 'g', fromKey: 'u:A', toKey: 'u:B', amountMinor: big, supportingExpenseRefs: [] },
        { obligationId: 'ob-2', contextKey: 'g', fromKey: 'u:B', toKey: 'u:C', amountMinor: big, supportingExpenseRefs: [] },
        { obligationId: 'ob-3', contextKey: 'g', fromKey: 'u:C', toKey: 'u:A', amountMinor: big, supportingExpenseRefs: [] },
        { obligationId: 'ob-4', contextKey: 'g', fromKey: 'u:D', toKey: 'u:E', amountMinor: big, supportingExpenseRefs: [] },
      ],
    });

    expect(res.circularCycles).toHaveLength(1);
    expect(res.optimizedEdges).toHaveLength(1);
    expect(res.optimizedEdges[0].amountMinor).toBe(big.toString());
  });

  it('satisfies all accounting invariants across 30 randomized multi-party graphs', () => {
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let trial = 0; trial < 30; trial++) {
      const n = 3 + Math.floor(nextRand() * 6);
      const names = Array.from({ length: n }, (_, i) => `P${i}`);
      const participants = makeParticipants(names);
      const obligations: EngineObligationInput[] = [];
      const edgeCount = 3 + Math.floor(nextRand() * 12);

      for (let e = 0; e < edgeCount; e++) {
        const fromIdx = Math.floor(nextRand() * n);
        let toIdx = Math.floor(nextRand() * n);
        if (toIdx === fromIdx) toIdx = (toIdx + 1) % n;
        const amt = BigInt(100 + Math.floor(nextRand() * 50_000));
        obligations.push({
          obligationId: `t${trial}-e${e}`,
          contextKey: 'group:rand',
          fromKey: `u:${names[fromIdx]}`,
          toKey: `u:${names[toIdx]}`,
          amountMinor: amt,
          supportingExpenseRefs: [],
        });
      }

      const res = runDebtOptimization({
        scopeType: SmartSettleScopeType.GROUP,
        scopeLabel: `Trial ${trial}`,
        currency: 'INR',
        participants,
        obligations,
      });

      // Invariant 1: Original net positions == Optimized net positions
      const optNet = new Map<string, bigint>();
      for (const p of participants) optNet.set(p.participantKey, 0n);
      for (const edge of res.optimizedEdges) {
        const amt = BigInt(edge.amountMinor);
        optNet.set(edge.fromMemberId, (optNet.get(edge.fromMemberId) ?? 0n) - amt);
        optNet.set(edge.toMemberId, (optNet.get(edge.toMemberId) ?? 0n) + amt);
      }
      for (const node of res.nodes) {
        expect(optNet.get(node.memberId)?.toString()).toBe(node.netBalanceMinor);
      }

      // Invariant 2: No obligation consumed > original amount
      const consumed = new Map<string, bigint>();
      for (const allocs of res.allocationsByEdgeId.values()) {
        for (const a of allocs) {
          consumed.set(a.obligationId, (consumed.get(a.obligationId) ?? 0n) + a.allocatedMinor);
        }
      }
      for (const ob of obligations) {
        expect((consumed.get(ob.obligationId) ?? 0n) <= ob.amountMinor).toBe(true);
      }

      // Invariant 3: Optimized payment movement == total positive net balances
      expect(res.metrics.optimizedMoneyMovementMinor).toBe(
        res.metrics.totalReceivableMinor,
      );
    }
  });

  it('optimizes a large 30-member group (120 obligations) in under 100ms', () => {
    const names = Array.from({ length: 30 }, (_, i) => `M${i}`);
    const participants = makeParticipants(names);
    const obligations: EngineObligationInput[] = Array.from(
      { length: 120 },
      (_, i) => ({
        obligationId: `big-${i}`,
        contextKey: 'group:large',
        fromKey: `u:${names[i % 30]}`,
        toKey: `u:${names[(i * 7 + 3) % 30 === i % 30 ? (i + 1) % 30 : (i * 7 + 3) % 30]}`,
        amountMinor: BigInt((i + 1) * 1000),
        supportingExpenseRefs: [],
      }),
    );

    const start = Date.now();
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Large Group',
      currency: 'INR',
      participants,
      obligations,
    });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(100);
    expect(res.optimizedEdges.length).toBeLessThanOrEqual(29);
  });
});

describe('Engine v2: routing, netting, strategies', () => {
  const ob = (
    id: string,
    ctx: string,
    from: string,
    to: string,
    amt: bigint,
  ): EngineObligationInput => ({
    obligationId: id,
    contextKey: ctx,
    fromKey: `u:${from}`,
    toKey: `u:${to}`,
    amountMinor: amt,
    supportingExpenseRefs: [],
  });

  it('bridges a cross-group payment and books it per group', () => {
    // Goa trip: Dev owes Jay 500. Flat: Jay owes Kim 500. Jay is even overall.
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.CROSS_GROUP,
      scopeLabel: 'All',
      currency: 'INR',
      participants: makeParticipants(['Dev', 'Jay', 'Kim']),
      obligations: [
        ob('o1', 'group:goa', 'Dev', 'Jay', 50_000n),
        ob('o2', 'group:flat', 'Jay', 'Kim', 50_000n),
      ],
      contextLabels: { 'group:goa': 'Goa Trip', 'group:flat': 'Flatmates' },
    });
    expect(res.optimizedEdges).toHaveLength(1);
    const e = res.optimizedEdges[0];
    expect([e.fromMemberId, e.toMemberId]).toEqual(['u:Dev', 'u:Kim']);
    expect(e.explanation?.relationship).toBe('NEW_CONNECTION');
    expect(e.explanation?.bookings.map((b) => `${b.contextLabel}:${b.fromDisplayName}->${b.toDisplayName}:${b.amountMinor}`)).toEqual([
      'Goa Trip:Dev->Jay:50000',
      'Flatmates:Jay->Kim:50000',
    ]);
    expect(e.explanation?.recipientSelectionReason).toContain('Jay');
    expect(res.metrics.directOnlyTransferCount).toBe(2);
    expect(res.metrics.contextCount).toBe(2);
    expect(res.metrics.optimality).toBe('OPTIMAL');
  });

  it('DIRECT_ONLY strategy keeps everyone paying people they owe', () => {
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.CROSS_GROUP,
      scopeLabel: 'All',
      currency: 'INR',
      participants: makeParticipants(['Dev', 'Jay', 'Kim']),
      obligations: [
        ob('o1', 'group:goa', 'Dev', 'Jay', 50_000n),
        ob('o2', 'group:flat', 'Jay', 'Kim', 50_000n),
      ],
      strategy: 'DIRECT_ONLY',
    });
    expect(res.optimizedEdges.map((e) => `${e.fromMemberId}->${e.toMemberId}`)).toEqual([
      'u:Dev->u:Jay',
      'u:Jay->u:Kim',
    ]);
    expect(res.metrics.strategy).toBe('DIRECT_ONLY');
    expect(res.optimizedEdges.every((e) => e.explanation?.relationship === 'DIRECT_HISTORY')).toBe(true);
  });

  it('produces executable zero-cash netting for debts that cancel across groups', () => {
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.CROSS_GROUP,
      scopeLabel: 'All',
      currency: 'INR',
      participants: makeParticipants(['A', 'B']),
      obligations: [
        ob('o1', 'group:goa', 'A', 'B', 70_000n),
        ob('o2', 'group:flat', 'B', 'A', 50_000n),
      ],
    });
    expect(res.optimizedEdges).toHaveLength(1);
    expect(res.optimizedEdges[0].amountMinor).toBe('20000');
    expect(res.nettingEntries).toHaveLength(1);
    expect(res.nettingEntries[0].amountMinor).toBe('50000');
    expect(res.nettingEntries[0].participantUserIds.sort()).toEqual(['A', 'B']);
    expect(res.metrics.nettingAmountMinor).toBe('50000');
    expect(res.transformationSteps.some((s) => s.type === 'CROSS_GROUP_NETTING')).toBe(true);
  });

  it('reports the v1 greedy baseline so the improvement is visible', () => {
    // −800, +600, −200, +500, −400, +300: v1 needs 5, optimum is 4.
    const res = runDebtOptimization({
      scopeType: SmartSettleScopeType.GROUP,
      scopeLabel: 'Trip',
      currency: 'INR',
      participants: makeParticipants(['A', 'B', 'C', 'D', 'E', 'F']),
      obligations: [
        ob('o1', 'group:g', 'A', 'D', 500n),
        ob('o2', 'group:g', 'A', 'F', 300n),
        ob('o3', 'group:g', 'C', 'B', 200n),
        ob('o4', 'group:g', 'E', 'B', 400n),
      ],
    });
    expect(res.metrics.baselineGreedyTransferCount).toBe(5);
    expect(res.metrics.optimizedTransferCount).toBe(4);
    expect(res.metrics.lowerBoundTransferCount).toBe(4);
    expect(res.optimizedEdges.every((e) => e.explanation?.relationship === 'DIRECT_HISTORY')).toBe(true);
  });
});
