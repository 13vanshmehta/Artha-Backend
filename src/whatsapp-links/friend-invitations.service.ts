import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConnectionStatus, InvitationStatus, UserStatus } from '@prisma/client';
import { ValidatedEnvConfig } from '../config/env.validation';
import { hashPhoneNumber } from '../common/phone/phone.utils';
import { PrismaService } from '../prisma/prisma.service';

function hashInviteToken(raw: string): string {
  return createHash('sha256')
    .update(`artha:friend-inv:v1:${raw}`)
    .digest('hex');
}

function generateToken(): string {
  return randomBytes(24).toString('base64url');
}

@Injectable()
export class FriendInvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
  ) {}

  private get expiryDays(): number {
    return this.configService.get('INVITATION_EXPIRY_DAYS', { infer: true });
  }

  private get publicUrl(): string {
    return this.configService.get('APP_PUBLIC_URL', { infer: true });
  }

  async createFriendInvitation(inviterId: string, inviteePhone?: string) {
    if (!this.publicUrl)
      throw new BadRequestException(
        'Configure APP_PUBLIC_URL before sharing invitation links.',
      );
    const rawToken = generateToken();
    const tokenHash = hashInviteToken(rawToken);
    const inviteePhoneHash = inviteePhone
      ? hashPhoneNumber(inviteePhone)
      : null;
    if (inviteePhone !== undefined && !inviteePhoneHash)
      throw new BadRequestException('Invalid mobile number');
    const expiresAt = new Date(
      Date.now() + this.expiryDays * 24 * 60 * 60 * 1000,
    );

    const inv = await this.prisma.friendInvitation.create({
      data: {
        inviterId,
        tokenHash,
        inviteePhoneHash,
        status: InvitationStatus.PENDING,
        maxUses: 1,
        useCount: 0,
        expiresAt,
      },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return {
      invitation: {
        id: inv.id,
        type: 'FRIEND' as const,
        status: inv.status,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      },
      token: rawToken,
      invitationUrl: `${this.publicUrl}/invite/${rawToken}`,
    };
  }

  async listSent(userId: string) {
    const [friendInvites, groupInvites] = await Promise.all([
      this.prisma.friendInvitation.findMany({
        where: { inviterId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          status: true,
          expiresAt: true,
          useCount: true,
          maxUses: true,
          respondedAt: true,
          revokedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.groupInvitation.findMany({
        where: { inviterId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          groupId: true,
          status: true,
          expiresAt: true,
          useCount: true,
          maxUses: true,
          createdAt: true,
          group: { select: { name: true } },
        },
      }),
    ]);

    return {
      friendInvitations: friendInvites.map((i) => ({
        ...i,
        type: 'FRIEND' as const,
        expiresAt: i.expiresAt.toISOString(),
        respondedAt: i.respondedAt?.toISOString() ?? null,
        revokedAt: i.revokedAt?.toISOString() ?? null,
        createdAt: i.createdAt.toISOString(),
      })),
      groupInvitations: groupInvites.map((g) => ({
        id: g.id,
        type: 'GROUP' as const,
        groupId: g.groupId,
        groupName: g.group.name,
        status: g.status,
        useCount: g.useCount,
        maxUses: g.maxUses,
        expiresAt: g.expiresAt.toISOString(),
        createdAt: g.createdAt.toISOString(),
      })),
    };
  }

  /** Read-only preview — NEVER mutates or consumes the invitation token. */
  async previewByToken(rawToken: string) {
    const friendHash = hashInviteToken(rawToken.trim());
    const friendInv = await this.prisma.friendInvitation.findUnique({
      where: { tokenHash: friendHash },
      include: {
        inviter: { select: { id: true, displayName: true, avatarUrl: true } },
      },
    });
    if (friendInv) {
      const expired =
        friendInv.status === InvitationStatus.PENDING &&
        friendInv.expiresAt.getTime() <= Date.now();
      return {
        type: 'FRIEND' as const,
        status: expired ? InvitationStatus.EXPIRED : friendInv.status,
        inviterName: friendInv.inviter.displayName,
        inviterAvatarUrl: friendInv.inviter.avatarUrl,
        expiresAt: friendInv.expiresAt.toISOString(),
        valid:
          friendInv.status === InvitationStatus.PENDING &&
          !expired &&
          friendInv.useCount < friendInv.maxUses,
      };
    }

    const groupHash = createHash('sha256')
      .update(rawToken.trim())
      .digest('hex');
    const groupInv = await this.prisma.groupInvitation.findUnique({
      where: { tokenHash: groupHash },
      include: {
        group: {
          select: {
            id: true,
            name: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
        },
      },
    });
    if (groupInv) {
      const expired =
        groupInv.status === InvitationStatus.PENDING &&
        groupInv.expiresAt.getTime() <= Date.now();
      return {
        type: 'GROUP' as const,
        status: expired ? InvitationStatus.EXPIRED : groupInv.status,
        groupName: groupInv.group.name,
        memberCount: groupInv.group._count.members,
        expiresAt: groupInv.expiresAt.toISOString(),
        valid:
          groupInv.status === InvitationStatus.PENDING &&
          !expired &&
          groupInv.useCount < groupInv.maxUses,
      };
    }

    throw new NotFoundException({
      errorCode: 'INVITATION_NOT_FOUND',
      message: 'This invitation link is invalid or has expired.',
    });
  }

  async acceptFriendByToken(accepterId: string, rawToken: string) {
    const tokenHash = hashInviteToken(rawToken.trim());
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.friendInvitation.findUnique({
        where: { tokenHash },
      });
      if (!inv) {
        throw new NotFoundException({
          errorCode: 'INVITATION_NOT_FOUND',
          message: 'This invitation link is invalid or has expired.',
        });
      }
      if (
        !(await tx.user.count({
          where: {
            id: inv.inviterId,
            status: 'ACTIVE',
            isActive: true,
            deletedAt: null,
          },
        })) ||
        (await tx.userBlock.count({
          where: {
            OR: [
              { blockerId: inv.inviterId, blockedId: accepterId },
              { blockerId: accepterId, blockedId: inv.inviterId },
            ],
          },
        }))
      )
        throw new ForbiddenException('Invitation unavailable');
      if (inv.inviterId === accepterId) {
        throw new BadRequestException({
          errorCode: 'SELF_INVITATION',
          message: 'You cannot accept your own invitation.',
        });
      }
      if (inv.status !== InvitationStatus.PENDING) {
        throw new ConflictException({
          errorCode: 'INVITATION_NOT_PENDING',
          message: `This invitation is ${inv.status.toLowerCase()}.`,
        });
      }
      if (inv.expiresAt.getTime() <= now.getTime()) {
        await tx.friendInvitation.update({
          where: { id: inv.id },
          data: { status: InvitationStatus.EXPIRED },
        });
        throw new BadRequestException({
          errorCode: 'INVITATION_EXPIRED',
          message: 'This invitation link has expired.',
        });
      }
      if (inv.useCount >= inv.maxUses) {
        throw new ConflictException({
          errorCode: 'INVITATION_EXHAUSTED',
          message: 'This invitation link has already been used.',
        });
      }

      if (inv.inviteePhoneHash) {
        const accepter = await tx.user.findUnique({
          where: { id: accepterId },
          select: {
            phoneNumberHash: true,
            phoneVerifiedAt: true,
            status: true,
          },
        });
        if (
          !accepter ||
          accepter.status !== UserStatus.ACTIVE ||
          !accepter.phoneVerifiedAt ||
          accepter.phoneNumberHash !== inv.inviteePhoneHash
        ) {
          throw new ForbiddenException({
            errorCode: 'INVITATION_RECIPIENT_MISMATCH',
            message:
              'This invitation was issued for a different verified mobile number.',
          });
        }
      }

      const lock = await tx.friendInvitation.updateMany({
        where: {
          id: inv.id,
          status: InvitationStatus.PENDING,
          useCount: { lt: inv.maxUses },
        },
        data: {
          status: InvitationStatus.ACCEPTED,
          useCount: { increment: 1 },
          acceptedById: accepterId,
          respondedAt: now,
        },
      });
      if (lock.count !== 1) {
        throw new ConflictException({
          errorCode: 'INVITATION_ALREADY_USED',
          message: 'This invitation has already been accepted.',
        });
      }

      const [userLowId, userHighId] =
        inv.inviterId < accepterId
          ? [inv.inviterId, accepterId]
          : [accepterId, inv.inviterId];

      const connection = await tx.userConnection.upsert({
        where: { userLowId_userHighId: { userLowId, userHighId } },
        create: {
          userLowId,
          userHighId,
          requesterId: inv.inviterId,
          recipientId: accepterId,
          status: ConnectionStatus.ACCEPTED,
          respondedAt: now,
        },
        update: {
          status: ConnectionStatus.ACCEPTED,
          respondedAt: now,
        },
      });

      return {
        type: 'FRIEND' as const,
        connectionId: connection.id,
        friendUserId: inv.inviterId,
      };
    });
  }

  async revokeFriendInvitation(userId: string, invitationId: string) {
    const inv = await this.prisma.friendInvitation.findUnique({
      where: { id: invitationId },
      select: { id: true, inviterId: true, status: true },
    });
    if (!inv) {
      throw new NotFoundException({
        errorCode: 'INVITATION_NOT_FOUND',
        message: 'Invitation not found.',
      });
    }
    if (inv.inviterId !== userId) {
      throw new ForbiddenException({
        errorCode: 'INVITATION_FORBIDDEN',
        message: 'Only the creator can revoke this invitation.',
      });
    }
    if (inv.status !== InvitationStatus.PENDING) {
      throw new ConflictException({
        errorCode: 'INVITATION_NOT_PENDING',
        message: `Cannot revoke an invitation that is ${inv.status.toLowerCase()}.`,
      });
    }
    await this.prisma.friendInvitation.update({
      where: { id: invitationId, status: 'PENDING' },
      data: {
        status: InvitationStatus.REVOKED,
        revokedAt: new Date(),
      },
    });
    return { revoked: true };
  }
}
