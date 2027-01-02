import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import {
  Account,
  PaymentMethod,
  PersonalLinkRole,
  Prisma,
  Transaction,
  TransactionSource,
  TransactionType,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { PrismaService } from '../../prisma/prisma.service';
import {
  addDays,
  formatLocalDate,
  localDateOf,
  resolvePeriod,
  toUtcRange,
} from '../../common/time/local-calendar';
import { resolveOpenRange } from '../shared/date-range';
import { LedgerErrors } from '../shared/ledger-errors';
import { notHiddenBy, visibleTo } from '../categories/categories.service';
import { PAYMENT_RULES, isMethodAllowed } from '../shared/payment-rules';
import {
  buildDraft,
  expectedCategoryType,
  fingerprintDraft,
  inputFromStored,
  mergePatch,
  MONEY_BACK_TYPES,
  PAYEE_REQUIRED,
  paymentAccountId,
  SPEND_REDUCING_TYPES,
  TransactionDraft,
  TransactionInput,
} from './transaction-rules';
import {
  afterCursor,
  decodeCursor,
  encodeCursor,
  orderByFor,
} from './transaction-query';
import {
  serializeTransaction,
  SharedOriginRef,
  TRANSACTION_INCLUDE,
  TransactionView,
  TransactionWithRelations,
} from './transaction.serializer';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
  TransactionSort,
  UpdateTransactionDto,
} from './transactions.dto';

type Tx = Prisma.TransactionClient;

const EARLIEST_OCCURRED_AT = new Date('2000-01-01T00:00:00Z');
/** Allow a day of clock skew / time-zone slop for "now" entries. */
const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 25;
const RECENT_MAX_ITEMS = 300;
/** Newest rows scanned for a text search (payee/note are encrypted at rest). */
const SEARCH_SCAN_LIMIT = 5000;

export interface CreateResult {
  transaction: TransactionView;
  /** true when this request was a retry of an already-recorded transaction. */
  replayed: boolean;
  /** Multi-payment entries: every row of the entry (transaction is the first). */
  entry?: TransactionView[];
}

/** Options for server-side callers (e.g. mirroring group activity). */
export interface CreateOptions {
  source?: TransactionSource;
  /** Groups rows recorded together (e.g. one reimbursement split across expenses). */
  entryGroupId?: string;
}

/** Fields that describe the purchase as a whole; edits apply to every row of an entry. */
const ENTRY_SHARED_FIELDS = [
  'payee',
  'note',
  'categoryId',
  'occurredAt',
] as const;

/**
 * Splits `total` across `weights` in proportion, exactly (largest remainder),
 * never giving a part more than its own weight.
 */
export function allocateProportionally(
  total: bigint,
  weights: bigint[],
): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum <= 0n || total <= 0n) return weights.map(() => 0n);
  const capped = total > sum ? sum : total;
  const parts = weights.map((w) => (capped * w) / sum);
  const remainders = weights.map((w, i) => ({
    i,
    r: (capped * w) % sum,
  }));
  let left = capped - parts.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left <= 0n) break;
    if (parts[i] < weights[i]) {
      parts[i] += 1n;
      left -= 1n;
    }
  }
  return parts;
}

export interface TransactionPage {
  items: TransactionView[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface RecentDay {
  date: string;
  label: 'TODAY' | 'YESTERDAY' | 'TWO_DAYS_AGO';
  items: TransactionView[];
}

function parseOccurredAt(
  value: string | undefined,
  now = new Date(),
): Date | undefined {
  if (value === undefined) return undefined;
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    date < EARLIEST_OCCURRED_AT ||
    date.getTime() > now.getTime() + MAX_FUTURE_MS
  ) {
    throw new BadRequestException({
      errorCode: 'INVALID_OCCURRED_AT',
      message:
        'occurredAt must be a real date between 2000-01-01 and tomorrow.',
    });
  }
  return date;
}

/** The stored counterpart of paymentAccountId(). */
function paymentAccountIdOf(t: Transaction): string | null {
  return t.type === TransactionType.EXPENSE ||
    t.type === TransactionType.TRANSFER
    ? t.sourceAccountId
    : t.type === TransactionType.INCOME || MONEY_BACK_TYPES.has(t.type)
      ? t.destinationAccountId
      : null;
}

/** Types whose money arrives in destinationAccountId. */
function isInflow(type: TransactionType): boolean {
  return type === TransactionType.INCOME || MONEY_BACK_TYPES.has(type);
}

function isClientIdConflict(err: unknown): boolean {
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) ||
    err.code !== 'P2002'
  ) {
    return false;
  }
  const target = err.meta?.target;
  const text = Array.isArray(target)
    ? target.join(',')
    : typeof target === 'string'
      ? target
      : '';
  return text.includes('clientTransactionId');
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- create

  /**
   * Idempotent create. The (userId, clientTransactionId) unique index is the
   * arbiter: a retry — sequential or concurrent — never inserts a second row.
   * Same key + same content → the original is returned (replayed = true).
   * Same key + different content → 409 IDEMPOTENCY_KEY_REUSED.
   */
  async create(
    userId: string,
    dto: CreateTransactionDto,
    options: CreateOptions = {},
  ): Promise<CreateResult> {
    if (dto.type === TransactionType.ADJUSTMENT) {
      throw LedgerErrors.adjustmentsRetired();
    }
    if (dto.payments !== undefined) {
      return this.createEntry(userId, dto, options);
    }
    const draft = buildDraft({
      type: dto.type,
      ...(await this.canonicalFields(userId, dto.type, dto)),
    });
    if (PAYEE_REQUIRED.has(draft.type) && !draft.payee) {
      throw LedgerErrors.payeeRequired(draft.type as 'EXPENSE' | 'INCOME');
    }
    const fingerprint = fingerprintDraft(draft);

    const prior = await this.findByClientId(userId, dto.clientTransactionId);
    if (prior) return this.replay(prior, fingerprint);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const resolved = await this.resolveReferences(tx, userId, draft, null);
        return tx.transaction.create({
          data: {
            userId,
            ...draft,
            categoryId: resolved.categoryId,
            paymentMethod: resolved.paymentMethod,
            paymentInstrumentId: resolved.paymentInstrumentId,
            currency: resolved.currency,
            clientTransactionId: dto.clientTransactionId,
            requestFingerprint: fingerprint,
            ...(options.source ? { source: options.source } : {}),
            ...(options.entryGroupId
              ? { entryGroupId: options.entryGroupId }
              : {}),
          },
          include: TRANSACTION_INCLUDE,
        });
      });
      return {
        transaction: (await this.serializeMany(userId, [created]))[0],
        replayed: false,
      };
    } catch (err) {
      if (isClientIdConflict(err)) {
        const winner = await this.findByClientId(
          userId,
          dto.clientTransactionId,
        );
        if (winner) return this.replay(winner, fingerprint);
      }
      throw err;
    }
  }

  /**
   * One purchase paid from several accounts (or one income received into
   * several). Each part becomes a complete single-account row, so balances,
   * filters and reports keep working unchanged; the rows share entryGroupId
   * and are edited, deleted and restored together.
   */
  private async createEntry(
    userId: string,
    dto: CreateTransactionDto,
    options: CreateOptions,
  ): Promise<CreateResult> {
    const payments = dto.payments ?? [];
    if (
      dto.type !== TransactionType.EXPENSE &&
      dto.type !== TransactionType.INCOME
    ) {
      throw LedgerErrors.invalidPayments(
        'Only an expense or income can be split across accounts.',
      );
    }
    if (dto.clientTransactionId.length > 60) {
      throw LedgerErrors.invalidPayments(
        'clientTransactionId must be at most 60 characters for a multi-payment entry.',
      );
    }
    const total = this.checkedPaymentsTotal(dto);

    const shared = await this.canonicalFields(userId, dto.type, {
      ...dto,
      amountMinor: total,
      amount: undefined,
    });
    const isExpense = dto.type === TransactionType.EXPENSE;
    const expectedParts =
      isExpense && shared.expectedReimbursementMinor
        ? allocateProportionally(
            shared.expectedReimbursementMinor > total
              ? total
              : shared.expectedReimbursementMinor,
            payments.map((p) => p.amountMinor),
          )
        : payments.map(() => 0n);
    if (
      isExpense &&
      shared.expectedReimbursementMinor &&
      shared.expectedReimbursementMinor > total
    ) {
      throw LedgerErrors.invalidShape(
        'You cannot expect back more than you spent.',
        {
          fieldErrors: [
            {
              field: 'expectedReimbursementMinor',
              message: 'You cannot expect back more than you spent.',
            },
          ],
        },
      );
    }

    const drafts = payments.map((p, i) =>
      buildDraft({
        type: dto.type,
        ...shared,
        amountMinor: p.amountMinor,
        sourceAccountId: isExpense ? p.accountId : undefined,
        destinationAccountId: isExpense ? undefined : p.accountId,
        paymentMethod: p.paymentMethod ?? null,
        paymentInstrumentId: p.paymentInstrumentId ?? null,
        expectedReimbursementMinor:
          expectedParts[i] > 0n ? expectedParts[i] : null,
      }),
    );
    if (PAYEE_REQUIRED.has(dto.type) && !drafts[0].payee) {
      throw LedgerErrors.payeeRequired(dto.type as 'EXPENSE' | 'INCOME');
    }
    const fingerprint = createHash('sha256')
      .update(drafts.map(fingerprintDraft).join('|'))
      .digest('hex');

    const prior = await this.findByClientId(userId, dto.clientTransactionId);
    if (prior) return this.replayEntry(userId, prior, fingerprint);

    try {
      const rows = await this.prisma.$transaction(async (tx) => {
        const entryGroupId = randomUUID();
        const created: TransactionWithRelations[] = [];
        for (const [i, draft] of drafts.entries()) {
          const resolved = await this.resolveReferences(
            tx,
            userId,
            draft,
            null,
          );
          created.push(
            await tx.transaction.create({
              data: {
                userId,
                ...draft,
                categoryId: resolved.categoryId,
                paymentMethod: resolved.paymentMethod,
                paymentInstrumentId: resolved.paymentInstrumentId,
                currency: resolved.currency,
                clientTransactionId:
                  i === 0
                    ? dto.clientTransactionId
                    : `${dto.clientTransactionId}-p${i + 1}`,
                requestFingerprint: fingerprint,
                entryGroupId,
                ...(options.source ? { source: options.source } : {}),
              },
              include: TRANSACTION_INCLUDE,
            }),
          );
        }
        const currencies = new Set(created.map((r) => r.currency));
        if (currencies.size !== 1) throw LedgerErrors.currencyMismatch();
        return created;
      });
      const views = await this.serializeMany(userId, rows);
      return { transaction: views[0], replayed: false, entry: views };
    } catch (err) {
      if (isClientIdConflict(err)) {
        const winner = await this.findByClientId(
          userId,
          dto.clientTransactionId,
        );
        if (winner) return this.replayEntry(userId, winner, fingerprint);
      }
      throw err;
    }
  }

  /** Validates the parts of a multi-account entry and returns their sum. */
  private checkedPaymentsTotal(
    dto: CreateTransactionDto | UpdateTransactionDto,
  ): bigint {
    const payments = dto.payments ?? [];
    if (
      dto.sourceAccountId !== undefined ||
      dto.destinationAccountId !== undefined ||
      dto.accountId !== undefined ||
      dto.paymentMethod !== undefined ||
      dto.paymentInstrumentId !== undefined
    ) {
      throw LedgerErrors.invalidPayments(
        'When paying from several accounts, put each account inside payments.',
      );
    }
    const total = payments.reduce((sum, p) => sum + p.amountMinor, 0n);
    const stated =
      dto.amountMinor ??
      (dto.amount !== undefined
        ? BigInt(Math.round(dto.amount * 100))
        : undefined);
    if (stated !== undefined && stated !== total) {
      throw LedgerErrors.invalidPayments(
        `The parts add up to ${minorToString(total)}, not ${minorToString(stated)}.`,
      );
    }
    const seen = new Set<string>();
    for (const p of payments) {
      const key = `${p.accountId}:${p.paymentInstrumentId ?? p.paymentMethod ?? ''}`;
      if (seen.has(key)) {
        throw LedgerErrors.invalidPayments(
          'The same account and payment method appear twice. Combine them into one part.',
        );
      }
      seen.add(key);
    }
    return total;
  }

  private async replayEntry(
    userId: string,
    first: TransactionWithRelations & { requestFingerprint: string },
    fingerprint: string,
  ): Promise<CreateResult> {
    if (first.requestFingerprint !== fingerprint || !first.entryGroupId) {
      throw LedgerErrors.idempotencyKeyReused();
    }
    const rows = await this.prisma.transaction.findMany({
      where: { userId, entryGroupId: first.entryGroupId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: TRANSACTION_INCLUDE,
    });
    const views = await this.serializeMany(userId, rows);
    const head = views.find((v) => v.id === first.id) ?? views[0];
    return { transaction: head, replayed: true, entry: views };
  }

  /**
   * Serializes rows and, in one batched lookup, says which ones the app
   * recorded from group or friend activity (and for what).
   */
  async serializeMany(
    userId: string,
    rows: TransactionWithRelations[],
  ): Promise<TransactionView[]> {
    if (rows.length === 0) return [];
    const links = await this.prisma.personalExpenseLink.findMany({
      where: { userId, transactionId: { in: rows.map((r) => r.id) } },
    });
    if (links.length === 0) return rows.map((r) => serializeTransaction(r));

    const expenseIds = [
      ...new Set(links.map((l) => l.sharedExpenseId).filter(Boolean)),
    ] as string[];
    const settlementIds = [
      ...new Set(links.map((l) => l.settlementId).filter(Boolean)),
    ] as string[];
    const [expenses, settlements] = await Promise.all([
      expenseIds.length
        ? this.prisma.sharedExpense.findMany({
            where: { id: { in: expenseIds } },
            select: {
              id: true,
              title: true,
              groupId: true,
              directPairKey: true,
              group: { select: { name: true } },
              splits: {
                where: { userId },
                select: { owedAmountMinor: true },
              },
            },
          })
        : Promise.resolve([]),
      settlementIds.length
        ? this.prisma.settlement.findMany({
            where: { id: { in: settlementIds } },
            select: {
              id: true,
              groupId: true,
              payerUserId: true,
              recipientUserId: true,
              cashPayerUserId: true,
              cashRecipientUserId: true,
              group: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
    ]);
    const counterpartIds = new Set<string>();
    for (const e of expenses) {
      if (!e.groupId && e.directPairKey) {
        for (const id of e.directPairKey.split(':')) {
          if (id !== userId) counterpartIds.add(id);
        }
      }
    }
    for (const st of settlements) {
      const payer = st.cashPayerUserId ?? st.payerUserId;
      const recipient = st.cashRecipientUserId ?? st.recipientUserId;
      const other = payer === userId ? recipient : payer;
      if (other) counterpartIds.add(other);
    }
    const people = counterpartIds.size
      ? await this.prisma.user.findMany({
          where: { id: { in: [...counterpartIds] } },
          select: { id: true, displayName: true },
        })
      : [];
    const nameOf = new Map(people.map((p) => [p.id, p.displayName]));
    const expenseById = new Map(expenses.map((e) => [e.id, e]));
    const settlementById = new Map(settlements.map((st) => [st.id, st]));

    const originOf = new Map<string, SharedOriginRef>();
    for (const l of links) {
      if (l.sharedExpenseId) {
        const e = expenseById.get(l.sharedExpenseId);
        const other = e?.directPairKey?.split(':').find((id) => id !== userId);
        originOf.set(l.transactionId, {
          kind: 'SHARED_EXPENSE',
          role: l.linkRole,
          sharedExpenseId: l.sharedExpenseId,
          settlementId: null,
          groupId: e?.groupId ?? null,
          groupName: e?.group?.name ?? null,
          counterpartyName:
            !e?.groupId && other ? (nameOf.get(other) ?? null) : null,
          title: e?.title ?? null,
          yourShareMinor: e
            ? minorToString(
                e.splits.reduce((sum, sp) => sum + sp.owedAmountMinor, 0n),
              )
            : null,
        });
      } else if (l.settlementId) {
        const st = settlementById.get(l.settlementId);
        const payer = st ? (st.cashPayerUserId ?? st.payerUserId) : null;
        const recipient = st
          ? (st.cashRecipientUserId ?? st.recipientUserId)
          : null;
        const other = payer === userId ? recipient : payer;
        originOf.set(l.transactionId, {
          kind: 'SETTLEMENT',
          role: l.linkRole,
          sharedExpenseId: null,
          settlementId: l.settlementId,
          groupId: st?.groupId ?? null,
          groupName: st?.group?.name ?? null,
          counterpartyName: other ? (nameOf.get(other) ?? null) : null,
          title: null,
          yourShareMinor: null,
        });
      }
    }
    return rows.map((r) => serializeTransaction(r, originOf.get(r.id) ?? null));
  }

  /**
   * Maps a create/update body (canonical fields plus legacy aliases) onto the
   * ledger's canonical input. `undefined` = not sent, `null` = clear. The
   * canonical field always wins over its alias. A category *name* is only a
   * fallback for clients that do not hold ids, and must match one of the
   * user's active categories exactly — it never silently picks another.
   */
  private async canonicalFields(
    userId: string,
    type: TransactionType,
    dto: CreateTransactionDto | UpdateTransactionDto,
  ): Promise<Omit<TransactionInput, 'type'>> {
    const pick = <T>(canonical: T | undefined, alias: T | undefined) =>
      canonical !== undefined ? canonical : alias;

    let categoryId = dto.categoryId;
    if (categoryId === undefined && dto.category) {
      const expected = expectedCategoryType(type);
      const match = expected
        ? await this.prisma.category.findFirst({
            where: {
              AND: [
                visibleTo(userId),
                notHiddenBy(userId),
                {
                  type: expected,
                  isArchived: false,
                  name: { equals: dto.category, mode: 'insensitive' },
                },
              ],
            },
            orderBy: { isSystem: 'asc' },
            select: { id: true },
          })
        : null;
      if (match) categoryId = match.id;
      else if (
        type === TransactionType.EXPENSE ||
        type === TransactionType.INCOME
      )
        throw LedgerErrors.categoryNotFound();
    }

    const isAdjustment = type === TransactionType.ADJUSTMENT;
    // `accountId` is the ADJUSTMENT field; older clients also send it as the
    // single account of other types, so map it where it is unambiguous.
    const sourceAccountId = pick(
      dto.sourceAccountId,
      type === TransactionType.EXPENSE || type === TransactionType.TRANSFER
        ? dto.accountId
        : undefined,
    );
    const destinationAccountId = pick(
      dto.destinationAccountId,
      isInflow(type) ? dto.accountId : undefined,
    );

    return {
      amountMinor:
        dto.amountMinor ??
        (dto.amount !== undefined
          ? BigInt(Math.round(dto.amount * 100))
          : undefined),
      occurredAt: parseOccurredAt(pick(dto.occurredAt, dto.incurredAt)),
      categoryId,
      // For ADJUSTMENT only the canonical fields pass through, so the type
      // rules can reject them instead of them being silently dropped.
      sourceAccountId: isAdjustment ? dto.sourceAccountId : sourceAccountId,
      destinationAccountId: isAdjustment
        ? dto.destinationAccountId
        : destinationAccountId,
      accountId: isAdjustment ? dto.accountId : undefined,
      direction: pick(dto.direction, dto.adjustmentDirection ?? undefined),
      paymentMethod: dto.paymentMethod,
      paymentInstrumentId: dto.paymentInstrumentId,
      payee: pick(dto.payee, dto.merchant),
      note: pick(dto.note, pick(dto.reason, dto.notes)),
      relatedTransactionId: pick(
        dto.relatedTransactionId,
        dto.originalTransactionId,
      ),
      expectedReimbursementMinor: dto.expectedReimbursementMinor,
    };
  }

  private async findByClientId(userId: string, clientTransactionId: string) {
    return this.prisma.transaction.findUnique({
      where: { userId_clientTransactionId: { userId, clientTransactionId } },
      include: TRANSACTION_INCLUDE,
    });
  }

  private replay(
    existing: Prisma.TransactionGetPayload<{
      include: typeof TRANSACTION_INCLUDE;
    }>,
    fingerprint: string,
  ): CreateResult {
    if (existing.requestFingerprint !== fingerprint) {
      throw LedgerErrors.idempotencyKeyReused();
    }
    return { transaction: serializeTransaction(existing), replayed: true };
  }

  // ---------------------------------------------------------------- read

  async get(
    userId: string,
    id: string,
  ): Promise<TransactionView & { entryRows?: TransactionView[] }> {
    const t = await this.prisma.transaction.findFirst({
      where: { id, userId },
      include: TRANSACTION_INCLUDE,
    });
    if (!t) throw LedgerErrors.transactionNotFound();
    if (!t.entryGroupId) return (await this.serializeMany(userId, [t]))[0];
    const rows = await this.prisma.transaction.findMany({
      where: { userId, entryGroupId: t.entryGroupId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: TRANSACTION_INCLUDE,
    });
    const views = await this.serializeMany(userId, rows);
    const head = views.find((v) => v.id === t.id)!;
    return { ...head, entryRows: views };
  }

  async list(
    userId: string,
    timezone: string,
    q: ListTransactionsQueryDto,
  ): Promise<TransactionPage> {
    const sort: TransactionSort = q.sort ?? 'NEWEST';
    const limit = q.limit ?? DEFAULT_PAGE_SIZE;
    if (
      q.minAmount !== undefined &&
      q.maxAmount !== undefined &&
      q.minAmount > q.maxAmount
    ) {
      throw new BadRequestException({
        errorCode: 'VALIDATION_ERROR',
        message: 'minAmount must not exceed maxAmount.',
      });
    }
    const range = resolveOpenRange(q, timezone);

    const and: Prisma.TransactionWhereInput[] = [];
    if (range.startUtc || range.endUtc) {
      and.push({
        occurredAt: {
          ...(range.startUtc ? { gte: range.startUtc } : {}),
          ...(range.endUtc ? { lt: range.endUtc } : {}),
        },
      });
    }
    if (q.type?.length) and.push({ type: { in: q.type } });
    if (q.categoryIds?.length) and.push({ categoryId: { in: q.categoryIds } });
    const accountIds = [
      ...(q.accountIds ?? []),
      ...[q.accountId, q.sourceAccountId, q.destinationAccountId].filter(
        (v): v is string => Boolean(v),
      ),
    ];
    if (accountIds.length) {
      and.push({
        OR: [
          { sourceAccountId: { in: accountIds } },
          { destinationAccountId: { in: accountIds } },
        ],
      });
    }
    const paymentMethods = [
      ...(q.paymentMethods ?? []),
      ...(q.paymentMethod ? [q.paymentMethod] : []),
    ];
    if (paymentMethods.length)
      and.push({ paymentMethod: { in: paymentMethods } });
    if (q.paymentInstrumentIds?.length)
      and.push({ paymentInstrumentId: { in: q.paymentInstrumentIds } });
    if (q.minAmount !== undefined || q.maxAmount !== undefined) {
      and.push({
        amountMinor: {
          ...(q.minAmount !== undefined ? { gte: q.minAmount } : {}),
          ...(q.maxAmount !== undefined ? { lte: q.maxAmount } : {}),
        },
      });
    }
    if (q.search) {
      // payee and note are encrypted at rest (random IV), so SQL cannot match
      // them. Narrow with every other filter in SQL, match the decrypted text
      // here, then page over the matching ids. Bounded to the newest rows.
      const needle = q.search.toLocaleLowerCase();
      const candidates = await this.prisma.transaction.findMany({
        where: { userId, deletedAt: null, AND: [...and] },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: SEARCH_SCAN_LIMIT,
        select: {
          id: true,
          payee: true,
          note: true,
          category: { select: { name: true } },
        },
      });
      const ids = candidates
        .filter((c) =>
          [c.payee, c.note, c.category?.name].some(
            (v) =>
              typeof v === 'string' && v.toLocaleLowerCase().includes(needle),
          ),
        )
        .map((c) => c.id);
      and.push({ id: { in: ids } });
    }
    if (q.cursor) and.push(afterCursor(sort, decodeCursor(q.cursor, sort)));

    const rows = await this.prisma.transaction.findMany({
      where: { userId, deletedAt: null, AND: and },
      orderBy: orderByFor(sort),
      take: limit + 1,
      include: TRANSACTION_INCLUDE,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    return {
      items: await this.serializeMany(userId, page),
      nextCursor: hasMore && last ? encodeCursor(sort, last) : null,
      hasMore,
    };
  }

  /** Today, yesterday and the day before, as local calendar days in `timezone`. */
  async recent(
    userId: string,
    timezone: string,
    now = new Date(),
  ): Promise<{ timezone: string; days: RecentDay[]; truncated: boolean }> {
    const today = localDateOf(now, timezone);
    const { startUtc, endUtc } = toUtcRange(
      resolvePeriod('LAST_3_DAYS', today),
      timezone,
    );
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        deletedAt: null,
        occurredAt: { gte: startUtc, lt: endUtc },
      },
      orderBy: orderByFor('NEWEST'),
      take: RECENT_MAX_ITEMS + 1,
      include: TRANSACTION_INCLUDE,
    });
    const truncated = rows.length > RECENT_MAX_ITEMS;
    const labels: RecentDay['label'][] = ['TODAY', 'YESTERDAY', 'TWO_DAYS_AGO'];
    const days: RecentDay[] = labels.map((label, i) => ({
      date: formatLocalDate(addDays(today, -i)),
      label,
      items: [],
    }));
    const byDate = new Map(days.map((d) => [d.date, d]));
    const kept = rows.slice(0, RECENT_MAX_ITEMS);
    const views = await this.serializeMany(userId, kept);
    kept.forEach((row, i) => {
      byDate
        .get(formatLocalDate(localDateOf(row.occurredAt, timezone)))
        ?.items.push(views[i]);
    });
    return { timezone, days, truncated };
  }

  // ---------------------------------------------------------------- update

  async update(
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionView> {
    if (dto.payments !== undefined) {
      await this.prisma.$transaction((tx) =>
        this.updatePayments(tx, userId, id, dto),
      );
      return this.get(userId, id);
    }
    const updated = await this.prisma.$transaction((tx) =>
      this.updateRow(tx, userId, id, dto),
    );
    return (await this.serializeMany(userId, [updated]))[0];
  }

  /**
   * Edits how a purchase (or income) was paid: the parts sent replace the
   * entry's parts. Rows are kept where the account matches, so money back
   * linked to them stays linked; one part turns the entry back into a plain
   * single-account transaction. The edited row always survives.
   */
  private async updatePayments(
    tx: Tx,
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<void> {
    await this.lockRow(tx, userId, id);
    const current = await this.findOwned(tx, userId, id);
    if (current.deletedAt) throw LedgerErrors.transactionDeleted();
    if (
      current.type !== TransactionType.EXPENSE &&
      current.type !== TransactionType.INCOME
    ) {
      throw LedgerErrors.invalidPayments(
        'Only an expense or income can be split across accounts.',
      );
    }
    if (current.source === TransactionSource.SYSTEM) {
      throw LedgerErrors.invalidPayments(
        'This was recorded from a group or friend, so it cannot be split across accounts.',
      );
    }
    this.checkedPaymentsTotal(dto);
    const payments = dto.payments ?? [];
    const isExpense = current.type === TransactionType.EXPENSE;
    const accountOf = (t: Transaction) =>
      isExpense ? t.sourceAccountId : t.destinationAccountId;

    const rows = (await this.entryRowsLocked(tx, userId, current)).filter(
      (t) => !t.deletedAt,
    );
    const expectedTotal = rows.reduce(
      (sum, t) => sum + (t.expectedReimbursementMinor ?? 0n),
      0n,
    );
    const expected = allocateProportionally(
      expectedTotal,
      payments.map((p) => p.amountMinor),
    );

    // Keep a row for each part: same account first, then any row left over.
    // The edited row goes first so it is never the one removed.
    const free = [current, ...rows.filter((t) => t.id !== current.id)];
    const rowFor: Array<Transaction | undefined> = payments.map((p) => {
      const at = free.findIndex((t) => accountOf(t) === p.accountId);
      return at >= 0 ? free.splice(at, 1)[0] : undefined;
    });
    for (const [i, row] of rowFor.entries()) {
      if (!row) rowFor[i] = free.shift();
    }
    if (free.some((t) => t.id === current.id)) {
      const swap = rowFor.length - 1;
      const other = rowFor[swap] as Transaction;
      rowFor[swap] = current;
      free.splice(
        free.findIndex((t) => t.id === current.id),
        1,
        other,
      );
    }

    const entryGroupId =
      payments.length > 1 ? (current.entryGroupId ?? randomUUID()) : null;
    const shared: UpdateTransactionDto = {
      ...dto,
      payments: undefined,
      amount: undefined,
    };
    for (const [i, part] of payments.entries()) {
      const fields: UpdateTransactionDto = {
        ...shared,
        amountMinor: part.amountMinor,
        ...(isExpense
          ? { sourceAccountId: part.accountId }
          : { destinationAccountId: part.accountId }),
        paymentMethod: part.paymentMethod ?? null,
        paymentInstrumentId: part.paymentInstrumentId ?? null,
        ...(isExpense
          ? {
              expectedReimbursementMinor: expected[i] > 0n ? expected[i] : null,
            }
          : {}),
      };
      const row = rowFor[i];
      if (row) {
        await this.updateRow(tx, userId, row.id, fields);
        await tx.transaction.update({
          where: { id: row.id },
          data: { entryGroupId },
        });
        continue;
      }
      const draft = buildDraft(
        mergePatch(
          inputFromStored(current),
          await this.canonicalFields(userId, current.type, fields),
        ),
      );
      const resolved = await this.resolveReferences(tx, userId, draft, {
        ...current,
        sourceAccountId: null,
        destinationAccountId: null,
      });
      await tx.transaction.create({
        data: {
          userId,
          ...draft,
          ...resolved,
          clientTransactionId: randomUUID(),
          requestFingerprint: fingerprintDraft(draft),
          entryGroupId,
        },
      });
    }

    for (const gone of free) {
      await tx.transaction.updateMany({
        where: { userId, relatedTransactionId: gone.id },
        data: { relatedTransactionId: current.id },
      });
      await tx.transaction.update({
        where: { id: gone.id },
        data: { deletedAt: new Date(), entryGroupId: null },
      });
    }

    if (payments.length > 1) {
      const currencies = await tx.transaction.findMany({
        where: { userId, entryGroupId, deletedAt: null },
        select: { currency: true },
        distinct: ['currency'],
      });
      if (currencies.length !== 1) throw LedgerErrors.currencyMismatch();
    }
  }

  private async updateRow(
    tx: Tx,
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionWithRelations> {
    await this.lockRow(tx, userId, id);
    const current = await this.findOwned(tx, userId, id);
    if (current.deletedAt) throw LedgerErrors.transactionDeleted();

    const patch = await this.canonicalFields(userId, current.type, dto);
    // Moving the entry to another account without choosing a new way to
    // pay resets the method: the old one may not exist on the new account.
    const payingAccountChanged =
      (patch.sourceAccountId !== undefined &&
        patch.sourceAccountId !== current.sourceAccountId &&
        (current.type === TransactionType.EXPENSE ||
          current.type === TransactionType.TRANSFER)) ||
      (patch.destinationAccountId !== undefined &&
        patch.destinationAccountId !== current.destinationAccountId &&
        isInflow(current.type));
    if (
      payingAccountChanged &&
      patch.paymentMethod === undefined &&
      patch.paymentInstrumentId === undefined
    ) {
      patch.paymentMethod = null;
      patch.paymentInstrumentId = null;
    }
    // Choosing a different plain method drops an instrument of another kind.
    if (
      patch.paymentMethod !== undefined &&
      patch.paymentInstrumentId === undefined &&
      patch.paymentMethod !== current.paymentMethod
    ) {
      patch.paymentInstrumentId = null;
    }

    const draft = buildDraft(mergePatch(inputFromStored(current), patch));
    // Older entries may have no payee; only block clearing an existing one.
    if (
      PAYEE_REQUIRED.has(draft.type) &&
      !draft.payee &&
      (current.payee !== null || patch.payee !== undefined)
    ) {
      throw LedgerErrors.payeeRequired(draft.type as 'EXPENSE' | 'INCOME');
    }
    const resolved = await this.resolveReferences(tx, userId, draft, current);

    // An expense cannot move to after money already came back for it.
    if (
      current.type === TransactionType.EXPENSE &&
      draft.occurredAt > current.occurredAt
    ) {
      const firstRefund = await tx.transaction.findFirst({
        where: {
          // The date is shared by every part of a multi-account purchase.
          relatedTransaction: {
            is: current.entryGroupId
              ? { userId, entryGroupId: current.entryGroupId }
              : { id: current.id },
          },
          type: { in: [...MONEY_BACK_TYPES] },
          deletedAt: null,
        },
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
      });
      if (firstRefund && firstRefund.occurredAt < draft.occurredAt)
        throw LedgerErrors.refundBeforeExpense(draft.occurredAt);
    }

    // A multi-payment entry is one purchase: what it was, when, and its
    // note stay the same on every part.
    if (current.entryGroupId) {
      const sharedChanges: Prisma.TransactionUpdateManyMutationInput = {};
      for (const field of ENTRY_SHARED_FIELDS) {
        if (patch[field] === undefined) continue;
        if (field === 'categoryId') {
          (sharedChanges as Record<string, unknown>).categoryId =
            resolved.categoryId;
        } else {
          (sharedChanges as Record<string, unknown>)[field] = draft[field];
        }
      }
      if (Object.keys(sharedChanges).length > 0) {
        const { categoryId, ...rest } = sharedChanges as Record<
          string,
          unknown
        >;
        await tx.transaction.updateMany({
          where: {
            userId,
            entryGroupId: current.entryGroupId,
            id: { not: current.id },
          },
          data: {
            ...rest,
            ...(categoryId !== undefined
              ? { categoryId: categoryId as string }
              : {}),
          },
        });
      }
    }

    // Money back filed under the expense's old category follows it.
    if (
      current.type === TransactionType.EXPENSE &&
      resolved.categoryId &&
      resolved.categoryId !== current.categoryId
    ) {
      await tx.transaction.updateMany({
        where: {
          userId,
          relatedTransaction: {
            is: current.entryGroupId
              ? { userId, entryGroupId: current.entryGroupId }
              : { id: current.id },
          },
          type: { in: [...SPEND_REDUCING_TYPES] },
          categoryId: current.categoryId,
        },
        data: { categoryId: resolved.categoryId },
      });
    }

    // requestFingerprint is left as-is: it describes the original create
    // request, so a late retry of that request still replays cleanly.
    return tx.transaction.update({
      where: { id: current.id },
      data: {
        amountMinor: draft.amountMinor,
        occurredAt: draft.occurredAt,
        categoryId: resolved.categoryId,
        sourceAccountId: draft.sourceAccountId,
        destinationAccountId: draft.destinationAccountId,
        adjustmentDirection: draft.adjustmentDirection,
        paymentMethod: resolved.paymentMethod,
        paymentInstrumentId: resolved.paymentInstrumentId,
        payee: draft.payee,
        note: draft.note,
        relatedTransactionId: draft.relatedTransactionId,
        expectedReimbursementMinor: draft.expectedReimbursementMinor,
        currency: resolved.currency,
      },
      include: TRANSACTION_INCLUDE,
    });
  }

  // ---------------------------------------------------------------- delete / restore

  /**
   * Soft delete. Idempotent. An expense with live refunds must lose them
   * first. Deleting one part of a multi-payment entry deletes the whole entry.
   */
  async remove(userId: string, id: string): Promise<TransactionView> {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockRow(tx, userId, id);
      const current = await this.findOwned(tx, userId, id);
      if (current.deletedAt) return current;
      const rows = await this.entryRowsLocked(tx, userId, current);
      const now = new Date();
      for (const row of rows) {
        if (row.deletedAt) continue;
        if (
          row.type === TransactionType.EXPENSE &&
          (await this.refundedAgainst(tx, row.id)) > 0n
        ) {
          throw LedgerErrors.transactionHasRefunds();
        }
        await tx.transaction.update({
          where: { id: row.id },
          data: { deletedAt: now },
        });
      }
      return current;
    });
    return this.get(userId, result.id);
  }

  /** Every row of the entry `current` belongs to (just itself if none), locked. */
  private async entryRowsLocked(
    tx: Tx,
    userId: string,
    current: Transaction,
  ): Promise<Transaction[]> {
    if (!current.entryGroupId) return [current];
    await tx.$queryRaw`SELECT 1 FROM "Transaction" WHERE "entryGroupId" = ${current.entryGroupId}::uuid AND "userId" = ${userId}::uuid ORDER BY "id" FOR UPDATE`;
    return tx.transaction.findMany({
      where: { userId, entryGroupId: current.entryGroupId },
    });
  }

  /** Undo for delete. Idempotent. Money back needs its expense to be live. */
  async restore(userId: string, id: string): Promise<TransactionView> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockRow(tx, userId, id);
      const current = await this.findOwned(tx, userId, id);
      if (!current.deletedAt) return;
      if (MONEY_BACK_TYPES.has(current.type) && current.relatedTransactionId) {
        const original = await this.lockedOriginalExpense(
          tx,
          userId,
          current.relatedTransactionId,
        );
        if (original.deletedAt) {
          throw LedgerErrors.invalidRelatedTransaction(
            'Restore the original expense first.',
          );
        }
      }
      const rows = await this.entryRowsLocked(tx, userId, current);
      await tx.transaction.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
    });
    return this.get(userId, id);
  }

  // ---------------------------------------------------------------- shared checks

  private async findOwned(
    tx: Tx,
    userId: string,
    id: string,
  ): Promise<Transaction> {
    const t = await tx.transaction.findFirst({ where: { id, userId } });
    if (!t) throw LedgerErrors.transactionNotFound();
    return t;
  }

  /** Row lock; parameterised raw SQL is the only way to express FOR UPDATE in Prisma. */
  private async lockRow(tx: Tx, userId: string, id: string): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "Transaction" WHERE "id" = ${id}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
  }

  private async refundedAgainst(
    tx: Tx,
    expenseId: string,
    excludeId?: string,
  ): Promise<bigint> {
    const agg = await tx.transaction.aggregate({
      where: {
        relatedTransactionId: expenseId,
        type: { in: [...MONEY_BACK_TYPES] },
        deletedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { amountMinor: true },
    });
    return agg._sum.amountMinor ?? 0n;
  }

  private async lockedOriginalExpense(
    tx: Tx,
    userId: string,
    relatedId: string,
  ): Promise<Transaction> {
    await this.lockRow(tx, userId, relatedId);
    const original = await tx.transaction.findFirst({
      where: { id: relatedId, userId },
    });
    if (!original) throw LedgerErrors.relatedTransactionNotFound();
    return original;
  }

  /**
   * Ownership and integrity checks for every id a draft references. Anything
   * not owned by `userId` is reported as not found. Archived accounts and
   * categories may stay on an edited transaction but cannot be newly attached.
   * Returns the currency (from the accounts) and the final category (a refund
   * inherits its expense's category when none is given).
   */
  private async resolveReferences(
    tx: Tx,
    userId: string,
    draft: TransactionDraft,
    current: Transaction | null,
  ): Promise<{
    currency: string;
    categoryId: string | null;
    paymentMethod: PaymentMethod | null;
    paymentInstrumentId: string | null;
  }> {
    const accountIds = [
      draft.sourceAccountId,
      draft.destinationAccountId,
    ].filter((v): v is string => v !== null);
    const currentAccountIds = new Set(
      [current?.sourceAccountId, current?.destinationAccountId].filter(Boolean),
    );
    const accounts = await tx.account.findMany({
      where: { userId, id: { in: accountIds } },
    });
    if (accounts.length !== new Set(accountIds).size)
      throw LedgerErrors.accountNotFound();
    for (const a of accounts) {
      if (a.isArchived && !currentAccountIds.has(a.id))
        throw LedgerErrors.accountArchived();
    }
    const currencies = new Set(accounts.map((a) => a.currency));
    if (currencies.size !== 1) throw LedgerErrors.currencyMismatch();
    const [currency] = currencies;

    let categoryId = draft.categoryId;
    let expenseCategoryId: string | null = null;

    if (MONEY_BACK_TYPES.has(draft.type) && draft.relatedTransactionId) {
      if (draft.relatedTransactionId === current?.id) {
        throw LedgerErrors.invalidRelatedTransaction(
          'A transaction cannot refer to itself.',
        );
      }
      const original = await this.lockedOriginalExpense(
        tx,
        userId,
        draft.relatedTransactionId,
      );
      if (original.type !== TransactionType.EXPENSE) {
        throw LedgerErrors.invalidRelatedTransaction(
          'Money can only come back for an EXPENSE.',
        );
      }
      if (original.deletedAt) {
        throw LedgerErrors.invalidRelatedTransaction(
          'The original expense has been deleted.',
        );
      }
      if (original.currency !== currency) throw LedgerErrors.currencyMismatch();
      if (draft.occurredAt < original.occurredAt)
        throw LedgerErrors.refundBeforeExpense(original.occurredAt);
      // The amount is not capped: a refund may be partial, or more than was
      // paid (compensation, cashback on a cancellation). Refunds and
      // reimbursements count against the expense's category; cashback is
      // reward income and keeps its own (optional) income category.
      if (draft.type !== TransactionType.CASHBACK) {
        categoryId = categoryId ?? original.categoryId;
        expenseCategoryId = original.categoryId;
      }
    }

    if (categoryId) {
      const category = await tx.category.findFirst({
        where: { id: categoryId, OR: [{ isSystem: true }, { userId }] },
        include: { hiddenBy: { where: { userId }, select: { userId: true } } },
      });
      if (!category) throw LedgerErrors.categoryNotFound();
      const unavailable = category.isArchived || category.hiddenBy.length > 0;
      const expected = expectedCategoryType(draft.type);
      if (
        draft.type === TransactionType.CASHBACK &&
        category.type !== expected
      ) {
        // Released apps send the purchase's category with cashback. Cashback
        // is reward income, so it is saved without one instead of failing.
        categoryId = null;
      } else if (
        unavailable &&
        category.id !== current?.categoryId &&
        // Money can still come back for an expense in a retired category.
        category.id !== expenseCategoryId
      ) {
        throw LedgerErrors.categoryArchived();
      } else if (expected && category.type !== expected) {
        throw LedgerErrors.categoryTypeMismatch(expected);
      }
    }

    const payment = await this.resolvePayment(
      tx,
      userId,
      draft,
      current,
      accounts,
    );

    return { currency, categoryId, ...payment };
  }

  /**
   * Checks the way money moved against the account it moved through, and
   * fills it in where only one answer makes sense (cash is always CASH).
   *
   * Unchanged legacy values are left alone on edit, so an old entry can still
   * have its note fixed even if it predates these rules.
   */
  private async resolvePayment(
    tx: Tx,
    userId: string,
    draft: TransactionDraft,
    current: Transaction | null,
    accounts: Account[],
  ): Promise<{
    paymentMethod: PaymentMethod | null;
    paymentInstrumentId: string | null;
  }> {
    const accountId = paymentAccountId(draft);
    const account = accounts.find((a) => a.id === accountId);
    if (!account) return { paymentMethod: null, paymentInstrumentId: null };

    let method = draft.paymentMethod;
    const instrumentId = draft.paymentInstrumentId;

    if (instrumentId) {
      const instrument = await tx.paymentInstrument.findFirst({
        where: { id: instrumentId, userId },
      });
      if (!instrument) throw LedgerErrors.paymentInstrumentNotFound();
      if (instrument.accountId !== account.id)
        throw LedgerErrors.paymentInstrumentMismatch();
      if (
        instrument.isArchived &&
        instrument.id !== current?.paymentInstrumentId
      ) {
        throw LedgerErrors.paymentInstrumentArchived();
      }
      if (method && method !== instrument.method)
        throw LedgerErrors.paymentInstrumentMismatch();
      method = instrument.method;
    }

    const unchanged =
      current !== null &&
      method === current.paymentMethod &&
      instrumentId === current.paymentInstrumentId &&
      account.id === paymentAccountIdOf(current);
    if (unchanged)
      return { paymentMethod: method, paymentInstrumentId: instrumentId };

    const rules = PAYMENT_RULES[account.type];
    if (method === null) {
      method = rules.default;
      if (method === null && draft.type === TransactionType.EXPENSE)
        throw LedgerErrors.paymentMethodRequired();
    } else if (!isMethodAllowed(account.type, method)) {
      throw LedgerErrors.paymentMethodNotAllowed(account.type, rules.allowed);
    }
    return { paymentMethod: method, paymentInstrumentId: instrumentId };
  }
}
