import { Injectable } from '@nestjs/common';
import {
  ActivityEventType,
  GroupMemberStatus,
  GroupRole,
  Prisma,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { hashPhoneNumber,expandPhoneVariants } from '../common/phone/phone.utils';

@Injectable()
export class GuestReconciliationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Finds an existing active user that matches a guest's email (preferred, verified)
   * or phone number (when no email was specified on the guest).
   */
  async findMatchingActiveUserForGuest(
    email?: string | null,
    phoneNumber?: string | null,
  ) {
    const normalizedEmail = email?.trim().toLowerCase() || null;
    const cleanPhone = phoneNumber?.trim() || null;

    if (normalizedEmail) {
      const byEmail = await this.prisma.user.findFirst({
        where: {
          normalizedEmail,
          deletedAt: null,
          isActive: true,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: { not: null },
        },
        select: {
          id: true,
          displayName: true,
          username: true,
          avatarUrl: true,
          email: true,
        },
      });
      if (byEmail) return byEmail;
      // When an email was explicitly provided for the guest, do not cross-link
      // to a different email solely by phone number.
      return null;
    }

    if (cleanPhone) {
      const hash = hashPhoneNumber(cleanPhone);
      if (hash) {
        return this.prisma.user.findFirst({
          where: {
            privacyPreference: { is: { discoverableByPhone: true } },
            phoneNumberHash: hash,
            phoneVerifiedAt: { not: null },
            deletedAt: null,
            isActive: true,
            status: UserStatus.ACTIVE,
          },
          select: {
            id: true,
            displayName: true,
            username: true,
            avatarUrl: true,
            email: true,
          },
        });
      }
    }

    return null;
  }

  /**
   * Automatically claims any unclaimed GuestIdentity rows matching this user's
   * verified email or phone number (for email-less guests) and adds the user
   * to the corresponding groups.
   */
  async autoLinkMatchingGuestsForUser(userId: string): Promise<number> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        normalizedEmail: true,
        emailVerifiedAt: true,
        phoneNumber: true, phoneVerifiedAt: true, privacyPreference: true,
        status: true,
        isActive: true,
        deletedAt: true,
      },
    });

    if (
      !user ||
      user.deletedAt !== null ||
      !user.isActive ||
      user.status !== UserStatus.ACTIVE
    ) {
      return 0;
    }

    const orClauses: Prisma.GuestIdentityWhereInput[] = [];
    if (user.emailVerifiedAt !== null && user.normalizedEmail) {
      orClauses.push({ normalizedEmail: user.normalizedEmail });
    }
    if (user.phoneVerifiedAt && user.phoneNumber && user.privacyPreference?.discoverableByPhone) {
      const variants = expandPhoneVariants(user.phoneNumber);
      if (variants.length > 0) {
        orClauses.push({
          phoneNumber: { in: variants },
        });
      }
    }

    if (orClauses.length === 0) {
      return 0;
    }

    const candidates = await this.prisma.guestIdentity.findMany({
      where: {
        claimedByUserId: null,
        OR: orClauses,
      },
      select: {
        id: true,
        groupId: true,
      },
    });

    let linkedCount = 0;
    for (const candidate of candidates) {
      const linked = await this.prisma.$transaction(async (tx) => {
        const fresh = await tx.guestIdentity.findUnique({
          where: { id: candidate.id },
          select: { id: true, groupId: true, claimedByUserId: true },
        });
        if (!fresh || fresh.claimedByUserId) {
          return false;
        }

        await this.reconcileGuestToUserTx(tx, fresh.id, user.id);

        if (fresh.groupId) {
          const group = await tx.expenseGroup.findUnique({
            where: { id: fresh.groupId },
            select: { id: true, deletedAt: true },
          });
          if (group && group.deletedAt === null) {
            await tx.expenseGroupMember.upsert({
              where: {
                groupId_userId: { groupId: fresh.groupId, userId: user.id },
              },
              create: {
                groupId: fresh.groupId,
                userId: user.id,
                role: GroupRole.MEMBER,
                status: GroupMemberStatus.ACTIVE,
              },
              update: {
                status: GroupMemberStatus.ACTIVE,
                leftAt: null,
              },
            });
          }
        }
        return true;
      });
      if (linked) linkedCount++;
    }

    return linkedCount;
  }

  /**
   * Transactionally migrates all financial rows from g:<guestId> to u:<userId>,
   * merging any overlapping expense/balance records cleanly so no balances are duplicated.
   */
  async reconcileGuestToUserTx(
    tx: Prisma.TransactionClient,
    guestId: string,
    userId: string,
  ): Promise<void> {
    const guestKey = `g:${guestId}`;
    const userKey = `u:${userId}`;

    // 1. Payers
    const guestPayers = await tx.expensePayer.findMany({
      where: { participantKey: guestKey },
    });
    for (const gp of guestPayers) {
      const existing = await tx.expensePayer.findUnique({
        where: {
          expenseId_participantKey: {
            expenseId: gp.expenseId,
            participantKey: userKey,
          },
        },
      });
      if (existing) {
        await tx.expensePayer.update({
          where: { id: existing.id },
          data: { paidAmountMinor: existing.paidAmountMinor + gp.paidAmountMinor },
        });
        await tx.expensePayer.delete({ where: { id: gp.id } });
      } else {
        await tx.expensePayer.update({
          where: { id: gp.id },
          data: { userId, guestIdentityId: null, participantKey: userKey },
        });
      }
    }

    // 2. Splits
    const guestSplits = await tx.expenseSplit.findMany({
      where: { participantKey: guestKey },
    });
    for (const gs of guestSplits) {
      const existing = await tx.expenseSplit.findUnique({
        where: {
          expenseId_participantKey: {
            expenseId: gs.expenseId,
            participantKey: userKey,
          },
        },
      });
      if (existing) {
        await tx.expenseSplit.update({
          where: { id: existing.id },
          data: { owedAmountMinor: existing.owedAmountMinor + gs.owedAmountMinor },
        });
        await tx.expenseSplit.delete({ where: { id: gs.id } });
      } else {
        await tx.expenseSplit.update({
          where: { id: gs.id },
          data: { userId, guestIdentityId: null, participantKey: userKey },
        });
      }
    }

    // 3. Item Allocations
    const guestItemAllocs = await tx.expenseItemAllocation.findMany({
      where: { participantKey: guestKey },
    });
    for (const gia of guestItemAllocs) {
      const existing = await tx.expenseItemAllocation.findUnique({
        where: {
          itemId_participantKey: {
            itemId: gia.itemId,
            participantKey: userKey,
          },
        },
      });
      if (existing) {
        await tx.expenseItemAllocation.update({
          where: { id: existing.id },
          data: {
            shares: existing.shares + gia.shares,
            allocatedMinor: existing.allocatedMinor + gia.allocatedMinor,
          },
        });
        await tx.expenseItemAllocation.delete({ where: { id: gia.id } });
      } else {
        await tx.expenseItemAllocation.update({
          where: { id: gia.id },
          data: { userId, guestIdentityId: null, participantKey: userKey },
        });
      }
    }

    // 4. Settlements (payer and recipient)
    await tx.settlement.updateMany({
      where: { payerKey: guestKey },
      data: { payerUserId: userId, payerGuestId: null, payerKey: userKey },
    });
    await tx.settlement.updateMany({
      where: { recipientKey: guestKey },
      data: {
        recipientUserId: userId,
        recipientGuestId: null,
        recipientKey: userKey,
      },
    });

    // 5. Collaborative Ledger Entries
    await tx.collaborativeLedgerEntry.updateMany({
      where: { participantKey: guestKey },
      data: { userId, guestIdentityId: null, participantKey: userKey },
    });

    // 6. Balance Projections (merge if user already has a projection in same context & currency)
    const guestProjections = await tx.balanceProjection.findMany({
      where: { participantKey: guestKey },
    });
    for (const gp of guestProjections) {
      const existing = await tx.balanceProjection.findUnique({
        where: {
          contextKey_currency_participantKey: {
            contextKey: gp.contextKey,
            currency: gp.currency,
            participantKey: userKey,
          },
        },
      });
      if (existing) {
        await tx.balanceProjection.update({
          where: { id: existing.id },
          data: { netBalanceMinor: existing.netBalanceMinor + gp.netBalanceMinor },
        });
        await tx.balanceProjection.delete({ where: { id: gp.id } });
      } else {
        await tx.balanceProjection.update({
          where: { id: gp.id },
          data: { userId, guestIdentityId: null, participantKey: userKey },
        });
      }
    }

    // 7. Mark guest claimed
    const guest = await tx.guestIdentity.update({
      where: { id: guestId },
      data: {
        claimedByUserId: userId,
        claimedAt: new Date(),
      },
    });

    await tx.activityEvent.create({
      data: {
        eventType: ActivityEventType.GUEST_CLAIMED,
        actorId: userId,
        groupId: guest.groupId,
        summary: `Guest "${guest.displayName}" claimed by registered account`,
      },
    });
  }
}
