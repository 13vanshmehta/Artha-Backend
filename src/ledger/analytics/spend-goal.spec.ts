import { analyzeSpendGoal } from './spend-goal';

describe('analyzeSpendGoal', () => {
  const updatedAt = new Date('2026-12-20T10:00:00.000Z');

  it('marks goal ON_TRACK when spending and projected pace stay under limit', () => {
    const view = analyzeSpendGoal({
      currency: 'INR',
      monthlyLimitMinor: 1_000_000n, // ₹10,000
      netSpentMinor: 400_000n, // ₹4,000 in 20 days → ₹200/d → est. ₹6,200
      daysElapsed: 20,
      daysInMonth: 31,
      updatedAt,
    });

    expect(view.status).toBe('ON_TRACK');
    expect(view.usedPercent).toBe(40);
    expect(view.remainingMinor).toBe('600000');
    expect(view.dailyPaceMinor).toBe('20000');
    expect(view.projectedMonthSpendMinor).toBe('620000');
    expect(view.projectedVarianceMinor).toBe('380000');
    expect(view.daysLeft).toBe(11);
    expect(view.dailyCapMinor).toBe('54545');
  });

  it('marks goal WATCH_PACE when under limit today but projected to exceed', () => {
    const view = analyzeSpendGoal({
      currency: 'INR',
      monthlyLimitMinor: 1_000_000n, // ₹10,000
      netSpentMinor: 800_000n, // ₹8,000 in 10 days → ₹800/d → est. ₹24,800
      daysElapsed: 10,
      daysInMonth: 31,
      updatedAt,
    });

    expect(view.status).toBe('WATCH_PACE');
    expect(view.usedPercent).toBe(80);
    expect(view.remainingMinor).toBe('200000');
    expect(view.projectedMonthSpendMinor).toBe('2480000');
    expect(view.projectedVarianceMinor).toBe('-1480000');
  });

  it('marks goal OVER_GOAL when net spend exceeds limit', () => {
    const view = analyzeSpendGoal({
      currency: 'INR',
      monthlyLimitMinor: 500_000n, // ₹5,000
      netSpentMinor: 625_000n, // ₹6,250
      daysElapsed: 15,
      daysInMonth: 30,
      updatedAt,
    });

    expect(view.status).toBe('OVER_GOAL');
    expect(view.usedPercent).toBe(125);
    expect(view.remainingMinor).toBe('-125000');
    expect(view.dailyCapMinor).toBe('0');
  });

  it('clamps negative net spend (refunds > expenses) cleanly to zero', () => {
    const view = analyzeSpendGoal({
      currency: 'INR',
      monthlyLimitMinor: 500_000n,
      netSpentMinor: -50_000n,
      daysElapsed: 5,
      daysInMonth: 31,
      updatedAt,
    });

    expect(view.status).toBe('ON_TRACK');
    expect(view.spentMinor).toBe('0');
    expect(view.usedPercent).toBe(0);
    expect(view.remainingMinor).toBe('500000');
  });

  it('handles last day of month without dividing by zero', () => {
    const view = analyzeSpendGoal({
      currency: 'INR',
      monthlyLimitMinor: 1_000_000n,
      netSpentMinor: 900_000n,
      daysElapsed: 31,
      daysInMonth: 31,
      updatedAt,
    });

    expect(view.daysLeft).toBe(1);
    expect(view.projectedMonthSpendMinor).toBe('900000');
    expect(view.dailyCapMinor).toBe('100000');
    expect(view.status).toBe('ON_TRACK');
  });
});
