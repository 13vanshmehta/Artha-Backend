import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

/**
 * Domain errors for the ledger. Every one carries a stable `errorCode` that the
 * global AllExceptionsFilter puts in the standard error envelope. Codes are
 * listed in docs/API_CONTRACT.md §Errors — add new ones there first.
 *
 * Another user's resource is always reported as NOT FOUND (never FORBIDDEN) so
 * that ids cannot be probed for existence.
 */
export const LedgerErrors = {
  accountNotFound: () =>
    new NotFoundException({
      errorCode: 'ACCOUNT_NOT_FOUND',
      message: 'Account not found.',
    }),
  categoryNotFound: () =>
    new NotFoundException({
      errorCode: 'CATEGORY_NOT_FOUND',
      message: 'Category not found.',
    }),
  transactionNotFound: () =>
    new NotFoundException({
      errorCode: 'TRANSACTION_NOT_FOUND',
      message: 'Transaction not found.',
    }),
  paymentInstrumentNotFound: () =>
    new NotFoundException({
      errorCode: 'PAYMENT_INSTRUMENT_NOT_FOUND',
      message: 'Payment method not found on this account.',
    }),
  relatedTransactionNotFound: () =>
    new NotFoundException({
      errorCode: 'RELATED_TRANSACTION_NOT_FOUND',
      message: 'The transaction being refunded was not found.',
    }),

  invalidShape: (message: string, details?: Record<string, unknown>) =>
    new BadRequestException({
      errorCode: 'INVALID_TRANSACTION_SHAPE',
      message,
      details,
    }),
  accountArchived: () =>
    new BadRequestException({
      errorCode: 'ACCOUNT_ARCHIVED',
      message: 'Archived accounts cannot be used for new or changed entries.',
    }),
  categoryArchived: () =>
    new BadRequestException({
      errorCode: 'CATEGORY_ARCHIVED',
      message: 'Archived categories cannot be used for new or changed entries.',
    }),
  categoryTypeMismatch: (expected: string) =>
    new BadRequestException({
      errorCode: 'CATEGORY_TYPE_MISMATCH',
      message: `This transaction needs a category of type ${expected}.`,
    }),
  paymentMethodRequired: () =>
    new BadRequestException({
      errorCode: 'PAYMENT_METHOD_REQUIRED',
      message:
        'Choose how you paid from this bank account (UPI, debit card, bank transfer or other).',
      details: { field: 'paymentMethod' },
    }),
  paymentMethodNotAllowed: (accountType: string, allowed: readonly string[]) =>
    new BadRequestException({
      errorCode: 'PAYMENT_METHOD_NOT_ALLOWED',
      message: `This payment method cannot be used with a ${accountType} account.`,
      details: { field: 'paymentMethod', allowed },
    }),
  paymentInstrumentMismatch: () =>
    new BadRequestException({
      errorCode: 'PAYMENT_INSTRUMENT_MISMATCH',
      message:
        'The payment method must belong to the account the money moves through, and match paymentMethod if both are sent.',
      details: { field: 'paymentInstrumentId' },
    }),
  paymentInstrumentArchived: () =>
    new BadRequestException({
      errorCode: 'PAYMENT_INSTRUMENT_ARCHIVED',
      message:
        'Removed payment methods cannot be used for new or changed entries.',
    }),
  instrumentsNotSupported: () =>
    new BadRequestException({
      errorCode: 'INSTRUMENTS_NOT_SUPPORTED',
      message: 'Cash accounts do not have payment methods.',
    }),
  payeeRequired: (type: 'EXPENSE' | 'INCOME') =>
    new BadRequestException({
      errorCode: 'PAYEE_REQUIRED',
      message:
        type === 'EXPENSE'
          ? 'Enter who you paid (merchant or person).'
          : 'Enter who paid you (the source of this income).',
      details: { field: 'payee' },
    }),
  limitReached: (what: string, max: number) =>
    new UnprocessableEntityException({
      errorCode: 'LIMIT_REACHED',
      message: `You can have at most ${max} active ${what}. Archive some first.`,
      details: { max },
    }),
  currencyMismatch: () =>
    new BadRequestException({
      errorCode: 'CURRENCY_MISMATCH',
      message: 'Both accounts must use the same currency.',
    }),
  invalidRelatedTransaction: (message: string) =>
    new BadRequestException({
      errorCode: 'INVALID_RELATED_TRANSACTION',
      message,
    }),
  invalidDateRange: (message: string) =>
    new BadRequestException({ errorCode: 'INVALID_DATE_RANGE', message }),
  invalidCursor: () =>
    new BadRequestException({
      errorCode: 'INVALID_CURSOR',
      message:
        'The pagination cursor is invalid or does not match the requested sort.',
    }),

  idempotencyKeyReused: () =>
    new ConflictException({
      errorCode: 'IDEMPOTENCY_KEY_REUSED',
      message:
        'This clientTransactionId was already used for a different transaction. Generate a new id for a new entry.',
    }),
  vagueCategoryName: () =>
    new BadRequestException({
      errorCode: 'CATEGORY_NAME_TOO_VAGUE',
      message:
        'Give the category a specific name (for example "Pet Care") instead of "Other".',
    }),
  duplicateName: (what: 'account' | 'category' | 'payment method') =>
    new ConflictException({
      errorCode:
        what === 'account'
          ? 'ACCOUNT_NAME_TAKEN'
          : what === 'category'
            ? 'CATEGORY_NAME_TAKEN'
            : 'PAYMENT_INSTRUMENT_NAME_TAKEN',
      message: `You already have an active ${what} with this name.`,
    }),
  defaultAccountRequired: () =>
    new BadRequestException({
      errorCode: 'DEFAULT_ACCOUNT_REQUIRED',
      message:
        'Make another account the default instead of unsetting this one.',
    }),
  systemCategoryReadOnly: () =>
    new ConflictException({
      errorCode: 'SYSTEM_CATEGORY_READ_ONLY',
      message:
        'Built-in categories cannot be renamed or recoloured. You can hide them (DELETE) or show them again (isArchived: false).',
    }),
  transactionHasRefunds: () =>
    new ConflictException({
      errorCode: 'TRANSACTION_HAS_REFUNDS',
      message:
        'Delete the refunds, reimbursements or cashback linked to this expense first.',
    }),
  transactionDeleted: () =>
    new ConflictException({
      errorCode: 'TRANSACTION_DELETED',
      message: 'Restore this transaction before editing it.',
    }),

  adjustmentsRetired: () =>
    new UnprocessableEntityException({
      errorCode: 'ADJUSTMENTS_RETIRED',
      message:
        'Balance adjustments are no longer supported. Record what actually happened instead (an expense, income, transfer, refund, reimbursement or cashback).',
    }),
  openingBalanceLocked: () =>
    new ConflictException({
      errorCode: 'OPENING_BALANCE_LOCKED',
      message:
        'The starting balance of an account can only be set once. Record a transaction to move money in or out of it.',
    }),
  invalidPayments: (message: string) =>
    new UnprocessableEntityException({
      errorCode: 'INVALID_PAYMENTS',
      message,
    }),
  refundBeforeExpense: (expenseOccurredAt: Date) =>
    new UnprocessableEntityException({
      errorCode: 'REFUND_BEFORE_EXPENSE',
      message:
        'A refund cannot be dated before the expense it refunds. Pick the expense day or later.',
      details: { expenseOccurredAt: expenseOccurredAt.toISOString() },
    }),
};
