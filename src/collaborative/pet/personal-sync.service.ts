import { Injectable, Logger } from '@nestjs/common';
import {
  Account,
  AccountType,
  PaymentMethod,
  PersonalLinkRole,
  Prisma,
  SettlementStatus,
  SharedExpenseKind,
  TransactionSource,
  TransactionType,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { minorToString } from '../../common/money/money';
import { AccountsService } from '../../ledger/accounts/accounts.service';
import {
  notHiddenBy,
  visibleTo,
} from '../../ledger/categories/categories.service';
import { LedgerErrors } from '../../ledger/shared/ledger-errors';
import {
  isMethodAllowed,
  PAYMENT_RULES,
} from '../../ledger/shared/payment-rules';
import { MONEY_BACK_TYPES } from '../../ledger/transactions/transaction-rules';
import { CreateTransactionDto } from '../../ledger/transactions/transactions.dto';
import { TransactionsService } from '../../ledger/transactions/transactions.service';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * How the person recording a group expense or settlement says they paid (or
 * received) it. Everything is optional: without it the app uses their
 * preferences.
 */
export interface MyPaymentInput {
  /** false = do not record this in my tracker. Default true. */
  record?: boolean;
  accountId?: string;
  paymentInstrumentId?: string;
  paymentMethod?: PaymentMethod;
  /** Who the money went to (the shop, the hotel). Defaults to the title. */
  payee?: string;
  /** A private note for my own tracker. */
  note?: string;
  /** My own category; defaults to the group expense's category. */
  categoryId?: string;
}

/** A payment choice checked against the ledger before anything is written. */
export interface PreparedPayment extends MyPaymentInput {
  accountId?: string;
}

interface SyncPrefs {
  autoRecord: boolean;
  defaultAccountId: string | null;
}

/** Only activity after this instant is mirrored (older data was never linked). */
export const PERSONAL_SYNC_EPOCH = new Date('2027-01-01T00:00:00Z');

/**
 * Keeps each member's personal tracker in step with group and friend
 * activity, so nobody records the same money twice:
 *
 * - You paid a group bill: an EXPENSE for what you paid, from your account,
 *   noting how much you expect back (what the others owe you for it).
 * - Someone pays you back: a REIMBURSEMENT against those expenses (oldest
 *   first), so your net spending falls to your own share.
 * - You pay someone back: an EXPENSE for that amount (your share of what
 *   they paid), in the category of what you owed for.
 * - Edits, deletes and reversals update or remove those rows.
 *
 * It only ever touches rows it created (source = SYSTEM). Entries you typed
 * yourself or linked by hand are left alone. Every call is idempotent: row
 * ids are derived from the group record (clientTransactionId), so retries and
 * re-runs converge instead of duplicating.
 *
 * Sync runs after the group change has committed and never fails it: a
 * problem is logged and the user can re-run it (POST /personal-sync/reconcile).
 */
@Injectable()
export class PersonalSyncService {
  private readonly logger = new Logger(PersonalSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionsService,
    private readonly accounts: AccountsService,
  ) {}

  // ------------------------------------------------------------ preferences

  async getPreferences(userId: string) {
    const prefs = await this.prefs(userId);
    const account = prefs.defaultAccountId
      ? await this.prisma.account.findFirst({
          where: { id: prefs.defaultAccountId, userId },
          select: { id: true, name: true, type: true, isArchived: true },
        })
      : null;
    return {
      autoRecord: prefs.autoRecord,
      defaultAccountId: prefs.defaultAccountId,
      defaultAccount: account,
    };
  }

  async updatePreferences(
    userId: string,
    dto: { autoRecord?: boolean; defaultAccountId?: string | null },
  ) {
    if (dto.defaultAccountId) {
      const account = await this.accounts.findOwned(userId, dto.defaultAccountId);
      if (account.isArchived) throw LedgerErrors.accountArchived();
    }
    await this.prisma.personalSyncPreference.upsert({
      where: { userId },
      create: {
        userId,
        autoRecord: dto.autoRecord ?? true,
        defaultAccountId: dto.defaultAccountId ?? null,
      },
      update: {
        ...(dto.autoRecord !== undefined ? { autoRecord: dto.autoRecord } : {}),
        ...(dto.defaultAccountId !== undefined
          ? { defaultAccountId: dto.defaultAccountId }
          : {}),
      },
    });
    return this.getPreferences(userId);
  }

  private async prefs(userId: string): Promise<SyncPrefs> {
    const row = await this.prisma.personalSyncPreference.findUnique({
      where: { userId },
    });
    return {
      autoRecord: row?.autoRecord ?? true,
      defaultAccountId: row?.defaultAccountId ?? null,
    };
  }

  // ------------------------------------------------------------ validation

  /**
   * Checks a payment choice up front, so a wrong account fails the request
   * before the group expense or settlement is written. Fills in the method
   * where the account type allows only one answer.
   */
  async preparePayment(
    userId: string,
    payment: MyPaymentInput | undefined,
    context: 'OUT' | 'IN',
  ): Promise<PreparedPayment | undefined> {
    if (!payment) return undefined;
    if (payment.record === false) return { record: false };
    if (!payment.accountId) return { ...payment };

    const account = await this.accounts.findOwned(userId, payment.accountId);
    if (account.isArchived) throw LedgerErrors.accountArchived();
    let method = payment.paymentMethod ?? null;
    if (payment.paymentInstrumentId) {
      const instrument = await this.prisma.paymentInstrument.findFirst({
        where: { id: payment.paymentInstrumentId, userId },
      });
      if (!instrument) throw LedgerErrors.paymentInstrumentNotFound();
      if (instrument.accountId !== account.id || instrument.isArchived) {
        throw LedgerErrors.paymentInstrumentMismatch();
      }
      if (method && method !== instrument.method) {
        throw LedgerErrors.paymentInstrumentMismatch();
      }
      method = null; // the instrument decides
    } else if (method && !isMethodAllowed(account.type, method)) {
      throw LedgerErrors.paymentMethodNotAllowed(
        account.type,
        PAYMENT_RULES[account.type].allowed,
      );
    } else if (!method) {
      method = this.autoMethod(account.type, null, context);
    }
    if (payment.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: {
          AND: [
            visibleTo(userId),
            notHiddenBy(userId),
            { id: payment.categoryId, type: 'EXPENSE', isArchived: false },
          ],
        },
        select: { id: true },
      });
      if (!category) throw LedgerErrors.categoryNotFound();
    }
    return { ...payment, paymentMethod: method ?? undefined };
  }

  // ------------------------------------------------------------ shared expenses

  /** Never throws: mirroring must not fail the group change that triggered it. */
  async syncExpenseSafely(
    expenseId: string,
    actor?: { userId: string; payment?: PreparedPayment },
  ): Promise<void> {
    try {
      await this.syncExpense(expenseId, actor);
    } catch (err) {
      this.logger.warn(
        `Personal sync failed for shared expense ${expenseId}: ${(err as Error).message}`,
      );
    }
  }

  async syncExpense(
    expenseId: string,
    actor?: { userId: string; payment?: PreparedPayment },
  ): Promise<void> {
    const expense = await this.prisma.sharedExpense.findUnique({
      where: { id: expenseId },
      include: {
        payers: true,
        splits: true,
        group: { select: { name: true } },
      },
    });
    if (!expense || expense.createdAt < PERSONAL_SYNC_EPOCH) return;

    const linked = await this.prisma.personalExpenseLink.findMany({
      where: { sharedExpenseId: expenseId, linkRole: PersonalLinkRole.OUTFLOW_PAID },
      select: { userId: true },
    });
    const userIds = new Set<string>([
      ...expense.payers
        .map((p) => p.userId)
        .filter((id): id is string => Boolean(id)),
      ...linked.map((l) => l.userId),
    ]);
    for (const uid of userIds) {
      const payment = actor?.userId === uid ? actor.payment : undefined;
      await this.syncExpenseForUser(expense, uid, payment);
      await this.rebalance(uid, contextKeyOf(expense), expense.currency);
    }

    // Money handed over: the people who received it got real cash in.
    const received = await this.prisma.personalExpenseLink.findMany({
      where: { sharedExpenseId: expenseId, linkRole: PersonalLinkRole.MONEY_RECEIVED },
      select: { userId: true },
    });
    const receivers = new Set<string>([
      ...(expense.kind === SharedExpenseKind.MONEY_GIVEN
        ? expense.splits
            .map((s) => s.userId)
            .filter((id): id is string => Boolean(id) && !userIds.has(id as string))
        : []),
      ...received.map((r) => r.userId),
    ]);
    for (const uid of receivers) {
      const payment = actor?.userId === uid ? actor.payment : undefined;
      await this.syncReceivedForUser(expense, uid, payment);
    }
  }

  /** MONEY_GIVEN: the receiver's inflow (INCOME) for what they were handed. */
  private async syncReceivedForUser(
    expense: ExpenseForSync,
    userId: string,
    payment: PreparedPayment | undefined,
  ): Promise<void> {
    const amount =
      expense.kind === SharedExpenseKind.MONEY_GIVEN
        ? sumFor(expense.splits, userId, (s) => s.owedAmountMinor)
        : 0n;
    const clientId = `sg-${expense.id}`;
    const link = await this.prisma.personalExpenseLink.findFirst({
      where: { userId, sharedExpenseId: expense.id, linkRole: PersonalLinkRole.MONEY_RECEIVED },
    });
    const existing = link
      ? await this.prisma.transaction.findFirst({ where: { id: link.transactionId, userId } })
      : await this.prisma.transaction.findUnique({
          where: { userId_clientTransactionId: { userId, clientTransactionId: clientId } },
        });
    if (existing && existing.source !== TransactionSource.SYSTEM) return;

    const wanted = !expense.isDeleted && amount > 0n && payment?.record !== false;
    if (!wanted) {
      if (existing && !existing.deletedAt) {
        await this.prisma.transaction.update({
          where: { id: existing.id },
          data: { deletedAt: new Date() },
        });
      }
      return;
    }

    const giverId = expense.payers.find((p) => p.userId)?.userId ?? null;
    const giver = giverId
      ? await this.prisma.user.findUnique({ where: { id: giverId }, select: { displayName: true } })
      : null;
    const giverName = giver?.displayName ?? 'a friend';

    if (existing) {
      if (existing.deletedAt) {
        await this.prisma.transaction.update({
          where: { id: existing.id },
          data: { deletedAt: null },
        });
      }
      await this.transactions.update(userId, existing.id, {
        amountMinor: amount,
        occurredAt: clampToNow(expense.expenseDate).toISOString(),
        ...(payment?.accountId
          ? {
              destinationAccountId: payment.accountId,
              paymentMethod: payment.paymentInstrumentId ? undefined : payment.paymentMethod,
              paymentInstrumentId: payment.paymentInstrumentId ?? null,
            }
          : {}),
        ...(payment?.payee ? { payee: payment.payee.trim() } : {}),
        ...(payment?.note ? { note: payment.note.trim() } : {}),
      } as never);
      await this.ensureLink(userId, existing.id, {
        sharedExpenseId: expense.id,
        linkRole: PersonalLinkRole.MONEY_RECEIVED,
      });
      return;
    }

    const prefs = await this.prefs(userId);
    if (!payment && !prefs.autoRecord) return;
    const account = await this.resolveAccount(userId, payment?.accountId, prefs);
    if (!account) return;
    const categoryId =
      payment?.categoryId ?? (await this.resolveCategory(userId, null, 'INCOME'));
    if (!categoryId) return;
    const method = payment?.paymentInstrumentId
      ? undefined
      : (payment?.accountId ? payment.paymentMethod : undefined) ??
        this.autoMethod(account.type, null, 'IN') ??
        undefined;

    const { transaction } = await this.transactions.create(
      userId,
      {
        clientTransactionId: clientId,
        type: TransactionType.INCOME,
        amountMinor: amount,
        occurredAt: clampToNow(expense.expenseDate).toISOString(),
        destinationAccountId: account.id,
        categoryId,
        paymentMethod: method,
        paymentInstrumentId: payment?.accountId ? payment.paymentInstrumentId : undefined,
        payee: payment?.payee?.trim() || giverName,
        note: payment?.note?.trim() || `${expense.title} · to pay back ${giverName}`.slice(0, 500),
      } as CreateTransactionDto,
      { source: TransactionSource.SYSTEM },
    );
    await this.ensureLink(userId, transaction.id, {
      sharedExpenseId: expense.id,
      linkRole: PersonalLinkRole.MONEY_RECEIVED,
    });
  }

  private async syncExpenseForUser(
    expense: ExpenseForSync,
    userId: string,
    payment: PreparedPayment | undefined,
  ): Promise<void> {
    const paid = sumFor(expense.payers, userId, (p) => p.paidAmountMinor);
    const share = sumFor(expense.splits, userId, (s) => s.owedAmountMinor);
    const clientId = `sx-${expense.id}`;

    const link = await this.prisma.personalExpenseLink.findFirst({
      where: { userId, sharedExpenseId: expense.id },
    });
    // Linked by hand as "my share": the user chose how to track it.
    if (link && link.linkRole !== PersonalLinkRole.OUTFLOW_PAID) return;

    const existing = link
      ? await this.prisma.transaction.findFirst({
          where: { id: link.transactionId, userId },
        })
      : await this.prisma.transaction.findUnique({
          where: {
            userId_clientTransactionId: { userId, clientTransactionId: clientId },
          },
        });
    if (existing && existing.source !== TransactionSource.SYSTEM) return;

    const wanted =
      !expense.isDeleted && paid > 0n && payment?.record !== false;

    if (!wanted) {
      if (existing && !existing.deletedAt) {
        if ((await this.moneyBackCount(existing.id)) === 0) {
          await this.prisma.transaction.update({
            where: { id: existing.id },
            data: { deletedAt: new Date() },
          });
        } else {
          // Money already came back against it: keep the real cash history,
          // just stop expecting more.
          await this.prisma.transaction.update({
            where: { id: existing.id },
            data: { expectedReimbursementMinor: null },
          });
        }
      }
      return;
    }

    const expected = paid > share ? paid - share : 0n;

    if (existing) {
      if (existing.deletedAt) {
        await this.prisma.transaction.update({
          where: { id: existing.id },
          data: { deletedAt: null },
        });
      }
      const hasMoneyBack = (await this.moneyBackCount(existing.id)) > 0;
      await this.transactions.update(userId, existing.id, {
        amountMinor: paid,
        // Keep the date once money came back, so no refund predates it.
        ...(hasMoneyBack
          ? {}
          : { occurredAt: expense.expenseDate.toISOString() }),
        expectedReimbursementMinor: expected > 0n ? expected : null,
        ...(payment?.accountId
          ? {
              sourceAccountId: payment.accountId,
              paymentMethod: payment.paymentInstrumentId
                ? undefined
                : payment.paymentMethod,
              paymentInstrumentId: payment.paymentInstrumentId ?? null,
            }
          : {}),
        ...(payment?.payee ? { payee: payment.payee.trim() } : {}),
        ...(payment?.note ? { note: payment.note.trim() } : {}),
        ...(payment?.categoryId ? { categoryId: payment.categoryId } : {}),
      } as never);
      await this.ensureLink(userId, existing.id, {
        sharedExpenseId: expense.id,
        linkRole: PersonalLinkRole.OUTFLOW_PAID,
      });
      return;
    }

    const prefs = await this.prefs(userId);
    if (!payment && !prefs.autoRecord) return;
    const account = await this.resolveAccount(userId, payment?.accountId, prefs);
    if (!account) return;
    const categoryId =
      payment?.categoryId ??
      (await this.resolveCategory(userId, expense.categoryKey));
    if (!categoryId) return;

    const method = payment?.paymentInstrumentId
      ? undefined
      : (payment?.accountId ? payment.paymentMethod : undefined) ??
        this.autoMethod(account.type, null, 'OUT') ??
        undefined;

    const { transaction } = await this.transactions.create(
      userId,
      {
        clientTransactionId: clientId,
        type: TransactionType.EXPENSE,
        amountMinor: paid,
        occurredAt: expense.expenseDate.toISOString(),
        sourceAccountId: account.id,
        categoryId,
        paymentMethod: method,
        paymentInstrumentId: payment?.accountId
          ? payment.paymentInstrumentId
          : undefined,
        payee: payment?.payee?.trim() || expense.title,
        note: payment?.note?.trim() || noteForExpense(expense),
        expectedReimbursementMinor: expected > 0n ? expected : undefined,
      } as CreateTransactionDto,
      { source: TransactionSource.SYSTEM },
    );
    await this.ensureLink(userId, transaction.id, {
      sharedExpenseId: expense.id,
      linkRole: PersonalLinkRole.OUTFLOW_PAID,
    });
  }

  // ------------------------------------------------------------ settlements

  async syncSettlementSafely(
    settlementId: string,
    actor?: { userId: string; payment?: PreparedPayment },
  ): Promise<void> {
    try {
      await this.syncSettlement(settlementId, actor);
    } catch (err) {
      this.logger.warn(
        `Personal sync failed for settlement ${settlementId}: ${(err as Error).message}`,
      );
    }
  }

  async syncSettlement(
    settlementId: string,
    actor?: { userId: string; payment?: PreparedPayment },
  ): Promise<void> {
    const st = await this.prisma.settlement.findUnique({
      where: { id: settlementId },
      include: { group: { select: { name: true } } },
    });
    if (!st || st.cashAmountMinor === null) return;
    const contextKey = st.groupId
      ? `group:${st.groupId}`
      : `direct:${st.directPairKey}`;
    const live = st.status === SettlementStatus.COMPLETED;

    const names = await this.partyNames(st);
    if (st.cashPayerUserId) {
      const uid = st.cashPayerUserId;
      await this.syncSettlementSide(st, uid, 'PAID', live, names, actor);
      await this.rebalance(uid, contextKey, st.currency);
    }
    if (st.cashRecipientUserId) {
      const uid = st.cashRecipientUserId;
      await this.syncSettlementSide(st, uid, 'RECEIVED', live, names, actor);
      await this.rebalance(uid, contextKey, st.currency);
    }
  }

  private async syncSettlementSide(
    st: SettlementForSync,
    userId: string,
    side: 'PAID' | 'RECEIVED',
    live: boolean,
    names: { payer: string; recipient: string },
    actor?: { userId: string; payment?: PreparedPayment },
  ): Promise<void> {
    const linkRole =
      side === 'PAID'
        ? PersonalLinkRole.SETTLEMENT_PAID
        : PersonalLinkRole.SETTLEMENT_RECEIVED;
    const links = await this.prisma.personalExpenseLink.findMany({
      where: { userId, settlementId: st.id, linkRole },
    });

    if (!live) {
      if (links.length === 0) return;
      await this.prisma.transaction.updateMany({
        where: {
          id: { in: links.map((l) => l.transactionId) },
          userId,
          source: TransactionSource.SYSTEM,
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      });
      return;
    }
    if (links.length > 0) return; // already recorded

    const payment = actor?.userId === userId ? actor.payment : undefined;
    if (payment?.record === false) return;
    const prefs = await this.prefs(userId);
    if (!payment && !prefs.autoRecord) return;
    const account = await this.resolveAccount(userId, payment?.accountId, prefs);
    if (!account) return;

    const amount = st.cashAmountMinor as bigint;
    const contextLabel = st.group?.name ?? null;
    const method =
      payment?.paymentInstrumentId
        ? undefined
        : (payment?.accountId ? payment.paymentMethod : undefined) ??
          this.autoMethod(account.type, st.paymentMethod, side === 'PAID' ? 'OUT' : 'IN') ??
          undefined;
    const instrumentId = payment?.accountId
      ? payment.paymentInstrumentId
      : undefined;

    if (side === 'PAID') {
      const categoryId =
        payment?.categoryId ??
        (await this.resolveCategory(
          userId,
          await this.owedCategoryKey(userId, st),
        ));
      if (!categoryId) return;
      const { transaction } = await this.transactions.create(
        userId,
        {
          clientTransactionId: `st-${st.id}-p`,
          type: TransactionType.EXPENSE,
          amountMinor: amount,
          occurredAt: clampToNow(st.settledAt).toISOString(),
          sourceAccountId: account.id,
          categoryId,
          paymentMethod: method,
          paymentInstrumentId: instrumentId,
          payee: names.recipient,
          note:
            payment?.note?.trim() ||
            (contextLabel
              ? `Settled up in ${contextLabel}`
              : `Settled up with ${names.recipient}`),
        } as CreateTransactionDto,
        { source: TransactionSource.SYSTEM },
      );
      await this.ensureLink(userId, transaction.id, {
        settlementId: st.id,
        linkRole,
      });
      return;
    }

    // RECEIVED: pay down what you were expecting back, oldest first.
    const open = await this.openExpectations(
      userId,
      st.groupId ? `group:${st.groupId}` : `direct:${st.directPairKey}`,
      st.currency,
    );
    const parts: Array<{ relatedId: string | null; amount: bigint; minDate: Date }> = [];
    let left = amount;
    for (const o of open) {
      if (left <= 0n) break;
      const take = o.pending < left ? o.pending : left;
      if (take <= 0n) continue;
      parts.push({ relatedId: o.transactionId, amount: take, minDate: o.occurredAt });
      left -= take;
    }
    if (left > 0n) {
      parts.push({ relatedId: null, amount: left, minDate: st.settledAt });
    }
    const entryGroupId = parts.length > 1 ? randomUUID() : undefined;
    for (const [i, part] of parts.entries()) {
      const when = clampToNow(
        st.settledAt > part.minDate ? st.settledAt : part.minDate,
      );
      const { transaction } = await this.transactions.create(
        userId,
        {
          clientTransactionId: `st-${st.id}-r${i + 1}`,
          type: TransactionType.REIMBURSEMENT,
          amountMinor: part.amount,
          occurredAt: when.toISOString(),
          destinationAccountId: account.id,
          relatedTransactionId: part.relatedId ?? undefined,
          paymentMethod: method,
          paymentInstrumentId: instrumentId,
          payee: names.payer,
          note:
            payment?.note?.trim() ||
            (contextLabel
              ? `Paid back in ${contextLabel}`
              : `Paid back by ${names.payer}`),
        } as CreateTransactionDto,
        { source: TransactionSource.SYSTEM, entryGroupId },
      );
      await this.ensureLink(userId, transaction.id, {
        settlementId: st.id,
        linkRole,
      });
    }
  }

  // ------------------------------------------------------------ reconcile & pending

  /**
   * Re-applies sync for everything of this user since the feature started.
   * Safe to run any time: it converges, it never duplicates.
   */
  async reconcile(userId: string): Promise<{ expenses: number; settlements: number }> {
    const [expenses, settlements] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: {
          createdAt: { gte: PERSONAL_SYNC_EPOCH },
          OR: [
            { payers: { some: { userId } } },
            { kind: SharedExpenseKind.MONEY_GIVEN, splits: { some: { userId } } },
          ],
        },
        select: { id: true },
        orderBy: { expenseDate: 'asc' },
        take: 500,
      }),
      this.prisma.settlement.findMany({
        where: {
          createdAt: { gte: PERSONAL_SYNC_EPOCH },
          cashAmountMinor: { not: null },
          OR: [{ cashPayerUserId: userId }, { cashRecipientUserId: userId }],
        },
        select: { id: true },
        orderBy: { settledAt: 'asc' },
        take: 500,
      }),
    ]);
    for (const e of expenses) await this.syncExpense(e.id);
    for (const s of settlements) await this.syncSettlement(s.id);
    return { expenses: expenses.length, settlements: settlements.length };
  }

  /**
   * Group money that is not in your tracker yet (when auto-recording is off,
   * or no account could be chosen). Each item can be recorded with one tap.
   */
  async pending(userId: string) {
    const [expenses, receivedMoney, settlements, links] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: {
          createdAt: { gte: PERSONAL_SYNC_EPOCH },
          isDeleted: false,
          payers: { some: { userId, paidAmountMinor: { gt: 0 } } },
        },
        include: {
          payers: { where: { userId } },
          group: { select: { name: true } },
        },
        orderBy: { expenseDate: 'desc' },
        take: 100,
      }),
      this.prisma.sharedExpense.findMany({
        where: {
          createdAt: { gte: PERSONAL_SYNC_EPOCH },
          isDeleted: false,
          kind: SharedExpenseKind.MONEY_GIVEN,
          splits: { some: { userId, owedAmountMinor: { gt: 0 } } },
        },
        include: {
          splits: { where: { userId } },
          group: { select: { name: true } },
        },
        orderBy: { expenseDate: 'desc' },
        take: 100,
      }),
      this.prisma.settlement.findMany({
        where: {
          createdAt: { gte: PERSONAL_SYNC_EPOCH },
          status: SettlementStatus.COMPLETED,
          cashAmountMinor: { not: null },
          OR: [{ cashPayerUserId: userId }, { cashRecipientUserId: userId }],
        },
        include: { group: { select: { name: true } } },
        orderBy: { settledAt: 'desc' },
        take: 100,
      }),
      this.prisma.personalExpenseLink.findMany({
        where: { userId },
        select: { sharedExpenseId: true, settlementId: true },
      }),
    ]);
    const linkedExpenses = new Set(links.map((l) => l.sharedExpenseId));
    const linkedSettlements = new Set(links.map((l) => l.settlementId));
    return {
      items: [
        ...expenses
          .filter((e) => !linkedExpenses.has(e.id))
          .map((e) => ({
            kind: 'SHARED_EXPENSE' as const,
            id: e.id,
            title: e.title,
            groupName: e.group?.name ?? null,
            direction: 'OUT' as const,
            amountMinor: minorToString(
              e.payers.reduce((s, p) => s + p.paidAmountMinor, 0n),
            ),
            currency: e.currency,
            occurredAt: e.expenseDate.toISOString(),
          })),
        ...receivedMoney
          .filter((e) => !linkedExpenses.has(e.id))
          .map((e) => ({
            kind: 'SHARED_EXPENSE' as const,
            id: e.id,
            title: e.title,
            groupName: e.group?.name ?? null,
            direction: 'IN' as const,
            amountMinor: minorToString(
              e.splits.reduce((s, x) => s + x.owedAmountMinor, 0n),
            ),
            currency: e.currency,
            occurredAt: e.expenseDate.toISOString(),
          })),
        ...settlements
          .filter((s) => !linkedSettlements.has(s.id))
          .map((s) => ({
            kind: 'SETTLEMENT' as const,
            id: s.id,
            title:
              s.cashPayerUserId === userId ? 'You paid back' : 'You were paid back',
            groupName: s.group?.name ?? null,
            direction:
              s.cashPayerUserId === userId ? ('OUT' as const) : ('IN' as const),
            amountMinor: minorToString(s.cashAmountMinor as bigint),
            currency: s.currency,
            occurredAt: s.settledAt.toISOString(),
          })),
      ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    };
  }

  /** Records one pending item now, with the account the user picked. */
  async recordPending(
    userId: string,
    kind: 'SHARED_EXPENSE' | 'SETTLEMENT',
    id: string,
    payment: MyPaymentInput,
  ) {
    if (kind === 'SHARED_EXPENSE') {
      const [isPayer, isReceiver] = await Promise.all([
        this.prisma.expensePayer.count({ where: { expenseId: id, userId } }),
        this.prisma.expenseSplit.count({
          where: {
            expenseId: id,
            userId,
            owedAmountMinor: { gt: 0 },
            expense: { kind: SharedExpenseKind.MONEY_GIVEN },
          },
        }),
      ]);
      if (!isPayer && !isReceiver) throw LedgerErrors.transactionNotFound();
      const prepared = await this.preparePayment(
        userId,
        { ...payment, record: true },
        isPayer ? 'OUT' : 'IN',
      );
      await this.syncExpense(id, { userId, payment: prepared });
    } else {
      const st = await this.prisma.settlement.findFirst({
        where: {
          id,
          OR: [{ cashPayerUserId: userId }, { cashRecipientUserId: userId }],
        },
        select: { cashPayerUserId: true },
      });
      if (!st) throw LedgerErrors.transactionNotFound();
      const prepared = await this.preparePayment(
        userId,
        { ...payment, record: true },
        st.cashPayerUserId === userId ? 'OUT' : 'IN',
      );
      await this.syncSettlement(id, { userId, payment: prepared });
    }
    return this.pending(userId);
  }


  // ------------------------------------------------------------ expectations

  /**
   * Keeps "expected back" on your group expenses equal to what the group
   * still owes you. Settling in a group can clear money you were owed by
   * netting it against what you owed (no cash moves); this makes sure such
   * amounts stop showing as pending. Newest expenses keep their expectation
   * longest: older debts are treated as paid first.
   */
  async rebalance(userId: string, contextKey: string, currency: string): Promise<void> {
    const open = await this.expectationRows(userId, contextKey, currency);
    if (open.length === 0) return;
    const projection = await this.prisma.balanceProjection.findUnique({
      where: {
        contextKey_currency_participantKey: {
          contextKey,
          currency,
          participantKey: `u:${userId}`,
        },
      },
      select: { netBalanceMinor: true },
    });
    let owed =
      projection && projection.netBalanceMinor > 0n
        ? projection.netBalanceMinor
        : 0n;
    // Newest first.
    const ordered = [...open].sort(
      (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
    );
    for (const row of ordered) {
      const cap = row.staticExpected > row.reimbursed ? row.staticExpected - row.reimbursed : 0n;
      const alloc = owed < cap ? owed : cap;
      owed -= alloc;
      let expected = row.reimbursed + alloc;
      if (expected > row.amount) expected = row.amount;
      const next = expected > 0n ? expected : null;
      if (next !== row.currentExpected) {
        await this.prisma.transaction.update({
          where: { id: row.transactionId },
          data: { expectedReimbursementMinor: next },
        });
      }
    }
  }

  /** Your auto-recorded group expenses in a context that still expect money back, oldest first. */
  private async openExpectations(userId: string, contextKey: string, currency: string) {
    const rows = await this.expectationRows(userId, contextKey, currency);
    return rows
      .map((r) => ({
        transactionId: r.transactionId,
        occurredAt: r.occurredAt,
        pending:
          (r.currentExpected ?? 0n) > r.reimbursed
            ? (r.currentExpected ?? 0n) - r.reimbursed
            : 0n,
      }))
      .filter((r) => r.pending > 0n)
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  }

  private async expectationRows(userId: string, contextKey: string, currency: string) {
    const where: Prisma.SharedExpenseWhereInput = contextKey.startsWith('group:')
      ? { groupId: contextKey.slice('group:'.length) }
      : { directPairKey: contextKey.slice('direct:'.length) };
    const expenses = await this.prisma.sharedExpense.findMany({
      where: {
        ...where,
        currency,
        isDeleted: false,
        createdAt: { gte: PERSONAL_SYNC_EPOCH },
        payers: { some: { userId } },
      },
      select: {
        id: true,
        payers: { where: { userId }, select: { paidAmountMinor: true } },
        splits: { where: { userId }, select: { owedAmountMinor: true } },
      },
    });
    if (expenses.length === 0) return [];
    const links = await this.prisma.personalExpenseLink.findMany({
      where: {
        userId,
        linkRole: PersonalLinkRole.OUTFLOW_PAID,
        sharedExpenseId: { in: expenses.map((e) => e.id) },
      },
      select: { transactionId: true, sharedExpenseId: true },
    });
    if (links.length === 0) return [];
    const txs = await this.prisma.transaction.findMany({
      where: {
        id: { in: links.map((l) => l.transactionId) },
        userId,
        source: TransactionSource.SYSTEM,
        deletedAt: null,
        type: TransactionType.EXPENSE,
      },
      select: {
        id: true,
        amountMinor: true,
        occurredAt: true,
        expectedReimbursementMinor: true,
        refunds: {
          where: { deletedAt: null, type: TransactionType.REIMBURSEMENT },
          select: { amountMinor: true },
        },
      },
    });
    const expenseById = new Map(expenses.map((e) => [e.id, e]));
    const expenseOfTx = new Map(links.map((l) => [l.transactionId, l.sharedExpenseId]));
    return txs.map((t) => {
      const e = expenseById.get(expenseOfTx.get(t.id) as string);
      const paid = (e?.payers ?? []).reduce((s, p) => s + p.paidAmountMinor, 0n);
      const share = (e?.splits ?? []).reduce((s, p) => s + p.owedAmountMinor, 0n);
      return {
        transactionId: t.id,
        amount: t.amountMinor,
        occurredAt: t.occurredAt,
        currentExpected: t.expectedReimbursementMinor,
        staticExpected: paid > share ? paid - share : 0n,
        reimbursed: t.refunds.reduce((s, r) => s + r.amountMinor, 0n),
      };
    });
  }

  // ------------------------------------------------------------ helpers

  private async moneyBackCount(transactionId: string): Promise<number> {
    return this.prisma.transaction.count({
      where: {
        relatedTransactionId: transactionId,
        deletedAt: null,
        type: { in: [...MONEY_BACK_TYPES] },
      },
    });
  }

  private async ensureLink(
    userId: string,
    transactionId: string,
    data: {
      sharedExpenseId?: string;
      settlementId?: string;
      linkRole: PersonalLinkRole;
    },
  ): Promise<void> {
    const exists = await this.prisma.personalExpenseLink.findUnique({
      where: { userId_transactionId: { userId, transactionId } },
    });
    if (exists) return;
    try {
      await this.prisma.personalExpenseLink.create({
        data: { userId, transactionId, ...data },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return; // a concurrent sync got there first
      }
      throw err;
    }
  }

  /** The chosen account, else the preferred one, else the default (Cash). */
  private async resolveAccount(
    userId: string,
    chosen: string | undefined,
    prefs: SyncPrefs,
  ): Promise<Account | null> {
    const ids = [chosen, prefs.defaultAccountId].filter(
      (v): v is string => Boolean(v),
    );
    for (const id of ids) {
      const a = await this.prisma.account.findFirst({
        where: { id, userId, isArchived: false },
      });
      if (a) return a;
    }
    let fallback = await this.prisma.account.findFirst({
      where: { userId, isArchived: false },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (!fallback) {
      await this.accounts.ensureDefaultAccount(userId);
      fallback = await this.prisma.account.findFirst({
        where: { userId, isArchived: false },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
    }
    return fallback;
  }

  /**
   * A category of the user's for a group expense category name ("Food &
   * Dining"), matched by name; otherwise their first active expense category.
   */
  private async resolveCategory(
    userId: string,
    key: string | null,
    type: 'EXPENSE' | 'INCOME' = 'EXPENSE',
  ): Promise<string | null> {
    const categories = await this.prisma.category.findMany({
      where: {
        AND: [
          visibleTo(userId),
          notHiddenBy(userId),
          { type, isArchived: false },
        ],
      },
      orderBy: [{ isSystem: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, systemKey: true },
    });
    if (categories.length === 0) return null;
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key) {
      const k = norm(key);
      const hit =
        categories.find((c) => norm(c.name) === k) ??
        categories.find((c) => c.systemKey && norm(c.systemKey.split('.')[1] ?? '') === k);
      if (hit) return hit.id;
    }
    return categories[0].id;
  }

  /** What the settlement payer mostly owed for in this context: the latest such expense's category. */
  private async owedCategoryKey(
    userId: string,
    st: SettlementForSync,
  ): Promise<string | null> {
    const where: Prisma.SharedExpenseWhereInput = st.groupId
      ? { groupId: st.groupId }
      : { directPairKey: st.directPairKey };
    const rows = await this.prisma.sharedExpense.findMany({
      where: {
        ...where,
        isDeleted: false,
        splits: { some: { userId, owedAmountMinor: { gt: 0 } } },
      },
      orderBy: { expenseDate: 'desc' },
      take: 10,
      select: {
        categoryKey: true,
        payers: { where: { userId }, select: { paidAmountMinor: true } },
        splits: { where: { userId }, select: { owedAmountMinor: true } },
      },
    });
    const owing = rows.find((r) => {
      const paid = r.payers.reduce((s, p) => s + p.paidAmountMinor, 0n);
      const share = r.splits.reduce((s, p) => s + p.owedAmountMinor, 0n);
      return share > paid;
    });
    return owing?.categoryKey ?? rows[0]?.categoryKey ?? null;
  }

  private async partyNames(st: SettlementForSync) {
    const userIds = [st.payerUserId, st.recipientUserId, st.cashPayerUserId, st.cashRecipientUserId]
      .filter((v): v is string => Boolean(v));
    const guestIds = [st.payerGuestId, st.recipientGuestId].filter(
      (v): v is string => Boolean(v),
    );
    const [users, guests] = await Promise.all([
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, displayName: true },
          })
        : [],
      guestIds.length
        ? this.prisma.guestIdentity.findMany({
            where: { id: { in: guestIds } },
            select: { id: true, displayName: true },
          })
        : [],
    ]);
    const byId = new Map<string, string>([
      ...users.map((u) => [u.id, u.displayName] as [string, string]),
      ...guests.map((g) => [g.id, g.displayName] as [string, string]),
    ]);
    const payerId = st.cashPayerUserId ?? st.payerUserId ?? st.payerGuestId;
    const recipientId =
      st.cashRecipientUserId ?? st.recipientUserId ?? st.recipientGuestId;
    return {
      payer: (payerId && byId.get(payerId)) || 'A friend',
      recipient: (recipientId && byId.get(recipientId)) || 'A friend',
    };
  }

  /**
   * The method to record when the user did not say: the only sensible one for
   * cash, wallets and cards; the settlement's own method when the account
   * allows it; OTHER for a bank account, which needs one for expenses.
   */
  private autoMethod(
    type: AccountType,
    hinted: PaymentMethod | null,
    direction: 'OUT' | 'IN',
  ): PaymentMethod | null {
    if (hinted && hinted !== PaymentMethod.OTHER && isMethodAllowed(type, hinted)) {
      return hinted;
    }
    const rule = PAYMENT_RULES[type];
    if (rule.default) return rule.default;
    return direction === 'OUT' && isMethodAllowed(type, PaymentMethod.OTHER)
      ? PaymentMethod.OTHER
      : null;
  }
}

type ExpenseForSync = Prisma.SharedExpenseGetPayload<{
  include: { payers: true; splits: true; group: { select: { name: true } } };
}>;

type SettlementForSync = Prisma.SettlementGetPayload<{
  include: { group: { select: { name: true } } };
}>;

function contextKeyOf(e: { groupId: string | null; directPairKey: string | null }) {
  return e.groupId ? `group:${e.groupId}` : `direct:${e.directPairKey}`;
}

function sumFor<T extends { userId: string | null }>(
  rows: T[],
  userId: string,
  pick: (row: T) => bigint,
): bigint {
  return rows.reduce((s, r) => (r.userId === userId ? s + pick(r) : s), 0n);
}

function noteForExpense(e: ExpenseForSync): string {
  return e.group?.name ? `Split in ${e.group.name}` : 'Split with a friend';
}

/** The ledger refuses dates more than a day ahead; settlement times never should be. */
function clampToNow(d: Date): Date {
  const now = new Date();
  return d > now ? now : d;
}
