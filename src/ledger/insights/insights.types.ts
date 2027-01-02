/**
 * Exact semantic contract for GET /ledger/insights and GET /ledger/insights/evidence.
 * All money values are base-10 signed integer strings of minor units (paise for INR).
 */

export type Minor = string;

export type InsightsPeriod = 'WEEK' | 'MONTH' | 'YEAR';
export type BucketState = 'OBSERVED' | 'PARTIAL' | 'FUTURE' | 'UNKNOWN';
export type CoverageState = 'COVERED' | 'PARTIAL' | 'UNKNOWN';
export type SectionStatus = 'OK' | 'EMPTY' | 'UNAVAILABLE';

export type StoryAction =
  | 'COMPARE'
  | 'DAY'
  | 'CATEGORY'
  | 'REFUNDS'
  | 'REPEAT'
  | 'BUDGET'
  | 'REVIEW';

export type StoryKind =
  | 'REFUND_REVERSAL'
  | 'PERIOD_CHANGE'
  | 'FREQUENCY_BASKET'
  | 'UNUSUAL_DAY'
  | 'POSSIBLE_REPEAT'
  | 'SPEND_GOAL'
  | 'CATEGORY_CONCENTRATION'
  | 'LARGEST_DAY'
  | 'OBSERVED_FACT';

export type ReasonCode =
  | 'NO_SPENDING'
  | 'NO_BASELINE'
  | 'LOW_COVERAGE'
  | 'UNKNOWN_COVERAGE'
  | 'ZERO_DENOMINATOR'
  | 'NEGATIVE_NET'
  | 'NEGATIVE_COMPARATOR'
  | 'INSUFFICIENT_HISTORY'
  | 'NO_INCOME'
  | 'NO_SPEND_GOAL'
  | 'FORECAST_CLOSED_PERIOD'
  | 'FORECAST_UNSUPPORTED_PERIOD'
  | 'FORECAST_NO_HOLDOUTS'
  | 'FORECAST_BASELINE_WON'
  | 'FORECAST_LOW_HISTORY'
  | 'TRANSFERS_OR_INCOME_ONLY'
  | 'NORMAL_VARIATION';

export interface RangeView {
  /** Inclusive YYYY-MM-DD */
  fromInclusive: string;
  /** Exclusive YYYY-MM-DD */
  toExclusive: string;
  label: string;
}

export interface Totals {
  purchasesMinor: Minor;
  refundsMinor: Minor;
  /** purchasesMinor - refundsMinor (signed, never clamped to 0) */
  netSpendMinor: Minor;
  purchaseCount: number;
  refundCount: number;
}

export type AccountBreakdownKind =
  | 'BANK'
  | 'CASH'
  | 'WALLET'
  | 'CREDIT_CARD'
  | 'OTHER'
  | 'SHARED_NO_ACCOUNT'
  | 'UNASSIGNED';

export interface Breakdown extends Totals {
  key: string;
  label: string;
  kind: AccountBreakdownKind | 'CATEGORY' | 'UNCATEGORIZED' | 'UNCATEGORIZED_REFUND';
  /** Optional display metadata */
  color: string | null;
  icon: string | null;
  isArchived?: boolean;
  /** Basis points (0..10000) of the documented denominator, or null when denominator <= 0 */
  shareBps: number | null;
  /** Basis points of purchases specifically (fixed denominator for account bars) */
  purchaseShareBps: number | null;
  /** Net basis points (only when netSpend > 0 and all buckets >= 0) */
  netShareBps?: number | null;
  distinctTransactionCount: number;
  evidenceRef: string;
}

export interface Story {
  id: string;
  kind: StoryKind;
  templateKey: string;
  /** Human-ready fallback title/detail derived strictly from facts */
  title: string;
  detail: string;
  actionLabel: string;
  facts: Record<string, string | number | boolean | null>;
  evidenceCount: number;
  methodKey: string;
  support: 'OBSERVED' | 'ESTIMATED';
  action: StoryAction;
  evidenceRef: string;
}

export interface ForecastView {
  estimateMinor: Minor;
  lowMinor: Minor | null;
  highMinor: Minor | null;
  /** True only when >= 20 matched residual errors support an empirical interval */
  hasInterval: boolean;
  methodKey: string;
  baselineMinor: Minor;
  modelMaeMinor: Minor;
  baselineMaeMinor: Minor;
  validationPeriods: number;
  residualSampleCount: number;
  remainingRecurringMinor: Minor;
  remainingVariableMinor: Minor;
  assumptions: string[];
  evidenceRef: string;
}

export interface TrendPoint {
  /** YYYY-MM-DD (DAY bucket) or YYYY-MM-01 (MONTH bucket for YEAR period) */
  date: string;
  label: string;
  state: BucketState;
  totals: Totals | null;
  /** Aligned prior-period bucket totals (when comparison is available) for cumulative overlay */
  priorTotals?: Totals | null;
  evidenceRef: string | null;
}

export interface InsightsComparison {
  currentRange: RangeView;
  priorRange: RangeView;
  current: Totals;
  prior: Totals;
  /** current.netSpend - prior.netSpend */
  deltaMinor: Minor;
  /** Basis points (10000 = 100%) only when prior.netSpend > 0 and current.netSpend >= 0 */
  deltaBps: number | null;
  purchasesDeltaMinor: Minor;
  purchasesDeltaBps: number | null;
  refundsDeltaMinor: Minor;
  refundsDeltaBps: number | null;
  /** True when prior had fewer days due to calendar clamping (e.g. Mar 31 vs Feb 28) */
  alignedToLastCommonDay: boolean;
  evidenceRef: string;
}

export interface InsightsSummary extends Totals {
  incomeMinor: Minor | null;
  recordedSurplusMinor: Minor | null;
  /** Only populated when income > 0, netSpend >= 0, and coverage !== 'UNKNOWN' */
  savingsRateBps: number | null;
  /** netSpend divided by elapsed covered calendar days */
  dailyAverageMinor: Minor | null;
  /** gross purchases divided by purchase days */
  averagePurchaseDayMinor: Minor | null;
  /** gross purchases divided by purchase count */
  typicalPurchaseMinor: Minor | null;
  transferVolumeMinor: Minor;
  transferCount: number;
  spendGoalMinor: Minor | null;
  spendGoalRemainingMinor: Minor | null;
  evidenceRef: string;
  purchasesEvidenceRef?: string;
  refundsEvidenceRef?: string;
}

export interface InsightsMeta {
  period: InsightsPeriod;
  anchor: string;
  zone: string;
  zoneFallback: boolean;
  currency: string;
  asOf: string;
  revision: string;
  calcVersion: string;
  isOpen: boolean;
  selected: RangeView;
  observed: RangeView;
  daysInPeriod: number;
  elapsedDays: number;
  completedDays: number;
  spendDays: number;
  coveredDays: number | null;
  coverageStart: string | null;
  coverage: CoverageState;
  weekStartsOn: 'MONDAY';
}

export interface CategoryComparisonRow {
  categoryKey: string;
  label: string;
  currentPurchasesMinor: Minor;
  priorPurchasesMinor: Minor;
  currentCount: number;
  priorCount: number;
  priorAverageMinor: Minor;
  currentRefundsMinor: Minor;
  priorRefundsMinor: Minor;
  frequencyEffectMinor: Minor;
  basketEffectMinor: Minor;
  refundChangeMinor: Minor;
  netChangeMinor: Minor;
}

export interface InsightsResponse {
  meta: InsightsMeta;
  summary: InsightsSummary;
  comparison: InsightsComparison | null;
  stories: Story[];
  moreStories: Story[];
  forecast: ForecastView | null;
  accounts: Breakdown[];
  categories: Breakdown[];
  categoryComparison: CategoryComparisonRow[];
  trend: TrendPoint[];
  canShowNetDonut: boolean;
  reasons: Partial<Record<string, ReasonCode>>;
  sectionStatus: {
    summary: SectionStatus;
    comparison: SectionStatus;
    stories: SectionStatus;
    forecast: SectionStatus;
    accounts: SectionStatus;
    categories: SectionStatus;
    trend: SectionStatus;
  };
}

export interface EvidenceRefPayload {
  v: 1;
  userId: string;
  revision: string;
  currency: string;
  fromInclusive: string;
  toExclusive: string;
  scope:
    | 'ALL'
    | 'PURCHASES'
    | 'REFUNDS'
    | 'INCOME'
    | 'TRANSFERS'
    | 'ACCOUNT'
    | 'CATEGORY'
    | 'DAY'
    | 'REPEAT'
    | 'COMPARISON';
  metric: 'ALL' | 'PURCHASES' | 'REFUNDS' | 'NET' | 'INCOME' | 'TRANSFERS';
  filterKey?: string;
  /** Optional second window for comparison evidence */
  priorFromInclusive?: string;
  priorToExclusive?: string;
}

export interface EvidenceEntry {
  id: string;
  sourceKind: 'PERSONAL' | 'SHARED_EXPENSE';
  sharedExpenseId: string | null;
  type: string;
  /** The day it counts on: for money back, the day of the expense it undoes. */
  localDate: string;
  /** Money back counted on its expense's day: the day it actually arrived. */
  receivedLocalDate: string | null;
  occurredAt: string;
  payee: string;
  note: string | null;
  categoryKey: string;
  categoryLabel: string;
  accountKey: string;
  accountLabel: string;
  paymentMethod: string | null;
  /** Exact signed contribution to net spending (positive purchase, negative refund, 0 income/transfer) */
  contributionMinor: Minor;
  purchaseMinor: Minor;
  refundMinor: Minor;
  incomeMinor: Minor;
  /** If shared expense, user's share vs original total paid */
  originalTotalMinor: Minor | null;
  /** Linked original purchase or refund references */
  refundOf: {
    id: string;
    payee: string;
    localDate: string;
    amountMinor: Minor;
    isDeleted: boolean;
  } | null;
  linkedRefunds: Array<{
    id: string;
    localDate: string;
    amountMinor: Minor;
  }>;
  resultingCostMinor: Minor | null;
}

export interface EvidenceResponse {
  revision: string;
  stale: boolean;
  currency: string;
  scope: EvidenceRefPayload['scope'];
  metric: EvidenceRefPayload['metric'];
  filterLabel: string;
  range: RangeView;
  totals: Totals & { incomeMinor: Minor };
  items: EvidenceEntry[];
  nextCursor: string | null;
  hasMore: boolean;
}
