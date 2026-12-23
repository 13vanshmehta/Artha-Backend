import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PhoneVerificationMethod,
  PhoneVerificationStatus,
  Prisma,
  UserStatus,
} from '@prisma/client';
import { ValidatedEnvConfig } from '../config/env.validation';
import { SecurityLoggerService } from '../common/logging/security-logger.service';
import {
  hashChallengeCode,
  hashPhoneNumber,
  maskPhoneNumber,
  normalizePhoneE164,
} from '../common/phone/phone.utils';
import { PrismaService } from '../prisma/prisma.service';
import { GuestReconciliationService } from '../groups/guest-reconciliation.service';
const CHALLENGE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CHALLENGE_LENGTH = 24;

function generateChallengeCode(): string {
  const bytes = randomBytes(CHALLENGE_LENGTH);
  let body = '';
  for (let i = 0; i < CHALLENGE_LENGTH; i += 1) {
    body += CHALLENGE_ALPHABET[bytes[i] % CHALLENGE_ALPHABET.length];
  }
  return `AR-${body}`;
}

@Injectable()
export class PhoneVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
    private readonly securityLogger: SecurityLoggerService,
    private readonly guestReconciliation: GuestReconciliationService,
  ) {}

  private get ttlSeconds(): number {
    return this.configService.get('PHONE_VERIFICATION_TTL_SECONDS', {
      infer: true,
    });
  }

  private get resendSeconds(): number {
    return this.configService.get('PHONE_VERIFICATION_RESEND_SECONDS', {
      infer: true,
    });
  }

  private get maxPerHour(): number {
    return this.configService.get('PHONE_VERIFICATION_MAX_PER_HOUR', {
      infer: true,
    });
  }

  get configured(): boolean {
    return (['WHATSAPP_BUSINESS_NUMBER', 'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN'] as const).every(key => !!this.configService.get(key));
  }

  private requireValidPhone(raw: string): { e164: string; hash: string } {
    const e164 = normalizePhoneE164(raw);
    const hash = e164 ? hashPhoneNumber(e164) : null;
    if (!e164 || !hash) {
      throw new BadRequestException({
        errorCode: 'INVALID_PHONE_NUMBER',
        message:
          'Please enter a valid mobile number including country code (default +91).',
      });
    }
    return { e164, hash };
  }

  /** Lazily expires stale PENDING requests for a user (serverless-safe, no cron required). */
  private async expireStaleRequests(userId?: string): Promise<void> {
    const now = new Date();
    await this.prisma.phoneVerificationRequest.updateMany({
      where: {
        ...(userId ? { userId } : {}),
        status: PhoneVerificationStatus.PENDING,
        expiresAt: { lte: now },
      },
      data: {
        status: PhoneVerificationStatus.EXPIRED,
      },
    });
  }

  private async enforceRateLimits(
    userId: string,
    phoneNumberHash: string,
    tx: Prisma.TransactionClient,
    ipHash: string,
  ): Promise<void> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const [userRecentCount, phoneRecentCount, latestUserReq] =
      await Promise.all([
        tx.phoneVerificationRequest.count({
          where: { userId, createdAt: { gte: oneHourAgo } },
        }),
        tx.phoneVerificationRequest.count({
          where: { phoneNumberHash, createdAt: { gte: oneHourAgo } },
        }),
        tx.phoneVerificationRequest.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: { resendAvailableAt: true, status: true },
        }),
      ]);

    if (
      (await tx.phoneVerificationRequest.count({
        where: { ipHash, createdAt: { gte: oneHourAgo } },
      })) >= 30
    )
      throw new HttpException('Too many verification requests', 429);
    if (userRecentCount >= this.maxPerHour) {
      throw new HttpException(
        {
          errorCode: 'PHONE_VERIFICATION_RATE_LIMITED',
          message: `You can request up to ${this.maxPerHour} verification codes per hour. Please try again later.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (phoneRecentCount >= this.maxPerHour * 2) {
      throw new HttpException(
        {
          errorCode: 'PHONE_NUMBER_RATE_LIMITED',
          message:
            'Too many verification requests for this mobile number. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (
      latestUserReq &&
      latestUserReq.resendAvailableAt.getTime() > Date.now()
    ) {
      const waitSec = Math.ceil(
        (latestUserReq.resendAvailableAt.getTime() - Date.now()) / 1000,
      );
      throw new HttpException(
        {
          errorCode: 'RESEND_COOLDOWN_ACTIVE',
          message: `Please wait ${waitSec}s before requesting a new verification code.`,
          resendAvailableAt: latestUserReq.resendAvailableAt.toISOString(),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async ensurePhoneNotVerifiedByOtherUser(
    userId: string,
    phoneNumberHash: string,
  ): Promise<void> {
    const existing = await this.prisma.user.findFirst({
      where: {
        phoneNumberHash,
        phoneVerifiedAt: { not: null },
        id: { not: userId },
        deletedAt: null,
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        errorCode: 'PHONE_ALREADY_VERIFIED',
        message:
          'This mobile number is already linked to another Artha account.',
      });
    }
  }

  async getStatus(userId: string) {
    await this.expireStaleRequests(userId);

    const [user, privacy, latestRequest] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          phoneNumber: true,
          phoneVerifiedAt: true,
          phoneVerificationMethod: true,
        },
      }),
      this.prisma.userPrivacyPreference.findUnique({
        where: { userId },
        select: { discoverableByPhone: true },
      }),
      this.prisma.phoneVerificationRequest.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          phoneNumber: true,
          status: true,
          expiresAt: true,
          resendAvailableAt: true,
          approvedAt: true,
          rejectedAt: true,
          rejectionReason: true,
          createdAt: true,
        },
      }),
    ]);

    if (!user) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    }


    return {
      isVerified: Boolean(user.phoneVerifiedAt),
      phoneNumber: user.phoneVerifiedAt ? user.phoneNumber : null,
      maskedPhoneNumber: user.phoneVerifiedAt
        ? maskPhoneNumber(user.phoneNumber)
        : null,
      phoneVerifiedAt: user.phoneVerifiedAt?.toISOString() ?? null,
      verificationMethod: user.phoneVerificationMethod ?? null,
      discoverableByPhone: true,
      deliveryConfigured: this.configured,
      activeRequest:
        latestRequest &&
        latestRequest.status === PhoneVerificationStatus.PENDING
          ? {
              requestId: latestRequest.id,
              maskedPhoneNumber: maskPhoneNumber(latestRequest.phoneNumber),
              status: latestRequest.status,
              expiresAt: latestRequest.expiresAt.toISOString(),
              resendAvailableAt: latestRequest.resendAvailableAt.toISOString(),
              createdAt: latestRequest.createdAt.toISOString(),
            }
          : null,
      lastRequest: latestRequest
        ? {
            requestId: latestRequest.id,
            maskedPhoneNumber: maskPhoneNumber(latestRequest.phoneNumber),
            status: latestRequest.status,
            expiresAt: latestRequest.expiresAt.toISOString(),
            resendAvailableAt: latestRequest.resendAvailableAt.toISOString(),
            approvedAt: latestRequest.approvedAt?.toISOString() ?? null,
            rejectedAt: latestRequest.rejectedAt?.toISOString() ?? null,
            rejectionReason: latestRequest.rejectionReason ?? null,
            createdAt: latestRequest.createdAt.toISOString(),
          }
        : null,
    };
  }

  async createOrReplaceRequest(
    userId: string,
    rawPhoneNumber: string,
    options: {
      sessionId?: string;
      isResend?: boolean;
      isChange?: boolean;
      ipAddress?: string | null;
      userAgent?: string | null;
    } = {},
  ) {
    if (!this.configured) {
      throw new HttpException('WhatsApp verification is currently unavailable.', 503);
    }

    const { e164, hash } = this.requireValidPhone(rawPhoneNumber);
    await this.expireStaleRequests(userId);
    await this.ensurePhoneNotVerifiedByOtherUser(userId, hash);
    const ipHash = hashChallengeCode('ip:' + (options.ipAddress ?? 'unknown'));

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phoneNumberHash: true, phoneVerifiedAt: true },
    });

    if (
      user?.phoneVerifiedAt &&
      user.phoneNumberHash === hash &&
      !options.isChange
    ) {
      throw new ConflictException({
        errorCode: 'PHONE_ALREADY_VERIFIED_BY_YOU',
        message: 'This mobile number is already verified on your account.',
      });
    }

    const rawChallenge = generateChallengeCode();
    const challengeHash = hashChallengeCode(rawChallenge);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.ttlSeconds * 1000);
    const resendAvailableAt = new Date(
      now.getTime() + this.resendSeconds * 1000,
    );

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
      await this.enforceRateLimits(userId, hash, tx, ipHash);
      const owner = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { phoneVerifiedAt: true },
      });
      if (
        owner.phoneVerifiedAt &&
        (!options.sessionId ||
          !(await tx.authSession.findFirst({
            where: {
              id: options.sessionId,
              userId,
              revokedAt: null,
              lastReauthenticatedAt: {
                gte: new Date(
                  Date.now() -
                    1000 *
                      this.configService.get('REAUTH_WINDOW_SECONDS', {
                        infer: true,
                      }),
                ),
              },
            },
          })))
      )
        throw new ForbiddenException(
          'Sign in again before changing your verified number.',
        );
      // Invalidate any previous active pending challenges for this user.
      await tx.phoneVerificationRequest.updateMany({
        where: { userId, status: PhoneVerificationStatus.PENDING },
        data: { status: PhoneVerificationStatus.CANCELLED },
      });

      return tx.phoneVerificationRequest.create({
        data: {
          userId,
          phoneNumber: e164,
          ipHash,
          phoneNumberHash: hash,
          challengeHash,
          status: PhoneVerificationStatus.PENDING,
          expiresAt,
          resendAvailableAt,
        },
        select: {
          id: true,
          status: true,
          expiresAt: true,
          resendAvailableAt: true,
          createdAt: true,
        },
      });
    });

    await this.securityLogger.record({
      eventType: options.isChange
        ? 'PHONE_VERIFICATION_CHANGE_REQUESTED'
        : options.isResend
          ? 'PHONE_VERIFICATION_RESENT'
          : 'PHONE_VERIFICATION_REQUESTED',
      userId,
      ipAddress: options.ipAddress ?? null,
      userAgent: options.userAgent ?? null,
      metadata: {
        requestId: created.id,
        maskedPhone: maskPhoneNumber(e164),
      },
    });

    // Return the raw challenge ONLY on creation/resend; never persist or log it.
    return {
      requestId: created.id,
      status: created.status,
      challenge: rawChallenge,
      maskedPhoneNumber: maskPhoneNumber(e164),
      businessNumber: this.configService.get('WHATSAPP_BUSINESS_NUMBER', { infer: true }),
      expiresAt: created.expiresAt.toISOString(),
      resendAvailableAt: created.resendAvailableAt.toISOString(),
    };
  }

  async resendRequest(
    userId: string,
    rawPhoneNumber?: string,
    meta?: {
      sessionId?: string;
      ipAddress?: string | null;
      userAgent?: string | null;
    },
  ) {
    await this.expireStaleRequests(userId);
    let targetPhone = rawPhoneNumber?.trim();
    if (!targetPhone) {
      const latest = await this.prisma.phoneVerificationRequest.findFirst({
        where: { userId, status: PhoneVerificationStatus.PENDING },
        orderBy: { createdAt: 'desc' },
        select: { phoneNumber: true },
      });
      targetPhone = latest?.phoneNumber;
    }
    if (!targetPhone) {
      throw new NotFoundException({
        errorCode: 'NO_PENDING_VERIFICATION',
        message: 'No pending verification request found to resend.',
      });
    }
    return this.createOrReplaceRequest(userId, targetPhone, {
      isResend: true,
      sessionId: meta?.sessionId,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });
  }

  async cancelRequest(
    userId: string,
    meta?: { ipAddress?: string | null; userAgent?: string | null },
  ) {
    const result = await this.prisma.phoneVerificationRequest.updateMany({
      where: { userId, status: PhoneVerificationStatus.PENDING },
      data: { status: PhoneVerificationStatus.CANCELLED },
    });

    if (result.count > 0) {
      await this.securityLogger.record({
        eventType: 'PHONE_VERIFICATION_CANCELLED',
        userId,
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        metadata: { cancelledCount: result.count },
      });
    }

    return { cancelled: result.count > 0 };
  }

  async updateDiscoveryPreference(
    userId: string,
    _discoverableByPhone: boolean,
  ) {
    const pref = await this.prisma.userPrivacyPreference.upsert({
      where: { userId },
      create: {
        userId,
        discoverableByPhone: true,
      },
      update: {
        discoverableByPhone: true,
      },
      select: { discoverableByPhone: true },
    });
    return { discoverableByPhone: pref.discoverableByPhone };
  }

  // Called only after authenticating the original Meta notification bytes.
  async receive(sender: string, body: string) {
    const challenge = body.trim().match(/^Verify my Artha account: (AR-[A-Z2-9]{24})\nOnly send this if you started verification in Artha\.$/)?.[1];
    if (!challenge || !/^[1-9]\d{7,14}$/.test(sender)) return;
    const phone = normalizePhoneE164('+' + sender);
    if (!phone) return;
    const phoneNumberHash = hashPhoneNumber(phone)!;
    const challengeHash = hashChallengeCode(challenge);
    let verifiedUserId: string | null = null;
    await this.prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
      const now = new Date();
      const request = await tx.phoneVerificationRequest.findFirst({
        where: {
          challengeHash, phoneNumberHash, status: 'PENDING', expiresAt: { gt: now },
          user: { status: UserStatus.ACTIVE, isActive: true, deletedAt: null },
        },
        select: { id: true, userId: true },
      });
      if (!request) return;
      const { userId, id } = request;
      const owner = await tx.user.findUnique({ where: { phoneNumberHash }, select: { id: true } });
      if (owner && owner.id !== userId) {
        await tx.phoneVerificationRequest.updateMany({
          where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' },
        });
        return;
      }
      const claimed = await tx.phoneVerificationRequest.updateMany({
        where: { id, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'APPROVED', approvedAt: now },
      });
      if (claimed.count !== 1) return;
      await tx.user.update({
        where: { id: userId },
        data: { phoneNumber: phone, phoneNumberHash, phoneVerifiedAt: now,
          phoneVerificationMethod: PhoneVerificationMethod.WHATSAPP_INBOUND },
      });
      await tx.userPrivacyPreference.upsert({
        where: { userId },
        create: { userId, discoverableByPhone: true },
        update: { discoverableByPhone: true },
      });
      await tx.securityEvent.create({
        data: { eventType: 'PHONE_OWNERSHIP_VERIFIED', userId, metadata: { requestId: id, method: 'WHATSAPP_INBOUND' } },
      });
      verifiedUserId = userId;
    });
    if (verifiedUserId) {
      await this.guestReconciliation
        .autoLinkMatchingGuestsForUser(verifiedUserId)
        .catch(() => {});
    }
  }
}
