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
  // REFUND / REIMBURSEMENT / CASHBACK: the expense it is for, so clients can
  // say "Refund for Amazon, 1 Dec".
  relatedTransaction: {
    select: {
      id: true,
      payee: true,
      amountMinor: true,
      occurredAt: true,
      deletedAt: true,
    },
  },
  // EXPENSE: live refunds, reimbursements and cashback against it, to show
  // how much came back.
  refunds: {
    where: {
      deletedAt: null,
      type: {
        in: [
          TransactionType.REFUND,
          TransactionType.REIMBURSEMENT,
          TransactionType.CASHBACK,
        ],
      },
    },
    select: { amountMinor: true, type: true },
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
  refunds?: { amountMinor: bigint; type?: TransactionType }[];
};

/** Where an automatically recorded transaction came from (group or friend activity). */
export interface SharedOriginRef {
  kind: 'SHARED_EXPENSE' | 'SETTLEMENT';
  role: string;
  sharedExpenseId: string | null;
  settlementId: string | null;
  groupId: string | null;
  groupName: string | null;
  /** Friend-to-friend (no group): the other person's name. */
  counterpartyName: string | null;
  title: string | null;
  /** SHARED_EXPENSE: your own part of the bill. */
  yourShareMinor: string | null;
}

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
  /** REFUND / REIMBURSEMENT / CASHBACK: the expense it is for. */
  refundOf: RefundOfRef | null;
  /**
   * EXPENSE only: total refunded so far, and the part not yet refunded
   * (floored at 0). Informational: refunds are not capped at the expense.
   * refundedMinor counts refunds and reimbursements (money that reduces
   * what the purchase cost you); cashback is reported separately.
   */
  refundedMinor: string | null;
  refundableMinor: string | null;
  /** EXPENSE only: reimbursements received so far. */
  reimbursedMinor: string | null;
  /** EXPENSE only: cashback earned on it. */
  cashbackMinor: string | null;
  /** EXPENSE only: what you said you expect back. */
  expectedReimbursementMinor: string | null;
  /** EXPENSE only: expected − reimbursed, floored at 0 (null when nothing is expected). */
  pendingReimbursementMinor: string | null;
  /** EXPENSE only: amount − refunds − reimbursements (what it really cost you so far). */
  netCostMinor: string | null;
  /** Rows recorded together (one purchase paid from several accounts) share this id. */
  entryGroupId: string | null;
  /** Set when the app recorded this for you from group or friend activity. */
  sharedOrigin: SharedOriginRef | null;
  source: TransactionSource;
  clientTransactionId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

const accountRef = (a: Account | null): AccountRef | null =>
  a ? { id: a.id, name: a.name, type: a.type, isArchived: a.isArchived } : null;

type MoneyBackFields =
  | 'refundedMinor'
  | 'refundableMinor'
  | 'reimbursedMinor'
  | 'cashbackMinor'
  | 'expectedReimbursementMinor'
  | 'pendingReimbursementMinor'
  | 'netCostMinor';

function expenseRefundTotals(
  t: TransactionWithRelations,
): Pick<TransactionView, MoneyBackFields> {
  if (t.type !== TransactionType.EXPENSE) {
    return {
      refundedMinor: null,
      refundableMinor: null,
      reimbursedMinor: null,
      cashbackMinor: null,
      expectedReimbursementMinor: null,
      pendingReimbursementMinor: null,
      netCostMinor: null,
    };
  }
  let refunds = 0n;
  let reimbursed = 0n;
  let cashback = 0n;
  for (const r of t.refunds ?? []) {
    // Rows loaded without `type` predate reimbursements: they are refunds.
    if (r.type === TransactionType.REIMBURSEMENT) reimbursed += r.amountMinor;
    else if (r.type === TransactionType.CASHBACK) cashback += r.amountMinor;
    else refunds += r.amountMinor;
  }
  const backed = refunds + reimbursed;
  const refundable = t.amountMinor > backed ? t.amountMinor - backed : 0n;
  const expected = t.expectedReimbursementMinor;
  return {
    refundedMinor: minorToString(backed),
    refundableMinor: minorToString(refundable),
    reimbursedMinor: minorToString(reimbursed),
    cashbackMinor: minorToString(cashback),
    expectedReimbursementMinor:
      expected !== null ? minorToString(expected) : null,
    pendingReimbursementMinor:
      expected !== null
        ? minorToString(expected > reimbursed ? expected - reimbursed : 0n)
        : null,
    netCostMinor: minorToString(t.amountMinor - backed),
  };
}

export function serializeTransaction(
  t: TransactionWithRelations,
  sharedOrigin: SharedOriginRef | null = null,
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
    entryGroupId: t.entryGroupId,
    sharedOrigin,
    source: t.source,
    clientTransactionId: t.clientTransactionId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    deletedAt: t.deletedAt ? t.deletedAt.toISOString() : null,
  };
}
