import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityEventType,
  GroupMemberStatus,
  GroupRole,
  NotificationType,
} from '@prisma/client';
import { MailService } from '../../auth/mail.service';
import { CacheService } from '../../common/cache/cache.service';
import { formatMinorToMajorString } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class ActivityNotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly cache: CacheService,
    private readonly mailService: MailService,
  ) {}

  /** Adds the actor's display name and the group name to activity rows. */
  private async withNames<T extends { actorId: string; groupId: string | null }>(rows: T[]) {
    const actorIds = [...new Set(rows.map((r) => r.actorId))];
    const groupIds = [...new Set(rows.map((r) => r.groupId).filter((g): g is string => !!g))];
    const [users, groups] = await Promise.all([
      actorIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, displayName: true },
          })
        : [],
      groupIds.length
        ? this.prisma.expenseGroup.findMany({
            where: { id: { in: groupIds } },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const userNames = new Map(users.map((u) => [u.id, u.displayName]));
    const groupNames = new Map(groups.map((g) => [g.id, g.name]));
    return rows.map((r) => ({
      ...r,
      actorDisplayName: userNames.get(r.actorId) ?? 'Someone',
      groupName: r.groupId ? (groupNames.get(r.groupId) ?? null) : null,
    }));
  }

  async listGroupActivity(
    userId: string,
    groupId: string,
    cursor?: string,
    limit = 25,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);
    const rows = await this.prisma.activityEvent.findMany({
      where: { groupId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withNames(slice),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async listMyActivity(userId: string, cursor?: string, limit = 25) {
    const memberships = await this.prisma.expenseGroupMember.findMany({
      where: { userId, status: GroupMemberStatus.ACTIVE },
      select: { groupId: true },
    });
    const groupIds = memberships.map((m) => m.groupId);

    const rows = await this.prisma.activityEvent.findMany({
      where: {
        OR: [
          { actorId: userId },
          { targetUserId: userId },
          ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withNames(slice),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async listNotifications(
    userId: string,
    unreadOnly = false,
    cursor?: string,
    limit = 25,
  ) {
    const rows = await this.prisma.notification.findMany({
      where: {
        userId,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: slice,
      unreadCount,
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const notif = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!notif || notif.userId !== userId) {
      throw new NotFoundException({
        errorCode: 'NOTIFICATION_NOT_FOUND',
        message: 'Notification not found.',
      });
    }
    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: notif.readAt ?? new Date() },
    });
  }

  async markAllNotificationsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { markedRead: result.count };
  }

  async getNotificationPreferences(userId: string) {
    const existing = await this.prisma.notificationPreference.findUnique({
      where: { userId },
    });
    if (existing) return existing;
    return this.prisma.notificationPreference.create({ data: { userId } });
  }

  async updateNotificationPreferences(
    userId: string,
    data: {
      inAppEnabled?: boolean;
      emailExpenses?: boolean;
      emailSettlements?: boolean;
      emailInvitations?: boolean;
      emailReminders?: boolean;
      emailConnections?: boolean;
    },
  ) {
    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }

  async sendPaymentReminder(params: {
    senderId: string;
    senderName: string;
    targetUserId: string;
    groupId?: string;
    currency: string;
  }) {
    if (params.senderId === params.targetUserId) {
      throw new BadRequestException({
        errorCode: 'SELF_REMINDER_NOT_ALLOWED',
        message: 'You cannot send a payment reminder to yourself.',
      });
    }

    const cooldownKey = `reminder:${params.senderId}:${params.targetUserId}:${params.groupId ?? 'direct'}`;
    if (await this.cache.has(cooldownKey)) {
      throw new HttpException(
        {
          errorCode: 'REMINDER_RATE_LIMITED',
          message:
            'You already sent a payment reminder recently. Please wait before sending another.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let contextKey: string;
    let groupName: string | undefined;
    if (params.groupId) {
      const groupCtx = await this.authz.assertGroupMembership(
        params.senderId,
        params.groupId,
        GroupRole.MEMBER,
      );
      contextKey = `group:${params.groupId}`;
      groupName = groupCtx.name;
    } else {
      const [low, high] =
        params.senderId < params.targetUserId
          ? [params.senderId, params.targetUserId]
          : [params.targetUserId, params.senderId];
      contextKey = `direct:${low}:${high}`;
    }

    const currency = params.currency.trim().toUpperCase();
    const targetProj = await this.prisma.balanceProjection.findUnique({
      where: {
        contextKey_currency_participantKey: {
          contextKey,
          currency,
          participantKey: `u:${params.targetUserId}`,
        },
      },
    });

    if (!targetProj || targetProj.netBalanceMinor >= 0n) {
      throw new BadRequestException({
        errorCode: 'NO_OUTSTANDING_DEBT',
        message: 'This user does not owe any balance in this context.',
      });
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: params.targetUserId },
      include: { notificationPreference: true },
    });
    if (!targetUser || targetUser.deletedAt !== null) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'Target user not found.',
      });
    }

    const owedMinor = -targetProj.netBalanceMinor;
    const major = Number(owedMinor) / 100;
    const symbol = currency === 'INR' ? '₹' : `${currency} `;
    const formattedAmount = `${symbol}${major.toLocaleString('en-IN', {
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;

    await this.prisma.$transaction(async (tx) => {
      await tx.notification.create({
        data: {
          userId: params.targetUserId,
          type: NotificationType.PAYMENT_REMINDER,
          title: `Payment reminder (${formattedAmount})`,
          body: `${params.senderName} sent a friendly reminder to settle ${formattedAmount}${groupName ? ` in ${groupName}` : ''}.`,
          deepLink: params.groupId ? `/groups/${params.groupId}` : `/balances`,
          dedupeKey: `reminder:${params.senderId}:${params.targetUserId}:${Date.now()}`,
        },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.PAYMENT_REMINDER_SENT,
          actorId: params.senderId,
          groupId: params.groupId ?? null,
          targetUserId: params.targetUserId,
          summary: `Sent payment reminder for ${formattedAmount}`,
        },
      });
    });

    await this.cache.set(cooldownKey, true, 12 * 60 * 60);

    if (
      targetUser.email &&
      (targetUser.notificationPreference?.emailReminders ?? true)
    ) {
      this.mailService
        .sendExpenseReminderEmail({
          to: targetUser.email,
          recipientName: targetUser.displayName || 'Artha Member',
          groupName: groupName ?? 'Direct Balance',
          outstandingAmount: Number(
            formatMinorToMajorString(owedMinor, currency),
          ),
          currency,
        })
        .catch(() => {});
    }

    return {
      sent: true,
      targetUserId: params.targetUserId,
      owedMinor: minorToString(owedMinor),
      currency,
    };
  }
}
