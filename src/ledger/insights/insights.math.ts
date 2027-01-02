import { createHmac, timingSafeEqual } from 'crypto';
import {
  divideRounded,
  minorToString,
} from '../../common/money/money';
import {
  addDays,
  addMonths,
  compareLocalDates,
  daysBetween,
  endOfMonth,
  formatLocalDate,
  isoWeekday,
  LocalDate,
  localDateOf,
  parseLocalDate,
  startOfIsoWeek,
  startOfMonth,
} from '../../common/time/local-calendar';
import {
  AccountBreakdownKind,
  Breakdown,
  BucketState,
  CategoryComparisonRow,
  CoverageState,
  EvidenceRefPayload,
  ForecastView,
  InsightsComparison,
  InsightsMeta,
  InsightsPeriod,
  InsightsResponse,
  Minor,
  RangeView,
  ReasonCode,
  Story,
  Totals,
  TrendPoint,
} from './insights.types';

export const INSIGHTS_CALC_VERSION = 'artha-insights-v2';
const MIN_INR_MATERIALITY_MINOR = 5000n; // ₹50
const MATERIALITY_BPS = 300n; // 3%
const MIN_REPEAT_OCCURRENCES = 3;
const MIN_UNUSUAL_WEEKDAY_SAMPLES = 8;
const MIN_FREQ_BASKET_COUNT = 3;
const MIN_FORECAST_COMPLETED_DAYS = 7;
const MIN_FORECAST_HISTORY_WEEKS = 8;
const MIN_FORECAST_HOLDOUTS = 3;
const MIN_FORECAST_INTERVAL_SAMPLES = 20;
const MAD_SCALE = 0.67449;
const UNUSUAL_SCORE_THRESHOLD = 3.5;

const DEFAULT_EVIDENCE_SECRET =
  process.env.INSIGHTS_EVIDENCE_SECRET ||
  process.env.JWT_ACCESS_SECRET ||
  'artha-local-insights-evidence-dev-secret';

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface RawInsightsTx {
  id: string;
  userId: string;
  type:
    | 'INCOME'
    | 'EXPENSE'
    | 'TRANSFER'
    | 'REFUND'
    | 'ADJUSTMENT'
    | 'REIMBURSEMENT'
    | 'CASHBACK';
  amountMinor: bigint;
  currency: string;
  occurredAt: Date;
  deletedAt: Date | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryIcon: string | null;
  categoryArchived?: boolean;
  sourceAccountId: string | null;
  sourceAccountName: string | null;
  sourceAccountType: 'BANK' | 'CASH' | 'WALLET' | 'CREDIT_CARD' | 'OTHER' | null;
  sourceAccountArchived?: boolean;
  destinationAccountId: string | null;
  destinationAccountName: string | null;
  destinationAccountType: 'BANK' | 'CASH' | 'WALLET' | 'CREDIT_CARD' | 'OTHER' | null;
  destinationAccountArchived?: boolean;
  paymentMethod: string | null;
  payee: string | null;
  note: string | null;
  relatedTransactionId: string | null;
  /** Category resolved from relatedTransaction when REFUND has no direct categoryId */
  relatedCategoryId?: string | null;
  relatedCategoryName?: string | null;
  relatedCategoryColor?: string | null;
  relatedCategoryIcon?: string | null;
  /**
   * REFUND / REIMBURSEMENT linked to a live expense: the part that undoes it
   * (counted on the expense's date; see shared/money-back.ts). Absent = the
   * whole amount counts on the date received.
   */
  appliedMinor?: bigint | null;
  relatedOccurredAt?: Date | null;
  /** PersonalExpenseLink metadata when mirrored from Groups/Direct */
  linkRole?: 'OUTFLOW_PAID' | 'PERSONAL_SHARE' | 'SETTLEMENT_PAID' | 'SETTLEMENT_RECEIVED' | 'MONEY_RECEIVED' | null;
  sharedExpenseId?: string | null;
  /** User's exact own allocated share in paise when linked to a SharedExpense */
  sharedOwnShareMinor?: bigint | null;
  sharedOriginalTotalMinor?: bigint | null;
  sharedTitle?: string | null;
  sharedDeleted?: boolean;
  sharedCurrency?: string | null;
}

export interface ProjectedEvent {
  id: string;
  sourceKind: 'PERSONAL' | 'SHARED_EXPENSE';
  sharedExpenseId: string | null;
  type: RawInsightsTx['type'];
  /** The day it counts on: for money back, the day of the expense it undoes. */
  localDate: string;
  /** Money back counted on its expense's day: the day it actually arrived. */
  receivedLocalDate: string | null;
  dateObj: LocalDate;
  occurredAt: Date;
  weekday: number; // 1 = Mon .. 7 = Sun
  payee: string;
  note: string | null;
  paymentMethod: string | null;
  categoryKey: string;
  categoryLabel: string;
  categoryColor: string | null;
  categoryIcon: string | null;
  categoryKind: 'CATEGORY' | 'UNCATEGORIZED' | 'UNCATEGORIZED_REFUND';
  accountKey: string;
  accountLabel: string;
  accountKind: AccountBreakdownKind;
  accountArchived: boolean;
  purchaseMinor: bigint;
  refundMinor: bigint;
  incomeMinor: bigint;
  transferMinor: bigint;
  originalTotalMinor: bigint | null;
  relatedTransactionId: string | null;
  purchaseCount: number;
  refundCount: number;
  transferCount: number;
}

export interface RawAccountMeta {
  id: string;
  name: string;
  type: 'BANK' | 'CASH' | 'WALLET' | 'CREDIT_CARD' | 'OTHER';
  currency: string;
  isArchived: boolean;
}

export interface ResolvedInsightsWindow {
  period: InsightsPeriod;
  anchor: string;
  today: LocalDate;
  selectedFrom: LocalDate;
  selectedToExclusive: LocalDate;
  observedToExclusive: LocalDate;
  isOpen: boolean;
  daysInPeriod: number;
  elapsedDays: number;
  completedDays: number;
  priorFrom: LocalDate;
  priorToExclusive: LocalDate;
  comparableCurrentFrom: LocalDate;
  comparableCurrentToExclusive: LocalDate;
  alignedToLastCommonDay: boolean;
  selectedRange: RangeView;
  observedRange: RangeView;
  priorRange: RangeView;
  comparableCurrentRange: RangeView;
}

export function formatMinorPlain(minor: bigint, currency = 'INR'): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const wholeStr = formatGroupedWhole(whole, currency);
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency === 'EUR' ? '€' : `${currency} `;
  const fracStr = frac === 0n ? '' : `.${frac.toString().padStart(2, '0')}`;
  return `${neg ? '−' : ''}${symbol}${wholeStr}${fracStr}`;
}

function formatGroupedWhole(whole: bigint, currency: string): string {
  const s = whole.toString();
  if (currency !== 'INR' || s.length <= 3) {
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const lastThree = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

export function formatShortDate(d: LocalDate): string {
  return `${d.day} ${MONTH_SHORT[d.month - 1]}`;
}

export function formatRangeLabel(from: LocalDate, toExclusive: LocalDate): string {
  const toInclusive = addDays(toExclusive, -1);
  if (compareLocalDates(from, toInclusive) === 0) {
    return `${from.day} ${MONTH_SHORT[from.month - 1]} ${from.year}`;
  }
  if (from.year === toInclusive.year && from.month === toInclusive.month) {
    return `${from.day}–${toInclusive.day} ${MONTH_SHORT[from.month - 1]} ${from.year}`;
  }
  if (from.year === toInclusive.year) {
    return `${from.day} ${MONTH_SHORT[from.month - 1]} – ${toInclusive.day} ${MONTH_SHORT[toInclusive.month - 1]} ${from.year}`;
  }
  return `${from.day} ${MONTH_SHORT[from.month - 1]} ${from.year} – ${toInclusive.day} ${MONTH_SHORT[toInclusive.month - 1]} ${toInclusive.year}`;
}

export function formatShortRangeLabel(from: LocalDate, toExclusive: LocalDate): string {
  const toInclusive = addDays(toExclusive, -1);
  if (from.year === toInclusive.year && from.month === toInclusive.month) {
    if (from.day === toInclusive.day) return `${from.day} ${MONTH_SHORT[from.month - 1]}`;
    return `${from.day}–${toInclusive.day} ${MONTH_SHORT[from.month - 1]}`;
  }
  return `${from.day} ${MONTH_SHORT[from.month - 1]}–${toInclusive.day} ${MONTH_SHORT[toInclusive.month - 1]}`;
}

export function encodeEvidenceRef(
  payload: EvidenceRefPayload,
  secret: string = DEFAULT_EVIDENCE_SECRET,
): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function decodeEvidenceRef(
  token: string,
  expectedUserId: string,
  secret: string = DEFAULT_EVIDENCE_SECRET,
): EvidenceRefPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expectedSig = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as EvidenceRefPayload;
    if (parsed?.v !== 1 || parsed.userId !== expectedUserId) return null;
    if (!parseLocalDate(parsed.fromInclusive) || !parseLocalDate(parsed.toExclusive)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function resolveInsightsWindow(params: {
  period: InsightsPeriod;
  anchorDate?: string;
  timezone: string;
  asOf: Date;
}): ResolvedInsightsWindow {
  const { period, timezone, asOf } = params;
  const today = localDateOf(asOf, timezone);
  const parsedAnchor = params.anchorDate ? parseLocalDate(params.anchorDate) : undefined;
  let anchor = parsedAnchor ?? today;
  if (compareLocalDates(anchor, today) > 0) anchor = today;

  let selectedFrom: LocalDate;
  let selectedToExclusive: LocalDate;
  let priorFrom: LocalDate;
  let priorFullEndExclusive: LocalDate;

  if (period === 'WEEK') {
    selectedFrom = startOfIsoWeek(anchor);
    selectedToExclusive = addDays(selectedFrom, 7);
    priorFrom = addDays(selectedFrom, -7);
    priorFullEndExclusive = selectedFrom;
  } else if (period === 'MONTH') {
    selectedFrom = startOfMonth(anchor);
    selectedToExclusive = addMonths(selectedFrom, 1);
    priorFrom = addMonths(selectedFrom, -1);
    priorFullEndExclusive = selectedFrom;
  } else {
    selectedFrom = { year: anchor.year, month: 1, day: 1 };
    selectedToExclusive = { year: anchor.year + 1, month: 1, day: 1 };
    priorFrom = { year: anchor.year - 1, month: 1, day: 1 };
    priorFullEndExclusive = selectedFrom;
  }

  const todayExclusive = addDays(today, 1);
  const isOpen =
    compareLocalDates(selectedFrom, today) <= 0 &&
    compareLocalDates(today, selectedToExclusive) < 0;

  const observedToExclusive = isOpen ? todayExclusive : selectedToExclusive;
  const daysInPeriod = Math.max(1, daysBetween(selectedFrom, selectedToExclusive));
  const elapsedDays = Math.max(0, Math.min(daysInPeriod, daysBetween(selectedFrom, observedToExclusive)));
  const completedDays = isOpen ? Math.max(0, elapsedDays - 1) : elapsedDays;

  // Comparison window alignment
  let priorToExclusive = priorFullEndExclusive;
  let comparableCurrentToExclusive = observedToExclusive;
  let alignedToLastCommonDay = false;

  if (isOpen) {
    const priorSpan = daysBetween(priorFrom, priorFullEndExclusive);
    const targetSpan = elapsedDays;
    if (targetSpan <= priorSpan) {
      priorToExclusive = addDays(priorFrom, targetSpan);
    } else {
      // e.g. Mar 31 vs Feb 28 -> align both to last common day
      priorToExclusive = priorFullEndExclusive;
      comparableCurrentToExclusive = addDays(selectedFrom, priorSpan);
      alignedToLastCommonDay = true;
    }
  } else {
    const priorSpan = daysBetween(priorFrom, priorFullEndExclusive);
    if (priorSpan !== daysInPeriod) {
      alignedToLastCommonDay = false; // full completed period stays intact; disclose days
    }
  }

  return {
    period,
    anchor: formatLocalDate(anchor),
    today,
    selectedFrom,
    selectedToExclusive,
    observedToExclusive,
    isOpen,
    daysInPeriod,
    elapsedDays,
    completedDays,
    priorFrom,
    priorToExclusive,
    comparableCurrentFrom: selectedFrom,
    comparableCurrentToExclusive,
    alignedToLastCommonDay,
    selectedRange: {
      fromInclusive: formatLocalDate(selectedFrom),
      toExclusive: formatLocalDate(selectedToExclusive),
      label:
        period === 'MONTH'
          ? `${MONTH_LONG[selectedFrom.month - 1]} ${selectedFrom.year}`
          : period === 'YEAR'
            ? String(selectedFrom.year)
            : formatRangeLabel(selectedFrom, selectedToExclusive),
    },
    observedRange: {
      fromInclusive: formatLocalDate(selectedFrom),
      toExclusive: formatLocalDate(observedToExclusive),
      label: formatShortRangeLabel(selectedFrom, observedToExclusive),
    },
    priorRange: {
      fromInclusive: formatLocalDate(priorFrom),
      toExclusive: formatLocalDate(priorToExclusive),
      label: isOpen
        ? formatShortRangeLabel(priorFrom, priorToExclusive)
        : period === 'MONTH'
          ? `${MONTH_LONG[priorFrom.month - 1]} ${priorFrom.year}`
          : period === 'YEAR'
            ? String(priorFrom.year)
            : formatRangeLabel(priorFrom, priorToExclusive),
    },
    comparableCurrentRange: {
      fromInclusive: formatLocalDate(selectedFrom),
      toExclusive: formatLocalDate(comparableCurrentToExclusive),
      label: formatShortRangeLabel(selectedFrom, comparableCurrentToExclusive),
    },
  };
}

/**
 * Shared canonical event projection for Personal Expense Tracker + Groups.
 * Enforces every A1 rule: single ownership, exact own share for shared expenses,
 * exclusion of settlements/transfers/adjustments/deleted/future entries, and
 * explicit Shared/Unassigned/Uncategorized buckets.
 */
export function projectEvents(
  rawRows: RawInsightsTx[],
  params: {
    userId: string;
    currency: string;
    timezone: string;
    asOf: Date;
  },
): ProjectedEvent[] {
  const { userId, currency, timezone, asOf } = params;
  const asOfMs = asOf.getTime();
  const seenSharedExpenseIds = new Set<string>();
  const seenTxIds = new Set<string>();
  const projected: ProjectedEvent[] = [];

  // Hand-linked group expenses count only your own share, so money back first
  // covers the part that was never counted as your spending.
  const notCounted = new Map<string, bigint>();
  for (const row of rawRows) {
    if (row.type !== 'EXPENSE' || !row.sharedExpenseId) continue;
    const counted = row.sharedDeleted
      ? 0n
      : (row.sharedOwnShareMinor ?? row.amountMinor);
    if (counted < row.amountMinor) {
      notCounted.set(row.id, row.amountMinor - counted);
    }
  }

  // Deterministic order so randomized input order produces identical output
  const sorted = [...rawRows].sort((a, b) => {
    const tDiff = a.occurredAt.getTime() - b.occurredAt.getTime();
    if (tDiff !== 0) return tDiff;
    return a.id.localeCompare(b.id);
  });

  for (const row of sorted) {
    if (row.userId !== userId) continue;
    if (row.deletedAt !== null) continue;
    if (row.currency !== currency) continue;
    if (row.occurredAt.getTime() > asOfMs) continue;
    if (seenTxIds.has(row.id)) continue;
    seenTxIds.add(row.id);

    // Exclude settlement mirrors from personal purchases, refunds and income
    if (
      row.linkRole === 'SETTLEMENT_PAID' ||
      row.linkRole === 'SETTLEMENT_RECEIVED'
    ) {
      continue;
    }

    // If linked to a shared expense that was soft-deleted, exclude it
    if (row.sharedExpenseId && row.sharedDeleted) {
      continue;
    }

    const isSharedExpense =
      Boolean(row.sharedExpenseId) &&
      (row.linkRole === 'PERSONAL_SHARE' || row.linkRole === 'OUTFLOW_PAID');

    if (isSharedExpense && row.sharedExpenseId) {
      if (seenSharedExpenseIds.has(row.sharedExpenseId)) {
        // Deduplicate mirror + source if both ever exist
        continue;
      }
      seenSharedExpenseIds.add(row.sharedExpenseId);
    }

    const dateObj = localDateOf(row.occurredAt, timezone);
    const localDate = formatLocalDate(dateObj);
    const weekday = isoWeekday(dateObj);
    const payee = (row.payee ?? row.sharedTitle ?? '').trim() || 'Entry';

    // Category attribution (linked refunds inherit original purchase category)
    let categoryKey = 'uncategorized';
    let categoryLabel = 'Uncategorized';
    let categoryColor: string | null = '#64748B';
    let categoryIcon: string | null = 'Tag';
    let categoryKind: ProjectedEvent['categoryKind'] = 'UNCATEGORIZED';

    if (row.categoryId && row.categoryName) {
      categoryKey = row.categoryId;
      categoryLabel = row.categoryName;
      categoryColor = row.categoryColor;
      categoryIcon = row.categoryIcon;
      categoryKind = 'CATEGORY';
    } else if (
      (row.type === 'REFUND' || row.type === 'REIMBURSEMENT') &&
      row.relatedCategoryId &&
      row.relatedCategoryName
    ) {
      categoryKey = row.relatedCategoryId;
      categoryLabel = row.relatedCategoryName;
      categoryColor = row.relatedCategoryColor ?? null;
      categoryIcon = row.relatedCategoryIcon ?? null;
      categoryKind = 'CATEGORY';
    } else if (row.type === 'REFUND' || row.type === 'REIMBURSEMENT') {
      categoryKey = 'uncategorized:refund';
      categoryLabel = 'Unlinked Refunds';
      categoryColor = '#10B981';
      categoryIcon = 'RotateCcw';
      categoryKind = 'UNCATEGORIZED_REFUND';
    }

    // Account attribution (never invent a bank debit for a shared share paid by others)
    let accountKey = 'unassigned';
    let accountLabel = 'Unassigned';
    let accountKind: AccountBreakdownKind = 'UNASSIGNED';
    let accountArchived = false;

    const useDest =
      row.type === 'INCOME' ||
      row.type === 'REFUND' ||
      row.type === 'REIMBURSEMENT' ||
      row.type === 'CASHBACK';
    const accId = useDest ? row.destinationAccountId : row.sourceAccountId;
    const accName = useDest ? row.destinationAccountName : row.sourceAccountName;
    const accType = useDest ? row.destinationAccountType : row.sourceAccountType;
    const accArch = Boolean(
      useDest ? row.destinationAccountArchived : row.sourceAccountArchived,
    );

    if (accId && accName && accType) {
      accountKey = accId;
      accountLabel = accName;
      accountKind = accType;
      accountArchived = accArch;
    } else if (isSharedExpense) {
      accountKey = 'shared:unattributed';
      accountLabel = 'Shared · no account';
      accountKind = 'SHARED_NO_ACCOUNT';
    }

    let purchaseMinor = 0n;
    let refundMinor = 0n;
    let incomeMinor = 0n;
    let transferMinor = 0n;
    let purchaseCount = 0;
    let refundCount = 0;
    let transferCount = 0;
    let originalTotalMinor: bigint | null = null;

    if (row.type === 'EXPENSE') {
      // Use exact own share for shared expenses when available (never friends' shares)
      const effectiveAmount =
        isSharedExpense && row.sharedOwnShareMinor !== undefined && row.sharedOwnShareMinor !== null
          ? row.sharedOwnShareMinor
          : row.amountMinor;
      if (effectiveAmount <= 0n) continue;
      purchaseMinor = effectiveAmount;
      purchaseCount = 1;
      if (isSharedExpense) {
        originalTotalMinor = row.sharedOriginalTotalMinor ?? row.amountMinor;
      }
    } else if (row.type === 'REFUND' || row.type === 'REIMBURSEMENT') {
      const mag = row.amountMinor < 0n ? -row.amountMinor : row.amountMinor;
      if (mag <= 0n) continue;
      refundMinor = mag;
      refundCount = 1;
    } else if (row.type === 'INCOME' || row.type === 'CASHBACK') {
      // Cashback and rewards are money earned, never spending.
      if (row.amountMinor <= 0n) continue;
      incomeMinor = row.amountMinor;
    } else if (row.type === 'TRANSFER') {
      transferMinor = row.amountMinor < 0n ? -row.amountMinor : row.amountMinor;
      transferCount = 1;
    } else {
      // ADJUSTMENT / opening balance corrections excluded from spending & income insights
      continue;
    }

    const event: ProjectedEvent = {
      id: row.id,
      sourceKind: isSharedExpense ? 'SHARED_EXPENSE' : 'PERSONAL',
      sharedExpenseId: row.sharedExpenseId ?? null,
      type: row.type,
      localDate,
      receivedLocalDate: null,
      dateObj,
      occurredAt: row.occurredAt,
      weekday,
      payee,
      note: row.note,
      paymentMethod: row.paymentMethod,
      categoryKey,
      categoryLabel,
      categoryColor,
      categoryIcon,
      categoryKind,
      accountKey,
      accountLabel,
      accountKind,
      accountArchived,
      purchaseMinor,
      refundMinor,
      incomeMinor,
      transferMinor,
      originalTotalMinor,
      relatedTransactionId: row.relatedTransactionId,
      purchaseCount,
      refundCount,
      transferCount,
    };

    const applied = refundMinor > 0n ? (row.appliedMinor ?? 0n) : 0n;
    if (applied <= 0n || !row.relatedOccurredAt) {
      projected.push(event);
      continue;
    }

    // Undo the expense on its own day, in its own category...
    const uncounted = notCounted.get(row.relatedTransactionId ?? '') ?? 0n;
    const covers = uncounted < applied ? uncounted : applied;
    if (covers > 0n) {
      notCounted.set(row.relatedTransactionId as string, uncounted - covers);
    }
    if (applied > covers) {
      const expenseDay = localDateOf(row.relatedOccurredAt, timezone);
      const expenseDate = formatLocalDate(expenseDay);
      projected.push({
        ...event,
        ...(row.relatedCategoryId && row.relatedCategoryName
          ? {
              categoryKey: row.relatedCategoryId,
              categoryLabel: row.relatedCategoryName,
              categoryColor: row.relatedCategoryColor ?? null,
              categoryIcon: row.relatedCategoryIcon ?? null,
              categoryKind: 'CATEGORY' as const,
            }
          : {}),
        occurredAt: row.relatedOccurredAt,
        dateObj: expenseDay,
        localDate: expenseDate,
        weekday: isoWeekday(expenseDay),
        receivedLocalDate: expenseDate === localDate ? null : localDate,
        refundMinor: applied - covers,
      });
    }
    // ...and leave anything beyond its cost on the day it arrived.
    if (refundMinor > applied) {
      projected.push({ ...event, refundMinor: refundMinor - applied });
    }
  }

  return projected;
}

export function sumTotals(events: ProjectedEvent[]): Totals & {
  purchases: bigint;
  refunds: bigint;
  net: bigint;
  income: bigint;
  transfers: bigint;
  transferCount: number;
} {
  let purchases = 0n;
  let refunds = 0n;
  let income = 0n;
  let transfers = 0n;
  let purchaseCount = 0;
  // One refund can appear as two parts; count it once.
  const refundIds = new Set<string>();
  let transferCount = 0;
  for (const e of events) {
    purchases += e.purchaseMinor;
    refunds += e.refundMinor;
    income += e.incomeMinor;
    transfers += e.transferMinor;
    purchaseCount += e.purchaseCount;
    if (e.refundCount > 0) refundIds.add(e.id);
    transferCount += e.transferCount;
  }
  const refundCount = refundIds.size;
  const net = purchases - refunds;
  return {
    purchases,
    refunds,
    net,
    income,
    transfers,
    transferCount,
    purchasesMinor: minorToString(purchases),
    refundsMinor: minorToString(refunds),
    netSpendMinor: minorToString(net),
    purchaseCount,
    refundCount,
  };
}

export function computeBps(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= 0n) return null;
  return Number(divideRounded(numerator * 10_000n, denominator));
}

export function computeChangeBps(current: bigint, prior: bigint): number | null {
  if (prior <= 0n || current < 0n) return null;
  return Number(divideRounded((current - prior) * 10_000n, prior));
}

/**
 * Deterministic largest-remainder basis-point allocation so nonnegative shares
 * displayed together sum to exactly 10000 bps (100%).
 */
export function allocateLargestRemainderBps(amounts: bigint[]): Array<number | null> {
  const total = amounts.reduce((s, v) => (v > 0n ? s + v : s), 0n);
  if (total <= 0n) return amounts.map(() => null);

  const items = amounts.map((v, idx) => {
    if (v <= 0n) return { idx, floor: 0, rem: -1n };
    const scaled = v * 10_000n;
    const floor = Number(scaled / total);
    const rem = scaled % total;
    return { idx, floor, rem };
  });

  const sumFloor = items.reduce((s, it) => s + it.floor, 0);
  let leftover = 10_000 - sumFloor;
  const order = [...items]
    .filter((it) => it.rem >= 0n)
    .sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.idx - b.idx));

  for (let i = 0; i < order.length && leftover > 0; i++) {
    order[i].floor += 1;
    leftover -= 1;
  }

  return items.map((it) => it.floor);
}

export function inLocalRange(
  date: LocalDate,
  fromInclusive: LocalDate,
  toExclusive: LocalDate,
): boolean {
  return (
    compareLocalDates(date, fromInclusive) >= 0 &&
    compareLocalDates(date, toExclusive) < 0
  );
}

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianBigInt(values: bigint[]): bigint {
  if (values.length === 0) return 0n;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return divideRounded(sorted[mid - 1] + sorted[mid], 2n);
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function normalizeMerchantKey(payee: string): string {
  return payee.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export interface DetectedRepeat {
  key: string;
  payee: string;
  categoryKey: string;
  categoryLabel: string;
  cadence: 'WEEKLY' | 'MONTHLY' | 'MONTH_END';
  medianMinor: bigint;
  occurrences: ProjectedEvent[];
  nextExpectedDate: string;
}

export function detectRepeatPayments(
  events: ProjectedEvent[],
  today: LocalDate,
): DetectedRepeat[] {
  const purchases = events.filter((e) => e.purchaseMinor > 0n && e.payee !== 'Entry');
  const groups = new Map<string, ProjectedEvent[]>();

  for (const e of purchases) {
    const mKey = normalizeMerchantKey(e.payee);
    if (!mKey) continue;
    const key = `${mKey}::${e.categoryKey}`;
    const list = groups.get(key) ?? [];
    list.push(e);
    groups.set(key, list);
  }

  const results: DetectedRepeat[] = [];
  for (const [key, list] of groups.entries()) {
    // Distinct local dates only
    const byDate = new Map<string, ProjectedEvent>();
    for (const e of list) {
      if (!byDate.has(e.localDate)) byDate.set(e.localDate, e);
    }
    const distinct = [...byDate.values()].sort((a, b) =>
      compareLocalDates(a.dateObj, b.dateObj),
    );
    if (distinct.length < MIN_REPEAT_OCCURRENCES) continue;

    const amounts = distinct.map((d) => d.purchaseMinor);
    const med = medianBigInt(amounts);
    if (med <= 0n) continue;

    // Amounts must stay within 15% of median for a stable repeat series
    const stable = amounts.every((amt) => {
      const diff = amt > med ? amt - med : med - amt;
      return diff * 100n <= med * 15n;
    });
    if (!stable) continue;

    const gaps: number[] = [];
    for (let i = 1; i < distinct.length; i++) {
      gaps.push(daysBetween(distinct[i - 1].dateObj, distinct[i].dateObj));
    }
    const isMonthEnd = distinct.every((d) => {
      const eom = endOfMonth(d.dateObj);
      return daysBetween(d.dateObj, eom) <= 1;
    });

    let cadence: DetectedRepeat['cadence'] | null = null;
    if (isMonthEnd && gaps.every((g) => g >= 26 && g <= 35)) {
      cadence = 'MONTH_END';
    } else if (gaps.every((g) => g >= 5 && g <= 9)) {
      cadence = 'WEEKLY';
    } else if (gaps.every((g) => g >= 26 && g <= 35)) {
      cadence = 'MONTHLY';
    }
    if (!cadence) continue;

    const last = distinct[distinct.length - 1];
    let nextDate =
      cadence === 'WEEKLY'
        ? addDays(last.dateObj, 7)
        : cadence === 'MONTH_END'
          ? endOfMonth(addMonths(last.dateObj, 1))
          : {
              ...addMonths(last.dateObj, 1),
              day: Math.min(last.dateObj.day, endOfMonth(addMonths(last.dateObj, 1)).day),
            };
    while (compareLocalDates(nextDate, today) < 0) {
      nextDate =
        cadence === 'WEEKLY'
          ? addDays(nextDate, 7)
          : cadence === 'MONTH_END'
            ? endOfMonth(addMonths(nextDate, 1))
            : {
                ...addMonths(nextDate, 1),
                day: Math.min(nextDate.day, endOfMonth(addMonths(nextDate, 1)).day),
              };
    }

    results.push({
      key,
      payee: last.payee,
      categoryKey: last.categoryKey,
      categoryLabel: last.categoryLabel,
      cadence,
      medianMinor: med,
      occurrences: distinct,
      nextExpectedDate: formatLocalDate(nextDate),
    });
  }

  return results.sort((a, b) =>
    b.medianMinor > a.medianMinor ? 1 : b.medianMinor < a.medianMinor ? -1 : a.key.localeCompare(b.key),
  );
}

/**
 * Validated rolling-origin monthly forecast.
 * Requires: open MONTH, >= 7 completed days, >= 8 covered weeks of past daily data,
 * >= 3 completed comparable holdouts, and strictly lower MAE than the same-cutoff pace baseline.
 */
export function computeValidatedForecast(params: {
  allEvents: ProjectedEvent[];
  window: ResolvedInsightsWindow;
  coverageStart: LocalDate | null;
  repeats: DetectedRepeat[];
  makeRef: () => string;
}): { forecast: ForecastView | null; reason?: ReasonCode } {
  const { allEvents, window, coverageStart, repeats, makeRef } = params;

  if (window.period !== 'MONTH') return { forecast: null, reason: 'FORECAST_UNSUPPORTED_PERIOD' };
  if (!window.isOpen) return { forecast: null, reason: 'FORECAST_CLOSED_PERIOD' };
  if (window.completedDays < MIN_FORECAST_COMPLETED_DAYS) {
    return { forecast: null, reason: 'INSUFFICIENT_HISTORY' };
  }
  if (!coverageStart) return { forecast: null, reason: 'UNKNOWN_COVERAGE' };

  const historyDays = daysBetween(coverageStart, window.selectedFrom);
  if (historyDays < MIN_FORECAST_HISTORY_WEEKS * 7) {
    return { forecast: null, reason: 'FORECAST_LOW_HISTORY' };
  }

  // Build daily purchase & net maps strictly from eligible events
  const dailyPurchases = new Map<string, bigint>();
  const dailyNet = new Map<string, bigint>();
  for (const e of allEvents) {
    dailyPurchases.set(e.localDate, (dailyPurchases.get(e.localDate) ?? 0n) + e.purchaseMinor);
    dailyNet.set(e.localDate, (dailyNet.get(e.localDate) ?? 0n) + (e.purchaseMinor - e.refundMinor));
  }

  const repeatKeys = new Set(repeats.map((r) => `${normalizeMerchantKey(r.payee)}::${r.categoryKey}`));
  const dailyVariable = new Map<string, bigint>();
  for (const e of allEvents) {
    if (e.purchaseMinor <= 0n) continue;
    const isRep = repeatKeys.has(`${normalizeMerchantKey(e.payee)}::${e.categoryKey}`);
    if (isRep) continue;
    dailyVariable.set(e.localDate, (dailyVariable.get(e.localDate) ?? 0n) + e.purchaseMinor);
  }

  // Predict remaining total from a cutoff date inside a month
  const predictFromCutoff = (
    monthStart: LocalDate,
    monthEndExclusive: LocalDate,
    cutoffExclusive: LocalDate,
  ): { model: bigint; baseline: bigint } => {
    let actualNet = 0n;
    const elapsed = Math.max(1, daysBetween(monthStart, cutoffExclusive));
    let cur = monthStart;
    while (compareLocalDates(cur, cutoffExclusive) < 0) {
      actualNet += dailyNet.get(formatLocalDate(cur)) ?? 0n;
      cur = addDays(cur, 1);
    }

    const totalMonthDays = daysBetween(monthStart, monthEndExclusive);
    const remainingDays = Math.max(0, totalMonthDays - elapsed);
    const avgDailyNet = actualNet > 0n ? divideRounded(actualNet, BigInt(elapsed)) : 0n;
    const baseline = actualNet + avgDailyNet * BigInt(remainingDays);

    // Build weekday median variable spend from the 12 weeks strictly before cutoff
    const lookbackStart = addDays(cutoffExclusive, -84);
    const effectiveStart =
      compareLocalDates(lookbackStart, coverageStart) < 0 ? coverageStart : lookbackStart;

    const byWeekday: Record<number, bigint[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
    let d = effectiveStart;
    while (compareLocalDates(d, cutoffExclusive) < 0) {
      const k = formatLocalDate(d);
      byWeekday[isoWeekday(d)].push(dailyVariable.get(k) ?? 0n);
      d = addDays(d, 1);
    }

    let remainingVar = 0n;
    let fut = cutoffExclusive;
    while (compareLocalDates(fut, monthEndExclusive) < 0) {
      const samples = byWeekday[isoWeekday(fut)];
      remainingVar += samples.length > 0 ? medianBigInt(samples) : 0n;
      fut = addDays(fut, 1);
    }

    // Add unpaid expected monthly/month-end/weekly repeat charges due in [cutoff, monthEnd)
    let remainingRec = 0n;
    for (const r of repeats) {
      const lastKnown = r.occurrences
        .filter((o) => compareLocalDates(o.dateObj, cutoffExclusive) < 0)
        .pop();
      if (!lastKnown) continue;
      const alreadyPaidInMonth = r.occurrences.some(
        (o) =>
          compareLocalDates(o.dateObj, monthStart) >= 0 &&
          compareLocalDates(o.dateObj, cutoffExclusive) < 0,
      );
      if (r.cadence !== 'WEEKLY' && alreadyPaidInMonth) continue;
      const expected =
        r.cadence === 'MONTH_END'
          ? endOfMonth(monthStart)
          : r.cadence === 'MONTHLY'
            ? {
                ...monthStart,
                day: Math.min(lastKnown.dateObj.day, endOfMonth(monthStart).day),
              }
            : addDays(lastKnown.dateObj, 7);
      if (
        compareLocalDates(expected, cutoffExclusive) >= 0 &&
        compareLocalDates(expected, monthEndExclusive) < 0
      ) {
        remainingRec += r.medianMinor;
      }
    }

    return { model: actualNet + remainingVar + remainingRec, baseline };
  };

  // Rolling-origin holdout backtest across completed prior months
  const modelErrors: number[] = [];
  const baselineErrors: number[] = [];
  const signedResiduals: number[] = [];
  const cutoffDay = window.elapsedDays;

  for (let m = 1; m <= 6; m++) {
    const mStart = addMonths(window.selectedFrom, -m);
    if (compareLocalDates(mStart, coverageStart) < 0) continue;
    const mEnd = addMonths(mStart, 1);
    const mLen = daysBetween(mStart, mEnd);
    const cDay = Math.min(cutoffDay, mLen - 1);
    if (cDay < MIN_FORECAST_COMPLETED_DAYS) continue;
    const cutoffExcl = addDays(mStart, cDay);

    let actualFull = 0n;
    let d = mStart;
    while (compareLocalDates(d, mEnd) < 0) {
      actualFull += dailyNet.get(formatLocalDate(d)) ?? 0n;
      d = addDays(d, 1);
    }

    const pred = predictFromCutoff(mStart, mEnd, cutoffExcl);
    const residual = Number(actualFull - pred.model);
    signedResiduals.push(residual);
    modelErrors.push(Math.abs(residual));
    baselineErrors.push(Math.abs(Number(actualFull - pred.baseline)));
  }

  if (modelErrors.length < MIN_FORECAST_HOLDOUTS) {
    return { forecast: null, reason: 'FORECAST_NO_HOLDOUTS' };
  }

  const modelMae = Math.round(modelErrors.reduce((a, b) => a + b, 0) / modelErrors.length);
  const baseMae = Math.round(baselineErrors.reduce((a, b) => a + b, 0) / baselineErrors.length);

  if (modelMae >= baseMae) {
    return { forecast: null, reason: 'FORECAST_BASELINE_WON' };
  }

  // Final open-month forecast
  const finalPred = predictFromCutoff(
    window.selectedFrom,
    window.selectedToExclusive,
    window.observedToExclusive,
  );
  const currentNet = (() => {
    let sum = 0n;
    let d = window.selectedFrom;
    while (compareLocalDates(d, window.observedToExclusive) < 0) {
      sum += dailyNet.get(formatLocalDate(d)) ?? 0n;
      d = addDays(d, 1);
    }
    return sum;
  })();

  let remainingRec = 0n;
  for (const r of repeats) {
    const alreadyPaid = r.occurrences.some(
      (o) =>
        compareLocalDates(o.dateObj, window.selectedFrom) >= 0 &&
        compareLocalDates(o.dateObj, window.observedToExclusive) < 0,
    );
    if (r.cadence !== 'WEEKLY' && alreadyPaid) continue;
    const nextD = parseLocalDate(r.nextExpectedDate);
    if (nextD && inLocalRange(nextD, window.observedToExclusive, window.selectedToExclusive)) {
      remainingRec += r.medianMinor;
    }
  }
  const remainingVar = finalPred.model - currentNet - remainingRec;

  const hasInterval = signedResiduals.length >= MIN_FORECAST_INTERVAL_SAMPLES;
  let lowMinor: Minor | null = null;
  let highMinor: Minor | null = null;
  if (hasInterval) {
    const sortedRes = [...signedResiduals].sort((a, b) => a - b);
    const p10 = Math.round(quantile(sortedRes, 0.1));
    const p90 = Math.round(quantile(sortedRes, 0.9));
    lowMinor = minorToString(finalPred.model + BigInt(p10));
    highMinor = minorToString(finalPred.model + BigInt(p90));
  }

  return {
    forecast: {
      estimateMinor: minorToString(finalPred.model),
      lowMinor,
      highMinor,
      hasInterval,
      methodKey: 'WEEKDAY_MEDIAN_PLUS_REPEAT_V1',
      baselineMinor: minorToString(finalPred.baseline),
      modelMaeMinor: minorToString(BigInt(modelMae)),
      baselineMaeMinor: minorToString(BigInt(baseMae)),
      validationPeriods: modelErrors.length,
      residualSampleCount: signedResiduals.length,
      remainingRecurringMinor: minorToString(remainingRec > 0n ? remainingRec : 0n),
      remainingVariableMinor: minorToString(remainingVar > 0n ? remainingVar : 0n),
      assumptions: [
        'Starts from your recorded net spend to date.',
        'Future variable days use weekday medians from your last 12 covered weeks (including zero days).',
        'Possible repeat payments are added once if not yet paid this month; no speculative refunds are assumed.',
      ],
      evidenceRef: makeRef(),
    },
  };
}

interface RankedCandidate {
  story: Story;
  score: number;
  priorityOverride: boolean;
  driverKey: string;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function rankScore(impact: number, quality: number, actionability: number, novelty = 0.5): number {
  return (
    0.4 * clamp01(impact) +
    0.25 * clamp01(quality) +
    0.2 * clamp01(actionability) +
    0.15 * clamp01(novelty)
  );
}

/**
 * Computes the complete, reconciled InsightsResponse from canonical raw rows.
 * Zero DB calls — safe to run directly in unit/property tests or from InsightsService.
 */
export function buildInsightsResponse(params: {
  userId: string;
  currency: string;
  timezone: string;
  zoneFallback?: boolean;
  period: InsightsPeriod;
  anchorDate?: string;
  asOf: Date;
  revision: string;
  rawTransactions: RawInsightsTx[];
  accountsMeta: RawAccountMeta[];
  coverageStart: LocalDate | null;
  spendGoalMinor?: bigint | null;
  evidenceSecret?: string;
}): InsightsResponse {
  const {
    userId,
    currency,
    timezone,
    zoneFallback = false,
    period,
    anchorDate,
    asOf,
    revision,
    rawTransactions,
    accountsMeta,
    coverageStart,
    spendGoalMinor = null,
    evidenceSecret = DEFAULT_EVIDENCE_SECRET,
  } = params;

  const window = resolveInsightsWindow({ period, anchorDate, timezone, asOf });
  const allEvents = projectEvents(rawTransactions, { userId, currency, timezone, asOf });
  const reasons: Partial<Record<string, ReasonCode>> = {};

  const makeRef = (
    scope: EvidenceRefPayload['scope'],
    metric: EvidenceRefPayload['metric'],
    extra?: {
      fromInclusive?: string;
      toExclusive?: string;
      filterKey?: string;
      priorFromInclusive?: string;
      priorToExclusive?: string;
    },
  ): string =>
    encodeEvidenceRef(
      {
        v: 1,
        userId,
        revision,
        currency,
        fromInclusive: extra?.fromInclusive ?? window.observedRange.fromInclusive,
        toExclusive: extra?.toExclusive ?? window.observedRange.toExclusive,
        scope,
        metric,
        filterKey: extra?.filterKey,
        priorFromInclusive: extra?.priorFromInclusive,
        priorToExclusive: extra?.priorToExclusive,
      },
      evidenceSecret,
    );

  // Events in selected observed window, comparable current window, and prior window
  const observedEvents = allEvents.filter((e) =>
    inLocalRange(e.dateObj, window.selectedFrom, window.observedToExclusive),
  );
  const compCurrentEvents = allEvents.filter((e) =>
    inLocalRange(e.dateObj, window.comparableCurrentFrom, window.comparableCurrentToExclusive),
  );
  const priorEvents = allEvents.filter((e) =>
    inLocalRange(e.dateObj, window.priorFrom, window.priorToExclusive),
  );

  const summaryTotals = sumTotals(observedEvents);
  const spendDaysSet = new Set(
    observedEvents.filter((e) => e.purchaseMinor > 0n).map((e) => e.localDate),
  );
  const spendDays = spendDaysSet.size;

  // Coverage computation
  let coveredDays: number | null = null;
  let coverage: CoverageState = 'UNKNOWN';
  if (coverageStart) {
    if (compareLocalDates(coverageStart, window.selectedFrom) <= 0) {
      coveredDays = window.elapsedDays;
      coverage = 'COVERED';
    } else if (compareLocalDates(coverageStart, window.observedToExclusive) < 0) {
      coveredDays = daysBetween(coverageStart, window.observedToExclusive);
      coverage = 'PARTIAL';
    } else {
      coveredDays = 0;
      coverage = 'UNKNOWN';
    }
  } else if (observedEvents.length > 0) {
    coverage = 'PARTIAL';
    coveredDays = window.elapsedDays;
  }

  const dailyDivisor = coveredDays && coveredDays > 0 ? BigInt(coveredDays) : null;
  const dailyAverageMinor =
    dailyDivisor !== null && (summaryTotals.purchaseCount > 0 || summaryTotals.refundCount > 0)
      ? minorToString(divideRounded(summaryTotals.net, dailyDivisor))
      : null;
  const averagePurchaseDayMinor =
    spendDays > 0 ? minorToString(divideRounded(summaryTotals.purchases, BigInt(spendDays))) : null;
  const typicalPurchaseMinor =
    summaryTotals.purchaseCount > 0
      ? minorToString(divideRounded(summaryTotals.purchases, BigInt(summaryTotals.purchaseCount)))
      : null;

  const recordedSurplus = summaryTotals.income - summaryTotals.net;
  const savingsRateBps =
    summaryTotals.income > 0n && summaryTotals.net >= 0n && coverage !== 'UNKNOWN'
      ? computeBps(recordedSurplus, summaryTotals.income)
      : null;

  if (summaryTotals.income <= 0n) reasons.savingsRate = 'NO_INCOME';
  else if (summaryTotals.net < 0n) reasons.savingsRate = 'NEGATIVE_NET';
  else if (coverage === 'UNKNOWN') reasons.savingsRate = 'UNKNOWN_COVERAGE';

  // Comparison (when prior window has observed activity or coverage starts on/before priorFrom)
  const hasPriorCoverage =
    coverageStart !== null && compareLocalDates(coverageStart, window.priorFrom) <= 0;
  const priorTotals = sumTotals(priorEvents);
  const compCurrentTotals = sumTotals(compCurrentEvents);
  const hasComparison =
    priorEvents.length > 0 || (hasPriorCoverage && (observedEvents.length > 0 || priorEvents.length > 0));

  let comparison: InsightsComparison | null = null;
  if (hasComparison && (priorTotals.purchaseCount > 0 || priorTotals.refundCount > 0 || compCurrentTotals.purchaseCount > 0 || compCurrentTotals.refundCount > 0)) {
    const netDelta = compCurrentTotals.net - priorTotals.net;
    const purDelta = compCurrentTotals.purchases - priorTotals.purchases;
    const refDelta = compCurrentTotals.refunds - priorTotals.refunds;
    const deltaBps = computeChangeBps(compCurrentTotals.net, priorTotals.net);
    const purchasesDeltaBps = computeChangeBps(compCurrentTotals.purchases, priorTotals.purchases);
    const refundsDeltaBps = computeChangeBps(compCurrentTotals.refunds, priorTotals.refunds);

    if (priorTotals.net <= 0n) reasons.comparisonPct = 'NEGATIVE_COMPARATOR';
    else if (compCurrentTotals.net < 0n) reasons.comparisonPct = 'NEGATIVE_NET';

    comparison = {
      currentRange: window.comparableCurrentRange,
      priorRange: window.priorRange,
      current: {
        purchasesMinor: compCurrentTotals.purchasesMinor,
        refundsMinor: compCurrentTotals.refundsMinor,
        netSpendMinor: compCurrentTotals.netSpendMinor,
        purchaseCount: compCurrentTotals.purchaseCount,
        refundCount: compCurrentTotals.refundCount,
      },
      prior: {
        purchasesMinor: priorTotals.purchasesMinor,
        refundsMinor: priorTotals.refundsMinor,
        netSpendMinor: priorTotals.netSpendMinor,
        purchaseCount: priorTotals.purchaseCount,
        refundCount: priorTotals.refundCount,
      },
      deltaMinor: minorToString(netDelta),
      deltaBps,
      purchasesDeltaMinor: minorToString(purDelta),
      purchasesDeltaBps,
      refundsDeltaMinor: minorToString(refDelta),
      refundsDeltaBps,
      alignedToLastCommonDay: window.alignedToLastCommonDay,
      evidenceRef: makeRef('COMPARISON', 'NET', {
        fromInclusive: window.comparableCurrentRange.fromInclusive,
        toExclusive: window.comparableCurrentRange.toExclusive,
        priorFromInclusive: window.priorRange.fromInclusive,
        priorToExclusive: window.priorRange.toExclusive,
      }),
    };
  } else {
    reasons.comparison = 'NO_BASELINE';
  }

  // ---- Reconciled Account Breakdown (keeps archived accounts with activity) ----
  const accountAgg = new Map<
    string,
    {
      label: string;
      kind: AccountBreakdownKind;
      isArchived: boolean;
      purchases: bigint;
      refunds: bigint;
      purchaseCount: number;
      refundCount: number;
      distinctIds: Set<string>;
    }
  >();

  // Seed active accounts in currency so empty accounts still appear cleanly
  for (const a of accountsMeta) {
    if (a.currency !== currency || a.isArchived) continue;
    accountAgg.set(a.id, {
      label: a.name,
      kind: a.type,
      isArchived: false,
      purchases: 0n,
      refunds: 0n,
      purchaseCount: 0,
      refundCount: 0,
      distinctIds: new Set(),
    });
  }

  for (const e of observedEvents) {
    if (e.purchaseMinor <= 0n && e.refundMinor <= 0n) continue;
    const entry = accountAgg.get(e.accountKey) ?? {
      label: e.accountLabel,
      kind: e.accountKind,
      isArchived: e.accountArchived,
      purchases: 0n,
      refunds: 0n,
      purchaseCount: 0,
      refundCount: 0,
      distinctIds: new Set<string>(),
    };
    entry.purchases += e.purchaseMinor;
    entry.refunds += e.refundMinor;
    entry.purchaseCount += e.purchaseCount;
    if (!entry.distinctIds.has(e.id)) entry.refundCount += e.refundCount;
    entry.distinctIds.add(e.id);
    accountAgg.set(e.accountKey, entry);
  }

  const accRows = [...accountAgg.entries()].sort((a, b) => {
    const netA = a[1].purchases - a[1].refunds;
    const netB = b[1].purchases - b[1].refunds;
    if (netA !== netB) return netB > netA ? 1 : -1;
    return a[1].label.localeCompare(b[1].label);
  });
  const accPurchaseShares = allocateLargestRemainderBps(accRows.map(([, r]) => r.purchases));
  const accounts: Breakdown[] = accRows.map(([key, r], idx) => {
    const net = r.purchases - r.refunds;
    return {
      key,
      label: r.label,
      kind: r.kind,
      color: null,
      icon: null,
      isArchived: r.isArchived,
      purchasesMinor: minorToString(r.purchases),
      refundsMinor: minorToString(r.refunds),
      netSpendMinor: minorToString(net),
      purchaseCount: r.purchaseCount,
      refundCount: r.refundCount,
      distinctTransactionCount: r.distinctIds.size,
      shareBps: accPurchaseShares[idx],
      purchaseShareBps: accPurchaseShares[idx],
      evidenceRef: makeRef('ACCOUNT', 'ALL', { filterKey: key }),
    };
  });

  // ---- Reconciled Category Breakdown ----
  const catAgg = new Map<
    string,
    {
      label: string;
      kind: Breakdown['kind'];
      color: string | null;
      icon: string | null;
      purchases: bigint;
      refunds: bigint;
      purchaseCount: number;
      refundCount: number;
      distinctIds: Set<string>;
    }
  >();

  for (const e of observedEvents) {
    if (e.purchaseMinor <= 0n && e.refundMinor <= 0n) continue;
    const entry = catAgg.get(e.categoryKey) ?? {
      label: e.categoryLabel,
      kind: e.categoryKind,
      color: e.categoryColor,
      icon: e.categoryIcon,
      purchases: 0n,
      refunds: 0n,
      purchaseCount: 0,
      refundCount: 0,
      distinctIds: new Set<string>(),
    };
    entry.purchases += e.purchaseMinor;
    entry.refunds += e.refundMinor;
    entry.purchaseCount += e.purchaseCount;
    if (!entry.distinctIds.has(e.id)) entry.refundCount += e.refundCount;
    entry.distinctIds.add(e.id);
    catAgg.set(e.categoryKey, entry);
  }

  const catRows = [...catAgg.entries()].sort((a, b) => {
    if (b[1].purchases !== a[1].purchases) return b[1].purchases > a[1].purchases ? 1 : -1;
    const netDiff = (b[1].purchases - b[1].refunds) - (a[1].purchases - a[1].refunds);
    if (netDiff !== 0n) return netDiff > 0n ? 1 : -1;
    return a[1].label.localeCompare(b[1].label);
  });

  const canShowNetDonut =
    summaryTotals.net > 0n && catRows.every(([, r]) => r.purchases - r.refunds >= 0n);

  const catPurchaseShares = allocateLargestRemainderBps(catRows.map(([, r]) => r.purchases));
  const catNetShares = canShowNetDonut
    ? allocateLargestRemainderBps(catRows.map(([, r]) => r.purchases - r.refunds))
    : catRows.map(() => null);

  const categories: Breakdown[] = catRows.map(([key, r], idx) => {
    const net = r.purchases - r.refunds;
    return {
      key,
      label: r.label,
      kind: r.kind,
      color: r.color,
      icon: r.icon,
      purchasesMinor: minorToString(r.purchases),
      refundsMinor: minorToString(r.refunds),
      netSpendMinor: minorToString(net),
      purchaseCount: r.purchaseCount,
      refundCount: r.refundCount,
      distinctTransactionCount: r.distinctIds.size,
      shareBps: catPurchaseShares[idx],
      purchaseShareBps: catPurchaseShares[idx],
      netShareBps: catNetShares[idx],
      evidenceRef: makeRef('CATEGORY', 'ALL', { filterKey: key }),
    };
  });

  // ---- Category Frequency vs Basket Decomposition ----
  const categoryComparison: CategoryComparisonRow[] = [];
  if (comparison) {
    const curCat = new Map<string, { label: string; p: bigint; r: bigint; pc: number }>();
    const priCat = new Map<string, { label: string; p: bigint; r: bigint; pc: number }>();

    for (const e of compCurrentEvents) {
      if (e.purchaseMinor <= 0n && e.refundMinor <= 0n) continue;
      const c = curCat.get(e.categoryKey) ?? { label: e.categoryLabel, p: 0n, r: 0n, pc: 0 };
      c.p += e.purchaseMinor;
      c.r += e.refundMinor;
      c.pc += e.purchaseCount;
      curCat.set(e.categoryKey, c);
    }
    for (const e of priorEvents) {
      if (e.purchaseMinor <= 0n && e.refundMinor <= 0n) continue;
      const c = priCat.get(e.categoryKey) ?? { label: e.categoryLabel, p: 0n, r: 0n, pc: 0 };
      c.p += e.purchaseMinor;
      c.r += e.refundMinor;
      c.pc += e.purchaseCount;
      priCat.set(e.categoryKey, c);
    }

    const keys = new Set([...curCat.keys(), ...priCat.keys()]);
    for (const key of keys) {
      const c = curCat.get(key) ?? { label: priCat.get(key)!.label, p: 0n, r: 0n, pc: 0 };
      const p = priCat.get(key) ?? { label: c.label, p: 0n, r: 0n, pc: 0 };
      const priorAvg = p.pc > 0 ? divideRounded(p.p, BigInt(p.pc)) : 0n;
      const freqEff = BigInt(c.pc - p.pc) * priorAvg;
      const basketEff = c.p - p.p - freqEff;
      const refChange = c.r - p.r;
      const netChange = freqEff + basketEff - refChange;
      categoryComparison.push({
        categoryKey: key,
        label: c.label,
        currentPurchasesMinor: minorToString(c.p),
        priorPurchasesMinor: minorToString(p.p),
        currentCount: c.pc,
        priorCount: p.pc,
        priorAverageMinor: minorToString(priorAvg),
        currentRefundsMinor: minorToString(c.r),
        priorRefundsMinor: minorToString(p.r),
        frequencyEffectMinor: minorToString(freqEff),
        basketEffectMinor: minorToString(basketEff),
        refundChangeMinor: minorToString(refChange),
        netChangeMinor: minorToString(netChange),
      });
    }
    categoryComparison.sort((a, b) => {
      const da = BigInt(a.netChangeMinor);
      const db = BigInt(b.netChangeMinor);
      const aa = da < 0n ? -da : da;
      const ab = db < 0n ? -db : db;
      return ab > aa ? 1 : ab < aa ? -1 : a.label.localeCompare(b.label);
    });
  }

  // ---- Complete Bucket Series (all 7 days / 28-31 days / 12 months) ----
  const toWireTotals = (t: ReturnType<typeof sumTotals>) => ({
    purchasesMinor: t.purchasesMinor,
    refundsMinor: t.refundsMinor,
    netSpendMinor: t.netSpendMinor,
    purchaseCount: t.purchaseCount,
    refundCount: t.refundCount,
  });

  const trend: TrendPoint[] = [];
  if (period === 'YEAR') {
    for (let m = 0; m < 12; m++) {
      const bStart = { year: window.selectedFrom.year, month: m + 1, day: 1 };
      const bEnd = addMonths(bStart, 1);
      const isFuture = compareLocalDates(bStart, window.today) > 0;
      const isCurrentBucket =
        compareLocalDates(bStart, window.today) <= 0 &&
        compareLocalDates(window.today, bEnd) < 0;
      const bKey = formatLocalDate(bStart);
      if (isFuture) {
        trend.push({ date: bKey, label: MONTH_SHORT[m], state: 'FUTURE', totals: null, priorTotals: null, evidenceRef: null });
      } else {
        const bEvents = observedEvents.filter((e) => inLocalRange(e.dateObj, bStart, bEnd));
        const t = sumTotals(bEvents);
        let priorTotals: TrendPoint['priorTotals'] = null;
        if (comparison) {
          const pStart = { year: window.priorFrom.year, month: m + 1, day: 1 };
          if (compareLocalDates(pStart, window.priorToExclusive) < 0) {
            const rawPEnd = addMonths(pStart, 1);
            const pEnd =
              compareLocalDates(rawPEnd, window.priorToExclusive) > 0
                ? window.priorToExclusive
                : rawPEnd;
            const pEvents = priorEvents.filter((e) => inLocalRange(e.dateObj, pStart, pEnd));
            priorTotals = toWireTotals(sumTotals(pEvents));
          }
        }
        trend.push({
          date: bKey,
          label: MONTH_SHORT[m],
          state: isCurrentBucket ? 'PARTIAL' : 'OBSERVED',
          totals: toWireTotals(t),
          priorTotals,
          evidenceRef: makeRef('DAY', 'ALL', {
            fromInclusive: bKey,
            toExclusive: formatLocalDate(bEnd),
          }),
        });
      }
    }
  } else {
    let cur = window.selectedFrom;
    let bucketIdx = 0;
    while (compareLocalDates(cur, window.selectedToExclusive) < 0) {
      const next = addDays(cur, 1);
      const isFuture = compareLocalDates(cur, window.today) > 0;
      const isTodayBucket = compareLocalDates(cur, window.today) === 0;
      const bKey = formatLocalDate(cur);
      const label =
        period === 'WEEK'
          ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][isoWeekday(cur) - 1]
          : String(cur.day);
      if (isFuture) {
        trend.push({ date: bKey, label, state: 'FUTURE', totals: null, priorTotals: null, evidenceRef: null });
      } else {
        const bEvents = observedEvents.filter((e) => e.localDate === bKey);
        const t = sumTotals(bEvents);
        let priorTotals: TrendPoint['priorTotals'] = null;
        if (comparison) {
          const pDay = addDays(window.priorFrom, bucketIdx);
          if (compareLocalDates(pDay, window.priorToExclusive) < 0) {
            const pKey = formatLocalDate(pDay);
            const pEvents = priorEvents.filter((e) => e.localDate === pKey);
            priorTotals = toWireTotals(sumTotals(pEvents));
          }
        }
        trend.push({
          date: bKey,
          label,
          state: isTodayBucket ? 'PARTIAL' : 'OBSERVED',
          totals: toWireTotals(t),
          priorTotals,
          evidenceRef: makeRef('DAY', 'ALL', {
            fromInclusive: bKey,
            toExclusive: formatLocalDate(next),
          }),
        });
      }
      cur = next;
      bucketIdx += 1;
    }
  }

  // ---- Repeat Payments & Validated Forecast ----
  const repeats = detectRepeatPayments(allEvents, window.today);
  const forecastRes = computeValidatedForecast({
    allEvents,
    window,
    coverageStart,
    repeats,
    makeRef: () => makeRef('ALL', 'NET'),
  });
  if (forecastRes.reason) {
    reasons.forecast = forecastRes.reason;
  }

  // ---- Deterministic Insight Candidate Generators (A3 order) ----
  const candidates: RankedCandidate[] = [];
  const hasSpending = summaryTotals.purchaseCount > 0 || summaryTotals.refundCount > 0;

  if (!hasSpending) {
    reasons.stories =
      summaryTotals.income > 0n || summaryTotals.transferCount > 0
        ? 'TRANSFERS_OR_INCOME_ONLY'
        : 'NO_SPENDING';
  } else {
    const absNet = summaryTotals.net < 0n ? -summaryTotals.net : summaryTotals.net;
    const baseMateriality =
      currency === 'INR'
        ? (() => {
            const pctFloor = divideRounded(
              (comparison ? BigInt(comparison.prior.purchasesMinor) : summaryTotals.purchases) *
                MATERIALITY_BPS,
              10_000n,
            );
            return pctFloor > MIN_INR_MATERIALITY_MINOR ? pctFloor : MIN_INR_MATERIALITY_MINOR;
          })()
        : 100n;

    // 1. Explain what changed (Refund Reversal takes top priority!)
    if (comparison) {
      const purDelta = BigInt(comparison.purchasesDeltaMinor);
      const refDelta = BigInt(comparison.refundsDeltaMinor);
      const netDelta = BigInt(comparison.deltaMinor);
      const priorMonthLabel =
        period === 'MONTH'
          ? MONTH_LONG[window.priorFrom.month - 1]
          : period === 'YEAR'
            ? String(window.priorFrom.year)
            : 'last week';

      const reversedOrSoftened =
        (purDelta > 0n && netDelta < 0n && refDelta > 0n) ||
        (purDelta < 0n && netDelta > 0n && refDelta < 0n) ||
        (refDelta > baseMateriality && refDelta * 2n >= (purDelta < 0n ? -purDelta : purDelta));

      if (reversedOrSoftened) {
        const title =
          purDelta > 0n && netDelta < 0n
            ? `Purchases rose ${formatMinorPlain(purDelta, currency)}, but net spending fell ${formatMinorPlain(-netDelta, currency)}.`
            : `Refunds shifted net spending by ${formatMinorPlain(netDelta, currency)}.`;
        const detail =
          refDelta > 0n
            ? `You received ${formatMinorPlain(refDelta, currency)} more in refunds than in the same part of ${priorMonthLabel}.`
            : `You received ${formatMinorPlain(-refDelta, currency)} less in refunds than in the same part of ${priorMonthLabel}.`;
        candidates.push({
          priorityOverride: true,
          score: 1,
          driverKey: 'comparison:refund-reversal',
          story: {
            id: `refund-reversal:${window.anchor}`,
            kind: 'REFUND_REVERSAL',
            templateKey: 'REFUND_REVERSAL_V1',
            title,
            detail,
            actionLabel: 'Compare periods',
            facts: {
              purchasesDeltaMinor: comparison.purchasesDeltaMinor,
              refundsDeltaMinor: comparison.refundsDeltaMinor,
              netDeltaMinor: comparison.deltaMinor,
              priorLabel: priorMonthLabel,
              priorRangeLabel: comparison.priorRange.label,
              currentRangeLabel: comparison.currentRange.label,
            },
            evidenceCount: compCurrentTotals.purchaseCount + compCurrentTotals.refundCount,
            methodKey: 'EXACT_RECONCILIATION_V1',
            support: 'OBSERVED',
            action: 'COMPARE',
            evidenceRef: comparison.evidenceRef,
          },
        });
      } else if ((netDelta < 0n ? -netDelta : netDelta) >= baseMateriality) {
        const absDelta = netDelta < 0n ? -netDelta : netDelta;
        const pctLabel =
          comparison.deltaBps !== null
            ? ` (${(Math.abs(comparison.deltaBps) / 100).toFixed(1)}%)`
            : '';
        candidates.push({
          priorityOverride: false,
          score: rankScore(
            Number(absDelta) / Math.max(1, Number(absNet + absDelta)),
            1,
            0.9,
          ),
          driverKey: 'comparison:net-change',
          story: {
            id: `period-change:${window.anchor}`,
            kind: 'PERIOD_CHANGE',
            templateKey: 'PERIOD_CHANGE_V1',
            title:
              netDelta > 0n
                ? `Net spending rose ${formatMinorPlain(absDelta, currency)}${pctLabel}`
                : `Net spending fell ${formatMinorPlain(absDelta, currency)}${pctLabel}`,
            detail: `Compared ${comparison.currentRange.label} with ${comparison.priorRange.label}.`,
            actionLabel: 'Compare periods',
            facts: {
              netDeltaMinor: comparison.deltaMinor,
              deltaBps: comparison.deltaBps,
              priorLabel: priorMonthLabel,
            },
            evidenceCount: compCurrentTotals.purchaseCount + compCurrentTotals.refundCount,
            methodKey: 'SAME_CUTOFF_COMPARE_V1',
            support: 'OBSERVED',
            action: 'COMPARE',
            evidenceRef: comparison.evidenceRef,
          },
        });
      }
    }

    // 2. Frequency vs Price (Basket Size) decomposition
    const qualifyingFreq = categoryComparison.filter(
      (c) =>
        c.currentCount >= MIN_FREQ_BASKET_COUNT &&
        c.priorCount >= MIN_FREQ_BASKET_COUNT &&
        (() => {
          const d = BigInt(c.currentPurchasesMinor) - BigInt(c.priorPurchasesMinor);
          return (d < 0n ? -d : d) >= baseMateriality;
        })(),
    );
    if (qualifyingFreq.length > 0) {
      const top = qualifyingFreq.sort((a, b) => {
        const da = BigInt(a.currentPurchasesMinor) - BigInt(a.priorPurchasesMinor);
        const db = BigInt(b.currentPurchasesMinor) - BigInt(b.priorPurchasesMinor);
        const aa = da < 0n ? -da : da;
        const ab = db < 0n ? -db : db;
        return ab > aa ? 1 : ab < aa ? -1 : a.label.localeCompare(b.label);
      })[0];
      const purDiff = BigInt(top.currentPurchasesMinor) - BigInt(top.priorPurchasesMinor);
      const freqEff = BigInt(top.frequencyEffectMinor);
      const basketEff = BigInt(top.basketEffectMinor);
      const countDiff = top.currentCount - top.priorCount;
      const absDiff = purDiff < 0n ? -purDiff : purDiff;
      const shortCat = top.label.replace(/^Food & /i, '');

      let detail: string;
      if (countDiff !== 0 && (freqEff < 0n ? -freqEff : freqEff) >= (basketEff < 0n ? -basketEff : basketEff)) {
        const word = countDiff > 0 ? 'more' : 'fewer';
        detail = `${Math.abs(countDiff)} ${word} ${shortCat.toLowerCase()} ${Math.abs(countDiff) === 1 ? 'purchase' : 'purchases'} explain ${formatMinorPlain(freqEff < 0n ? -freqEff : freqEff, currency)} of the ${formatMinorPlain(absDiff, currency)} ${purDiff > 0n ? 'increase' : 'decrease'}.`;
      } else {
        detail = `Average purchase size shifted total spend by ${formatMinorPlain(basketEff < 0n ? -basketEff : basketEff, currency)} across ${top.currentCount} purchases.`;
      }

      candidates.push({
        priorityOverride: false,
        score: rankScore(
          Number(absDiff) / Math.max(1, Number(summaryTotals.purchases)),
          0.95,
          0.85,
        ),
        driverKey: `category:${top.categoryKey}`,
        story: {
          id: `freq-basket:${top.categoryKey}:${window.anchor}`,
          kind: 'FREQUENCY_BASKET',
          templateKey: 'FREQUENCY_BASKET_V1',
          title: `${shortCat} ${purDiff > 0n ? 'rose' : 'fell'} ${formatMinorPlain(absDiff, currency)}`,
          detail,
          actionLabel: 'See breakdown',
          facts: {
            categoryKey: top.categoryKey,
            categoryLabel: top.label,
            purchasesDeltaMinor: minorToString(purDiff),
            frequencyEffectMinor: top.frequencyEffectMinor,
            basketEffectMinor: top.basketEffectMinor,
            currentCount: top.currentCount,
            priorCount: top.priorCount,
            priorAverageMinor: top.priorAverageMinor,
          },
          evidenceCount: top.currentCount,
          methodKey: 'FREQ_BASKET_DECOMP_V1',
          support: 'OBSERVED',
          action: 'CATEGORY',
          evidenceRef: makeRef('CATEGORY', 'PURCHASES', { filterKey: top.categoryKey }),
        },
      });
    }

    // 3. Unusual day vs ordinary peak (MAD robust score, completed days only)
    const completedObservedDays = trend.filter(
      (pt) => pt.state === 'OBSERVED' && pt.totals !== null && BigInt(pt.totals.purchasesMinor) > 0n,
    );
    const repeatKeys = new Set(
      repeats.map((r) => `${normalizeMerchantKey(r.payee)}::${r.categoryKey}`),
    );
    let bestUnusual: {
      date: string;
      amount: bigint;
      usualMedian: bigint;
      score: number;
      sampleSize: number;
      count: number;
    } | null = null;

    for (const pt of completedObservedDays) {
      const target = parseLocalDate(pt.date);
      if (!target) continue;
      const targetAmt = BigInt(pt.totals!.purchasesMinor);
      const dayEvents = observedEvents.filter((e) => e.localDate === pt.date && e.purchaseMinor > 0n);
      const onlyRepeat =
        dayEvents.length > 0 &&
        dayEvents.every((e) => repeatKeys.has(`${normalizeMerchantKey(e.payee)}::${e.categoryKey}`));
      if (onlyRepeat) continue;

      const wd = isoWeekday(target);
      const sampleWindowStart = addDays(target, -84);
      const samples: number[] = [];
      let cursor = sampleWindowStart;
      while (compareLocalDates(cursor, target) < 0) {
        if (isoWeekday(cursor) === wd) {
          const dk = formatLocalDate(cursor);
          if (!coverageStart || compareLocalDates(cursor, coverageStart) >= 0) {
            const sum = allEvents
              .filter((e) => e.localDate === dk)
              .reduce((s, e) => s + e.purchaseMinor, 0n);
            samples.push(Number(sum));
          }
        }
        cursor = addDays(cursor, 1);
      }

      if (samples.length < MIN_UNUSUAL_WEEKDAY_SAMPLES) continue;
      const sortedSamples = [...samples].sort((a, b) => a - b);
      const med = median(sortedSamples);
      const absDevs = sortedSamples.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
      const mad = median(absDevs);
      if (mad <= 0) continue;

      const diff = Number(targetAmt) - med;
      const robustScore = (MAD_SCALE * diff) / mad;
      if (
        robustScore > UNUSUAL_SCORE_THRESHOLD &&
        BigInt(Math.round(diff)) >= baseMateriality &&
        (!bestUnusual || robustScore > bestUnusual.score)
      ) {
        bestUnusual = {
          date: pt.date,
          amount: targetAmt,
          usualMedian: BigInt(Math.round(med)),
          score: robustScore,
          sampleSize: samples.length,
          count: pt.totals!.purchaseCount,
        };
      }
    }

    if (bestUnusual) {
      const dObj = parseLocalDate(bestUnusual.date)!;
      const dLabel = formatShortDate(dObj);
      candidates.push({
        priorityOverride: false,
        score: rankScore(
          Number(bestUnusual.amount - bestUnusual.usualMedian) / Math.max(1, Number(summaryTotals.purchases)),
          0.9,
          0.85,
        ),
        driverKey: `day:${bestUnusual.date}`,
        story: {
          id: `unusual-day:${bestUnusual.date}`,
          kind: 'UNUSUAL_DAY',
          templateKey: 'UNUSUAL_DAY_V1',
          title: `Unusual spend on ${dLabel}: ${formatMinorPlain(bestUnusual.amount, currency)}`,
          detail: `Usually around ${formatMinorPlain(bestUnusual.usualMedian, currency)} on this weekday (${bestUnusual.sampleSize} prior days).`,
          actionLabel: 'View day',
          facts: {
            date: bestUnusual.date,
            dateLabel: dLabel,
            amountMinor: minorToString(bestUnusual.amount),
            usualMedianMinor: minorToString(bestUnusual.usualMedian),
            sampleSize: bestUnusual.sampleSize,
          },
          evidenceCount: bestUnusual.count,
          methodKey: 'ROBUST_MAD_V1',
          support: 'OBSERVED',
          action: 'DAY',
          evidenceRef: makeRef('DAY', 'PURCHASES', {
            fromInclusive: bestUnusual.date,
            toExclusive: formatLocalDate(addDays(dObj, 1)),
          }),
        },
      });
    }

    // 4. Possible repeat payments
    if (repeats.length > 0) {
      const topRep = repeats[0];
      const cadenceWord =
        topRep.cadence === 'WEEKLY'
          ? 'weekly'
          : topRep.cadence === 'MONTH_END'
            ? 'month-end'
            : 'monthly';
      candidates.push({
        priorityOverride: false,
        score: rankScore(
          Number(topRep.medianMinor) / Math.max(1, Number(summaryTotals.purchases)),
          0.85,
          0.75,
        ),
        driverKey: `repeat:${topRep.key}`,
        story: {
          id: `repeat:${topRep.key}`,
          kind: 'POSSIBLE_REPEAT',
          templateKey: 'POSSIBLE_REPEAT_V1',
          title: `Possible repeat: ${topRep.payee}`,
          detail: `${topRep.occurrences.length} ${cadenceWord} charges around ${formatMinorPlain(topRep.medianMinor, currency)}. Next expected near ${formatShortDate(parseLocalDate(topRep.nextExpectedDate)!)}.`,
          actionLabel: 'Review charges',
          facts: {
            payee: topRep.payee,
            cadence: topRep.cadence,
            medianMinor: minorToString(topRep.medianMinor),
            occurrenceCount: topRep.occurrences.length,
            nextExpectedDate: topRep.nextExpectedDate,
          },
          evidenceCount: topRep.occurrences.length,
          methodKey: 'CADENCE_MEDIAN_V1',
          support: 'OBSERVED',
          action: 'REPEAT',
          evidenceRef: makeRef('REPEAT', 'PURCHASES', {
            fromInclusive: topRep.occurrences[0].localDate,
            toExclusive: formatLocalDate(addDays(topRep.occurrences[topRep.occurrences.length - 1].dateObj, 1)),
            filterKey: `${normalizeMerchantKey(topRep.payee)}::${topRep.categoryKey}`,
          }),
        },
      });
    }

    // 5. Real spend goal / budget comparison (if user has set a SpendGoal for this currency)
    if (period === 'MONTH' && window.isOpen && spendGoalMinor && spendGoalMinor > 0n) {
      const remaining = spendGoalMinor - summaryTotals.net;
      const pct = Number(divideRounded(summaryTotals.net * 100n, spendGoalMinor));
      candidates.push({
        priorityOverride: false,
        score: rankScore(remaining < 0n ? 0.95 : pct >= 80 ? 0.8 : 0.5, 1, 0.9),
        driverKey: 'budget:spend-goal',
        story: {
          id: `spend-goal:${window.anchor}`,
          kind: 'SPEND_GOAL',
          templateKey: 'SPEND_GOAL_V1',
          title:
            remaining >= 0n
              ? `${formatMinorPlain(remaining, currency)} left in your spend goal`
              : `${formatMinorPlain(-remaining, currency)} over your spend goal`,
          detail: `${formatMinorPlain(summaryTotals.net, currency)} net spent of your ${formatMinorPlain(spendGoalMinor, currency)} monthly goal.`,
          actionLabel: 'Review purchases',
          facts: {
            goalMinor: minorToString(spendGoalMinor),
            netSpendMinor: minorToString(summaryTotals.net),
            remainingMinor: minorToString(remaining),
          },
          evidenceCount: summaryTotals.purchaseCount + summaryTotals.refundCount,
          methodKey: 'GOAL_REMAINING_V1',
          support: 'OBSERVED',
          action: 'BUDGET',
          evidenceRef: makeRef('ALL', 'NET'),
        },
      });
    }

    // 6. Largest category concentration (neutral, never shaming rent or essentials)
    const topCat = categories[0];
    if (topCat && BigInt(topCat.purchasesMinor) > 0n && topCat.shareBps !== null) {
      const sharePct = Math.round(topCat.shareBps / 100);
      if (sharePct >= 35 && !candidates.some((c) => c.driverKey === `category:${topCat.key}`)) {
        candidates.push({
          priorityOverride: false,
          score: rankScore(sharePct / 100, 0.9, 0.65),
          driverKey: `category:${topCat.key}`,
          story: {
            id: `cat-share:${topCat.key}:${window.anchor}`,
            kind: 'CATEGORY_CONCENTRATION',
            templateKey: 'CATEGORY_CONCENTRATION_V1',
            title: `${topCat.label} is ${sharePct}% of purchases`,
            detail: `${formatMinorPlain(BigInt(topCat.purchasesMinor), currency)} of ${formatMinorPlain(summaryTotals.purchases, currency)} gross purchases.`,
            actionLabel: 'Review purchases',
            facts: {
              categoryKey: topCat.key,
              categoryLabel: topCat.label,
              shareBps: topCat.shareBps,
              purchasesMinor: topCat.purchasesMinor,
              totalPurchasesMinor: minorToString(summaryTotals.purchases),
            },
            evidenceCount: topCat.purchaseCount,
            methodKey: 'SHARE_OF_PURCHASES_V1',
            support: 'OBSERVED',
            action: 'CATEGORY',
            evidenceRef: topCat.evidenceRef,
          },
        });
      }
    }

    // Fallback observed fact when sparse/quiet period yields no ranked candidates
    if (candidates.length === 0) {
      const peakDay = trend
        .filter((pt) => pt.totals && BigInt(pt.totals.purchasesMinor) > 0n)
        .sort((a, b) =>
          BigInt(b.totals!.purchasesMinor) > BigInt(a.totals!.purchasesMinor)
            ? 1
            : BigInt(b.totals!.purchasesMinor) < BigInt(a.totals!.purchasesMinor)
              ? -1
              : a.date.localeCompare(b.date),
        )[0];

      if (peakDay) {
        const pd = parseLocalDate(peakDay.date)!;
        candidates.push({
          priorityOverride: false,
          score: 0.4,
          driverKey: `day:${peakDay.date}`,
          story: {
            id: `largest-day:${peakDay.date}`,
            kind: 'LARGEST_DAY',
            templateKey: 'LARGEST_DAY_V1',
            title: `Largest day was ${formatShortDate(pd)}`,
            detail: `${formatMinorPlain(BigInt(peakDay.totals!.purchasesMinor), currency)} in purchases across ${peakDay.totals!.purchaseCount} ${peakDay.totals!.purchaseCount === 1 ? 'entry' : 'entries'}.`,
            actionLabel: 'View day',
            facts: {
              date: peakDay.date,
              dateLabel: formatShortDate(pd),
              purchasesMinor: peakDay.totals!.purchasesMinor,
              purchaseCount: peakDay.totals!.purchaseCount,
            },
            evidenceCount: peakDay.totals!.purchaseCount,
            methodKey: 'OBSERVED_PEAK_V1',
            support: 'OBSERVED',
            action: 'DAY',
            evidenceRef: peakDay.evidenceRef ?? makeRef('DAY', 'PURCHASES', {
              fromInclusive: peakDay.date,
              toExclusive: formatLocalDate(addDays(pd, 1)),
            }),
          },
        });
      }
    }
  }

  // Deterministic ranking: priority override first, then score desc, then stable id asc
  candidates.sort((a, b) => {
    if (a.priorityOverride !== b.priorityOverride) return a.priorityOverride ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.story.id.localeCompare(b.story.id);
  });

  // Deduplicate by driver key
  const seenDrivers = new Set<string>();
  const uniqueStories: Story[] = [];
  for (const c of candidates) {
    if (seenDrivers.has(c.driverKey)) continue;
    seenDrivers.add(c.driverKey);
    uniqueStories.push(c.story);
  }

  const stories = uniqueStories.slice(0, 3);
  const moreStories = uniqueStories.slice(3);

  const meta: InsightsMeta = {
    period,
    anchor: window.anchor,
    zone: timezone,
    zoneFallback,
    currency,
    asOf: asOf.toISOString(),
    revision,
    calcVersion: INSIGHTS_CALC_VERSION,
    isOpen: window.isOpen,
    selected: window.selectedRange,
    observed: window.observedRange,
    daysInPeriod: window.daysInPeriod,
    elapsedDays: window.elapsedDays,
    completedDays: window.completedDays,
    spendDays,
    coveredDays,
    coverageStart: coverageStart ? formatLocalDate(coverageStart) : null,
    coverage,
    weekStartsOn: 'MONDAY',
  };

  return {
    meta,
    summary: {
      purchasesMinor: summaryTotals.purchasesMinor,
      refundsMinor: summaryTotals.refundsMinor,
      netSpendMinor: summaryTotals.netSpendMinor,
      purchaseCount: summaryTotals.purchaseCount,
      refundCount: summaryTotals.refundCount,
      incomeMinor: summaryTotals.income > 0n ? minorToString(summaryTotals.income) : null,
      recordedSurplusMinor:
        summaryTotals.income > 0n ? minorToString(recordedSurplus) : null,
      savingsRateBps,
      dailyAverageMinor,
      averagePurchaseDayMinor,
      typicalPurchaseMinor,
      transferVolumeMinor: minorToString(summaryTotals.transfers),
      transferCount: summaryTotals.transferCount,
      spendGoalMinor: spendGoalMinor ? minorToString(spendGoalMinor) : null,
      spendGoalRemainingMinor:
        spendGoalMinor ? minorToString(spendGoalMinor - summaryTotals.net) : null,
      evidenceRef: makeRef('ALL', 'ALL'),
      purchasesEvidenceRef: makeRef('PURCHASES', 'PURCHASES'),
      refundsEvidenceRef: makeRef('REFUNDS', 'REFUNDS'),
    },
    comparison,
    stories,
    moreStories,
    forecast: forecastRes.forecast,
    accounts,
    categories,
    categoryComparison,
    trend,
    canShowNetDonut,
    reasons,
    sectionStatus: {
      summary: hasSpending || summaryTotals.income > 0n ? 'OK' : 'EMPTY',
      comparison: comparison ? 'OK' : 'EMPTY',
      stories: stories.length > 0 ? 'OK' : 'EMPTY',
      forecast: forecastRes.forecast ? 'OK' : 'EMPTY',
      accounts: accounts.length > 0 ? 'OK' : 'EMPTY',
      categories: categories.length > 0 ? 'OK' : 'EMPTY',
      trend: hasSpending ? 'OK' : 'EMPTY',
    },
  };
}
