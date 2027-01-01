import { PersonalSyncService } from '../pet/personal-sync.service';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityEventType,
  GroupMemberStatus,
  GroupRole,
  LedgerEntryType,
  NotificationType,
  PaymentMethod,
  Settlement,
  SettlementStatus,
  SharedExpenseContext,
} from '@prisma/client';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { normalizeCurrencyCode } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { directPairKeyOf, SocialService } from '../../social/social.service';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';
import { toParticipantRef } from '../split-engine/split-engine';
import {
  CreateSettlementDto,
  ListSettlementsQueryDto,
} from './dto/settlements.dto';

function formatSettlementAmount(amountMinor: bigint, currency: string): string {
  const major = Number(amountMinor) / 100;
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${symbol}${major.toLocaleString('en-IN', {
    minimumFractionDigits: major % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function serializeSettlement(s: Settlement) {
  return {
    id: s.id,
    context: s.context,
    groupId: s.groupId,
    directPairKey: s.directPairKey,
    payerUserId: s.payerUserId,
    payerGuestId: s.payerGuestId,
    payerKey: s.payerKey,
    recipientUserId: s.recipientUserId,
    recipientGuestId: s.recipientGuestId,
    recipientKey: s.recipientKey,
    createdById: s.createdById,
    amountMinor: minorToString(s.amountMinor),
    currency: s.currency,
    settledAt: s.settledAt.toISOString(),
    paymentMethod: s.paymentMethod,
    notes: s.notes,
    status: s.status,
    reversedAt: s.reversedAt?.toISOString() ?? null,
    reversedById: s.reversedById,
    reversalReason: s.reversalReason,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly socialService: SocialService,
    private readonly ledger: CollaborativeLedgerService,
    private readonly idempotency: IdempotencyService,
    private readonly personalSync: PersonalSyncService,
  ) {}

  /** Adds payer/recipient display names and the group name to serialized rows. */
  async withNames<T extends ReturnType<typeof serializeSettlement>>(rows: T[]) {
    const userIds = new Set<string>();
    const guestIds = new Set<string>();
    const groupIds = new Set<string>();
    for (const r of rows) {
      for (const id of [r.payerUserId, r.recipientUserId]) if (id) userIds.add(id);
      for (const id of [r.payerGuestId, r.recipientGuestId]) if (id) guestIds.add(id);
      if (r.groupId) groupIds.add(r.groupId);
    }
    const [users, guests, groups] = await Promise.all([
      userIds.size
        ? this.prisma.user.findMany({
            where: { id: { in: [...userIds] } },
            select: { id: true, displayName: true },
          })
        : [],
      guestIds.size
        ? this.prisma.guestIdentity.findMany({
            where: { id: { in: [...guestIds] } },
            select: { id: true, displayName: true },
          })
        : [],
      groupIds.size
        ? this.prisma.expenseGroup.findMany({
            where: { id: { in: [...groupIds] } },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const names = new Map<string, string>();
    for (const u of users) names.set(u.id, u.displayName);
    for (const g of guests) names.set(g.id, g.displayName);
    const groupNames = new Map(groups.map((g) => [g.id, g.name]));
    const nameOf = (userId: string | null, guestId: string | null) =>
      names.get((userId ?? guestId) as string) ?? (guestId ? 'Guest' : 'Artha User');
    return rows.map((r) => ({
      ...r,
      payerDisplayName: nameOf(r.payerUserId, r.payerGuestId),
      recipientDisplayName: nameOf(r.recipientUserId, r.recipientGuestId),
      groupName: r.groupId ? (groupNames.get(r.groupId) ?? null) : null,
    }));
  }

  async createSettlement(
    userId: string,
    dto: CreateSettlementDto,
    headerIdempotencyKey?: string,
  ) {
    const payer = toParticipantRef({
      userId: dto.payerUserId,
      guestIdentityId: dto.payerGuestId,
    });
    const recipient = toParticipantRef({
      userId: dto.recipientUserId,
      guestIdentityId: dto.recipientGuestId,
    });

    // The recorder's own side of the cash, checked before anything is written.
    const actorSide =
      payer.userId === userId ? 'OUT' : recipient.userId === userId ? 'IN' : null;
    const myPayment = actorSide
      ? await this.personalSync.preparePayment(userId, dto.myPayment, actorSide)
      : undefined;

    if (payer.participantKey === recipient.participantKey) {
      throw new BadRequestException({
        errorCode: 'SELF_SETTLEMENT_NOT_ALLOWED',
        message: 'Payer and recipient must be different participants.',
      });
    }

    const currency = normalizeCurrencyCode(dto.currency ?? 'INR');
    const settledAt = dto.settledAt ? new Date(dto.settledAt) : new Date();
    let contextKey: string;
    let groupId: string | null = null;
    let directPairKey: string | null = null;

    if (dto.context === SharedExpenseContext.GROUP) {
      if (!dto.groupId) {
        throw new BadRequestException({
          errorCode: 'GROUP_ID_REQUIRED',
          message: 'groupId is required for GROUP settlements.',
        });
      }
      const groupCtx = await this.authz.assertGroupMembership(
        userId,
        dto.groupId,
        GroupRole.MEMBER,
      );
      if (groupCtx.isArchived) {
        throw new BadRequestException({
          errorCode: 'GROUP_ARCHIVED',
          message: 'Cannot record settlements in an archived group.',
        });
      }

      const isCallerParty =
        payer.userId === userId || recipient.userId === userId;
      if (!isCallerParty && groupCtx.membership.role === GroupRole.MEMBER) {
        throw new ForbiddenException({
          errorCode: 'UNAUTHORIZED_SETTLEMENT',
          message:
            'Only the payer, recipient, or a group admin/owner can record this settlement.',
        });
      }

      // Validate both parties belong to the group
      for (const party of [payer, recipient]) {
        if (party.userId) {
          const m = await this.prisma.expenseGroupMember.findUnique({
            where: {
              groupId_userId: { groupId: dto.groupId, userId: party.userId },
            },
          });
          if (!m || m.status !== GroupMemberStatus.ACTIVE) {
            throw new BadRequestException({
              errorCode: 'PARTICIPANT_NOT_GROUP_MEMBER',
              message: `User ${party.userId} is not an active member of this group.`,
            });
          }
        } else if (party.guestIdentityId) {
          const g = await this.prisma.guestIdentity.findUnique({
            where: { id: party.guestIdentityId },
          });
          if (!g || g.groupId !== dto.groupId || g.claimedByUserId) {
            throw new BadRequestException({
              errorCode: 'INVALID_GUEST_PARTICIPANT',
              message: 'Guest identity is not active in this group.',
            });
          }
        }
      }

      groupId = dto.groupId;
      contextKey = `group:${dto.groupId}`;
    } else {
      if (!payer.userId || !recipient.userId) {
        throw new BadRequestException({
          errorCode: 'GUEST_NOT_ALLOWED_IN_DIRECT',
          message: 'Direct settlements require two registered users.',
        });
      }
      if (payer.userId !== userId && recipient.userId !== userId) {
        throw new ForbiddenException({
          errorCode: 'UNAUTHORIZED_SETTLEMENT',
          message: 'You can only record direct settlements that involve you.',
        });
      }
      if (
        await this.socialService.isBlockedEitherWay(
          payer.userId,
          recipient.userId,
        )
      ) {
        throw new ForbiddenException({
          errorCode: 'USER_BLOCKED',
          message: 'Settlements are not permitted between blocked users.',
        });
      }
      directPairKey = directPairKeyOf(payer.userId, recipient.userId);
      contextKey = `direct:${directPairKey}`;
    }

    const idempotencyKey = headerIdempotencyKey || dto.idempotencyKey;

    const { result, replayed } = await this.idempotency.execute({
      userId,
      operation: 'SETTLEMENT_CREATE',
      idempotencyKey,
      payload: {
        ...dto,
        currency,
        amountMinor: dto.amountMinor.toString(),
      },
      run: async (tx) => {
        if (!dto.allowOverpayment) {
          const [payerProj, recipientProj] = await Promise.all([
            tx.balanceProjection.findUnique({
              where: {
                contextKey_currency_participantKey: {
                  contextKey,
                  currency,
                  participantKey: payer.participantKey,
                },
              },
            }),
            tx.balanceProjection.findUnique({
              where: {
                contextKey_currency_participantKey: {
                  contextKey,
                  currency,
                  participantKey: recipient.participantKey,
                },
              },
            }),
          ]);

          const payerNet = payerProj?.netBalanceMinor ?? 0n;
          const recipientNet = recipientProj?.netBalanceMinor ?? 0n;

          if (payerNet >= 0n || dto.amountMinor > -payerNet) {
            throw new BadRequestException({
              errorCode: 'SETTLEMENT_EXCEEDS_OWED_BALANCE',
              message:
                'Settlement amount exceeds what the payer currently owes in this context.',
              details: {
                payerOwedMinor: payerNet < 0n ? (-payerNet).toString() : '0',
              },
            });
          }

          if (recipientNet <= 0n || dto.amountMinor > recipientNet) {
            throw new BadRequestException({
              errorCode: 'SETTLEMENT_EXCEEDS_RECEIVABLE',
              message:
                'Settlement amount exceeds what the recipient is currently owed in this context.',
              details: {
                recipientReceivableMinor:
                  recipientNet > 0n ? recipientNet.toString() : '0',
              },
            });
          }
        }

        const settlement = await tx.settlement.create({
          data: {
            context: dto.context,
            groupId,
            directPairKey,
            payerUserId: payer.userId,
            payerGuestId: payer.guestIdentityId,
            payerKey: payer.participantKey,
            recipientUserId: recipient.userId,
            recipientGuestId: recipient.guestIdentityId,
            recipientKey: recipient.participantKey,
            createdById: userId,
            amountMinor: dto.amountMinor,
            currency,
            settledAt,
            paymentMethod: dto.paymentMethod ?? PaymentMethod.UPI,
            notes: dto.notes?.trim() || null,
            // A recorded settle-up is real money changing hands.
            ...(payer.userId || recipient.userId
              ? {
                  cashPayerUserId: payer.userId,
                  cashRecipientUserId: recipient.userId,
                  cashAmountMinor: dto.amountMinor,
                }
              : {}),
            status: SettlementStatus.COMPLETED,
          },
        });

        // Payer's net position increases (+amountMinor), Recipient's decreases (-amountMinor)
        await this.ledger.postEntriesTx(tx, {
          entryType: LedgerEntryType.SETTLEMENT_POSTING,
          context: dto.context,
          contextKey,
          groupId,
          directPairKey,
          settlementId: settlement.id,
          actorId: userId,
          currency,
          idempotencyKey: idempotencyKey ?? null,
          auditRef: `settlement:${settlement.id}:post`,
          items: [
            {
              userId: payer.userId,
              guestIdentityId: payer.guestIdentityId,
              participantKey: payer.participantKey,
              deltaMinor: dto.amountMinor,
            },
            {
              userId: recipient.userId,
              guestIdentityId: recipient.guestIdentityId,
              participantKey: recipient.participantKey,
              deltaMinor: -dto.amountMinor,
            },
          ],
        });

        await tx.activityEvent.create({
          data: {
            eventType: ActivityEventType.SETTLEMENT_CREATED,
            actorId: userId,
            groupId,
            settlementId: settlement.id,
            targetUserId:
              recipient.userId === userId ? payer.userId : recipient.userId,
            summary: `Recorded settlement of ${formatSettlementAmount(dto.amountMinor, currency)}`,
          },
        });

        const actor = await tx.user.findUnique({
          where: { id: userId },
          select: { displayName: true },
        });
        const actorName = actor?.displayName || 'Your friend';
        const formattedAmount = formatSettlementAmount(dto.amountMinor, currency);

        const notifyIds = [payer.userId, recipient.userId].filter(
          (id): id is string => Boolean(id && id !== userId),
        );
        for (const uid of notifyIds) {
          const isReceiver = uid === recipient.userId;
          await tx.notification.create({
            data: {
              userId: uid,
              type: NotificationType.SETTLEMENT_CREATED,
              title: isReceiver
                ? `Verify payment of ${formattedAmount}`
                : `Settlement recorded (${formattedAmount})`,
              body: isReceiver
                ? `${actorName} marked ${formattedAmount} as paid. Please confirm you received it, or reject if not received.`
                : `${actorName} recorded a settlement of ${formattedAmount}.`,
              deepLink: groupId ? `/groups/${groupId}` : `/balances`,
              dedupeKey: `settlement-created:${settlement.id}:${uid}`,
            },
          });
        }

        return serializeSettlement(settlement);
      },
    });

    await this.personalSync.syncSettlementSafely(result.id, {
      userId,
      payment: myPayment,
    });

    const [named] = await this.withNames([result]);
    return { settlement: named, replayed };
  }

  async verifySettlement(
    userId: string,
    settlementId: string,
    action: 'CONFIRM' | 'REJECT',
    reason?: string,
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
    if (settlement.recipientUserId !== userId) {
      throw new ForbiddenException({
        errorCode: 'ONLY_RECEIVER_CAN_VERIFY',
        message: 'Only the payment receiver can verify or reject this settlement.',
      });
    }
    if (settlement.status === SettlementStatus.REVERSED) {
      throw new BadRequestException({
        errorCode: 'SETTLEMENT_ALREADY_REVERSED',
        message: 'This settlement is already reversed and pending re-verification.',
      });
    }

    const receiver = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    const receiverName = receiver?.displayName || 'Your friend';
    const formattedAmount = formatSettlementAmount(
      settlement.amountMinor,
      settlement.currency,
    );

    if (action === 'CONFIRM') {
      if (settlement.payerUserId) {
        await this.prisma.notification.create({
          data: {
            userId: settlement.payerUserId,
            type: NotificationType.SETTLEMENT_CREATED,
            title: `Payment verified (${formattedAmount})`,
            body: `${receiverName} confirmed receiving ${formattedAmount}. This settlement is complete!`,
            deepLink: settlement.groupId ? `/groups/${settlement.groupId}` : `/balances`,
            dedupeKey: `settlement-verified:${settlement.id}:${settlement.payerUserId}`,
          },
        });
      }
      const [named] = await this.withNames([serializeSettlement(settlement)]);
      return { settlement: named, verification: 'CONFIRMED' as const };
    }

    // REJECT: reverse ledger posting so the balance returns to pending/unpaid,
    // and ask the payer to re-verify.
    const reversed = await this.reverseSettlement(
      userId,
      settlementId,
      reason?.trim() || 'Receiver could not verify payment receipt',
    );
    if (settlement.payerUserId) {
      await this.prisma.notification.create({
        data: {
          userId: settlement.payerUserId,
          type: NotificationType.SETTLEMENT_REVERSED,
          title: `Payment not received — please re-verify`,
          body: `${receiverName} could not verify your ${formattedAmount} payment. This settlement is pending again — please re-check and mark paid once confirmed.`,
          deepLink: settlement.groupId ? `/groups/${settlement.groupId}` : `/balances`,
          dedupeKey: `settlement-rejected:${settlement.id}:${settlement.payerUserId}`,
        },
      });
    }
    return { settlement: reversed, verification: 'REJECTED' as const };
  }

  async reverseSettlement(
    userId: string,
    settlementId: string,
    reason?: string,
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

    if (settlement.context === SharedExpenseContext.GROUP && settlement.groupId) {
      const groupCtx = await this.authz.assertGroupMembership(
        userId,
        settlement.groupId,
        GroupRole.MEMBER,
      );
      const isAuthorized =
        settlement.createdById === userId ||
        settlement.payerUserId === userId ||
        settlement.recipientUserId === userId ||
        groupCtx.membership.role !== GroupRole.MEMBER;
      if (!isAuthorized) {
        throw new ForbiddenException({
          errorCode: 'UNAUTHORIZED_SETTLEMENT_REVERSAL',
          message: 'You are not authorized to reverse this settlement.',
        });
      }
    } else if (
      settlement.createdById !== userId &&
      settlement.payerUserId !== userId &&
      settlement.recipientUserId !== userId
    ) {
      throw new ForbiddenException({
        errorCode: 'UNAUTHORIZED_SETTLEMENT_REVERSAL',
        message: 'You are not authorized to reverse this settlement.',
      });
    }

    if (settlement.status === SettlementStatus.REVERSED) {
      throw new BadRequestException({
        errorCode: 'SETTLEMENT_ALREADY_REVERSED',
        message: 'This settlement has already been reversed.',
      });
    }

    const contextKey =
      settlement.context === SharedExpenseContext.GROUP
        ? `group:${settlement.groupId}`
        : `direct:${settlement.directPairKey}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.settlement.update({
        where: { id: settlementId },
        data: {
          status: SettlementStatus.REVERSED,
          reversedAt: new Date(),
          reversedById: userId,
          reversalReason: reason?.trim() || null,
          version: { increment: 1 },
        },
      });

      await this.ledger.postEntriesTx(tx, {
        entryType: LedgerEntryType.SETTLEMENT_REVERSAL,
        context: settlement.context,
        contextKey,
        groupId: settlement.groupId,
        directPairKey: settlement.directPairKey,
        settlementId: settlement.id,
        actorId: userId,
        currency: settlement.currency,
        auditRef: `settlement:${settlement.id}:reverse`,
        items: [
          {
            userId: settlement.payerUserId,
            guestIdentityId: settlement.payerGuestId,
            participantKey: settlement.payerKey,
            deltaMinor: -settlement.amountMinor,
          },
          {
            userId: settlement.recipientUserId,
            guestIdentityId: settlement.recipientGuestId,
            participantKey: settlement.recipientKey,
            deltaMinor: settlement.amountMinor,
          },
        ],
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.SETTLEMENT_REVERSED,
          actorId: userId,
          groupId: settlement.groupId,
          settlementId: settlement.id,
          summary: `Reversed settlement of ${formatSettlementAmount(settlement.amountMinor, settlement.currency)}`,
        },
      });

      return serializeSettlement(updated);
    });
    await this.personalSync.syncSettlementSafely(settlementId);
    return result;
  }

  async listGroupSettlements(
    userId: string,
    groupId: string,
    query: ListSettlementsQueryDto,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);
    const limit = query.limit ?? 25;

    const rows = await this.prisma.settlement.findMany({
      where: { groupId },
      orderBy: [{ settledAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withNames(slice.map(serializeSettlement)),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async listMySettlements(userId: string, query: ListSettlementsQueryDto) {
    const limit = query.limit ?? 25;
    const userKey = `u:${userId}`;

    const rows = await this.prisma.settlement.findMany({
      where: {
        ...(query.groupId ? { groupId: query.groupId } : {}),
        ...(query.friendUserId
          ? { directPairKey: directPairKeyOf(userId, query.friendUserId) }
          : {}),
        OR: [
          { payerKey: userKey },
          { recipientKey: userKey },
          { createdById: userId },
        ],
      },
      orderBy: [{ settledAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withNames(slice.map(serializeSettlement)),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }
}
