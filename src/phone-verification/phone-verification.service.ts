import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  TelegramPhoneSession,
  TelegramPhoneStatus,
} from '@prisma/client';
import type { AuthenticatedPrincipal } from '../auth/decorators/current-user.decorator';
import {
  hashPhoneNumber,
  maskPhoneNumber,
  normalizePhoneE164,
} from '../common/phone/phone.utils';
import { ValidatedEnvConfig } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import {
  digest,
  TelegramError,
  TelegramOidcProvider,
} from './telegram-oidc.provider';

const live: TelegramPhoneStatus[] = ['PENDING', 'PROCESSING', 'VERIFIED'];
const owner = (actor: AuthenticatedPrincipal) => ({
  userId: actor.userId,
  authSessionId: actor.sessionId,
});
const clearEvidence = {
  pkceVerifier: null,
  providerSubject: null,
  verifiedPhone: null,
};
const duplicate = () =>
  new ConflictException({
    errorCode: 'PHONE_ALREADY_LINKED',
    message:
      'This number or Telegram account is already linked to another account.',
  });

function view(row: TelegramPhoneSession) {
  return {
    sessionId: row.id,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    maskedPhoneNumber: maskPhoneNumber(row.requestedPhone),
    verifiedPhone: row.status === 'VERIFIED' ? row.verifiedPhone : null,
    failureReason: row.failureReason,
  };
}

@Injectable()
export class PhoneVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ValidatedEnvConfig, true>,
    private readonly telegram: TelegramOidcProvider,
  ) {}

  private async requireRecent(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedPrincipal,
  ) {
    const cutoff = new Date(
      Date.now() -
        this.config.get('REAUTH_WINDOW_SECONDS', { infer: true }) * 1000,
    );
    const recent = await tx.authSession.findFirst({
      where: {
        id: actor.sessionId,
        userId: actor.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        lastReauthenticatedAt: { gte: cutoff },
      },
      select: { id: true },
    });
    if (!recent)
      throw new ForbiddenException({
        errorCode: 'REAUTHENTICATION_REQUIRED',
        message: 'Sign in again before changing or removing your number.',
      });
  }

  private async expire(userId: string) {
    await this.prisma.telegramPhoneSession.updateMany({
      where: { userId, status: { in: live }, expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED', ...clearEvidence },
    });
  }

  async profile(actor: AuthenticatedPrincipal) {
    await this.expire(actor.userId);
    const [user, session] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: actor.userId },
        select: {
          phoneNumber: true,
          phoneVerifiedAt: true,
          privacyPreference: { select: { discoverableByPhone: true } },
        },
      }),
      this.prisma.telegramPhoneSession.findFirst({
        where: owner(actor),
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      enabled: this.telegram.enabled,
      verified: !!user.phoneVerifiedAt,
      maskedPhoneNumber: maskPhoneNumber(user.phoneNumber) || null,
      discoverableByPhone:
        !!user.phoneVerifiedAt && !!user.privacyPreference?.discoverableByPhone,
      session: session && session.status !== 'COMPLETED' ? view(session) : null,
    };
  }

  async status(actor: AuthenticatedPrincipal, id: string) {
    await this.expire(actor.userId);
    const row = await this.prisma.telegramPhoneSession.findFirst({
      where: { id, ...owner(actor) },
    });
    if (!row) throw new NotFoundException('Verification session not found.');
    return view(row);
  }

  async start(actor: AuthenticatedPrincipal, number: string, ip: string) {
    const requestedPhone = normalizePhoneE164(number);
    if (!requestedPhone)
      throw new BadRequestException('Enter a valid mobile number.');
    const { authorizationUrl, ...proof } = this.telegram.begin();
    const phoneHash = hashPhoneNumber(requestedPhone)!;
    const ipHash = digest(
      this.config.get('DATA_ENCRYPTION_KEY', { infer: true }) + ':ip:' + ip,
    );
    const { userId } = actor;
    const limit = this.config.get('PHONE_VERIFICATION_MAX_PER_HOUR', {
      infer: true,
    });
    const result = await this.prisma.$transaction(async (tx) => {
      // Serialize starts with confirmation and unlink. No provider calls run under this lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { phoneVerifiedAt: true },
      });
      if (user.phoneVerifiedAt) await this.requireRecent(tx, actor);
      const recent = { createdAt: { gte: new Date(Date.now() - 3600000) } };
      const sessions = tx.telegramPhoneSession;
      if (
        (await sessions.count({ where: { userId, ...recent } })) >= limit ||
        (await sessions.count({ where: { phoneHash, ...recent } })) >=
          limit * 2 ||
        (await sessions.count({ where: { ipHash, ...recent } })) >= 30
      )
        throw new HttpException(
          'Too many verification attempts. Try later.',
          429,
        );

      const previous = await sessions.findFirst({
        where: { userId, status: { in: live } },
        include: {
          authSession: { select: { revokedAt: true, expiresAt: true } },
        },
      });
      if (previous) {
        const now = new Date();
        if (
          previous.expiresAt > now &&
          !previous.authSession.revokedAt &&
          previous.authSession.expiresAt > now
        )
          throw new ConflictException(
            'Verification is already in progress. Finish or cancel it on the original device.',
          );
        await sessions.update({
          where: { id: previous.id },
          data: { status: 'EXPIRED', ...clearEvidence },
        });
      }
      const row = await sessions.create({
        data: {
          ...owner(actor),
          ...proof,
          requestedPhone,
          phoneHash,
          ipHash,
          expiresAt: new Date(
            Date.now() +
              this.config.get('PHONE_VERIFICATION_TTL_SECONDS', {
                infer: true,
              }) *
                1000,
          ),
        },
      });
      await tx.securityEvent.create({
        data: {
          userId,
          sessionId: actor.sessionId,
          eventType: 'TELEGRAM_PHONE_STARTED',
          metadata: { requestId: row.id },
        },
      });
      return view(row);
    });
    return { ...result, authorizationUrl };
  }

  async callback(
    state: string,
    code?: string,
    error?: string,
  ): Promise<{ ok: boolean; reason?: string }> {
    if (!this.telegram.enabled) {
      return { ok: false, reason: 'NOT_CONFIGURED' };
    }
    if (!/^[\w-]{43}$/.test(state)) {
      return { ok: false, reason: 'INVALID_STATE' };
    }
    const stateHash = digest(state);
    const now = new Date();
    const sessions = this.prisma.telegramPhoneSession;
    const row = await sessions.findFirst({
      where: {
        stateHash,
        status: 'PENDING',
        expiresAt: { gt: now },
        authSession: { revokedAt: null, expiresAt: { gt: now } },
        user: { status: 'ACTIVE', isActive: true, deletedAt: null },
      },
    });
    if (!row?.pkceVerifier) {
      return { ok: false, reason: 'EXPIRED' };
    }
    const where = { id: row.id, expiresAt: { gt: now } };
    const claimed = await sessions.updateMany({
      where: { ...where, status: 'PENDING' },
      data: { status: 'PROCESSING', pkceVerifier: null },
    });
    if (!claimed.count) {
      return { ok: false, reason: 'EXPIRED' };
    }

    let evidence: { phone: string; subject: string } | undefined;
    let reason = error === 'access_denied' ? 'CANCELLED' : 'CODE_REJECTED';
    if (!error && code && code.length <= 4096) {
      try {
        const result = await this.telegram.exchange(
          code,
          row.pkceVerifier,
          row.nonceHash,
        );
        if (result.phone === row.requestedPhone) evidence = result;
        else reason = 'PHONE_MISMATCH';
      } catch (err) {
        reason =
          err instanceof TelegramError ? err.reason : 'PROVIDER_UNAVAILABLE';
      }
    }
    const updated = await sessions.updateMany({
      where: {
        id: row.id,
        status: 'PROCESSING',
        expiresAt: { gt: new Date() },
        authSession: { revokedAt: null, expiresAt: { gt: new Date() } },
      },
      data: evidence
        ? {
            status: 'VERIFIED',
            verifiedAt: new Date(),
            verifiedPhone: evidence.phone,
            providerSubject: evidence.subject,
          }
        : {
            status: reason === 'CANCELLED' ? 'CANCELLED' : 'FAILED',
            failureReason: reason,
          },
    });
    if (evidence && updated.count === 1) {
      return { ok: true };
    }
    return { ok: false, reason: evidence ? 'EXPIRED' : reason };
  }

  async confirm(actor: AuthenticatedPrincipal, id: string) {
    if (!this.telegram.enabled)
      throw new HttpException(
        'Telegram verification is currently unavailable.',
        503,
      );
    const { userId } = actor;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
        const row = await tx.telegramPhoneSession.findFirst({
          where: { id, ...owner(actor) },
        });
        if (!row)
          throw new NotFoundException('Verification session not found.');
        if (
          row.status !== 'VERIFIED' ||
          !row.providerSubject ||
          !row.verifiedPhone ||
          row.verifiedPhone !== row.requestedPhone ||
          hashPhoneNumber(row.verifiedPhone) !== row.phoneHash
        )
          throw new ConflictException(
            'Verification is not ready or was already used.',
          );
        const current = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { phoneVerifiedAt: true },
        });
        if (current.phoneVerifiedAt) await this.requireRecent(tx, actor);
        const telegramSubjectHash = digest('telegram:' + row.providerSubject);
        const now = new Date();
        // Consume the evidence and update the user in the same commit.
        const claimed = await tx.telegramPhoneSession.updateMany({
          where: {
            id,
            status: 'VERIFIED',
            expiresAt: { gt: now },
            authSession: { revokedAt: null, expiresAt: { gt: now } },
          },
          data: { status: 'COMPLETED', consumedAt: now, ...clearEvidence },
        });
        if (!claimed.count)
          throw new ConflictException('Verification expired or was cancelled.');
        await tx.user.update({
          where: {
            id: userId,
            isActive: true,
            status: 'ACTIVE',
            deletedAt: null,
          },
          data: {
            phoneNumber: row.verifiedPhone,
            phoneNumberHash: row.phoneHash,
            phoneVerifiedAt: now,
            phoneVerificationMethod: 'TELEGRAM_OIDC',
            telegramSubjectHash,
          },
        });
        await tx.userPrivacyPreference.updateMany({
          where: { userId },
          data: { discoverableByPhone: false },
        });
        await tx.securityEvent.create({
          data: {
            userId,
            sessionId: actor.sessionId,
            eventType: 'PHONE_OWNERSHIP_VERIFIED',
            metadata: { requestId: id, method: 'TELEGRAM_OIDC' },
          },
        });
        return { verified: true };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw duplicate();
      throw error;
    }
  }

  async cancel(actor: AuthenticatedPrincipal, id: string) {
    const result = await this.prisma.telegramPhoneSession.updateMany({
      where: { id, ...owner(actor), status: { in: live } },
      data: { status: 'CANCELLED', ...clearEvidence },
    });
    if (!result.count)
      throw new NotFoundException('No active verification found.');
    return { cancelled: true };
  }

  async unlink(actor: AuthenticatedPrincipal) {
    const { userId } = actor;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
      await this.requireRecent(tx, actor);
      await tx.telegramPhoneSession.updateMany({
        where: { userId, status: { in: live } },
        data: { status: 'CANCELLED', ...clearEvidence },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          phoneNumber: null,
          phoneVerifiedAt: null,
          phoneVerificationMethod: null,
          phoneNumberHash: null,
          telegramSubjectHash: null,
        },
      });
      await tx.userPrivacyPreference.updateMany({
        where: { userId },
        data: { discoverableByPhone: false },
      });
      await tx.securityEvent.create({
        data: {
          userId,
          sessionId: actor.sessionId,
          eventType: 'PHONE_UNLINKED',
        },
      });
      return { verified: false };
    });
  }

  async discovery(userId: string, discoverableByPhone: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8712381)`;
      if (
        discoverableByPhone &&
        !(await tx.user.count({
          where: { id: userId, phoneVerifiedAt: { not: null } },
        }))
      )
        throw new ForbiddenException('Verify your mobile number first.');
      return tx.userPrivacyPreference.upsert({
        where: { userId },
        create: { userId, discoverableByPhone },
        update: { discoverableByPhone },
        select: { discoverableByPhone: true },
      });
    });
  }
}
