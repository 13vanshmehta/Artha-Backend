import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityEventType,
  GroupCategory,
  GroupMemberStatus,
  GroupRole,
  NotificationType,
  UserStatus,
} from '@prisma/client';
import { MailService } from '../auth/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { SocialService } from '../social/social.service';
import {
  AddGroupMemberDto,
  CreateGroupDto,
  TransferGroupOwnershipDto,
  UpdateGroupDto,
  UpdateGroupMemberRoleDto,
} from './dto/groups.dto';
import { GroupAuthorizationService } from './group-authorization.service';

const MAX_GROUP_PAGE_SIZE = 100;

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly mailService: MailService,
    private readonly socialService: SocialService,
  ) {}

  async createGroup(userId: string, dto: CreateGroupDto) {
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.expenseGroup.create({
        data: {
          name: dto.name.trim(),
          category: dto.category ?? GroupCategory.OTHER,
          imageUrl: dto.imageUrl?.trim() || null,
          bannerUrl: dto.bannerUrl?.trim() || null,
          currency: (dto.currency?.trim() || 'INR').toUpperCase(),
          simplifyDebts: dto.simplifyDebts ?? false,
          allowMemberInvites: dto.allowMemberInvites ?? true,
          allowMemberExpenseEdit: dto.allowMemberExpenseEdit ?? true,
          createdById: userId,
          members: {
            create: {
              userId,
              role: GroupRole.OWNER,
              status: GroupMemberStatus.ACTIVE,
            },
          },
        },
        include: {
          members: {
            where: { status: GroupMemberStatus.ACTIVE },
          },
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.GROUP_CREATED,
          actorId: userId,
          groupId: group.id,
          summary: `Created group "${group.name}"`,
        },
      });

      return group;
    });
  }

  async listMyGroups(
    userId: string,
    includeArchived = false,
    search?: string,
  ) {
    const q = search?.trim();
    const groups = await this.prisma.expenseGroup.findMany({
      where: {
        deletedAt: null,
        ...(includeArchived ? {} : { isArchived: false }),
        ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
        members: {
          some: { userId, status: GroupMemberStatus.ACTIVE },
        },
      },
      // The banner is only shown on the group page; keep the list light.
      omit: { bannerUrl: true },
      include: {
        members: {
          where: { status: GroupMemberStatus.ACTIVE },
          include: {
            user: {
              select: {
                id: true,
                username: true,
                displayName: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_GROUP_PAGE_SIZE,
    });

    if (groups.length === 0) return [];

    const groupIds = groups.map((g) => g.id);
    const projections = await this.prisma.balanceProjection.findMany({
      where: {
        groupId: { in: groupIds },
        participantKey: `u:${userId}`,
      },
      select: {
        groupId: true,
        currency: true,
        netBalanceMinor: true,
      },
    });

    // Balances are kept per currency and never summed across currencies. The
    // headline is the group's own currency; other currencies are listed separately.
    const byGroup = new Map<string, Map<string, bigint>>();
    for (const p of projections) {
      if (!p.groupId || p.netBalanceMinor === 0n) continue;
      const m = byGroup.get(p.groupId) ?? new Map<string, bigint>();
      m.set(p.currency, (m.get(p.currency) ?? 0n) + p.netBalanceMinor);
      byGroup.set(p.groupId, m);
    }

    return groups.map((g) => ({
      ...g,
      currency: g.currency,
      ...summarizeGroupBalances(g.currency, byGroup.get(g.id)),
    }));
  }

  async getGroup(userId: string, groupId: string) {
    const ctx = await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);

    const [group, projections, spendingAgg] = await Promise.all([
      this.prisma.expenseGroup.findUnique({
        where: { id: groupId },
        include: {
          members: {
            where: { status: GroupMemberStatus.ACTIVE },
            include: {
              user: {
                select: {
                  id: true,
                  username: true,
                  displayName: true,
                  avatarUrl: true,
                },
              },
            },
          },
          guests: {
            where: { claimedByUserId: null },
          },
        },
      }),
      this.prisma.balanceProjection.findMany({
        where: { groupId, participantKey: `u:${userId}` },
        select: { currency: true, netBalanceMinor: true },
      }),
      this.prisma.sharedExpense.groupBy({
        by: ['currency'],
        where: { groupId, isDeleted: false },
        _sum: { totalAmountMinor: true },
      }),
    ]);

    if (!group) return null;

    const perCurrency = new Map<string, bigint>();
    for (const p of projections) {
      if (p.netBalanceMinor === 0n) continue;
      perCurrency.set(p.currency, (perCurrency.get(p.currency) ?? 0n) + p.netBalanceMinor);
    }
    const spendingByCurrency = spendingAgg
      .map((r) => ({
        currency: r.currency,
        totalMinor: (r._sum.totalAmountMinor ?? 0n).toString(),
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency));

    return {
      ...group,
      myRole: ctx.membership.role,
      memberCount: group.members.length + group.guests.length,
      ...summarizeGroupBalances(group.currency, perCurrency),
      // Group-currency spending only; other currencies are in spendingByCurrency.
      totalSpendingMinor:
        spendingByCurrency.find((r) => r.currency === group.currency)?.totalMinor ?? '0',
      spendingByCurrency,
    };
  }

  async updateGroup(userId: string, groupId: string, dto: UpdateGroupDto) {
    const groupCtx = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.ADMIN,
    );

    if (groupCtx.isArchived) {
      throw new BadRequestException({
        errorCode: 'GROUP_ARCHIVED',
        message: 'Archived groups must be restored before editing.',
      });
    }

    if (dto.version !== undefined && dto.version !== groupCtx.version) {
      throw new ConflictException({
        errorCode: 'VERSION_CONFLICT',
        message: 'Group was modified concurrently. Please refresh and retry.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expenseGroup.update({
        where: { id: groupId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.imageUrl !== undefined
            ? { imageUrl: dto.imageUrl?.trim() || null }
            : {}),
          ...(dto.bannerUrl !== undefined
            ? { bannerUrl: dto.bannerUrl?.trim() || null }
            : {}),
          ...(dto.currency !== undefined
            ? { currency: dto.currency.trim().toUpperCase() }
            : {}),
          ...(dto.simplifyDebts !== undefined
            ? { simplifyDebts: dto.simplifyDebts }
            : {}),
          ...(dto.allowMemberInvites !== undefined
            ? { allowMemberInvites: dto.allowMemberInvites }
            : {}),
          ...(dto.allowMemberExpenseEdit !== undefined
            ? { allowMemberExpenseEdit: dto.allowMemberExpenseEdit }
            : {}),
          version: { increment: 1 },
        },
        include: {
          members: {
            where: { status: GroupMemberStatus.ACTIVE },
          },
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.GROUP_UPDATED,
          actorId: userId,
          groupId,
          summary: `Updated group "${updated.name}"`,
        },
      });

      return updated;
    });
  }

  async addGroupMember(
    userId: string,
    inviterName: string,
    groupId: string,
    dto: AddGroupMemberDto,
  ) {
    const callerMembership = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.ADMIN,
    );

    if (callerMembership.isArchived) {
      throw new BadRequestException({
        errorCode: 'GROUP_ARCHIVED',
        message: 'Cannot add members to an archived group.',
      });
    }

    const requestedRole = dto.role ?? GroupRole.MEMBER;
    if (
      requestedRole !== GroupRole.MEMBER &&
      callerMembership.membership.role !== GroupRole.OWNER
    ) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_GROUP_ROLE',
        message: 'Only a group owner can assign ADMIN or OWNER roles.',
      });
    }

    if (
      dto.userId !== userId &&
      (await this.socialService.isBlockedEitherWay(userId, dto.userId))
    ) {
      throw new ForbiddenException({
        errorCode: 'USER_BLOCKED',
        message: 'Cannot add a blocked user to a group.',
      });
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: dto.userId },
      select: {
        id: true,
        status: true,
        deletedAt: true,
        email: true,
        displayName: true,
      },
    });

    if (
      !targetUser ||
      targetUser.deletedAt !== null ||
      targetUser.status !== UserStatus.ACTIVE
    ) {
      throw new NotFoundException({
        errorCode: 'TARGET_USER_NOT_FOUND',
        message: 'The specified user could not be found or is not active.',
      });
    }

    const existingTargetMembership =
      await this.prisma.expenseGroupMember.findUnique({
        where: {
          groupId_userId: {
            groupId,
            userId: dto.userId,
          },
        },
      });

    if (
      existingTargetMembership?.status === GroupMemberStatus.ACTIVE &&
      existingTargetMembership.role === GroupRole.OWNER &&
      requestedRole !== GroupRole.OWNER
    ) {
      throw new BadRequestException({
        errorCode: 'CANNOT_DEMOTE_GROUP_OWNER',
        message: 'The group owner cannot be demoted through member upsert.',
      });
    }

    const member = await this.prisma.$transaction(async (tx) => {
      const upserted = await tx.expenseGroupMember.upsert({
        where: {
          groupId_userId: {
            groupId,
            userId: dto.userId,
          },
        },
        create: {
          groupId,
          userId: dto.userId,
          role: requestedRole,
          status: GroupMemberStatus.ACTIVE,
        },
        update: {
          role: requestedRole,
          status: GroupMemberStatus.ACTIVE,
          leftAt: null,
          removedById: null,
        },
      });

      if (
        !existingTargetMembership ||
        existingTargetMembership.status !== GroupMemberStatus.ACTIVE
      ) {
        await tx.activityEvent.create({
          data: {
            eventType: ActivityEventType.MEMBER_ADDED,
            actorId: userId,
            groupId,
            targetUserId: dto.userId,
            summary: `Added ${targetUser.displayName} to ${callerMembership.name}`,
          },
        });

        if (dto.userId !== userId) {
          await tx.notification.create({
            data: {
              userId: dto.userId,
              type: NotificationType.GROUP_MEMBER_ADDED,
              title: `Added to ${callerMembership.name}`,
              body: `${inviterName} added you to "${callerMembership.name}".`,
              deepLink: `/groups/${groupId}`,
              dedupeKey: `group-added:${groupId}:${dto.userId}:${Date.now()}`,
            },
          });
        }
      }

      return upserted;
    });

    if (
      (!existingTargetMembership ||
        existingTargetMembership.status !== GroupMemberStatus.ACTIVE) &&
      targetUser.email
    ) {
      this.mailService
        .sendGroupInvitationEmail({
          to: targetUser.email,
          recipientName: targetUser.displayName || 'Artha Member',
          inviterName,
          groupName: callerMembership.name,
          role: requestedRole,
        })
        .catch(() => {});
    }

    return member;
  }

  async updateMemberRole(
    userId: string,
    groupId: string,
    targetUserId: string,
    dto: UpdateGroupMemberRoleDto,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.OWNER);

    if (dto.role === GroupRole.OWNER) {
      throw new BadRequestException({
        errorCode: 'USE_OWNERSHIP_TRANSFER',
        message: 'Use the ownership transfer endpoint to assign a new OWNER.',
      });
    }

    const member = await this.prisma.expenseGroupMember.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
    });

    if (!member || member.status !== GroupMemberStatus.ACTIVE) {
      throw new NotFoundException({
        errorCode: 'MEMBER_NOT_FOUND',
        message: 'Active group member not found.',
      });
    }

    if (member.role === GroupRole.OWNER) {
      throw new BadRequestException({
        errorCode: 'CANNOT_DEMOTE_GROUP_OWNER',
        message: 'Transfer ownership before changing the owner role.',
      });
    }

    const updated = await this.prisma.expenseGroupMember.update({
      where: { id: member.id },
      data: { role: dto.role },
    });

    await this.prisma.activityEvent.create({
      data: {
        eventType: ActivityEventType.MEMBER_ROLE_CHANGED,
        actorId: userId,
        groupId,
        targetUserId,
        summary: `Updated member role to ${dto.role}`,
      },
    });

    return updated;
  }

  async transferOwnership(
    userId: string,
    groupId: string,
    dto: TransferGroupOwnershipDto,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.OWNER);

    if (dto.newOwnerUserId === userId) {
      throw new BadRequestException({
        errorCode: 'ALREADY_OWNER',
        message: 'You are already the owner of this group.',
      });
    }

    const targetMember = await this.prisma.expenseGroupMember.findUnique({
      where: { groupId_userId: { groupId, userId: dto.newOwnerUserId } },
    });
    if (!targetMember || targetMember.status !== GroupMemberStatus.ACTIVE) {
      throw new BadRequestException({
        errorCode: 'TARGET_NOT_ACTIVE_MEMBER',
        message: 'The new owner must be an active member of the group.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.expenseGroupMember.update({
        where: { groupId_userId: { groupId, userId } },
        data: { role: GroupRole.ADMIN },
      });
      const newOwnerMember = await tx.expenseGroupMember.update({
        where: { id: targetMember.id },
        data: { role: GroupRole.OWNER },
      });
      await tx.expenseGroup.update({
        where: { id: groupId },
        data: { createdById: dto.newOwnerUserId, version: { increment: 1 } },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.GROUP_OWNERSHIP_TRANSFERRED,
          actorId: userId,
          groupId,
          targetUserId: dto.newOwnerUserId,
          summary: 'Transferred group ownership',
        },
      });
      return newOwnerMember;
    });
  }

  private async hasOutstandingGroupBalance(
    groupId: string,
    participantKey: string,
  ): Promise<boolean> {
    const nonZero = await this.prisma.balanceProjection.findFirst({
      where: {
        groupId,
        participantKey,
        netBalanceMinor: { not: 0n },
      },
      select: { id: true },
    });
    return nonZero !== null;
  }

  async removeMember(
    userId: string,
    groupId: string,
    targetUserId: string,
  ) {
    const caller = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.ADMIN,
    );

    if (targetUserId === userId) {
      throw new BadRequestException({
        errorCode: 'USE_LEAVE_GROUP',
        message: 'Use the leave group endpoint to leave a group yourself.',
      });
    }

    const target = await this.prisma.expenseGroupMember.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
    });
    if (!target || target.status !== GroupMemberStatus.ACTIVE) {
      throw new NotFoundException({
        errorCode: 'MEMBER_NOT_FOUND',
        message: 'Active group member not found.',
      });
    }
    if (target.role === GroupRole.OWNER) {
      throw new ForbiddenException({
        errorCode: 'CANNOT_REMOVE_OWNER',
        message: 'The group owner cannot be removed.',
      });
    }
    if (
      target.role === GroupRole.ADMIN &&
      caller.membership.role !== GroupRole.OWNER
    ) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_GROUP_ROLE',
        message: 'Only the group owner can remove an admin.',
      });
    }

    if (await this.hasOutstandingGroupBalance(groupId, `u:${targetUserId}`)) {
      throw new ConflictException({
        errorCode: 'MEMBER_HAS_OUTSTANDING_BALANCE',
        message:
          'Cannot remove a member with unsettled balances in this group. Settle all balances first.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expenseGroupMember.update({
        where: { id: target.id },
        data: {
          status: GroupMemberStatus.REMOVED,
          leftAt: new Date(),
          removedById: userId,
        },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.MEMBER_REMOVED,
          actorId: userId,
          groupId,
          targetUserId,
          summary: 'Removed a member from the group',
        },
      });
      return updated;
    });
  }

  async leaveGroup(userId: string, groupId: string) {
    const caller = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );

    if (caller.membership.role === GroupRole.OWNER) {
      throw new BadRequestException({
        errorCode: 'OWNER_MUST_TRANSFER_BEFORE_LEAVING',
        message:
          'Transfer group ownership to another member before leaving, or archive/delete the group.',
      });
    }

    if (await this.hasOutstandingGroupBalance(groupId, `u:${userId}`)) {
      throw new ConflictException({
        errorCode: 'MEMBER_HAS_OUTSTANDING_BALANCE',
        message:
          'You have unsettled balances in this group. Please settle up before leaving.',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expenseGroupMember.update({
        where: { id: caller.membership.id },
        data: {
          status: GroupMemberStatus.LEFT,
          leftAt: new Date(),
        },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.MEMBER_LEFT,
          actorId: userId,
          groupId,
          summary: 'Left the group',
        },
      });
      return updated;
    });
  }

  async archiveGroup(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.OWNER);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expenseGroup.update({
        where: { id: groupId },
        data: {
          isArchived: true,
          archivedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.GROUP_ARCHIVED,
          actorId: userId,
          groupId,
          summary: `Archived group "${updated.name}"`,
        },
      });
      return updated;
    });
  }

  async restoreGroup(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.OWNER);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expenseGroup.update({
        where: { id: groupId },
        data: {
          isArchived: false,
          archivedAt: null,
          version: { increment: 1 },
        },
      });
      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.GROUP_RESTORED,
          actorId: userId,
          groupId,
          summary: `Restored group "${updated.name}"`,
        },
      });
      return updated;
    });
  }

  async deleteGroup(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.OWNER);

    const nonZeroBalance = await this.prisma.balanceProjection.findFirst({
      where: { groupId, netBalanceMinor: { not: 0n } },
      select: { id: true },
    });
    if (nonZeroBalance) {
      throw new ConflictException({
        errorCode: 'GROUP_HAS_OUTSTANDING_BALANCES',
        message:
          'Cannot delete a group with unsettled balances. Settle all balances or archive the group instead.',
      });
    }

    const expenseCount = await this.prisma.sharedExpense.count({
      where: { groupId },
    });

    if (expenseCount > 0) {
      // Preserve financial history via soft-delete + archive
      const now = new Date();
      await this.prisma.expenseGroup.update({
        where: { id: groupId },
        data: {
          isArchived: true,
          archivedAt: now,
          deletedAt: now,
          version: { increment: 1 },
        },
      });
      return { deleted: true, softDeleted: true, groupId };
    }

    await this.prisma.expenseGroup.delete({ where: { id: groupId } });
    return { deleted: true, softDeleted: false, groupId };
  }
}

/**
 * Headline balance in the group's currency plus every other currency it holds.
 * Never adds amounts in different currencies together.
 */
export function summarizeGroupBalances(
  groupCurrency: string,
  perCurrency: Map<string, bigint> | undefined,
) {
  const entries = [...(perCurrency ?? new Map<string, bigint>()).entries()]
    .filter(([, v]) => v !== 0n)
    .sort(([a], [b]) => (a === groupCurrency ? -1 : b === groupCurrency ? 1 : a.localeCompare(b)));
  const headline = perCurrency?.get(groupCurrency) ?? 0n;
  const balanceDirection =
    headline === 0n ? 'SETTLED' : headline > 0n ? 'YOU_ARE_OWED' : 'YOU_OWE';
  return {
    myNetBalanceMinor: headline.toString(),
    balanceDirection,
    balancesByCurrency: entries.map(([currency, net]) => ({
      currency,
      netMinor: net.toString(),
      direction: net > 0n ? 'YOU_ARE_OWED' : 'YOU_OWE',
    })),
    /** True when there is an unsettled balance in a currency other than the group's. */
    hasOtherCurrencyBalances: entries.some(([c]) => c !== groupCurrency),
  };
}
