import { AdditionalChargeAllocation, SplitMethod } from '@prisma/client';
import {
  formatMinorToMajorString,
  getCurrencyMinorDigits,
} from '../../common/money/currency';
import { normalizeAndValidateUsername } from '../../social/username.rules';
import { simplifyDebts } from '../balances/debt-simplifier';
import { calculateSplits, parsePercentageToScaled } from './split-engine';

describe('SplitEngine & Financial Rules', () => {
  it('computes equal split with deterministic rounding remainder and zero-sum net positions', () => {
    const res = calculateSplits({
      totalAmountMinor: 1000n, // ₹10.00
      splitMethod: SplitMethod.EQUAL,
      payers: [{ userId: 'u-b', paidAmountMinor: 1000n }],
      participants: [{ userId: 'u-c' }, { userId: 'u-a' }, { userId: 'u-b' }],
    });

    const byKey = new Map(res.splits.map((s) => [s.participantKey, s.owedAmountMinor]));
    // 1000 / 3 = 333 rem 1 -> u:u-a gets 334, u:u-b gets 333, u:u-c gets 333
    expect(byKey.get('u:u-a')).toBe(334n);
    expect(byKey.get('u:u-b')).toBe(333n);
    expect(byKey.get('u:u-c')).toBe(333n);

    const netSum = res.netPositions.reduce((a, n) => a + n.netPositionMinor, 0n);
    expect(netSum).toBe(0n);
  });

  it('computes exact split and rejects mismatches', () => {
    const res = calculateSplits({
      totalAmountMinor: 5000n,
      splitMethod: SplitMethod.EXACT,
      payers: [{ userId: 'u-1', paidAmountMinor: 5000n }],
      participants: [
        { userId: 'u-1', exactAmountMinor: 1500n },
        { userId: 'u-2', exactAmountMinor: 3500n },
      ],
    });
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual([1500n, 3500n]);

    expect(() =>
      calculateSplits({
        totalAmountMinor: 5000n,
        splitMethod: SplitMethod.EXACT,
        payers: [{ userId: 'u-1', paidAmountMinor: 5000n }],
        participants: [
          { userId: 'u-1', exactAmountMinor: 1500n },
          { userId: 'u-2', exactAmountMinor: 3000n },
        ],
      }),
    ).toThrow();
  });

  it('computes percentage split with precise scaled integers', () => {
    const p1 = parsePercentageToScaled('33.3333');
    const p2 = parsePercentageToScaled('33.3333');
    const p3 = parsePercentageToScaled('33.3334');
    expect(p1 + p2 + p3).toBe(1_000_000);

    const res = calculateSplits({
      totalAmountMinor: 10000n,
      splitMethod: SplitMethod.PERCENTAGE,
      payers: [
        { userId: 'u-1', paidAmountMinor: 6000n },
        { userId: 'u-2', paidAmountMinor: 4000n },
      ],
      participants: [
        { userId: 'u-1', percentageScaled: p1 },
        { userId: 'u-2', percentageScaled: p2 },
        { userId: 'u-3', percentageScaled: p3 },
      ],
    });

    const totalSplit = res.splits.reduce((a, s) => a + s.owedAmountMinor, 0n);
    expect(totalSplit).toBe(10000n);
    expect(
      res.netPositions.reduce((a, n) => a + n.netPositionMinor, 0n),
    ).toBe(0n);
  });

  it('computes weighted shares split', () => {
    const res = calculateSplits({
      totalAmountMinor: 12000n,
      splitMethod: SplitMethod.SHARES,
      payers: [{ userId: 'u-1', paidAmountMinor: 12000n }],
      participants: [
        { userId: 'u-1', shares: 1 },
        { userId: 'u-2', shares: 2 },
        { userId: 'u-3', shares: 3 },
      ],
    });
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual([
      2000n,
      4000n,
      6000n,
    ]);
  });

  it('computes adjustment split and rejects negative final share', () => {
    const res = calculateSplits({
      totalAmountMinor: 1000n,
      splitMethod: SplitMethod.ADJUSTMENT,
      payers: [{ userId: 'u-1', paidAmountMinor: 1000n }],
      participants: [
        { userId: 'u-1', adjustmentMinor: 200n },
        { userId: 'u-2', adjustmentMinor: 0n },
      ],
    });
    expect(res.splits.map((s) => s.owedAmountMinor)).toEqual([600n, 400n]);

    expect(() =>
      calculateSplits({
        totalAmountMinor: 1000n,
        splitMethod: SplitMethod.ADJUSTMENT,
        payers: [{ userId: 'u-1', paidAmountMinor: 1000n }],
        participants: [
          { userId: 'u-1', adjustmentMinor: 1200n },
          { userId: 'u-2', adjustmentMinor: 0n },
        ],
      }),
    ).toThrow();
  });

  it('computes itemized split with shared items, tax, tip, service charge, and discount', () => {
    // Items: 2x 500 = 1000 (shared u-1 & u-2), 1x 500 = 500 (u-3 only) -> itemsTotal = 1500
    // Tax = 150, Tip = 150, Discount = 300 -> netAdditional = 0, total = 1500
    const res = calculateSplits({
      totalAmountMinor: 1500n,
      splitMethod: SplitMethod.ITEMIZED,
      additionalChargeAllocation: AdditionalChargeAllocation.PROPORTIONAL,
      taxMinor: 150n,
      tipMinor: 150n,
      discountMinor: 300n,
      payers: [{ userId: 'u-1', paidAmountMinor: 1500n }],
      items: [
        {
          name: 'Shared Pizza',
          unitPriceMinor: 500n,
          quantity: 2,
          allocations: [{ userId: 'u-1' }, { userId: 'u-2' }],
        },
        {
          name: 'Pasta',
          unitPriceMinor: 500n,
          quantity: 1,
          allocations: [{ userId: 'u-3' }],
        },
      ],
    });

    const byKey = new Map(res.splits.map((s) => [s.participantKey, s.owedAmountMinor]));
    expect(byKey.get('u:u-1')).toBe(500n);
    expect(byKey.get('u:u-2')).toBe(500n);
    expect(byKey.get('u:u-3')).toBe(500n);
  });

  it('simplifies debts deterministically while preserving net positions', () => {
    const nodes = [
      { participantKey: 'u:a', userId: 'a', guestIdentityId: null, netBalanceMinor: -500n },
      { participantKey: 'u:b', userId: 'b', guestIdentityId: null, netBalanceMinor: -300n },
      { participantKey: 'u:c', userId: 'c', guestIdentityId: null, netBalanceMinor: 800n },
    ];
    const transfers = simplifyDebts(nodes);
    expect(transfers).toHaveLength(2);
    expect(transfers.reduce((a, t) => a + t.amountMinor, 0n)).toBe(800n);
  });

  it('handles ISO 4217 currency minor digits', () => {
    expect(getCurrencyMinorDigits('JPY')).toBe(0);
    expect(getCurrencyMinorDigits('KWD')).toBe(3);
    expect(getCurrencyMinorDigits('INR')).toBe(2);
    expect(formatMinorToMajorString(1500n, 'JPY')).toBe('1500');
    expect(formatMinorToMajorString(1500n, 'KWD')).toBe('1.500');
    expect(formatMinorToMajorString(1500n, 'INR')).toBe('15.00');
  });

  it('validates and normalizes usernames and rejects reserved names', () => {
    expect(normalizeAndValidateUsername('@Vansh_Mehta')).toEqual({
      username: 'Vansh_Mehta',
      normalizedUsername: 'vansh_mehta',
    });
    expect(() => normalizeAndValidateUsername('admin')).toThrow();
    expect(() => normalizeAndValidateUsername('ab')).toThrow();
    expect(() => normalizeAndValidateUsername('bad..name')).toThrow();
  });
});
