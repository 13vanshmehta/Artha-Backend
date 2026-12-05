import { Injectable } from '@nestjs/common';
import { PaymentInstrument, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerErrors } from '../shared/ledger-errors';
import {
  INSTRUMENT_ACCOUNT_TYPES,
  isMethodAllowed,
  PAYMENT_RULES,
} from '../shared/payment-rules';
import {
  CreatePaymentInstrumentDto,
  UpdatePaymentInstrumentDto,
} from './accounts.dto';
import { AccountsService, PaymentInstrumentView } from './accounts.service';

export const MAX_INSTRUMENTS_PER_ACCOUNT = 20;

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

/**
 * User-defined payment instruments on an account ("HDFC Debit ••4821",
 * "GPay UPI"). Each one is a labelled PaymentMethod the account type allows.
 * Instruments are archived, never deleted, so old transactions keep them.
 */
@Injectable()
export class PaymentInstrumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async list(
    userId: string,
    accountId: string,
    includeArchived: boolean,
  ): Promise<PaymentInstrumentView[]> {
    await this.accounts.findOwned(userId, accountId);
    const rows = await this.prisma.paymentInstrument.findMany({
      where: {
        userId,
        accountId,
        ...(includeArchived ? {} : { isArchived: false }),
      },
      orderBy: [{ isArchived: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => AccountsService.serializeInstrument(r));
  }

  async create(
    userId: string,
    accountId: string,
    dto: CreatePaymentInstrumentDto,
  ): Promise<PaymentInstrumentView> {
    const account = await this.accounts.findOwned(userId, accountId);
    if (account.isArchived) throw LedgerErrors.accountArchived();
    if (!INSTRUMENT_ACCOUNT_TYPES.includes(account.type))
      throw LedgerErrors.instrumentsNotSupported();
    this.assertMethod(account.type, dto.method);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const active = await tx.paymentInstrument.count({
          where: { accountId, isArchived: false },
        });
        if (active >= MAX_INSTRUMENTS_PER_ACCOUNT) {
          throw LedgerErrors.limitReached(
            'payment methods on this account',
            MAX_INSTRUMENTS_PER_ACCOUNT,
          );
        }
        return tx.paymentInstrument.create({
          data: { userId, accountId, method: dto.method, label: dto.label },
        });
      });
      return AccountsService.serializeInstrument(created);
    } catch (err) {
      if (isUniqueViolation(err))
        throw LedgerErrors.duplicateName('payment method');
      throw err;
    }
  }

  async update(
    userId: string,
    accountId: string,
    instrumentId: string,
    dto: UpdatePaymentInstrumentDto,
  ): Promise<PaymentInstrumentView> {
    const account = await this.accounts.findOwned(userId, accountId);
    const current = await this.findOwned(userId, accountId, instrumentId);
    if (current.isArchived) throw LedgerErrors.paymentInstrumentArchived();
    if (dto.method !== undefined) this.assertMethod(account.type, dto.method);
    try {
      const updated = await this.prisma.paymentInstrument.update({
        where: { id: current.id },
        data: {
          ...(dto.label !== undefined ? { label: dto.label } : {}),
          ...(dto.method !== undefined ? { method: dto.method } : {}),
        },
      });
      // Past transactions keep the method they were recorded with: changing an
      // instrument's method only affects entries made from now on.
      return AccountsService.serializeInstrument(updated);
    } catch (err) {
      if (isUniqueViolation(err))
        throw LedgerErrors.duplicateName('payment method');
      throw err;
    }
  }

  async archive(
    userId: string,
    accountId: string,
    instrumentId: string,
  ): Promise<PaymentInstrumentView> {
    await this.accounts.findOwned(userId, accountId);
    const current = await this.findOwned(userId, accountId, instrumentId);
    const updated = current.isArchived
      ? current
      : await this.prisma.paymentInstrument.update({
          where: { id: current.id },
          data: { isArchived: true },
        });
    return AccountsService.serializeInstrument(updated);
  }

  private async findOwned(
    userId: string,
    accountId: string,
    instrumentId: string,
  ): Promise<PaymentInstrument> {
    const row = await this.prisma.paymentInstrument.findFirst({
      where: { id: instrumentId, accountId, userId },
    });
    if (!row) throw LedgerErrors.paymentInstrumentNotFound();
    return row;
  }

  private assertMethod(
    type: Parameters<typeof isMethodAllowed>[0],
    method: Parameters<typeof isMethodAllowed>[1],
  ): void {
    if (!isMethodAllowed(type, method)) {
      throw LedgerErrors.paymentMethodNotAllowed(
        type,
        PAYMENT_RULES[type].allowed,
      );
    }
  }
}
