import {
  ActivityEventType,
  LedgerEntryType,
  PaymentMethod,
  Prisma,
  SettlementStatus,
  SharedExpenseContext,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';

export function participantRefOf(key: string): {
  userId: string | null;
  guestIdentityId: string | null;
} {
  if (key.startsWith('u:')) return { userId: key.slice(2), guestIdentityId: null };
  if (key.startsWith('g:')) return { userId: null, guestIdentityId: key.slice(2) };
  throw new Error(`Unknown participant key ${key}`);
}

export interface ContextSettlementParams {
  contextKey: string;
  fromKey: string;
  toKey: string;
  amountMinor: bigint;
  currency: string;
  actorId: string;
  settledAt: Date;
  paymentMethod: PaymentMethod;
  notes: string | null;
  proofUrl?: string | null;
  idempotencyKey: string | null;
  /** Ledger audit reference; `{id}` is replaced with the settlement id. */
  auditRef: string;
  activitySummary: string;
  activityTargetUserId?: string | null;
  /**
   * The real money movement this booking represents, for the personal
   * trackers. Omit (or null) for zero-cash bookings such as offsets.
   */
  cash?: {
    payerUserId: string | null;
    recipientUserId: string | null;
    amountMinor: bigint;
  } | null;
}

/**
 * Books one COMPLETED settlement into one context inside an open transaction:
 * the settlement row, its ledger postings (payer +amount, recipient −amount)
 * and an activity event. No balance checks: callers compute amounts from the
 * live balances in the same request.
 */
export async function postContextSettlementTx(
  tx: Prisma.TransactionClient,
  ledger: CollaborativeLedgerService,
  p: ContextSettlementParams,
) {
  const isGroup = p.contextKey.startsWith('group:');
  const groupId = isGroup ? p.contextKey.slice('group:'.length) : null;
  const directPairKey = isGroup ? null : p.contextKey.slice('direct:'.length);
  const context = isGroup ? SharedExpenseContext.GROUP : SharedExpenseContext.DIRECT;
  const from = participantRefOf(p.fromKey);
  const to = participantRefOf(p.toKey);

  const settlement = await tx.settlement.create({
    data: {
      context,
      groupId,
      directPairKey,
      payerUserId: from.userId,
      payerGuestId: from.guestIdentityId,
      payerKey: p.fromKey,
      recipientUserId: to.userId,
      recipientGuestId: to.guestIdentityId,
      recipientKey: p.toKey,
      createdById: p.actorId,
      amountMinor: p.amountMinor,
      currency: p.currency,
      settledAt: p.settledAt,
      paymentMethod: p.paymentMethod,
      notes: p.notes ? p.notes.slice(0, 500) : null,
      proofStorageKey: p.proofUrl?.trim() || null,
      ...(p.cash && (p.cash.payerUserId || p.cash.recipientUserId)
        ? {
            cashPayerUserId: p.cash.payerUserId,
            cashRecipientUserId: p.cash.recipientUserId,
            cashAmountMinor: p.cash.amountMinor,
          }
        : {}),
      status: SettlementStatus.COMPLETED,
    },
  });

  await ledger.postEntriesTx(tx, {
    entryType: LedgerEntryType.SETTLEMENT_POSTING,
    context,
    contextKey: p.contextKey,
    groupId,
    directPairKey,
    settlementId: settlement.id,
    actorId: p.actorId,
    currency: p.currency,
    idempotencyKey: p.idempotencyKey ? p.idempotencyKey.slice(0, 120) : null,
    auditRef: p.auditRef.replace('{id}', settlement.id).slice(0, 120),
    items: [
      { ...from, participantKey: p.fromKey, deltaMinor: p.amountMinor },
      { ...to, participantKey: p.toKey, deltaMinor: -p.amountMinor },
    ],
  });

  await tx.activityEvent.create({
    data: {
      eventType: ActivityEventType.SETTLEMENT_CREATED,
      actorId: p.actorId,
      groupId,
      settlementId: settlement.id,
      targetUserId: p.activityTargetUserId ?? null,
      summary: p.activitySummary.slice(0, 255),
      metadata: {
        amountMinor: minorToString(p.amountMinor),
        currency: p.currency,
      },
    },
  });

  return settlement;
}
