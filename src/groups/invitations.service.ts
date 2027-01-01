import {ConfigService} from '@nestjs/config';
import {ValidatedEnvConfig} from '../config/env.validation';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityEventType,
  GroupMemberStatus,
  GroupRole,
  InvitationChannel,
  InvitationStatus,
  NotificationType,
  Prisma,
  UserStatus,
} from '@prisma/client';
import { MailService } from '../auth/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { SocialService } from '../social/social.service';
import {
  CreateGroupInvitationDto,
  CreateGuestMemberDto,
} from './dto/invitations.dto';
import { GroupAuthorizationService } from './group-authorization.service';
import { GuestReconciliationService } from './guest-reconciliation.service';
import { phonesMatch } from '../common/phone/phone.utils';

/** Join-code alphabet: no 0/O or 1/I, so codes survive being read aloud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_MAX_USES = 200;
const CODE_TTL_DAYS = 30;

function generateJoinCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

/** "k7m2-qx9p" -> "K7M2QX9P"; null when it cannot be a join code. */
export function normalizeJoinCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return code.length === CODE_LENGTH && /^[A-HJ-NP-Z2-9]+$/.test(code)
    ? code
    : null;
}

/** "K7M2QX9P" -> "K7M2-QX9P" for display. */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly config:ConfigService<ValidatedEnvConfig,true>,
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly socialService: SocialService,
    private readonly mailService: MailService,
    private readonly guestReconciliation: GuestReconciliationService,
  ) {}

  async createInvitation(
    inviterId: string,
    inviterName: string,
    groupId: string,
    dto: CreateGroupInvitationDto,
  ) {
    const groupCtx = await this.authz.assertGroupMembership(
      inviterId,
      groupId,
      GroupRole.MEMBER,
    );

    if (
      !groupCtx.allowMemberInvites &&
      groupCtx.membership.role === GroupRole.MEMBER
    ) {
      throw new ForbiddenException({
        errorCode: 'INVITES_DISABLED_FOR_MEMBERS',
        message: 'Only group admins or the owner can send invitations.',
      });
    }

    const role = dto.role ?? GroupRole.MEMBER;
    if (
      role !== GroupRole.MEMBER &&
      groupCtx.membership.role !== GroupRole.OWNER
    ) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_GROUP_ROLE',
        message: 'Only a group owner can invite with ADMIN or OWNER role.',
      });
    }

    const channel =
      dto.channel ??
      (dto.inviteeUserId
        ? InvitationChannel.IN_APP
        : dto.inviteeEmail
          ? InvitationChannel.EMAIL
          : dto.inviteePhone
            ? InvitationChannel.PHONE
            : InvitationChannel.LINK);

    if (dto.inviteeUserId) {
      if (await this.socialService.isBlockedEitherWay(inviterId, dto.inviteeUserId)) {
        throw new ForbiddenException({
          errorCode: 'USER_BLOCKED',
          message: 'Cannot invite a blocked user.',
        });
      }
      const targetUser = await this.prisma.user.findFirst({
        where: {
          id: dto.inviteeUserId,
          deletedAt: null,
          status: UserStatus.ACTIVE,
        },
        select: { id: true, email: true, displayName: true },
      });
      if (!targetUser) {
        throw new NotFoundException({
          errorCode: 'TARGET_USER_NOT_FOUND',
          message: 'Target user not found or inactive.',
        });
      }

      const existingMember = await this.prisma.expenseGroupMember.findUnique({
        where: { groupId_userId: { groupId, userId: dto.inviteeUserId } },
      });
      if (existingMember?.status === GroupMemberStatus.ACTIVE) {
        throw new ConflictException({
          errorCode: 'ALREADY_GROUP_MEMBER',
          message: 'This user is already an active member of the group.',
        });
      }
    }

    if (dto.guestIdentityId) {
      const guest = await this.prisma.guestIdentity.findUnique({
        where: { id: dto.guestIdentityId },
      });
      if (!guest || guest.groupId !== groupId || guest.claimedByUserId) {
        throw new BadRequestException({
          errorCode: 'INVALID_GUEST_IDENTITY',
          message: 'Guest identity not found in this group or already claimed.',
        });
      }
    }

    const rawToken = randomBytes(24).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const expiresInDays = dto.expiresInDays ?? this.config.get('INVITATION_EXPIRY_DAYS',{infer:true});
    const expiresAt = new Date(
      Date.now() + expiresInDays * 24 * 60 * 60 * 1000,
    );
    const maxUses = channel === InvitationChannel.LINK ? (dto.maxUses ?? 1) : 1;

    const invitation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.groupInvitation.create({
        data: {
          groupId,
          inviterId,
          inviteeUserId: dto.inviteeUserId ?? null,
          guestIdentityId: dto.guestIdentityId ?? null,
          inviteeEmail: dto.inviteeEmail?.trim() ?? null,
          normalizedInviteeEmail: dto.inviteeEmail?.trim().toLowerCase() ?? null,
          inviteePhone: dto.inviteePhone?.trim() ?? null,
          channel,
          role,
          tokenHash,
          status: InvitationStatus.PENDING,
          maxUses,
          expiresAt,
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.INVITATION_SENT,
          actorId: inviterId,
          groupId,
          targetUserId: dto.inviteeUserId ?? null,
          summary: `Invited a member to ${groupCtx.name}`,
        },
      });

      if (dto.inviteeUserId) {
        await tx.notification.create({
          data: {
            userId: dto.inviteeUserId,
            type: NotificationType.GROUP_INVITATION,
            title: `Group invitation: ${groupCtx.name}`,
            body: `${inviterName} invited you to join "${groupCtx.name}".`,
            deepLink: `/invitations`,
            dedupeKey: `group-invite:${created.id}`,
          },
        });
      }

      return created;
    });

    if (dto.inviteeEmail) {
      this.mailService
        .sendGroupInvitationEmail({
          to: dto.inviteeEmail.trim(),
          recipientName: 'Artha Member',
          inviterName,
          groupName: groupCtx.name,
          role,
        })
        .catch(() => {});
    }

    return {
      invitation: {
        id: invitation.id,
        groupId: invitation.groupId,
        channel: invitation.channel,
        role: invitation.role,
        status: invitation.status,
        maxUses: invitation.maxUses,
        useCount: invitation.useCount,
        expiresAt: invitation.expiresAt.toISOString(),
        inviteeUserId: invitation.inviteeUserId,
        guestIdentityId: invitation.guestIdentityId,
        inviteeEmail: invitation.inviteeEmail,
        inviteePhone: invitation.inviteePhone,
        createdAt: invitation.createdAt.toISOString(),
      },
      // Returned once at creation time for LINK/EMAIL/PHONE sharing
      inviteToken: rawToken,
      inviteUrl:this.config.get('APP_PUBLIC_URL',{infer:true})?this.config.get('APP_PUBLIC_URL',{infer:true})+'/group/invite/'+rawToken:'artha://invite/'+rawToken,
    };
  }

  async listGroupInvitations(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);

    const invitations = await this.prisma.groupInvitation.findMany({
      where: { groupId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return {
      items: invitations.map((i) => ({
        id: i.id,
        groupId: i.groupId,
        inviterId: i.inviterId,
        inviteeUserId: i.inviteeUserId,
        guestIdentityId: i.guestIdentityId,
        inviteeEmail: i.inviteeEmail,
        channel: i.channel,
        role: i.role,
        status:
          i.status === InvitationStatus.PENDING && i.expiresAt <= new Date()
            ? InvitationStatus.EXPIRED
            : i.status,
        maxUses: i.maxUses,
        useCount: i.useCount,
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      })),
    };
  }

  async listMyPendingInvitations(userId: string, userEmail?: string) {
    const now = new Date();
    const normalizedEmail = userEmail?.trim().toLowerCase();

    const invitations = await this.prisma.groupInvitation.findMany({
      where: {
        status: InvitationStatus.PENDING,
        expiresAt: { gt: now },
        OR: [
          { inviteeUserId: userId },
          ...(normalizedEmail
            ? [{ normalizedInviteeEmail: normalizedEmail }]
            : []),
        ],
      },
      include: {
        group: {
          select: { id: true, name: true, currency: true, category: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const inviterIds = [...new Set(invitations.map((i) => i.inviterId))];
    const inviters = inviterIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: inviterIds } },
          select: { id: true, displayName: true, username: true },
        })
      : [];
    const inviterMap = new Map(inviters.map((u) => [u.id, u]));

    // Never return tokenHash or other secrets.
    return {
      items: invitations.map((i) => ({
        id: i.id,
        groupId: i.groupId,
        group: i.group,
        groupName: i.group.name,
        groupCategory: i.group.category,
        inviterId: i.inviterId,
        inviterName: inviterMap.get(i.inviterId)?.displayName ?? 'Someone',
        inviterUsername: inviterMap.get(i.inviterId)?.username ?? null,
        inviteeEmail: i.inviteeEmail,
        channel: i.channel,
        role: i.role,
        status: i.status,
        expiresAt: i.expiresAt.toISOString(),
        createdAt: i.createdAt.toISOString(),
      })),
    };
  }

  async acceptInvitationById(userId: string, invitationId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, normalizedEmail: true, emailVerifiedAt: true },
    });
    if (!user) throw new NotFoundException({ errorCode: 'USER_NOT_FOUND', message: 'User not found.' });

    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.groupInvitation.findUnique({
        where: { id: invitationId },
      });
      if (!inv) {
        throw new NotFoundException({
          errorCode: 'INVITATION_NOT_FOUND',
          message: 'Invitation not found.',
        });
      }

      const emailMatches =
        inv.normalizedInviteeEmail &&
        user.emailVerifiedAt !== null &&
        inv.normalizedInviteeEmail === user.normalizedEmail;

      if (inv.inviteeUserId !== userId && !emailMatches) {
        throw new ForbiddenException({
          errorCode: 'INVITATION_NOT_FOR_USER',
          message: 'This invitation does not belong to you.',
        });
      }

      return this.consumeAndJoinTx(tx, inv, userId);
    });
  }

  /**
   * Read-only look at an invitation link: what group, who invited you, and,
   * for guest-claim links, whose existing balances you would take over.
   * Never consumes a use, so the app can ask for consent before joining.
   */
  /**
   * The group's shareable join code: returns the live one, or makes one.
   * Anyone allowed to invite may see it; it joins people as MEMBER only.
   */
  async getOrCreateJoinCode(userId: string, groupId: string) {
    await this.assertCanInvite(userId, groupId);
    const live = await this.prisma.groupInvitation.findFirst({
      where: {
        groupId,
        shortCode: { not: null },
        status: InvitationStatus.PENDING,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (live && live.useCount < live.maxUses) return this.joinCodeView(live);
    return this.createJoinCode(userId, groupId);
  }

  /** Revokes the current join code and issues a new one. */
  async rotateJoinCode(userId: string, groupId: string) {
    await this.assertCanInvite(userId, groupId);
    await this.prisma.groupInvitation.updateMany({
      where: {
        groupId,
        shortCode: { not: null },
        status: InvitationStatus.PENDING,
      },
      data: { status: InvitationStatus.REVOKED, respondedAt: new Date() },
    });
    return this.createJoinCode(userId, groupId);
  }

  private async createJoinCode(userId: string, groupId: string) {
    const expiresAt = new Date(Date.now() + CODE_TTL_DAYS * 24 * 60 * 60 * 1000);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateJoinCode();
      try {
        const inv = await this.prisma.groupInvitation.create({
          data: {
            groupId,
            inviterId: userId,
            channel: InvitationChannel.LINK,
            role: GroupRole.MEMBER,
            // The code itself is the secret; hash it like a link token so the
            // existing redeem path can find it either way.
            tokenHash: hashToken(code),
            shortCode: code,
            status: InvitationStatus.PENDING,
            maxUses: CODE_MAX_USES,
            expiresAt,
          },
        });
        return this.joinCodeView(inv);
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          continue; // collision: try another code
        }
        throw err;
      }
    }
    throw new ConflictException({
      errorCode: 'JOIN_CODE_UNAVAILABLE',
      message: 'Could not create a join code. Please try again.',
    });
  }

  private joinCodeView(inv: {
    id: string;
    shortCode: string | null;
    expiresAt: Date;
    useCount: number;
    maxUses: number;
  }) {
    const code = inv.shortCode as string;
    return {
      invitationId: inv.id,
      code: formatJoinCode(code),
      rawCode: code,
      expiresAt: inv.expiresAt.toISOString(),
      usesLeft: Math.max(0, inv.maxUses - inv.useCount),
    };
  }

  private async assertCanInvite(userId: string, groupId: string) {
    const groupCtx = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );
    if (
      !groupCtx.allowMemberInvites &&
      groupCtx.membership.role === GroupRole.MEMBER
    ) {
      throw new ForbiddenException({
        errorCode: 'INVITES_DISABLED_FOR_MEMBERS',
        message: 'Only group admins or the owner can invite people.',
      });
    }
    return groupCtx;
  }

  /** A link token or a typed join code, whichever `raw` is. */
  private tokenHashFor(raw: string): string {
    const code = normalizeJoinCode(raw.trim());
    return hashToken(code ?? raw.trim());
  }

  async previewInvitationToken(userId: string, rawToken: string) {
    const inv = await this.prisma.groupInvitation.findUnique({
      where: { tokenHash: this.tokenHashFor(rawToken) },
    });
    if (!inv) {
      throw new NotFoundException({
        errorCode: 'INVITATION_NOT_FOUND',
        message: 'Invalid or expired invitation link.',
      });
    }
    const now = new Date();
    let state: 'VALID' | 'EXPIRED' | 'USED_UP' | 'NOT_PENDING' | 'NOT_FOR_YOU' = 'VALID';
    if (inv.inviteeUserId && inv.inviteeUserId !== userId) state = 'NOT_FOR_YOU';
    else if (inv.status !== InvitationStatus.PENDING) state = 'NOT_PENDING';
    else if (inv.expiresAt <= now) state = 'EXPIRED';
    else if (inv.useCount >= inv.maxUses) state = 'USED_UP';

    // Only reveal group details when the link is usable by this user.
    if (state !== 'VALID') {
      return { state, group: null, inviterName: null, alreadyMember: false, claimsGuest: null, expiresAt: null };
    }

    const [group, inviter, membership, guest] = await Promise.all([
      this.prisma.expenseGroup.findUnique({
        where: { id: inv.groupId },
        select: {
          id: true,
          name: true,
          category: true,
          currency: true,
          imageUrl: true,
          deletedAt: true,
          _count: { select: { members: { where: { status: GroupMemberStatus.ACTIVE } } } },
        },
      }),
      this.prisma.user.findUnique({
        where: { id: inv.inviterId },
        select: { displayName: true },
      }),
      this.prisma.expenseGroupMember.findUnique({
        where: { groupId_userId: { groupId: inv.groupId, userId } },
        select: { status: true },
      }),
      inv.guestIdentityId
        ? this.prisma.guestIdentity.findUnique({
            where: { id: inv.guestIdentityId },
            select: { id: true, displayName: true, claimedByUserId: true },
          })
        : null,
    ]);
    if (!group || group.deletedAt) {
      return { state: 'NOT_PENDING' as const, group: null, inviterName: null, alreadyMember: false, claimsGuest: null, expiresAt: null };
    }

    let claimsGuest: {
      displayName: string;
      balances: Array<{ currency: string; netMinor: string }>;
    } | null = null;
    if (guest && !guest.claimedByUserId) {
      const rows = await this.prisma.balanceProjection.findMany({
        where: { groupId: inv.groupId, participantKey: `g:${guest.id}`, netBalanceMinor: { not: 0n } },
        select: { currency: true, netBalanceMinor: true },
      });
      claimsGuest = {
        displayName: guest.displayName,
        balances: rows.map((r) => ({ currency: r.currency, netMinor: r.netBalanceMinor.toString() })),
      };
    }

    return {
      state,
      group: {
        id: group.id,
        name: group.name,
        category: group.category,
        currency: group.currency,
        imageUrl: group.imageUrl,
        memberCount: group._count.members,
      },
      inviterName: inviter?.displayName ?? null,
      alreadyMember: membership?.status === GroupMemberStatus.ACTIVE,
      claimsGuest,
      expiresAt: inv.expiresAt.toISOString(),
    };
  }

  async redeemInvitationToken(userId: string, rawToken: string) {
    const tokenHash = this.tokenHashFor(rawToken);
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.groupInvitation.findUnique({
        where: { tokenHash },
      });
      if (!inv) {
        throw new NotFoundException({
          errorCode: 'INVITATION_NOT_FOUND',
          message: 'Invalid or expired invitation link.',
        });
      }
      const receiver=await tx.user.findUniqueOrThrow({where:{id:userId}});
      if((inv.normalizedInviteeEmail&&(!receiver.emailVerifiedAt||receiver.normalizedEmail!==inv.normalizedInviteeEmail))||(inv.inviteePhone&&(!receiver.phoneVerifiedAt||!phonesMatch(receiver.phoneNumber,inv.inviteePhone))))throw new ForbiddenException('Invitation is for another account');
      if (inv.inviteeUserId && inv.inviteeUserId !== userId) {
        throw new ForbiddenException({
          errorCode: 'INVITATION_NOT_FOR_USER',
          message: 'This invitation is bound to a different user.',
        });
      }
      // Opening a link to a group you're already in must not use up the link
      // (unless it is a guest-claim link, which still has work to do).
      if (!inv.guestIdentityId) {
        const existing = await tx.expenseGroupMember.findUnique({
          where: { groupId_userId: { groupId: inv.groupId, userId } },
          select: { status: true },
        });
        if (existing?.status === GroupMemberStatus.ACTIVE) {
          const member = await tx.expenseGroupMember.findUniqueOrThrow({
            where: { groupId_userId: { groupId: inv.groupId, userId } },
          });
          return { member, groupId: inv.groupId };
        }
      }
      return this.consumeAndJoinTx(tx, inv, userId);
    });
  }

  private async consumeAndJoinTx(
    tx: Prisma.TransactionClient,
    inv: {
      id: string;
      groupId: string;
      inviterId: string;
      guestIdentityId: string | null;
      role: GroupRole;
      status: InvitationStatus;
      maxUses: number;
      useCount: number;
      expiresAt: Date;
    },
    userId: string,
  ) {
    const now = new Date();
    if (inv.status !== InvitationStatus.PENDING) {
      throw new BadRequestException({
        errorCode: 'INVITATION_NOT_PENDING',
        message: `Invitation is already ${inv.status.toLowerCase()}.`,
      });
    }
    if (inv.expiresAt <= now) {
      await tx.groupInvitation.update({
        where: { id: inv.id },
        data: { status: InvitationStatus.EXPIRED },
      });
      throw new BadRequestException({
        errorCode: 'INVITATION_EXPIRED',
        message: 'This invitation has expired.',
      });
    }
    if (inv.useCount >= inv.maxUses) {
      throw new BadRequestException({
        errorCode: 'INVITATION_EXHAUSTED',
        message: 'This invitation has reached its maximum number of uses.',
      });
    }

    if(await this.socialService.isBlockedEitherWay(inv.inviterId,userId))throw new ForbiddenException('Invitation unavailable');
    const nextUseCount = inv.useCount + 1;
    const nextStatus =
      nextUseCount >= inv.maxUses
        ? InvitationStatus.ACCEPTED
        : InvitationStatus.PENDING;

    await tx.groupInvitation.update({
      where: { id: inv.id,status:'PENDING',useCount:inv.useCount },
      data: {
        useCount: nextUseCount,
        status: nextStatus,
        respondedAt: now,
      },
    });

    const member = await tx.expenseGroupMember.upsert({
      where: { groupId_userId: { groupId: inv.groupId, userId } },
      create: {
        groupId: inv.groupId,
        userId,
        role: inv.role,
        status: GroupMemberStatus.ACTIVE,
      },
      update: {
        status: GroupMemberStatus.ACTIVE,
        leftAt: null,
        removedById: null,
      },
    });

    if (inv.guestIdentityId) {
      await this.guestReconciliation.reconcileGuestToUserTx(tx, inv.guestIdentityId, userId);
    }

    await tx.activityEvent.create({
      data: {
        eventType: ActivityEventType.INVITATION_ACCEPTED,
        actorId: userId,
        groupId: inv.groupId,
        summary: 'Joined group via invitation',
      },
    });

    return { member, groupId: inv.groupId };
  }

  async declineInvitation(userId: string, invitationId: string) {
    const inv = await this.prisma.groupInvitation.findUnique({
      where: { id: invitationId },
    });
    if (!inv) {
      throw new NotFoundException({
        errorCode: 'INVITATION_NOT_FOUND',
        message: 'Invitation not found.',
      });
    }
    if (inv.inviteeUserId !== userId) {
      throw new ForbiddenException({
        errorCode: 'INVITATION_NOT_FOR_USER',
        message: 'This invitation does not belong to you.',
      });
    }
    if (inv.status !== InvitationStatus.PENDING) {
      throw new BadRequestException({
        errorCode: 'INVITATION_NOT_PENDING',
        message: `Invitation is already ${inv.status.toLowerCase()}.`,
      });
    }

    return this.prisma.groupInvitation.update({
      where: { id: invitationId },
      data: {
        status: InvitationStatus.DECLINED,
        respondedAt: new Date(),
      },
    });
  }

  async revokeInvitation(
    userId: string,
    groupId: string,
    invitationId: string,
  ) {
    const ctx = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );
    const inv = await this.prisma.groupInvitation.findUnique({
      where: { id: invitationId },
    });
    if (!inv || inv.groupId !== groupId) {
      throw new NotFoundException({
        errorCode: 'INVITATION_NOT_FOUND',
        message: 'Invitation not found in this group.',
      });
    }
    if (
      inv.inviterId !== userId &&
      ctx.membership.role === GroupRole.MEMBER
    ) {
      throw new ForbiddenException({
        errorCode: 'INSUFFICIENT_GROUP_ROLE',
        message: 'Only the inviter or a group admin/owner can revoke this invitation.',
      });
    }
    if (inv.status !== InvitationStatus.PENDING) {
      throw new BadRequestException({
        errorCode: 'INVITATION_NOT_PENDING',
        message: `Cannot revoke invitation in ${inv.status} state.`,
      });
    }

    const updated = await this.prisma.groupInvitation.update({
      where: { id: invitationId },
      data: { status: InvitationStatus.REVOKED },
    });
    await this.prisma.activityEvent.create({
      data: {
        eventType: ActivityEventType.INVITATION_REVOKED,
        actorId: userId,
        groupId,
        summary: 'Revoked a group invitation',
      },
    });
    return updated;
  }

  async createGuestMember(
    userId: string,
    groupId: string,
    dto: CreateGuestMemberDto,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);

    // If an active registered user already matches the guest's email (or phone
    // when no email is provided), auto-link them directly as a group member.
    const matchedUser =
      await this.guestReconciliation.findMatchingActiveUserForGuest(
        dto.email,
        dto.phoneNumber && await this.prisma.user.count({where:{id:userId,phoneVerifiedAt:{not:null}}})?dto.phoneNumber:undefined,
      );

    if (matchedUser) {
      if (
        matchedUser.id !== userId &&
        (await this.socialService.isBlockedEitherWay(userId, matchedUser.id))
      ) {
        throw new ForbiddenException({
          errorCode: 'USER_BLOCKED',
          message: 'Cannot add a blocked user to a group.',
        });
      }

      const member = await this.prisma.$transaction(async (tx) => {
        const upserted = await tx.expenseGroupMember.upsert({
          where: {
            groupId_userId: { groupId, userId: matchedUser.id },
          },
          create: {
            groupId,
            userId: matchedUser.id,
            role: GroupRole.MEMBER,
            status: GroupMemberStatus.ACTIVE,
          },
          update: {
            status: GroupMemberStatus.ACTIVE,
            leftAt: null,
            removedById: null,
          },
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
        });

        await tx.activityEvent.create({
          data: {
            eventType: ActivityEventType.MEMBER_ADDED,
            actorId: userId,
            groupId,
            summary: `Auto-linked ${matchedUser.displayName} to the group`,
          },
        });

        if (matchedUser.id !== userId) {
          await tx.notification.create({
            data: {
              userId: matchedUser.id,
              type: NotificationType.GROUP_MEMBER_ADDED,
              title: 'Added to group',
              body: `You were added to a group`,
              deepLink: `/groups/${groupId}`,
              metadata: { groupId, actorId: userId },
            },
          });
        }

        return upserted;
      });

      return { autoLinked: true, member, guest: null };
    }

    const guest = await this.prisma.guestIdentity.create({
      data: {
        groupId,
        createdById: userId,
        displayName: dto.displayName.trim(),
        email: dto.email?.trim() || null,
        normalizedEmail: dto.email?.trim().toLowerCase() || null,
        phoneNumber: dto.phoneNumber?.trim() || null,
      },
    });

    return {
      autoLinked: false,
      guest: {
        ...guest,
        username: `guest_${guest.id.slice(0, 8)}`,
      },
    };
  }

  async listGroupGuests(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);
    const guests = await this.prisma.guestIdentity.findMany({
      where: { groupId },
      orderBy: { createdAt: 'asc' },
    });
    return {
      items: guests.map((g) => ({
        ...g,
        username: `guest_${g.id.slice(0, 8)}`,
      })),
    };
  }

  async claimGuestIdentity(
    userId: string,
    guestId: string,
    invitationToken?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        normalizedEmail: true,
        emailVerifiedAt: true,
        phoneNumber: true,phoneVerifiedAt:true,
        deletedAt: true,
      },
    });
    if (!user || user.deletedAt !== null) {
      throw new NotFoundException({ errorCode: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    return this.prisma.$transaction(async (tx) => {
      const guest = await tx.guestIdentity.findUnique({
        where: { id: guestId },
      });
      if (!guest) {
        throw new NotFoundException({
          errorCode: 'GUEST_NOT_FOUND',
          message: 'Guest identity not found.',
        });
      }
      if (guest.claimedByUserId) {
        throw new ConflictException({
          errorCode: 'GUEST_ALREADY_CLAIMED',
          message: 'This guest identity has already been claimed.',
        });
      }

      let authorized = false;

      // Method 1: Valid invitation token explicitly bound to this guest
      if (invitationToken?.trim()) {
        const tokenHash = hashToken(invitationToken.trim());
        const inv = await tx.groupInvitation.findUnique({
          where: { tokenHash },
        });
        if (
          inv &&
          inv.guestIdentityId === guestId &&
          (!inv.inviteeUserId||inv.inviteeUserId===userId)&&
          (!inv.normalizedInviteeEmail||(user.emailVerifiedAt&&user.normalizedEmail===inv.normalizedInviteeEmail))&&
          (!inv.inviteePhone||(user.phoneVerifiedAt&&phonesMatch(inv.inviteePhone,user.phoneNumber)))&&
          inv.status === InvitationStatus.PENDING &&
          inv.expiresAt > new Date() &&
          inv.useCount < inv.maxUses
        ) {
          authorized = true;
          await tx.groupInvitation.update({
            where: { id: inv.id },
            data: {
              useCount: inv.useCount + 1,
              status: InvitationStatus.ACCEPTED,
              respondedAt: new Date(),
            },
          });
        }
      }

      // Method 2: Verified email match (never display name!)
      if (
        !authorized &&
        guest.normalizedEmail &&
        user.emailVerifiedAt !== null &&
        guest.normalizedEmail === user.normalizedEmail
      ) {
        authorized = true;
      }

      // Method 3: Normalized phone number match when user has phoneNumber set
      if (
        !authorized &&
        guest.phoneNumber &&
        user.phoneVerifiedAt && user.phoneNumber &&
        phonesMatch(guest.phoneNumber, user.phoneNumber)
      ) {
        authorized = true;
      }

      if (!authorized) {
        throw new ForbiddenException({
          errorCode: 'GUEST_CLAIM_VERIFICATION_FAILED',
          message:
            'Cannot claim guest identity without a matching verified email/phone or a bound invitation token.',
        });
      }

      await this.guestReconciliation.reconcileGuestToUserTx(tx, guestId, userId);

      if (guest.groupId) {
        await tx.expenseGroupMember.upsert({
          where: { groupId_userId: { groupId: guest.groupId, userId } },
          create: {
            groupId: guest.groupId,
            userId,
            role: GroupRole.MEMBER,
            status: GroupMemberStatus.ACTIVE,
          },
          update: {
            status: GroupMemberStatus.ACTIVE,
            leftAt: null,
          },
        });
      }

      return { claimed: true, guestId, userId };
    });
  }
}
