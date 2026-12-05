import { AccountType, PaymentMethod } from '@prisma/client';

/**
 * Which payment methods make sense for money leaving (or arriving in) each kind
 * of account, and the one to assume when the client sends none.
 *
 * - Cash is always CASH, a wallet pays from its balance (or a UPI wallet
 *   handle), a card is a card. The client never has to pick for those.
 * - A bank account can move money several ways, so the client must say how
 *   for an EXPENSE (no default); for other types it stays optional.
 * - OTHER accounts accept anything.
 */
export const PAYMENT_RULES: Record<
  AccountType,
  { allowed: readonly PaymentMethod[]; default: PaymentMethod | null }
> = {
  CASH: { allowed: [PaymentMethod.CASH], default: PaymentMethod.CASH },
  WALLET: {
    allowed: [PaymentMethod.WALLET, PaymentMethod.UPI],
    default: PaymentMethod.WALLET,
  },
  BANK: {
    allowed: [
      PaymentMethod.UPI,
      PaymentMethod.DEBIT_CARD,
      PaymentMethod.BANK_TRANSFER,
      PaymentMethod.OTHER,
    ],
    default: null,
  },
  CREDIT_CARD: {
    allowed: [
      PaymentMethod.CREDIT_CARD,
      PaymentMethod.UPI,
      PaymentMethod.OTHER,
    ],
    default: PaymentMethod.CREDIT_CARD,
  },
  OTHER: { allowed: Object.values(PaymentMethod), default: null },
};

/** Account types that can hold user-defined payment instruments. */
export const INSTRUMENT_ACCOUNT_TYPES: readonly AccountType[] = [
  AccountType.BANK,
  AccountType.CREDIT_CARD,
  AccountType.WALLET,
  AccountType.OTHER,
];

export function isMethodAllowed(
  accountType: AccountType,
  method: PaymentMethod,
): boolean {
  return PAYMENT_RULES[accountType].allowed.includes(method);
}
