import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { minorToString } from '../../common/money/money';
import {
  addDays,
  DEFAULT_TIMEZONE,
  formatLocalDate,
  isValidTimeZone,
  LocalDate,
  localDateOf,
  parseLocalDate,
  toUtcRange,
} from '../../common/time/local-calendar';
import { PrismaService } from '../../prisma/prisma.service';
import { moneyBackTouching, placeMoneyBack } from '../shared/money-back';
import { InsightsEvidenceQueryDto, InsightsQueryDto } from './insights.dto';
import {
  buildInsightsResponse,
  decodeEvidenceRef,
  inLocalRange,
  INSIGHTS_CALC_VERSION,
  ProjectedEvent,
  projectEvents,
  RawAccountMeta,
  RawInsightsTx,
  resolveInsightsWindow,
  sumTotals,
} from './insights.math';
import {
  EvidenceEntry,
  EvidenceRefPayload,
  EvidenceResponse,
  InsightsPeriod,
  InsightsResponse,
} from './insights.types';

const LOOKBACK_DAYS = 190; // ~6.2 months: covers 12w MAD, repeats, and rolling forecast holdouts
const TX_SELECT = {
  id: true,
  userId: true,
  type: true,
  amountMinor: true,
  currency: true,
  occurredAt: true,
  updatedAt: true,
  deletedAt: true,
  categoryId: true,
  category: {
    select: { id: true, name: true, color: true, icon: true, isArchived: true },
  },
  sourceAccountId: true,
  sourceAccount: {
    select: { id: true, name: true, type: true, isArchived: true },
  },
  destinationAccountId: true,
  destinationAccount: {
    select: { id: true, name: true, type: true, isArchived: true },
  },
  paymentMethod: true,
  payee: true,
  note: true,
  source: true,
  relatedTransactionId: true,
  relatedTransaction: {
    select: {
      id: true,
      payee: true,
      amountMinor: true,
      occurredAt: true,
      deletedAt: true,
      category: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
  },
} as const;

@Injectable()
export class InsightsService {
  private readonly logger = new Logger(InsightsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getInsights(
    userId: string,
    rawTimezone: string | null | undefined,
    query: InsightsQueryDto,
    now = new Date(),
  ): Promise<InsightsResponse> {
    const startMs = Date.now();
    const zoneFallback = !rawTimezone || !isValidTimeZone(rawTimezone);
    const timezone = zoneFallback ? DEFAULT_TIMEZONE : rawTimezone;
    const currency = query.currency ?? 'INR';
    const period: InsightsPeriod = query.period ?? 'MONTH';

    const window = resolveInsightsWindow({
      period,
      anchorDate: query.anchor,
      timezone,
      asOf: now,
    });

    // Bounded lookback covering prior comparison window + MAD/repeat/forecast history
    const historyAnchor = addDays(window.selectedFrom, -LOOKBACK_DAYS);
    const queryFrom =
      window.priorFrom.year < historyAnchor.year ||
      (window.priorFrom.year === historyAnchor.year &&
        window.priorFrom.month < historyAnchor.month) ||
      (window.priorFrom.year === historyAnchor.year &&
        window.priorFrom.month === historyAnchor.month &&
        window.priorFrom.day < historyAnchor.day)
        ? window.priorFrom
        : historyAnchor;

    const { startUtc } = toUtcRange({ from: queryFrom, to: queryFrom }, timezone);
    const endInclusive = addDays(window.observedToExclusive, -1);
    const { endUtc } = toUtcRange(
      { from: endInclusive, to: endInclusive },
      timezone,
    );

    const [txRows, accountsMeta, firstTx, spendGoalRow, revAgg] =
      await Promise.all([
        this.prisma.transaction.findMany({
          where: {
            userId,
            currency,
            deletedAt: null,
            // Plus money that came back later for an expense in the window.
            OR: [
              { occurredAt: { gte: startUtc, lt: endUtc } },
              moneyBackTouching({ startUtc, endUtc }),
            ],
          },
          select: TX_SELECT,
          orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
        }),
        this.prisma.account.findMany({
          where: { userId, currency },
          select: {
            id: true,
            name: true,
            type: true,
            currency: true,
            isArchived: true,
          },
        }),
        this.prisma.transaction.findFirst({
          where: { userId, currency, deletedAt: null },
          orderBy: [{ occurredAt: 'asc' }],
          select: { occurredAt: true },
        }),
        this.safeFindSpendGoal(userId, currency),
        this.prisma.transaction.aggregate({
          where: { userId, currency, deletedAt: null },
          _count: { _all: true },
          _max: { updatedAt: true },
        }),
      ]);

    const rawTransactions = await this.enrichWithLinks(userId, txRows);
    const coverageStart: LocalDate | null = firstTx
      ? localDateOf(firstTx.occurredAt, timezone)
      : null;

    const revision = this.computeRevision({
      userId,
      currency,
      txCount: revAgg._count._all,
      maxTxUpdatedAt: revAgg._max.updatedAt?.toISOString() ?? 'none',
      spendGoalUpdatedAt: spendGoalRow?.updatedAt.toISOString() ?? 'none',
    });

    const response = buildInsightsResponse({
      userId,
      currency,
      timezone,
      zoneFallback,
      period,
      anchorDate: query.anchor,
      asOf: now,
      revision,
      rawTransactions,
      accountsMeta: accountsMeta as RawAccountMeta[],
      coverageStart,
      spendGoalMinor: spendGoalRow?.monthlyLimitMinor ?? null,
    });

    // Privacy-safe diagnostic timing (never logs amounts, payees or user identifiers)
    const elapsedMs = Date.now() - startMs;
    if (elapsedMs > 500) {
      this.logger.warn(
        `Slow insights read: period=${period} rows=${txRows.length} elapsedMs=${elapsedMs}`,
      );
    }

    return response;
  }

  async getEvidence(
    userId: string,
    rawTimezone: string | null | undefined,
    query: InsightsEvidenceQueryDto,
    now = new Date(),
  ): Promise<EvidenceResponse> {
    const ref = decodeEvidenceRef(query.ref, userId);
    if (!ref) {
      throw new BadRequestException({
        errorCode: 'INVALID_EVIDENCE_REF',
        message: 'Invalid or expired evidence reference.',
      });
    }

    const timezone =
      rawTimezone && isValidTimeZone(rawTimezone) ? rawTimezone : DEFAULT_TIMEZONE;
    const fromDate = parseLocalDate(ref.fromInclusive)!;
    const toExclDate = parseLocalDate(ref.toExclusive)!;
    const toInclDate = addDays(toExclDate, -1);
    const utcRange = toUtcRange({ from: fromDate, to: toInclDate }, timezone);

    const [txRows, spendGoalRow, revAgg] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          userId,
          currency: ref.currency,
          deletedAt: null,
          OR: [
            { occurredAt: { gte: utcRange.startUtc, lt: utcRange.endUtc } },
            moneyBackTouching(utcRange),
          ],
        },
        select: {
          ...TX_SELECT,
          refunds: {
            where: { deletedAt: null, type: { in: ['REFUND', 'REIMBURSEMENT'] } },
            select: { id: true, amountMinor: true, occurredAt: true },
          },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      }),
      this.safeFindSpendGoal(userId, ref.currency),
      this.prisma.transaction.aggregate({
        where: { userId, currency: ref.currency, deletedAt: null },
        _count: { _all: true },
        _max: { updatedAt: true },
      }),
    ]);

    const currentRevision = this.computeRevision({
      userId,
      currency: ref.currency,
      txCount: revAgg._count._all,
      maxTxUpdatedAt: revAgg._max.updatedAt?.toISOString() ?? 'none',
      spendGoalUpdatedAt: spendGoalRow?.updatedAt.toISOString() ?? 'none',
    });

    const rawTransactions = await this.enrichWithLinks(userId, txRows);
    const allProjected = projectEvents(rawTransactions, {
      userId,
      currency: ref.currency,
      timezone,
      asOf: now,
    });

    // Money back counts on its expense's day, which may be outside the range.
    const inRange = allProjected.filter((e) =>
      inLocalRange(e.dateObj, fromDate, toExclDate),
    );
    const filtered = this.filterByRef(inRange, ref);
    const totals = sumTotals(filtered);

    // Index refunds by transaction id for linkedRefunds & resultingCostMinor
    const txById = new Map(txRows.map((r) => [r.id, r]));

    // Cursor pagination (offset-encoded base64 for exact order stability within revision)
    const limit = query.limit ?? 30;
    let offset = 0;
    if (query.cursor) {
      const parsedOffset = Number(
        Buffer.from(query.cursor, 'base64url').toString('utf8'),
      );
      if (Number.isInteger(parsedOffset) && parsedOffset >= 0) {
        offset = parsedOffset;
      }
    }

    // A refund larger than its expense is two parts; list it once.
    const byId = new Map<string, ProjectedEvent>();
    for (const e of filtered) {
      const seen = byId.get(e.id);
      byId.set(
        e.id,
        seen ? { ...seen, refundMinor: seen.refundMinor + e.refundMinor } : e,
      );
    }
    const sortedFiltered = [...byId.values()].sort((a, b) => {
      const tDiff = b.occurredAt.getTime() - a.occurredAt.getTime();
      if (tDiff !== 0) return tDiff;
      return b.id.localeCompare(a.id);
    });

    const page = sortedFiltered.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const hasMore = nextOffset < sortedFiltered.length;
    const nextCursor = hasMore
      ? Buffer.from(String(nextOffset), 'utf8').toString('base64url')
      : null;

    const items: EvidenceEntry[] = page.map((e) => {
      const raw = txById.get(e.id);
      const linkedRefunds = (raw?.refunds ?? []).map((r) => ({
        id: r.id,
        localDate: formatLocalDate(localDateOf(r.occurredAt, timezone)),
        amountMinor: minorToString(r.amountMinor),
      }));
      const totalLinkedRefunds = (raw?.refunds ?? []).reduce(
        (s, r) => s + r.amountMinor,
        0n,
      );
      const left = (raw?.amountMinor ?? 0n) - totalLinkedRefunds;
      const resultingCost =
        left <= 0n ? 0n : left < e.purchaseMinor ? left : e.purchaseMinor;
      const refundOfRaw = raw?.relatedTransaction;
      const refundOf = refundOfRaw
        ? {
            id: refundOfRaw.id,
            payee: (refundOfRaw.payee ?? '').trim() || 'Original purchase',
            localDate: formatLocalDate(localDateOf(refundOfRaw.occurredAt, timezone)),
            amountMinor: minorToString(refundOfRaw.amountMinor),
            isDeleted: refundOfRaw.deletedAt !== null,
          }
        : null;

      return {
        id: e.id,
        sourceKind: e.sourceKind,
        sharedExpenseId: e.sharedExpenseId,
        type: e.type,
        localDate: e.localDate,
        receivedLocalDate: e.receivedLocalDate,
        occurredAt: e.occurredAt.toISOString(),
        payee: e.payee,
        note: e.note,
        categoryKey: e.categoryKey,
        categoryLabel: e.categoryLabel,
        accountKey: e.accountKey,
        accountLabel: e.accountLabel,
        paymentMethod: e.paymentMethod,
        contributionMinor: minorToString(e.purchaseMinor - e.refundMinor),
        purchaseMinor: minorToString(e.purchaseMinor),
        refundMinor: minorToString(e.refundMinor),
        incomeMinor: minorToString(e.incomeMinor),
        originalTotalMinor: e.originalTotalMinor
          ? minorToString(e.originalTotalMinor)
          : null,
        refundOf,
        linkedRefunds,
        resultingCostMinor:
          e.purchaseMinor > 0n && linkedRefunds.length > 0
            ? minorToString(resultingCost)
            : null,
      };
    });

    return {
      revision: currentRevision,
      stale: currentRevision !== ref.revision,
      currency: ref.currency,
      scope: ref.scope,
      metric: ref.metric,
      filterLabel: this.buildFilterLabel(ref, filtered),
      range: {
        fromInclusive: ref.fromInclusive,
        toExclusive: ref.toExclusive,
        label:
          ref.fromInclusive === formatLocalDate(toInclDate)
            ? ref.fromInclusive
            : `${ref.fromInclusive} to ${formatLocalDate(toInclDate)}`,
      },
      totals: {
        purchasesMinor: totals.purchasesMinor,
        refundsMinor: totals.refundsMinor,
        netSpendMinor: totals.netSpendMinor,
        purchaseCount: totals.purchaseCount,
        refundCount: totals.refundCount,
        incomeMinor: minorToString(totals.income),
      },
      items,
      nextCursor,
      hasMore,
    };
  }

  private async enrichWithLinks(
    userId: string,
    txRows: Array<{
      id: string;
      userId: string;
      type: any;
      amountMinor: bigint;
      currency: string;
      occurredAt: Date;
      deletedAt: Date | null;
      categoryId: string | null;
      category: { id: string; name: string; color: string | null; icon: string | null; isArchived: boolean } | null;
      sourceAccountId: string | null;
      sourceAccount: { id: string; name: string; type: any; isArchived: boolean } | null;
      destinationAccountId: string | null;
      destinationAccount: { id: string; name: string; type: any; isArchived: boolean } | null;
      paymentMethod: string | null;
      payee: string | null;
      note: string | null;
      source?: string;
      relatedTransactionId: string | null;
      relatedTransaction: {
        id: string;
        payee: string | null;
        amountMinor: bigint;
        occurredAt: Date;
        deletedAt: Date | null;
        category: { id: string; name: string; color: string | null; icon: string | null } | null;
      } | null;
    }>,
  ): Promise<RawInsightsTx[]> {
    if (txRows.length === 0) return [];
    const txIds = txRows.map((r) => r.id);

    const [links, placements] = await Promise.all([
      this.prisma.personalExpenseLink.findMany({
        where: { userId, transactionId: { in: txIds } },
        select: {
          transactionId: true,
          sharedExpenseId: true,
          linkRole: true,
        },
      }),
      placeMoneyBack(this.prisma, userId, txRows),
    ]);
    const linkByTx = new Map(links.map((l) => [l.transactionId, l]));

    const sharedIds = [
      ...new Set(
        links
          .map((l) => l.sharedExpenseId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const sharedMap = new Map<
      string,
      {
        title: string;
        totalAmountMinor: bigint;
        currency: string;
        isDeleted: boolean;
        ownShareMinor: bigint | null;
      }
    >();

    if (sharedIds.length > 0) {
      const userKey = `u:${userId}`;
      const sharedRows = await this.prisma.sharedExpense.findMany({
        where: { id: { in: sharedIds } },
        select: {
          id: true,
          title: true,
          totalAmountMinor: true,
          currency: true,
          isDeleted: true,
          splits: {
            where: { participantKey: userKey },
            select: { owedAmountMinor: true },
          },
        },
      });
      for (const s of sharedRows) {
        sharedMap.set(s.id, {
          title: s.title,
          totalAmountMinor: s.totalAmountMinor,
          currency: s.currency,
          isDeleted: s.isDeleted,
          ownShareMinor: s.splits[0]?.owedAmountMinor ?? null,
        });
      }
    }

    return txRows.map((r) => {
      // Rows the app recorded automatically from group activity are real cash
      // movements (what you paid, what came back), already netted by their
      // linked reimbursements. Treat them as ordinary personal entries.
      const link = r.source === 'SYSTEM' ? undefined : linkByTx.get(r.id);
      const shared = link?.sharedExpenseId
        ? sharedMap.get(link.sharedExpenseId)
        : undefined;
      return {
        id: r.id,
        userId: r.userId,
        type: r.type,
        amountMinor: r.amountMinor,
        currency: r.currency,
        occurredAt: r.occurredAt,
        deletedAt: r.deletedAt,
        categoryId: r.categoryId,
        categoryName: r.category?.name ?? null,
        categoryColor: r.category?.color ?? null,
        categoryIcon: r.category?.icon ?? null,
        categoryArchived: r.category?.isArchived ?? false,
        sourceAccountId: r.sourceAccountId,
        sourceAccountName: r.sourceAccount?.name ?? null,
        sourceAccountType: r.sourceAccount?.type ?? null,
        sourceAccountArchived: r.sourceAccount?.isArchived ?? false,
        destinationAccountId: r.destinationAccountId,
        destinationAccountName: r.destinationAccount?.name ?? null,
        destinationAccountType: r.destinationAccount?.type ?? null,
        destinationAccountArchived: r.destinationAccount?.isArchived ?? false,
        paymentMethod: r.paymentMethod,
        payee: r.payee,
        note: r.note,
        relatedTransactionId: r.relatedTransactionId,
        appliedMinor: placements.get(r.id)?.appliedMinor ?? null,
        relatedOccurredAt: placements.get(r.id)?.expenseAt ?? null,
        relatedCategoryId: r.relatedTransaction?.category?.id ?? null,
        relatedCategoryName: r.relatedTransaction?.category?.name ?? null,
        relatedCategoryColor: r.relatedTransaction?.category?.color ?? null,
        relatedCategoryIcon: r.relatedTransaction?.category?.icon ?? null,
        linkRole: link?.linkRole ?? null,
        sharedExpenseId: link?.sharedExpenseId ?? null,
        sharedOwnShareMinor: shared?.ownShareMinor ?? null,
        sharedOriginalTotalMinor: shared?.totalAmountMinor ?? null,
        sharedTitle: shared?.title ?? null,
        sharedDeleted: shared?.isDeleted ?? false,
        sharedCurrency: shared?.currency ?? null,
      };
    });
  }

  private filterByRef(
    events: ProjectedEvent[],
    ref: EvidenceRefPayload,
  ): ProjectedEvent[] {
    let out = events;
    if (ref.scope === 'ACCOUNT' && ref.filterKey) {
      out = out.filter((e) => e.accountKey === ref.filterKey);
    } else if (ref.scope === 'CATEGORY' && ref.filterKey) {
      out = out.filter((e) => e.categoryKey === ref.filterKey);
    } else if (ref.scope === 'REPEAT' && ref.filterKey) {
      out = out.filter((e) => {
        const mKey = e.payee.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        return `${mKey}::${e.categoryKey}` === ref.filterKey;
      });
    } else if (ref.scope === 'PURCHASES') {
      out = out.filter((e) => e.purchaseMinor > 0n);
    } else if (ref.scope === 'REFUNDS') {
      out = out.filter((e) => e.refundMinor > 0n);
    } else if (ref.scope === 'INCOME') {
      out = out.filter((e) => e.incomeMinor > 0n);
    } else if (ref.scope === 'TRANSFERS') {
      out = out.filter((e) => e.transferMinor > 0n);
    }

    if (ref.metric === 'PURCHASES') out = out.filter((e) => e.purchaseMinor > 0n);
    else if (ref.metric === 'REFUNDS') out = out.filter((e) => e.refundMinor > 0n);
    else if (ref.metric === 'INCOME') out = out.filter((e) => e.incomeMinor > 0n);
    else if (ref.metric === 'TRANSFERS') out = out.filter((e) => e.transferMinor > 0n);
    else if (ref.metric === 'NET' || ref.metric === 'ALL') {
      out = out.filter((e) => e.purchaseMinor > 0n || e.refundMinor > 0n);
    }
    return out;
  }

  private buildFilterLabel(
    ref: EvidenceRefPayload,
    filtered: ProjectedEvent[],
  ): string {
    if (ref.scope === 'ACCOUNT') return filtered[0]?.accountLabel ?? 'Account';
    if (ref.scope === 'CATEGORY') return filtered[0]?.categoryLabel ?? 'Category';
    if (ref.scope === 'REPEAT') return filtered[0]?.payee ?? 'Repeat payment';
    if (ref.scope === 'DAY') return ref.fromInclusive;
    if (ref.metric === 'PURCHASES' || ref.scope === 'PURCHASES') return 'Purchases';
    if (ref.metric === 'REFUNDS' || ref.scope === 'REFUNDS') return 'Refunds';
    if (ref.metric === 'INCOME' || ref.scope === 'INCOME') return 'Income';
    if (ref.metric === 'TRANSFERS' || ref.scope === 'TRANSFERS') return 'Transfers';
    return 'All spending entries';
  }

  private computeRevision(params: {
    userId: string;
    currency: string;
    txCount: number;
    maxTxUpdatedAt: string;
    spendGoalUpdatedAt: string;
  }): string {
    return createHash('sha256')
      .update(
        `${INSIGHTS_CALC_VERSION}|${params.userId}|${params.currency}|${params.txCount}|${params.maxTxUpdatedAt}|${params.spendGoalUpdatedAt}`,
      )
      .digest('hex')
      .slice(0, 16);
  }

  private async safeFindSpendGoal(userId: string, currency: string) {
    try {
      return await this.prisma.spendGoal.findUnique({
        where: { userId_currency: { userId, currency } },
      });
    } catch (err: any) {
      if (err?.code === 'P2021') return null;
      throw err;
    }
  }
}
