import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PaymentMethod,
  PersonalLinkRole,
  Prisma,
  TransactionType,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { TransactionsService } from '../../ledger/transactions/transactions.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SharedExpensesService } from '../expenses/shared-expenses.service';

export interface LinkSharedExpenseDto {
  existingTransactionId?: string;
  linkRole?: PersonalLinkRole;
  accountId?: string;
  categoryId?: string;
  paymentMethod?: PaymentMethod;
  payee?: string;
}

export interface LinkSettlementDto {
  existingTransactionId?: string;
  accountId?: string;
  categoryId?: string;
  paymentMethod?: PaymentMethod;
  relatedExpenseTransactionId?: string;
}

@Injectable()
export class PetIntegrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sharedExpenses: SharedExpensesService,
    private readonly transactionsService: TransactionsService,
  ) {}

  async getPersonalImpact(userId: string, expenseId: string) {
    const expense = await this.sharedExpenses.getExpense(userId, expenseId);
    const userKey = `u:${userId}`;

    const payer = expense.payers.find((p) => p.participantKey === userKey);
    const split = expense.splits.find((s) => s.participantKey === userKey);

    const paidMinor = BigInt(payer?.paidAmountMinor ?? '0');
    const shareMinor = BigInt(split?.owedAmountMinor ?? '0');
    const net = paidMinor - shareMinor;

    const links = await this.prisma.personalExpenseLink.findMany({
      where: { userId, sharedExpenseId: expenseId },
    });

    return {
      expenseId,
      currency: expense.currency,
      actualCashOutflowMinor: minorToString(paidMinor),
      personalConsumptionMinor: minorToString(shareMinor),
      receivableMinor: minorToString(net > 0n ? net : 0n),
      payableMinor: minorToString(net < 0n ? -net : 0n),
      links,
    };
  }

  async linkSharedExpenseToPersonal(
    userId: string,
    expenseId: string,
    dto: LinkSharedExpenseDto,
  ) {
    const impact = await this.getPersonalImpact(userId, expenseId);
    const linkRole = dto.linkRole ?? PersonalLinkRole.PERSONAL_SHARE;

    if (
      linkRole !== PersonalLinkRole.PERSONAL_SHARE &&
      linkRole !== PersonalLinkRole.OUTFLOW_PAID
    ) {
      throw new BadRequestException({
        errorCode: 'INVALID_LINK_ROLE',
        message: 'Shared expense linkRole must be PERSONAL_SHARE or OUTFLOW_PAID.',
      });
    }

    // Prevent double-counting: do not allow linking both PERSONAL_SHARE and OUTFLOW_PAID as separate expenses
    const existingAny = await this.prisma.personalExpenseLink.findFirst({
      where: { userId, sharedExpenseId: expenseId },
    });
    if (existingAny) {
      throw new ConflictException({
        errorCode: 'PERSONAL_EXPENSE_ALREADY_LINKED',
        message:
          'This shared expense is already linked to a personal transaction.',
      });
    }

    const expense = await this.sharedExpenses.getExpense(userId, expenseId);
    let transactionId = dto.existingTransactionId;

    if (transactionId) {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: transactionId },
      });
      if (!tx || tx.userId !== userId || tx.deletedAt !== null) {
        throw new NotFoundException({
          errorCode: 'TRANSACTION_NOT_FOUND',
          message: 'Personal transaction not found.',
        });
      }
    } else {
      if (!dto.accountId || !dto.categoryId) {
        throw new BadRequestException({
          errorCode: 'ACCOUNT_AND_CATEGORY_REQUIRED',
          message:
            'accountId and categoryId are required when creating a personal transaction.',
        });
      }
      const amountMinor =
        linkRole === PersonalLinkRole.OUTFLOW_PAID
          ? BigInt(impact.actualCashOutflowMinor)
          : BigInt(impact.personalConsumptionMinor);

      if (amountMinor <= 0n) {
        throw new BadRequestException({
          errorCode: 'ZERO_PERSONAL_AMOUNT',
          message: `Your ${linkRole} amount for this shared expense is zero.`,
        });
      }

      const created = await this.transactionsService.create(userId, {
        clientTransactionId: `shared-exp:${expenseId}:${linkRole}`.slice(0, 64),
        type: TransactionType.EXPENSE,
        amountMinor,
        occurredAt: expense.expenseDate,
        sourceAccountId: dto.accountId,
        categoryId: dto.categoryId,
        paymentMethod: dto.paymentMethod,
        payee: dto.payee?.trim() || expense.title,
        note: `Linked from shared expense: ${expense.title}`,
      });
      transactionId = created.transaction.id;
    }

    try {
      const link = await this.prisma.personalExpenseLink.create({
        data: {
          userId,
          transactionId,
          sharedExpenseId: expenseId,
          linkRole,
        },
      });
      return { link, transactionId };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException({
          errorCode: 'PERSONAL_EXPENSE_ALREADY_LINKED',
          message: 'This transaction or shared expense is already linked.',
        });
      }
      throw err;
    }
  }

  async linkSettlementToPersonal(
    userId: string,
    settlementId: string,
    dto: LinkSettlementDto,
  ) {
    const settlement = await this.prisma.settlement.findUnique({
      where: { id: settlementId },
    });
    if (!settlement) {
      throw new NotFoundException({
        errorCode: 'SETTLEMENT_NOT_FOUND',
        message: 'Settlement not found.',
      });
    }

    const isPayer = settlement.payerUserId === userId;
    const isRecipient = settlement.recipientUserId === userId;
    if (!isPayer && !isRecipient) {
      throw new ForbiddenException({
        errorCode: 'NOT_SETTLEMENT_PARTY',
        message: 'Only the settlement payer or recipient can link it.',
      });
    }

    const linkRole = isPayer
      ? PersonalLinkRole.SETTLEMENT_PAID
      : PersonalLinkRole.SETTLEMENT_RECEIVED;

    const existing = await this.prisma.personalExpenseLink.findFirst({
      where: { userId, settlementId, linkRole },
    });
    if (existing) {
      throw new ConflictException({
        errorCode: 'SETTLEMENT_ALREADY_LINKED',
        message: 'This settlement is already linked to a personal transaction.',
      });
    }

    let transactionId = dto.existingTransactionId;
    if (transactionId) {
      const tx = await this.prisma.transaction.findUnique({
        where: { id: transactionId },
      });
      if (!tx || tx.userId !== userId || tx.deletedAt !== null) {
        throw new NotFoundException({
          errorCode: 'TRANSACTION_NOT_FOUND',
          message: 'Personal transaction not found.',
        });
      }
    } else {
      if (!dto.accountId) {
        throw new BadRequestException({
          errorCode: 'ACCOUNT_REQUIRED',
          message: 'accountId is required to record the cash movement.',
        });
      }

      if (isRecipient && dto.relatedExpenseTransactionId) {
        // Reimbursement reduces the original expense / receivable instead of inflating ordinary income!
        const created = await this.transactionsService.create(userId, {
          clientTransactionId: `settlement:${settlementId}:${linkRole}`.slice(
            0,
            64,
          ),
          type: TransactionType.REFUND,
          amountMinor: settlement.amountMinor,
          occurredAt: settlement.settledAt.toISOString(),
          destinationAccountId: dto.accountId,
          relatedTransactionId: dto.relatedExpenseTransactionId,
          paymentMethod: dto.paymentMethod,
          payee: 'Shared expense reimbursement',
          note: `Reimbursement from settlement ${settlement.id}`,
        });
        transactionId = created.transaction.id;
      } else {
        if (!dto.categoryId) {
          throw new BadRequestException({
            errorCode: 'CATEGORY_REQUIRED',
            message: 'categoryId is required when creating a personal transaction.',
          });
        }
        const created = await this.transactionsService.create(userId, {
          clientTransactionId: `settlement:${settlementId}:${linkRole}`.slice(
            0,
            64,
          ),
          type: isPayer ? TransactionType.EXPENSE : TransactionType.INCOME,
          amountMinor: settlement.amountMinor,
          occurredAt: settlement.settledAt.toISOString(),
          ...(isPayer
            ? { sourceAccountId: dto.accountId }
            : { destinationAccountId: dto.accountId }),
          categoryId: dto.categoryId,
          paymentMethod: dto.paymentMethod,
          payee: isPayer ? 'Collaborative settlement' : 'Settlement received',
          note: `Linked from settlement ${settlement.id}`,
        });
        transactionId = created.transaction.id;
      }
    }

    const link = await this.prisma.personalExpenseLink.create({
      data: {
        userId,
        transactionId,
        settlementId,
        linkRole,
      },
    });

    return { link, transactionId };
  }
}
