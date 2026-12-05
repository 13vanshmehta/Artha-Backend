import {
  Account,
  AdjustmentDirection,
  Category,
  PaymentInstrument,
  PaymentMethod,
  Prisma,
  Transaction,
  TransactionSource,
  TransactionType,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';

/** Relations loaded with every transaction response. Kept minimal on purpose. */
export const TRANSACTION_INCLUDE = {
  category: true,
  sourceAccount: true,
  destinationAccount: true,
  paymentInstrument: true,
  // REFUND: the expense it refunds, so clients can say "Refund for Amazon, 1 Dec".
  relatedTransaction: {
    select: {
      id: true,
      payee: true,
      amountMinor: true,
      occurredAt: true,
      deletedAt: true,
    },
  },
  // EXPENSE: live refunds against it, to show how much came back.
  refunds: {
    where: { deletedAt: null, type: TransactionType.REFUND },
    select: { amountMinor: true },
  },
} satisfies Prisma.TransactionInclude;

export type TransactionWithRelations = Transaction & {
  category: Category | null;
  sourceAccount: Account | null;
  destinationAccount: Account | null;
  paymentInstrument: PaymentInstrument | null;
  relatedTransaction?: {
    id: string;
    payee: string | null;
    amountMinor: bigint;
    occurredAt: Date;
    deletedAt: Date | null;
  } | null;
  refunds?: { amountMinor: bigint }[];
};

interface RefundOfRef {
  id: string;
  payee: string | null;
  amountMinor: string;
  occurredAt: string;
  isDeleted: boolean;
}

interface PaymentInstrumentRef {
  id: string;
  label: string;
  method: PaymentMethod;
  isArchived: boolean;
}

interface AccountRef {
  id: string;
  name: string;
  type: Account['type'];
  isArchived: boolean;
}

interface CategoryRef {
  id: string;
  name: string;
  type: Category['type'];
  icon: string | null;
  color: string | null;
  isSystem: boolean;
  isArchived: boolean;
}

export interface TransactionView {
  id: string;
  type: TransactionType;
  amountMinor: string;
  currency: string;
  occurredAt: string;
  categoryId: string | null;
  category: CategoryRef | null;
  sourceAccountId: string | null;
  sourceAccount: AccountRef | null;
  destinationAccountId: string | null;
  destinationAccount: AccountRef | null;
  /** ADJUSTMENT only: the corrected account (mirrors the request field). */
  accountId: string | null;
  direction: AdjustmentDirection | null;
  paymentMethod: PaymentMethod | null;
  paymentInstrumentId: string | null;
  paymentInstrument: PaymentInstrumentRef | null;
  payee: string | null;
  note: string | null;
  relatedTransactionId: string | null;
  /** REFUND only: the expense this refund is for. */
  refundOf: RefundOfRef | null;
  /**
   * EXPENSE only: total refunded so far, and the part not yet refunded
   * (floored at 0). Informational: refunds are not capped at the expense.
   */
  refundedMinor: string | null;
  refundableMinor: string | null;
  source: TransactionSource;
  clientTransactionId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

const accountRef = (a: Account | null): AccountRef | null =>
  a ? { id: a.id, name: a.name, type: a.type, isArchived: a.isArchived } : null;

function expenseRefundTotals(
  t: TransactionWithRelations,
): Pick<TransactionView, 'refundedMinor' | 'refundableMinor'> {
  if (t.type !== TransactionType.EXPENSE) {
    return { refundedMinor: null, refundableMinor: null };
  }
  const refunded = (t.refunds ?? []).reduce((s, r) => s + r.amountMinor, 0n);
  const refundable = t.amountMinor > refunded ? t.amountMinor - refunded : 0n;
  return {
    refundedMinor: minorToString(refunded),
    refundableMinor: minorToString(refundable),
  };
}

export function serializeTransaction(
  t: TransactionWithRelations,
): TransactionView {
  return {
    id: t.id,
    type: t.type,
    amountMinor: minorToString(t.amountMinor),
    currency: t.currency,
    occurredAt: t.occurredAt.toISOString(),
    categoryId: t.categoryId,
    category: t.category
      ? {
          id: t.category.id,
          name: t.category.name,
          type: t.category.type,
          icon: t.category.icon,
          color: t.category.color,
          isSystem: t.category.isSystem,
          isArchived: t.category.isArchived,
        }
      : null,
    sourceAccountId: t.sourceAccountId,
    sourceAccount: accountRef(t.sourceAccount),
    destinationAccountId: t.destinationAccountId,
    destinationAccount: accountRef(t.destinationAccount),
    accountId:
      t.type === TransactionType.ADJUSTMENT
        ? (t.destinationAccountId ?? t.sourceAccountId)
        : null,
    direction: t.adjustmentDirection,
    paymentMethod: t.paymentMethod,
    paymentInstrumentId: t.paymentInstrumentId,
    paymentInstrument: t.paymentInstrument
      ? {
          id: t.paymentInstrument.id,
          label: t.paymentInstrument.label,
          method: t.paymentInstrument.method,
          isArchived: t.paymentInstrument.isArchived,
        }
      : null,
    payee: t.payee,
    note: t.note,
    relatedTransactionId: t.relatedTransactionId,
    refundOf: t.relatedTransaction
      ? {
          id: t.relatedTransaction.id,
          payee: t.relatedTransaction.payee,
          amountMinor: minorToString(t.relatedTransaction.amountMinor),
          occurredAt: t.relatedTransaction.occurredAt.toISOString(),
          isDeleted: t.relatedTransaction.deletedAt !== null,
        }
      : null,
    ...expenseRefundTotals(t),
    source: t.source,
    clientTransactionId: t.clientTransactionId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    deletedAt: t.deletedAt ? t.deletedAt.toISOString() : null,
  };
}
