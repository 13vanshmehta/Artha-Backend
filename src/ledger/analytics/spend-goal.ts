import {
  divideRounded,
  minorToString,
  percentageOf,
} from '../../common/money/money';

export type SpendGoalStatus = 'ON_TRACK' | 'WATCH_PACE' | 'OVER_GOAL';

export interface SpendGoalAnalysisView {
  currency: string;
  monthlyLimitMinor: string;
  spentMinor: string;
  /** Positive when under goal, negative when exceeded. */
  remainingMinor: string;
  /** Exact 2-decimal percentage of goal used (can exceed 100 when over goal). */
  usedPercent: number;
  /** Even daily allowance across the whole month: limit ÷ daysInMonth. */
  dailyBudgetMinor: string;
  /** Safe daily cap across remaining days: max(0, remaining) ÷ daysLeft. */
  dailyCapMinor: string;
  /** Current average net spend per elapsed day: max(0, spent) ÷ daysElapsed. */
  dailyPaceMinor: string;
  /** Projected month-end net spend at the current pace. */
  projectedMonthSpendMinor: string;
  /** Difference between goal and projected month-end spend (negative if projected over). */
  projectedVarianceMinor: string;
  status: SpendGoalStatus;
  daysElapsed: number;
  daysInMonth: number;
  daysLeft: number;
  updatedAt: string;
}

export interface AnalyzeSpendGoalInput {
  currency: string;
  monthlyLimitMinor: bigint;
  netSpentMinor: bigint;
  daysElapsed: number;
  daysInMonth: number;
  updatedAt: Date;
}

/**
 * Pure server-side monthly spend goal analyzer operating strictly in exact
 * integer minor units (paise). Matches the month pace math in AnalyticsService.
 */
export function analyzeSpendGoal(
  input: AnalyzeSpendGoalInput,
): SpendGoalAnalysisView {
  const safeDaysInMonth = Math.max(1, input.daysInMonth);
  const safeDaysElapsed = Math.min(Math.max(1, input.daysElapsed), safeDaysInMonth);
  const daysLeft = Math.max(1, safeDaysInMonth - safeDaysElapsed);

  const effectiveSpent = input.netSpentMinor > 0n ? input.netSpentMinor : 0n;
  const remaining = input.monthlyLimitMinor - effectiveSpent;
  const usedPercent = percentageOf(effectiveSpent, input.monthlyLimitMinor);

  const dailyBudget = divideRounded(
    input.monthlyLimitMinor,
    BigInt(safeDaysInMonth),
  );
  const dailyCap =
    remaining > 0n ? divideRounded(remaining, BigInt(daysLeft)) : 0n;
  const dailyPace = divideRounded(effectiveSpent, BigInt(safeDaysElapsed));
  const remainingDaysCount = BigInt(Math.max(0, safeDaysInMonth - safeDaysElapsed));
  const projectedMonthSpend = effectiveSpent + dailyPace * remainingDaysCount;
  const projectedVariance = input.monthlyLimitMinor - projectedMonthSpend;

  let status: SpendGoalStatus;
  if (remaining < 0n) {
    status = 'OVER_GOAL';
  } else if (projectedMonthSpend > input.monthlyLimitMinor) {
    status = 'WATCH_PACE';
  } else {
    status = 'ON_TRACK';
  }

  return {
    currency: input.currency,
    monthlyLimitMinor: minorToString(input.monthlyLimitMinor),
    spentMinor: minorToString(effectiveSpent),
    remainingMinor: minorToString(remaining),
    usedPercent,
    dailyBudgetMinor: minorToString(dailyBudget),
    dailyCapMinor: minorToString(dailyCap),
    dailyPaceMinor: minorToString(dailyPace),
    projectedMonthSpendMinor: minorToString(projectedMonthSpend),
    projectedVarianceMinor: minorToString(projectedVariance),
    status,
    daysElapsed: safeDaysElapsed,
    daysInMonth: safeDaysInMonth,
    daysLeft,
    updatedAt: input.updatedAt.toISOString(),
  };
}
