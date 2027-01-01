import { Injectable } from '@nestjs/common';
import {
  Account,
  AccountType,
  PaymentInstrument,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerErrors } from '../shared/ledger-errors';
import {
  INSTRUMENT_ACCOUNT_TYPES,
  isMethodAllowed,
  PAYMENT_RULES,
} from '../shared/payment-rules';
import { CreateAccountDto, UpdateAccountDto } from './accounts.dto';

export const MAX_ACTIVE_ACCOUNTS = 50;

export interface PaymentInstrumentView {
  id: string;
  accountId: string;
  method: PaymentMethod;
  label: string;
  isArchived: boolean;
  createdAt: string;
}

export interface AccountView {
  id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  currency: string;
  openingBalanceMinor: string;
  /**
   * true once the starting balance is fixed. It is set exactly once: at
   * creation, or later for an account created without one (like the
   * automatic Cash account). After that it never changes.
   */
  openingBalanceLocked: boolean;
  currentBalanceMinor: string;
  isDefault: boolean;
  isArchived: boolean;
  /** Payment methods this account accepts, and the one assumed when none is sent. */
  paymentMethods: {
    allowed: readonly PaymentMethod[];
    default: PaymentMethod | null;
    supportsInstruments: boolean;
  };
  /** Active user-defined instruments (cards, UPI handles, ...), oldest first. */
  paymentInstruments: PaymentInstrumentView[];
  createdAt: string;
  updatedAt: string;
}

type AccountWithInstruments = Account & {
  paymentInstruments?: PaymentInstrument[];
};

const ACTIVE_INSTRUMENTS = {
  paymentInstruments: {
    where: { isArchived: false },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
  },
};

type Db = PrismaService | Prisma.TransactionClient;

const DEFAULT_CASH_ACCOUNT = {
  name: 'Cash',
  type: AccountType.CASH,
  currency: 'INR',
};

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Gives a brand-new user a single real "Cash" account (zero balance) the first
   * time they touch the ledger. Never creates bank accounts or balances.
   * Concurrent first calls are safe: the partial unique indexes turn the losing
   * insert into a no-op.
   */
  async ensureDefaultAccount(userId: string): Promise<void> {
    const existing = await this.prisma.account.count({ where: { userId } });
    if (existing > 0) return;
    await this.prisma.account.createMany({
      data: [{ ...DEFAULT_CASH_ACCOUNT, userId, isDefault: true }],
      skipDuplicates: true,
    });
  }

  async list(userId: string, includeArchived: boolean): Promise<AccountView[]> {
    const query = {
      where: { userId, ...(includeArchived ? {} : { isArchived: false }) },
      include: ACTIVE_INSTRUMENTS,
      orderBy: [
        { isDefault: 'desc' as const },
        { isArchived: 'asc' as const },
        { createdAt: 'asc' as const },
        { id: 'asc' as const },
      ],
    };
    let accounts = await this.prisma.account.findMany(query);
    if (accounts.length === 0) {
      await this.ensureDefaultAccount(userId);
      accounts = await this.prisma.account.findMany(query);
    }
    const balances = await this.balances(
      userId,
      accounts.map((a) => a.id),
    );
    return accounts.map((a) => this.serialize(a, balances.get(a.id) ?? 0n));
  }

  async get(userId: string, accountId: string): Promise<AccountView> {
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, userId },
      include: ACTIVE_INSTRUMENTS,
    });
    if (!account) throw LedgerErrors.accountNotFound();
    const balances = await this.balances(userId, [account.id]);
    return this.serialize(account, balances.get(account.id) ?? 0n);
  }

  async create(userId: string, dto: CreateAccountDto): Promise<AccountView> {
    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const active = await tx.account.count({
          where: { userId, isArchived: false },
        });
        if (active >= MAX_ACTIVE_ACCOUNTS)
          throw LedgerErrors.limitReached('accounts', MAX_ACTIVE_ACCOUNTS);
        const hasDefault = await tx.account.count({
          where: { userId, isDefault: true },
        });
        const makeDefault = dto.isDefault === true || hasDefault === 0;
        if (makeDefault) {
          await tx.account.updateMany({
            where: { userId, isDefault: true },
            data: { isDefault: false },
          });
        }
        const opening =
          dto.openingBalanceMinor ??
          dto.initialBalanceMinor ??
          dto.initialBalance;
        return tx.account.create({
          data: {
            userId,
            name: dto.name,
            type: dto.type,
            institution: dto.institution ?? null,
            currency: dto.currency ?? 'INR',
            openingBalanceMinor: opening ?? 0n,
            openingBalanceLockedAt: opening !== undefined ? new Date() : null,
            isDefault: makeDefault,
          },
        });
      });
      return this.serialize(account, account.openingBalanceMinor);
    } catch (err) {
      if (isUniqueViolation(err)) throw LedgerErrors.duplicateName('account');
      throw err;
    }
  }

  async update(
    userId: string,
    accountId: string,
    dto: UpdateAccountDto,
  ): Promise<AccountView> {
    const current = await this.findOwned(userId, accountId);
    // `false` is a no-op on a non-default account (clients send the whole
    // form); the default can only move by making another account default.
    if (dto.isDefault === false && current.isDefault) {
      throw LedgerErrors.defaultAccountRequired();
    }
    if (dto.type !== undefined && dto.type !== current.type) {
      await this.assertInstrumentsFit(current.id, dto.type);
    }
    if (dto.isArchived === false && current.isArchived) {
      const active = await this.prisma.account.count({
        where: { userId, isArchived: false },
      });
      if (active >= MAX_ACTIVE_ACCOUNTS)
        throw LedgerErrors.limitReached('accounts', MAX_ACTIVE_ACCOUNTS);
    }
    const willBeArchived = dto.isArchived ?? current.isArchived;
    if (dto.isDefault === true && willBeArchived) {
      throw LedgerErrors.accountArchived();
    }
    // The starting balance is set once. Re-sending the same value (clients
    // send the whole form) is fine; changing a set one is not.
    const settingOpening =
      dto.openingBalanceMinor !== undefined &&
      (current.openingBalanceLockedAt === null ||
        dto.openingBalanceMinor !== current.openingBalanceMinor);
    if (settingOpening && current.openingBalanceLockedAt !== null) {
      throw LedgerErrors.openingBalanceLocked();
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        if (dto.isDefault === true && !current.isDefault) {
          await tx.account.updateMany({
            where: { userId, isDefault: true },
            data: { isDefault: false },
          });
        }
        if (settingOpening) {
          // Conditional on still being unset, so two racing requests cannot
          // both set it.
          const set = await tx.account.updateMany({
            where: { id: current.id, openingBalanceLockedAt: null },
            data: {
              openingBalanceMinor: dto.openingBalanceMinor,
              openingBalanceLockedAt: new Date(),
            },
          });
          if (set.count === 0) throw LedgerErrors.openingBalanceLocked();
        }
        await tx.account.update({
          where: { id: current.id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.type !== undefined ? { type: dto.type } : {}),
            ...(dto.institution !== undefined
              ? { institution: dto.institution }
              : {}),
            ...(dto.isDefault === true ? { isDefault: true } : {}),
            ...(dto.isArchived !== undefined
              ? { isArchived: dto.isArchived }
              : {}),
          },
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw LedgerErrors.duplicateName('account');
      throw err;
    }
    return this.get(userId, accountId);
  }

  /**
   * Accounts are archived, never deleted: historical transactions keep pointing
   * at them. If the default is archived, the oldest remaining active account
   * becomes the default.
   */
  async archive(userId: string, accountId: string): Promise<AccountView> {
    const current = await this.findOwned(userId, accountId);
    if (!current.isArchived) {
      await this.prisma.$transaction(async (tx) => {
        await tx.account.update({
          where: { id: current.id },
          data: { isArchived: true, isDefault: false },
        });
        if (current.isDefault) {
          const successor = await tx.account.findFirst({
            where: { userId, isArchived: false },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
          if (successor) {
            await tx.account.update({
              where: { id: successor.id },
              data: { isDefault: true },
            });
          }
        }
      });
    }
    return this.get(userId, accountId);
  }

  async findOwned(
    userId: string,
    accountId: string,
    db: Db = this.prisma,
  ): Promise<Account> {
    const account = await db.account.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) throw LedgerErrors.accountNotFound();
    return account;
  }

  /**
   * Current balance = opening balance + money in − money out, over non-deleted
   * transactions. Every type is expressed through source (out) and destination
   * (in) accounts, so this is exact for all five types: INCOME/REFUND/
   * ADJUSTMENT+INCREASE credit the destination, EXPENSE/ADJUSTMENT+DECREASE
   * debit the source, TRANSFER does both.
   */
  async balances(
    userId: string,
    accountIds: string[],
    db: Db = this.prisma,
  ): Promise<Map<string, bigint>> {
    const result = new Map<string, bigint>();
    if (accountIds.length === 0) return result;

    const [accounts, outflows, inflows] = await Promise.all([
      db.account.findMany({
        where: { userId, id: { in: accountIds } },
        select: { id: true, openingBalanceMinor: true },
      }),
      db.transaction.groupBy({
        by: ['sourceAccountId'],
        where: { userId, deletedAt: null, sourceAccountId: { in: accountIds } },
        _sum: { amountMinor: true },
      }),
      db.transaction.groupBy({
        by: ['destinationAccountId'],
        where: {
          userId,
          deletedAt: null,
          destinationAccountId: { in: accountIds },
        },
        _sum: { amountMinor: true },
      }),
    ]);

    for (const a of accounts) result.set(a.id, a.openingBalanceMinor);
    for (const row of inflows) {
      if (row.destinationAccountId) {
        result.set(
          row.destinationAccountId,
          (result.get(row.destinationAccountId) ?? 0n) +
            (row._sum.amountMinor ?? 0n),
        );
      }
    }
    for (const row of outflows) {
      if (row.sourceAccountId) {
        result.set(
          row.sourceAccountId,
          (result.get(row.sourceAccountId) ?? 0n) -
            (row._sum.amountMinor ?? 0n),
        );
      }
    }
    return result;
  }

  /**
   * Changing an account's type must not strand its instruments: e.g. a bank
   * account with a debit card cannot become CASH until the card is removed.
   */
  private async assertInstrumentsFit(
    accountId: string,
    type: AccountType,
  ): Promise<void> {
    const instruments = await this.prisma.paymentInstrument.findMany({
      where: { accountId, isArchived: false },
      select: { method: true },
    });
    if (instruments.length === 0) return;
    if (
      !INSTRUMENT_ACCOUNT_TYPES.includes(type) ||
      instruments.some((i) => !isMethodAllowed(type, i.method))
    ) {
      throw LedgerErrors.paymentMethodNotAllowed(
        type,
        PAYMENT_RULES[type].allowed,
      );
    }
  }

  static serializeInstrument(i: PaymentInstrument): PaymentInstrumentView {
    return {
      id: i.id,
      accountId: i.accountId,
      method: i.method,
      label: i.label,
      isArchived: i.isArchived,
      createdAt: i.createdAt.toISOString(),
    };
  }

  serialize(account: AccountWithInstruments, balance: bigint): AccountView {
    const rules = PAYMENT_RULES[account.type];
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      institution: account.institution,
      currency: account.currency,
      openingBalanceMinor: minorToString(account.openingBalanceMinor),
      openingBalanceLocked: account.openingBalanceLockedAt !== null,
      currentBalanceMinor: minorToString(balance),
      isDefault: account.isDefault,
      isArchived: account.isArchived,
      paymentMethods: {
        allowed: rules.allowed,
        default: rules.default,
        supportsInstruments: INSTRUMENT_ACCOUNT_TYPES.includes(account.type),
      },
      paymentInstruments: (account.paymentInstruments ?? []).map((i) =>
        AccountsService.serializeInstrument(i),
      ),
      createdAt: account.createdAt.toISOString(),
      updatedAt: account.updatedAt.toISOString(),
    };
  }
}
