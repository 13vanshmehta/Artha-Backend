import { Injectable } from '@nestjs/common';
import {
  AccountType,
  AdjustmentDirection,
  TransactionType,
} from '@prisma/client';
import {
  divideRounded,
  minorToString,
  percentageOf,
  signedPercentageOf,
} from '../../common/money/money';
import {
  addDays,
  addMonths,
  compareLocalDates,
  daysBetween,
  endOfMonth,
  formatLocalDate,
  LocalDate,
  localDateOf,
  startOfIsoWeek,
  startOfMonth,
  toUtcRange,
} from '../../common/time/local-calendar';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountsService, AccountView } from '../accounts/accounts.service';
import { ResolvedRange, resolveClosedRange } from '../shared/date-range';
import { LedgerErrors } from '../shared/ledger-errors';
import { moneyBackTouching, placeMoneyBack } from '../shared/money-back';
import {
  serializeTransaction,
  TRANSACTION_INCLUDE,
  TransactionView,
} from '../transactions/transaction.serializer';
import { GroupBy, SummaryQueryDto, UpsertSpendGoalDto } from './analytics.dto';
import { analyzeSpendGoal, SpendGoalAnalysisView } from './spend-goal';

const MAX_SUMMARY_DAYS = 1100;
const MAX_BUCKETS: Record<GroupBy, number> = { DAY: 366, WEEK: 160, MONTH: 40 };
const HOME_TOP_CATEGORIES = 5;
const HOME_RECENT = 5;
const HOME_TOP_PAYEES = 3;
const ACCOUNT_TYPE_ORDER: AccountType[] = [
  AccountType.BANK,
  AccountType.CASH,
  AccountType.WALLET,
  AccountType.CREDIT_CARD,
  AccountType.OTHER,
];

/**
 * Part of a refund or reimbursement, placed where it reduces spending: on the
 * expense it undoes, or on the day received (see shared/money-back.ts).
 */
interface SpendCredit {
  reimbursement: boolean;
  amountMinor: bigint;
  at: Date;
  categoryId: string | null;
  /** The expense this part undoes; null when it undoes none. */
  expenseId: string | null;
}

/** Raw sums for one window. Transfers never enter income/expense/flow. */
interface FlowTotals {
  income: bigint;
  expense: bigint;
  /** Refunds plus reimbursements: everything that reduces net spending. */
  refunds: bigint;
  /** The reimbursement part of `refunds`. */
  reimbursements: bigint;
  /** Rewards and cashback: money in that is neither income nor a refund. */
  cashback: bigint;
  transfers: bigint;
  adjustmentIncrease: bigint;
  adjustmentDecrease: bigint;
  count: number;
}

export interface TotalsView {
  incomeMinor: string;
  expenseMinor: string;
  /** Refunds and reimbursements (everything that reduces net spending). */
  refundsMinor: string;
  /** The reimbursement part of refundsMinor (friends settling up, work claims). */
  reimbursementsMinor: string;
  /** Cashback and rewards received. Not income, not a refund. */
  cashbackMinor: string;
  /** expense − refunds */
  netSpendingMinor: string;
  /** income + refunds + cashback − expense (transfers and adjustments excluded) */
  netFlowMinor: string;
  /** Money moved between own accounts. Informational; not income or spending. */
  transferVolumeMinor: string;
  adjustments: {
    increaseMinor: string;
    decreaseMinor: string;
    netMinor: string;
  };
  transactionCount: number;
}

export interface CategoryBreakdownView {
  categoryId: string;
  name: string;
  icon: string | null;
  color: string | null;
  isSystem: boolean;
  isArchived: boolean;
  expenseMinor: string;
  refundsMinor: string;
  netSpendingMinor: string;
  /** Share of the sum of positive per-category net spending, 0–100, 2 dp. */
  sharePercent: number;
}

interface CategoryBreakdown {
  items: CategoryBreakdownView[];
  uncategorizedRefunds: bigint;
}

export interface SeriesPoint {
  /** Local date (YYYY-MM-DD) the bucket starts on. */
  bucket: string;
  incomeMinor: string;
  expenseMinor: string;
  refundsMinor: string;
  cashbackMinor: string;
  netSpendingMinor: string;
}

function emptyTotals(): FlowTotals {
  return {
    income: 0n,
    expense: 0n,
    refunds: 0n,
    reimbursements: 0n,
    cashback: 0n,
    transfers: 0n,
    adjustmentIncrease: 0n,
    adjustmentDecrease: 0n,
    count: 0,
  };
}

function totalsView(t: FlowTotals): TotalsView {
  return {
    incomeMinor: minorToString(t.income),
    expenseMinor: minorToString(t.expense),
    refundsMinor: minorToString(t.refunds),
    reimbursementsMinor: minorToString(t.reimbursements),
    cashbackMinor: minorToString(t.cashback),
    netSpendingMinor: minorToString(t.expense - t.refunds),
    netFlowMinor: minorToString(t.income + t.refunds + t.cashback - t.expense),
    transferVolumeMinor: minorToString(t.transfers),
    adjustments: {
      increaseMinor: minorToString(t.adjustmentIncrease),
      decreaseMinor: minorToString(t.adjustmentDecrease),
      netMinor: minorToString(t.adjustmentIncrease - t.adjustmentDecrease),
    },
    transactionCount: t.count,
  };
}

function defaultGroupBy(days: number): GroupBy {
  if (days <= 31) return 'DAY';
  if (days <= 120) return 'WEEK';
  return 'MONTH';
}

/** The bucket (its local start date) a local day falls into. */
function bucketOf(date: LocalDate, groupBy: GroupBy): LocalDate {
  if (groupBy === 'DAY') return date;
  return groupBy === 'WEEK' ? startOfIsoWeek(date) : startOfMonth(date);
}

/** Local dates on which each bucket starts, matching Postgres date_trunc (weeks start Monday). */
function bucketStarts(
  from: LocalDate,
  to: LocalDate,
  groupBy: GroupBy,
): string[] {
  const starts: string[] = [];
  let cursor = bucketOf(from, groupBy);
  while (compareLocalDates(cursor, to) <= 0) {
    starts.push(formatLocalDate(cursor));
    cursor =
      groupBy === 'DAY'
        ? addDays(cursor, 1)
        : groupBy === 'WEEK'
          ? addDays(cursor, 7)
          : addMonths(cursor, 1);
  }
  return starts;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async summary(userId: string, timezone: string, q: SummaryQueryDto) {
    const currency = q.currency ?? 'INR';
    const range = resolveClosedRange(q, timezone, {
      defaultPeriod: 'THIS_MONTH',
      maxDays: MAX_SUMMARY_DAYS,
    });
    const spanDays = daysBetween(range.from, range.to) + 1;
    const groupBy = q.groupBy ?? defaultGroupBy(spanDays);
    const buckets = bucketStarts(range.from, range.to, groupBy);
    if (buckets.length > MAX_BUCKETS[groupBy]) {
      throw LedgerErrors.invalidDateRange(
        `Too many ${groupBy} buckets (${buckets.length}); use a coarser groupBy or a shorter range.`,
      );
    }

    const credits = await this.spendCredits(userId, currency, range);
    const [totals, categories, series] = await Promise.all([
      this.totals(userId, currency, range, credits),
      this.byCategory(userId, currency, range, credits),
      this.series(userId, currency, range, groupBy, buckets, credits),
    ]);

    // Average over days that have actually started: a month in progress is
    // averaged over elapsed days, not all 30.
    const lastCounted =
      compareLocalDates(range.to, range.today) < 0 ? range.to : range.today;
    const elapsedDays = Math.max(0, daysBetween(range.from, lastCounted) + 1);
    const netSpending = totals.expense - totals.refunds;

    return {
      timezone,
      currency,
      range: this.rangeView(range),
      groupBy,
      totals: totalsView(totals),
      elapsedDays,
      averageDailySpendMinor: minorToString(
        elapsedDays > 0 ? divideRounded(netSpending, BigInt(elapsedDays)) : 0n,
      ),
      byCategory: categories.items,
      uncategorizedRefundsMinor: minorToString(categories.uncategorizedRefunds),
      series,
    };
  }

  async home(
    userId: string,
    timezone: string,
    currency = 'INR',
    now = new Date(),
  ) {
    const month = resolveClosedRange({ period: 'THIS_MONTH' }, timezone, {
      defaultPeriod: 'THIS_MONTH',
      maxDays: 31,
      now,
    });
    const today = resolveClosedRange({ period: 'TODAY' }, timezone, {
      defaultPeriod: 'TODAY',
      maxDays: 1,
      now,
    });

    // Same stretch of last month (1st … today's day number, clamped to the
    // month's length), so "vs last month" compares like with like.
    const lastMonthStart = addMonths(month.from, -1);
    const lastMonthEnd = endOfMonth(lastMonthStart);
    const lastMonthSameDay = {
      ...lastMonthStart,
      day: Math.min(month.today.day, lastMonthEnd.day),
    };
    const lastMonthToDate: ResolvedRange = {
      timezone,
      today: month.today,
      from: lastMonthStart,
      to: lastMonthSameDay,
      ...toUtcRange({ from: lastMonthStart, to: lastMonthSameDay }, timezone),
    };

    // Covers today, this month and last month in one read.
    const credits = await this.spendCredits(userId, currency, {
      startUtc: lastMonthToDate.startUtc,
      endUtc: month.endUtc,
    });

    const [
      monthTotals,
      todayTotals,
      lastMonthTotals,
      monthCategories,
      topPayeeRows,
      recentRows,
      accounts,
      spendGoalRow,
    ] = await Promise.all([
      this.totals(userId, currency, month, credits),
      this.totals(userId, currency, today, credits),
      this.totals(userId, currency, lastMonthToDate, credits),
      this.byCategory(userId, currency, month, credits),
      this.prisma.transaction.findMany({
        where: {
          ...this.baseWhere(userId, currency, month),
          type: TransactionType.EXPENSE,
          payee: { not: null },
        },
        select: { id: true, payee: true, amountMinor: true },
      }),
      this.prisma.transaction.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: HOME_RECENT,
        include: TRANSACTION_INCLUDE,
      }),
      this.accounts.list(userId, false),
      this.safeFindSpendGoal(userId, currency),
    ]);

    const inCurrency = accounts.filter((a) => a.currency === currency);
    let totalBalance = 0n;
    let assets = 0n;
    let liabilities = 0n;
    const byType = new Map<AccountType, { balance: bigint; count: number }>();
    for (const a of inCurrency) {
      const balance = BigInt(a.currentBalanceMinor);
      totalBalance += balance;
      if (balance >= 0n) assets += balance;
      else liabilities -= balance;
      const entry = byType.get(a.type) ?? { balance: 0n, count: 0 };
      entry.balance += balance;
      entry.count += 1;
      byType.set(a.type, entry);
    }

    const m = totalsView(monthTotals);
    const monthNetSpending = monthTotals.expense - monthTotals.refunds;
    const lastNetSpending = lastMonthTotals.expense - lastMonthTotals.refunds;
    const daysElapsed = daysBetween(month.from, month.today) + 1;
    const daysInMonth = daysBetween(month.from, month.to) + 1;
    const avgDaily = divideRounded(
      monthNetSpending > 0n ? monthNetSpending : 0n,
      BigInt(daysElapsed),
    );

    return {
      timezone,
      currency,
      today: formatLocalDate(today.from),
      month: {
        ...this.rangeView(month),
        incomeMinor: m.incomeMinor,
        expenseMinor: m.expenseMinor,
        refundsMinor: m.refundsMinor,
        netSpendingMinor: m.netSpendingMinor,
        netFlowMinor: m.netFlowMinor,
        transferVolumeMinor: m.transferVolumeMinor,
        transactionCount: m.transactionCount,
        /** Share of income kept (net flow ÷ income), or null with no income. */
        savingsRatePercent:
          monthTotals.income > 0n
            ? signedPercentageOf(
                monthTotals.income +
                  monthTotals.refunds +
                  monthTotals.cashback -
                  monthTotals.expense,
                monthTotals.income,
              )
            : null,
      },
      /** Spending pace for the month so far. */
      pace: {
        daysElapsed,
        daysInMonth,
        averageDailySpendMinor: minorToString(avgDaily),
        projectedMonthSpendMinor: minorToString(
          (monthNetSpending > 0n ? monthNetSpending : 0n) +
            avgDaily * BigInt(daysInMonth - daysElapsed),
        ),
      },
      /** The same days of last month, for a like-for-like comparison. */
      lastMonthToDate: {
        ...this.rangeView(lastMonthToDate),
        incomeMinor: minorToString(lastMonthTotals.income),
        netSpendingMinor: minorToString(lastNetSpending),
        /** % change in net spending vs last month to date; null if last month had none. */
        spendingChangePercent:
          lastNetSpending > 0n
            ? signedPercentageOf(
                monthNetSpending - lastNetSpending,
                lastNetSpending,
              )
            : null,
      },
      todaySpending: {
        expenseMinor: minorToString(todayTotals.expense),
        refundsMinor: minorToString(todayTotals.refunds),
        netSpendingMinor: minorToString(
          todayTotals.expense - todayTotals.refunds,
        ),
        transactionCount: todayTotals.count,
      },
      topExpenseCategories: monthCategories.items.slice(0, HOME_TOP_CATEGORIES),
      /** Where the money went this month, by who was paid, net of what came back. */
      topPayees: (() => {
        const undone = new Map<string, bigint>();
        for (const c of credits) {
          if (!c.expenseId) continue;
          undone.set(
            c.expenseId,
            (undone.get(c.expenseId) ?? 0n) + c.amountMinor,
          );
        }
        const byPayee = new Map<string, { sum: bigint; count: number }>();
        for (const r of topPayeeRows) {
          const name = (r.payee ?? '').trim();
          if (!name) continue;
          const prev = byPayee.get(name) ?? { sum: 0n, count: 0 };
          prev.sum += r.amountMinor - (undone.get(r.id) ?? 0n);
          prev.count += 1;
          byPayee.set(name, prev);
        }
        return [...byPayee.entries()]
          .filter(([, stats]) => stats.sum > 0n)
          .sort((a, b) =>
            b[1].sum > a[1].sum ? 1 : b[1].sum < a[1].sum ? -1 : 0,
          )
          .slice(0, HOME_TOP_PAYEES)
          .map(([payee, stats]) => ({
            payee,
            expenseMinor: minorToString(stats.sum),
            transactionCount: stats.count,
          }));
      })(),
      recentTransactions: recentRows.map((row) =>
        serializeTransaction(row),
      ) as TransactionView[],
      accounts: accounts as AccountView[],
      totalBalanceMinor: minorToString(totalBalance),
      /** Net worth across accounts in this currency. */
      balances: {
        totalMinor: minorToString(totalBalance),
        /** Sum of accounts with money in them. */
        assetsMinor: minorToString(assets),
        /** Sum owed on accounts below zero (e.g. credit cards). */
        liabilitiesMinor: minorToString(liabilities),
        byType: ACCOUNT_TYPE_ORDER.filter((t) => byType.has(t)).map((t) => ({
          type: t,
          balanceMinor: minorToString(byType.get(t)!.balance),
          accountCount: byType.get(t)!.count,
        })),
      },
      /** Per-user monthly spending goal analyzed against this month's real net spend. */
      spendGoal: spendGoalRow
        ? analyzeSpendGoal({
            currency: spendGoalRow.currency,
            monthlyLimitMinor: spendGoalRow.monthlyLimitMinor,
            netSpentMinor: monthNetSpending,
            daysElapsed,
            daysInMonth,
            updatedAt: spendGoalRow.updatedAt,
          })
        : null,
    };
  }

  /** Fetch the user's current monthly spend goal + live server-side analysis. */
  async getSpendGoal(
    userId: string,
    timezone: string,
    currency = 'INR',
    now = new Date(),
  ): Promise<{ goal: SpendGoalAnalysisView | null }> {
    const goalRow = await this.safeFindSpendGoal(userId, currency);
    if (!goalRow) return { goal: null };
    return {
      goal: await this.buildSpendGoalAnalysis(userId, timezone, goalRow, now),
    };
  }

  /** Create or update the user's monthly spend goal and return live analysis. */
  async upsertSpendGoal(
    userId: string,
    timezone: string,
    dto: UpsertSpendGoalDto,
    now = new Date(),
  ): Promise<{ goal: SpendGoalAnalysisView }> {
    const currency = dto.currency ?? 'INR';
    const goalRow = await this.prisma.spendGoal.upsert({
      where: { userId_currency: { userId, currency } },
      create: {
        userId,
        currency,
        monthlyLimitMinor: dto.monthlyLimitMinor,
      },
      update: {
        monthlyLimitMinor: dto.monthlyLimitMinor,
      },
    });
    return {
      goal: await this.buildSpendGoalAnalysis(userId, timezone, goalRow, now),
    };
  }

  /** Remove the user's monthly spend goal for a currency (idempotent). */
  async deleteSpendGoal(
    userId: string,
    currency = 'INR',
  ): Promise<{ goal: null }> {
    await this.prisma.spendGoal.deleteMany({
      where: { userId, currency },
    });
    return { goal: null };
  }

  private async safeFindSpendGoal(userId: string, currency: string) {
    try {
      return await this.prisma.spendGoal.findUnique({
        where: { userId_currency: { userId, currency } },
      });
    } catch (err: any) {
      // Tolerate un-migrated table (P2021) so /home remains available during rollout.
      if (err?.code === 'P2021') return null;
      throw err;
    }
  }

  private async buildSpendGoalAnalysis(
    userId: string,
    timezone: string,
    goalRow: {
      currency: string;
      monthlyLimitMinor: bigint;
      updatedAt: Date;
    },
    now: Date,
  ): Promise<SpendGoalAnalysisView> {
    const month = resolveClosedRange({ period: 'THIS_MONTH' }, timezone, {
      defaultPeriod: 'THIS_MONTH',
      maxDays: 31,
      now,
    });
    const monthTotals = await this.totals(
      userId,
      goalRow.currency,
      month,
      await this.spendCredits(userId, goalRow.currency, month),
    );
    const monthNetSpending = monthTotals.expense - monthTotals.refunds;
    const daysElapsed = daysBetween(month.from, month.today) + 1;
    const daysInMonth = daysBetween(month.from, month.to) + 1;

    return analyzeSpendGoal({
      currency: goalRow.currency,
      monthlyLimitMinor: goalRow.monthlyLimitMinor,
      netSpentMinor: monthNetSpending,
      daysElapsed,
      daysInMonth,
      updatedAt: goalRow.updatedAt,
    });
  }

  private rangeView(range: ResolvedRange) {
    return {
      from: formatLocalDate(range.from),
      to: formatLocalDate(range.to),
      startUtc: range.startUtc.toISOString(),
      endUtc: range.endUtc.toISOString(),
    };
  }

  private baseWhere(userId: string, currency: string, range: ResolvedRange) {
    return {
      userId,
      currency,
      deletedAt: null,
      occurredAt: { gte: range.startUtc, lt: range.endUtc },
    };
  }

  /** Every refund/reimbursement part that reduces spending inside the window. */
  private async spendCredits(
    userId: string,
    currency: string,
    range: { startUtc: Date; endUtc: Date },
  ): Promise<SpendCredit[]> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        currency,
        deletedAt: null,
        ...moneyBackTouching(range),
      },
      select: {
        id: true,
        type: true,
        amountMinor: true,
        occurredAt: true,
        categoryId: true,
        relatedTransactionId: true,
      },
    });
    const placements = await placeMoneyBack(this.prisma, userId, rows);
    const credits: SpendCredit[] = [];
    for (const row of rows) {
      const placed = placements.get(row.id);
      const reimbursement = row.type === TransactionType.REIMBURSEMENT;
      if (placed && placed.appliedMinor > 0n) {
        credits.push({
          reimbursement,
          amountMinor: placed.appliedMinor,
          at: placed.expenseAt,
          categoryId: placed.expenseCategoryId,
          expenseId: placed.expenseId,
        });
      }
      const rest = placed ? placed.excessMinor : row.amountMinor;
      if (rest > 0n) {
        credits.push({
          reimbursement,
          amountMinor: rest,
          at: row.occurredAt,
          categoryId: row.categoryId ?? placed?.expenseCategoryId ?? null,
          expenseId: null,
        });
      }
    }
    return credits.filter((c) => c.at >= range.startUtc && c.at < range.endUtc);
  }

  private async totals(
    userId: string,
    currency: string,
    range: ResolvedRange,
    credits: SpendCredit[],
  ): Promise<FlowTotals> {
    const rows = await this.prisma.transaction.groupBy({
      by: ['type', 'adjustmentDirection'],
      where: this.baseWhere(userId, currency, range),
      _sum: { amountMinor: true },
      _count: { _all: true },
    });
    const t = emptyTotals();
    for (const row of rows) {
      const sum = row._sum.amountMinor ?? 0n;
      t.count += row._count._all;
      switch (row.type) {
        case TransactionType.INCOME:
          t.income += sum;
          break;
        case TransactionType.EXPENSE:
          t.expense += sum;
          break;
        case TransactionType.REFUND:
        case TransactionType.REIMBURSEMENT:
          break; // placed by `credits` below
        case TransactionType.CASHBACK:
          t.cashback += sum;
          break;
        case TransactionType.TRANSFER:
          t.transfers += sum;
          break;
        case TransactionType.ADJUSTMENT:
          if (row.adjustmentDirection === AdjustmentDirection.INCREASE)
            t.adjustmentIncrease += sum;
          else t.adjustmentDecrease += sum;
          break;
      }
    }
    for (const c of credits) {
      if (c.at < range.startUtc || c.at >= range.endUtc) continue;
      t.refunds += c.amountMinor;
      if (c.reimbursement) t.reimbursements += c.amountMinor;
    }
    return t;
  }

  /**
   * Net spending per expense category = expenses − money back attributed to it.
   * Money that undoes an expense counts in that expense's category; the rest
   * uses its own category, or is reported as uncategorised when it has none.
   */
  private async byCategory(
    userId: string,
    currency: string,
    range: ResolvedRange,
    credits: SpendCredit[],
  ): Promise<CategoryBreakdown> {
    const rows = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        ...this.baseWhere(userId, currency, range),
        type: TransactionType.EXPENSE,
      },
      _sum: { amountMinor: true },
    });

    const perCategory = new Map<string, { expense: bigint; refunds: bigint }>();
    for (const row of rows) {
      if (!row.categoryId) continue;
      perCategory.set(row.categoryId, {
        expense: row._sum.amountMinor ?? 0n,
        refunds: 0n,
      });
    }
    let uncategorizedRefunds = 0n;
    for (const c of credits) {
      if (c.at < range.startUtc || c.at >= range.endUtc) continue;
      if (!c.categoryId) {
        uncategorizedRefunds += c.amountMinor;
        continue;
      }
      const entry = perCategory.get(c.categoryId) ?? {
        expense: 0n,
        refunds: 0n,
      };
      entry.refunds += c.amountMinor;
      perCategory.set(c.categoryId, entry);
    }

    const categories = await this.prisma.category.findMany({
      where: { id: { in: [...perCategory.keys()] } },
    });
    const positiveTotal = [...perCategory.values()].reduce(
      (sum, e) => (e.expense > e.refunds ? sum + (e.expense - e.refunds) : sum),
      0n,
    );

    const items = categories
      .map((c) => {
        const e = perCategory.get(c.id) ?? { expense: 0n, refunds: 0n };
        const net = e.expense - e.refunds;
        return { c, e, net };
      })
      .sort((a, b) =>
        a.net === b.net
          ? a.c.name.localeCompare(b.c.name)
          : a.net > b.net
            ? -1
            : 1,
      )
      .map(({ c, e, net }) => ({
        categoryId: c.id,
        name: c.name,
        icon: c.icon,
        color: c.color,
        isSystem: c.isSystem,
        isArchived: c.isArchived,
        expenseMinor: minorToString(e.expense),
        refundsMinor: minorToString(e.refunds),
        netSpendingMinor: minorToString(net),
        sharePercent: percentageOf(net, positiveTotal),
      }));

    return { items, uncategorizedRefunds };
  }

  /**
   * Buckets by the user's local calendar using Postgres `AT TIME ZONE`. Every
   * value is a bound parameter; the timezone was validated when it was saved.
   */
  private async series(
    userId: string,
    currency: string,
    range: ResolvedRange,
    groupBy: GroupBy,
    buckets: string[],
    credits: SpendCredit[],
  ): Promise<SeriesPoint[]> {
    const unit = groupBy.toLowerCase();
    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: string; type: string; total: string }>
    >`
      SELECT to_char(date_trunc(${unit}::text, t."occurredAt" AT TIME ZONE ${range.timezone}::text), 'YYYY-MM-DD') AS bucket,
             t."type"::text AS type,
             SUM(t."amountMinor")::text AS total
        FROM "Transaction" t
       WHERE t."userId" = ${userId}::uuid
         AND t."deletedAt" IS NULL
         AND t."currency" = ${currency}
         AND t."occurredAt" >= ${range.startUtc.toISOString()}::timestamptz
         AND t."occurredAt" < ${range.endUtc.toISOString()}::timestamptz
         AND t."type" IN ('INCOME', 'EXPENSE', 'CASHBACK')
       GROUP BY 1, 2`;

    const points = new Map(
      buckets.map((b) => [
        b,
        { income: 0n, expense: 0n, refunds: 0n, cashback: 0n },
      ]),
    );
    for (const row of rows) {
      const point = points.get(row.bucket);
      if (!point) continue;
      const total = BigInt(row.total);
      if (row.type === 'INCOME') point.income += total;
      else if (row.type === 'EXPENSE') point.expense += total;
      else point.cashback += total;
    }
    for (const c of credits) {
      const day = localDateOf(c.at, range.timezone);
      const point = points.get(formatLocalDate(bucketOf(day, groupBy)));
      if (point) point.refunds += c.amountMinor;
    }
    return buckets.map((bucket) => {
      const p = points.get(bucket)!;
      return {
        bucket,
        incomeMinor: minorToString(p.income),
        expenseMinor: minorToString(p.expense),
        refundsMinor: minorToString(p.refunds),
        cashbackMinor: minorToString(p.cashback),
        netSpendingMinor: minorToString(p.expense - p.refunds),
      };
    });
  }
}
