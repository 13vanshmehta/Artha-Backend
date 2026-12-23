import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AuthProvider,
  EmailChallengePurpose,
  GroupRole,
  Prisma,
  User,
  UserStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { CacheService } from '../common/cache/cache.service';
import { SecurityLoggerService } from '../common/logging/security-logger.service';
import { ValidatedEnvConfig } from '../config/env.validation';
import { isValidTimeZone } from '../common/time/local-calendar';
import { PrismaService } from '../prisma/prisma.service';
import { GuestReconciliationService } from '../groups/guest-reconciliation.service';
import { CryptoService } from './crypto.service';
import {
  AppleOAuthDto,
  ChangePasswordDto,
  ConfirmEmailChangeDto,
  ConfirmEmailVerificationDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  GoogleOAuthDto,
  LoginDto,
  ReauthenticateDto,
  RegisterDto,
  RequestEmailChangeDto,
  ResetPasswordDto,
  SendEmailVerificationDto,
  UpdateProfileDto,
  UpdateSecurityPreferencesDto,
} from './dto/auth.dto';
import { MailService } from './mail.service';
import {
  OAuthVerifierService,
  VerifiedOAuthIdentity,
} from './oauth-verifier.service';

export interface RequestMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface SanitizedUser {
  id: string;
  displayName: string;
  email: string;
  phoneNumber?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  upiId?: string | null;
  avatarUrl?: string | null;
  timezone: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  status: UserStatus;
  hasPassword: boolean;
  linkedProviders: AuthProvider[];
  securityPreferences: {
    biometricEnabled: boolean;
    pinEnabled: boolean;
    appLockTimeoutSeconds: number;
    requireReauthForSensitiveAction: boolean;
  };
  createdAt: string;
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  session: {
    id: string;
    deviceName: string;
    platform: string;
    expiresAt: string;
  };
  user: SanitizedUser;
}

type RefreshTokenWithSession = Prisma.RefreshTokenGetPayload<{
  include: {
    session: {
      include: {
        user: { include: { identities: true; securityPreference: true } };
      };
    };
  };
}>;

const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXJhbmRvbXNhbHQxMjM0$K7G8W5vY2xN9pQ1rT4uV6wX8yZ0aB2cD4eF6gH8iJ0k';
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MINUTES = 15;
const MAX_LOGIN_FAILURES_PER_ACCOUNT = 10;
const LOGIN_FAILURE_WINDOW_MINUTES = 15;

interface LoginFailureWindow {
  count: number;
  windowEndsAt: number;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
    private readonly jwtService: JwtService,
    private readonly cryptoService: CryptoService,
    private readonly mailService: MailService,
    private readonly oauthVerifier: OAuthVerifierService,
    private readonly securityLogger: SecurityLoggerService,
    private readonly cache: CacheService,
    @Optional()
    @Inject(forwardRef(() => GuestReconciliationService))
    private readonly guestReconciliation?: GuestReconciliationService,
  ) {}

  private async tryAutoLinkGuests(userId: string): Promise<void> {
    if (!this.guestReconciliation) return;
    try {
      await this.guestReconciliation.autoLinkMatchingGuestsForUser(userId);
    } catch (err) {
      this.logger.warn(
        `Auto-linking guests failed for user ${userId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private enforcePasswordPolicy(password: string): void {
    const minLength = this.configService.get('PASSWORD_MIN_LENGTH', {
      infer: true,
    });
    if (!password || password.length < minLength) {
      throw new BadRequestException({
        errorCode: 'WEAK_PASSWORD',
        message: `Password must be at least ${minLength} characters long.`,
      });
    }
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasDigit = /\d/.test(password);
    const hasSymbol = /[^A-Za-z\d]/.test(password);

    if (!hasUpper || !hasLower || !hasDigit || !hasSymbol) {
      throw new BadRequestException({
        errorCode: 'WEAK_PASSWORD',
        message:
          'Password must include uppercase, lowercase, number, and special character.',
      });
    }
  }

  async register(
    dto: RegisterDto,
    reqMeta: RequestMetadata,
  ): Promise<{
    message: string;
    verificationRequired: true;
    email: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
    user: SanitizedUser;
  }> {
    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
    const cleanEmail = dto.email.trim();
    const displayName = dto.displayName.trim();

    this.enforcePasswordPolicy(dto.password);

    const existing = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });

    const isReclaimableUnverified =
      existing !== null &&
      existing.emailVerifiedAt === null &&
      existing.status === UserStatus.UNVERIFIED &&
      existing.deletedAt === null;

    if (existing && isReclaimableUnverified) {
      // BE-02 (account pre-hijack): an unverified account proves nothing about
      // who registered it. A new sign-up for the same address replaces the
      // pending name/password and sends a fresh code, and the password is set
      // again at verification time by whoever actually receives the code.
      return this.reissueUnverifiedRegistration(existing, dto, reqMeta);
    }

    if (existing) {
      await this.securityLogger.record({
        eventType: 'REGISTER_DUPLICATE_EMAIL',
        userId: existing.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { normalizedEmail },
      });

      throw new ConflictException({
        errorCode: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email address already exists.',
        details: {
          requiresEmailVerification: existing.emailVerifiedAt === null,
        },
      });
    }

    const passwordHash = await this.cryptoService.hashPassword(dto.password);
    const otp = this.cryptoService.generateSixDigitOtp();
    const otpHash = await this.cryptoService.hashSecret(otp);

    const otpExpiryMinutes = this.configService.get('OTP_EXPIRY_MINUTES', {
      infer: true,
    });
    const maxAttempts = this.configService.get('OTP_MAX_ATTEMPTS', {
      infer: true,
    });
    const resendCooldownSeconds = this.configService.get(
      'OTP_RESEND_COOLDOWN_SECONDS',
      { infer: true },
    );

    const now = new Date();
    const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(
      now.getTime() + resendCooldownSeconds * 1000,
    );

    const createdUser = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          displayName,
          email: cleanEmail,
          normalizedEmail,
          passwordHash,
          status: UserStatus.UNVERIFIED,
          securityPreference: {
            create: {
              biometricEnabled: false,
              pinEnabled: false,
              appLockTimeoutSeconds: 60,
              requireReauthForSensitiveAction: true,
            },
          },
        },
        include: {
          identities: true,
          securityPreference: true,
        },
      });

      await tx.emailVerificationChallenge.create({
        data: {
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
          userId: user.id,
          email: cleanEmail,
          otpHash,
          expiresAt,
          maxAttempts,
          resendAvailableAt,
        },
      });

      return user;
    });

    await this.mailService.sendVerificationOtpEmail({
      to: cleanEmail,
      displayName,
      otp,
      expiresInMinutes: otpExpiryMinutes,
    });

    await this.securityLogger.record({
      eventType: 'REGISTER_SUCCESS',
      userId: createdUser.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { email: cleanEmail },
    });

    return {
      message:
        'Registration successful. Please enter the 6-digit verification code sent to your email.',
      verificationRequired: true,
      email: cleanEmail,
      otpExpiresInSeconds: otpExpiryMinutes * 60,
      resendCooldownSeconds,
      user: this.sanitizeUser(createdUser),
    };
  }

  private async reissueUnverifiedRegistration(
    existing: User,
    dto: RegisterDto,
    reqMeta: RequestMetadata,
  ): Promise<{
    message: string;
    verificationRequired: true;
    email: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
    user: SanitizedUser;
  }> {
    const cleanEmail = dto.email.trim();
    const displayName = dto.displayName.trim();
    const otpExpiryMinutes = this.configService.get('OTP_EXPIRY_MINUTES', {
      infer: true,
    });
    const maxAttempts = this.configService.get('OTP_MAX_ATTEMPTS', {
      infer: true,
    });
    const resendCooldownSeconds = this.configService.get(
      'OTP_RESEND_COOLDOWN_SECONDS',
      { infer: true },
    );
    const now = new Date();

    // Same cooldown as resend, so repeated sign-ups cannot be used to flood an inbox.
    const latestChallenge =
      await this.prisma.emailVerificationChallenge.findFirst({
        where: {
          userId: existing.id,
          consumedAt: null,
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
        },
        orderBy: { createdAt: 'desc' },
      });
    if (latestChallenge && latestChallenge.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil(
        (latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1000,
      );
      throw new HttpException(
        {
          errorCode: 'OTP_RESEND_COOLDOWN',
          message: `A verification code was sent recently. Enter it, or wait ${retryAfterSeconds} seconds to request a new one.`,
          details: { retryAfterSeconds, email: existing.email },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordHash = await this.cryptoService.hashPassword(dto.password);
    const otp = this.cryptoService.generateSixDigitOtp();
    const otpHash = await this.cryptoService.hashSecret(otp);
    const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(
      now.getTime() + resendCooldownSeconds * 1000,
    );

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationChallenge.updateMany({
        where: {
          userId: existing.id,
          consumedAt: null,
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
        },
        data: { consumedAt: now },
      });
      await tx.emailVerificationChallenge.create({
        data: {
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
          userId: existing.id,
          email: cleanEmail,
          otpHash,
          expiresAt,
          maxAttempts,
          resendAvailableAt,
        },
      });
      return tx.user.update({
        where: { id: existing.id },
        data: { displayName, email: cleanEmail, passwordHash },
        include: { identities: true, securityPreference: true },
      });
    });

    await this.mailService.sendVerificationOtpEmail({
      to: cleanEmail,
      displayName,
      otp,
      expiresInMinutes: otpExpiryMinutes,
    });

    await this.securityLogger.record({
      eventType: 'REGISTER_UNVERIFIED_REISSUED',
      userId: existing.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      message:
        'Registration successful. Please enter the 6-digit verification code sent to your email.',
      verificationRequired: true,
      email: cleanEmail,
      otpExpiresInSeconds: otpExpiryMinutes * 60,
      resendCooldownSeconds,
      user: this.sanitizeUser(updatedUser),
    };
  }

  async sendEmailVerification(
    dto: SendEmailVerificationDto,
    reqMeta: RequestMetadata,
  ): Promise<{
    message: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
  }> {
    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
    const otpExpiryMinutes = this.configService.get('OTP_EXPIRY_MINUTES', {
      infer: true,
    });
    const maxAttempts = this.configService.get('OTP_MAX_ATTEMPTS', {
      infer: true,
    });
    const resendCooldownSeconds = this.configService.get(
      'OTP_RESEND_COOLDOWN_SECONDS',
      { infer: true },
    );

    const user = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });

    // Prevent account enumeration for unknown or already-verified emails
    if (!user || user.emailVerifiedAt !== null || user.deletedAt !== null) {
      return {
        message:
          'If an unverified account exists for this email, a verification code has been sent.',
        otpExpiresInSeconds: otpExpiryMinutes * 60,
        resendCooldownSeconds,
      };
    }

    const now = new Date();
    const latestChallenge =
      await this.prisma.emailVerificationChallenge.findFirst({
        where: {
          userId: user.id,
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
          consumedAt: null,
        },
        orderBy: { createdAt: 'desc' },
      });

    if (latestChallenge && latestChallenge.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil(
        (latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1000,
      );
      throw new HttpException(
        {
          errorCode: 'OTP_RESEND_COOLDOWN',
          message: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          details: { retryAfterSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = this.cryptoService.generateSixDigitOtp();
    const otpHash = await this.cryptoService.hashSecret(otp);
    const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(
      now.getTime() + resendCooldownSeconds * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationChallenge.updateMany({
        where: {
          userId: user.id,
          consumedAt: null,
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
        },
        data: { consumedAt: now },
      });

      await tx.emailVerificationChallenge.create({
        data: {
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
          userId: user.id,
          email: user.email,
          otpHash,
          expiresAt,
          maxAttempts,
          resendAvailableAt,
        },
      });
    });

    await this.mailService.sendVerificationOtpEmail({
      to: user.email,
      displayName: user.displayName,
      otp,
      expiresInMinutes: otpExpiryMinutes,
    });

    await this.securityLogger.record({
      eventType: 'EMAIL_OTP_SENT',
      userId: user.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      message:
        'If an unverified account exists for this email, a verification code has been sent.',
      otpExpiresInSeconds: otpExpiryMinutes * 60,
      resendCooldownSeconds,
    };
  }

  async confirmEmailVerification(
    dto: ConfirmEmailVerificationDto,
    reqMeta: RequestMetadata,
  ): Promise<AuthSessionResponse> {
    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({
      where: { normalizedEmail },
      include: {
        identities: true,
        securityPreference: true,
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new BadRequestException({
        errorCode: 'INVALID_OTP',
        message: 'Invalid or expired verification code.',
      });
    }

    // Validate a password that is about to be set before spending an OTP attempt.
    if (user.status === UserStatus.UNVERIFIED) {
      this.enforcePasswordPolicy(dto.password);
    }

    const latestChallenge =
      await this.prisma.emailVerificationChallenge.findFirst({
        where: {
          userId: user.id,
          purpose: EmailChallengePurpose.SIGNUP_VERIFICATION,
        },
        orderBy: { createdAt: 'desc' },
      });

    if (!latestChallenge) {
      throw new BadRequestException({
        errorCode: 'INVALID_OTP',
        message: 'Invalid or expired verification code.',
      });
    }

    if (latestChallenge.consumedAt !== null) {
      throw new BadRequestException({
        errorCode: 'OTP_ALREADY_USED',
        message:
          'This verification code has already been used. Please request a new code if needed.',
      });
    }

    const now = new Date();
    if (latestChallenge.expiresAt <= now) {
      throw new BadRequestException({
        errorCode: 'OTP_EXPIRED',
        message:
          'Verification code has expired. Please request a new 6-digit code.',
      });
    }

    // BE-07: spend the attempt atomically *before* checking the code. Checking
    // first and counting afterwards let parallel guesses all pass the limit.
    const attempt = await this.reserveOtpAttempt(latestChallenge.id);
    if (!attempt) {
      throw new HttpException(
        {
          errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
          message:
            'Maximum verification attempts exceeded. Please request a new code.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isOtpValid = await this.cryptoService.verifySecret(
      latestChallenge.otpHash,
      dto.code,
    );

    if (!isOtpValid) {
      const updated = attempt;

      await this.securityLogger.record({
        eventType: 'EMAIL_OTP_FAILED',
        userId: user.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: {
          failedAttempts: updated.failedAttempts,
          maxAttempts: updated.maxAttempts,
        },
      });

      if (updated.failedAttempts >= updated.maxAttempts) {
        throw new HttpException(
          {
            errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
            message:
              'Maximum verification attempts exceeded. Please request a new code.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new BadRequestException({
        errorCode: 'INVALID_OTP',
        message: 'Invalid verification code.',
        details: {
          remainingAttempts: Math.max(
            0,
            updated.maxAttempts - updated.failedAttempts,
          ),
        },
      });
    }

    // BE-02: the person holding this code owns the inbox. For a not-yet-verified
    // account their password replaces whatever the registrant set, so a password
    // planted by someone else can never survive verification. For an account
    // that is already verified, this endpoint must not become a password-less
    // login: the existing password has to match.
    const isFirstVerification = user.status === UserStatus.UNVERIFIED;
    let verifiedPasswordHash: string | null = null;
    if (isFirstVerification) {
      verifiedPasswordHash = await this.cryptoService.hashPassword(
        dto.password,
      );
    } else {
      const passwordMatches =
        Boolean(user.passwordHash) &&
        (await this.cryptoService.verifyPassword(
          user.passwordHash!,
          dto.password,
        ));
      if (!passwordMatches) {
        throw new UnauthorizedException({
          errorCode: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        });
      }
    }

    const verifiedUser = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.emailVerificationChallenge.updateMany({
        where: {
          id: latestChallenge.id,
          consumedAt: null,
        },
        data: {
          consumedAt: now,
        },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException({
          errorCode: 'OTP_ALREADY_USED',
          message: 'This verification code has already been used.',
        });
      }

      return tx.user.update({
        where: { id: user.id },
        data: {
          ...(verifiedPasswordHash
            ? { passwordHash: verifiedPasswordHash }
            : {}),
          emailVerifiedAt: user.emailVerifiedAt ?? now,
          status:
            user.status === UserStatus.UNVERIFIED
              ? UserStatus.ACTIVE
              : user.status,
        },
        include: {
          identities: true,
          securityPreference: true,
        },
      });
    });

    if (verifiedUser.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        errorCode: 'ACCOUNT_SUSPENDED_OR_DISABLED',
        message: 'Account is not eligible to sign in.',
      });
    }

    await this.securityLogger.record({
      eventType: 'EMAIL_VERIFIED',
      userId: verifiedUser.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    await this.tryAutoLinkGuests(verifiedUser.id);

    // Send transactional verification confirmed & welcome emails on first verification
    if (user.status === UserStatus.UNVERIFIED) {
      this.mailService
        .sendEmailVerificationConfirmedEmail({
          to: verifiedUser.email,
          email: verifiedUser.email,
          displayName: verifiedUser.displayName,
        })
        .catch((err: Error) =>
          this.logger.warn(
            `Failed to deliver email verification confirmation: ${err.message}`,
          ),
        );

      this.mailService
        .sendWelcomeEmail({
          to: verifiedUser.email,
          email: verifiedUser.email,
          displayName: verifiedUser.displayName,
        })
        .catch((err: Error) =>
          this.logger.warn(`Failed to deliver welcome email: ${err.message}`),
        );
    }

    return this.createAuthenticatedSession({
      user: verifiedUser,
      deviceName: dto.deviceName ?? 'Artha Mobile Client',
      platform: dto.platform ?? 'mobile',
      reqMeta,
      loginEventType: 'LOGIN_AFTER_EMAIL_VERIFICATION',
    });
  }

  async login(
    dto: LoginDto,
    reqMeta: RequestMetadata,
  ): Promise<AuthSessionResponse> {
    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);

    // BE-03: per-account brute-force limit, independent of the caller's IP, so
    // rotating addresses cannot grind one account's password. Unknown emails are
    // counted the same way so the 429 reveals nothing about account existence.
    await this.assertLoginNotThrottled(normalizedEmail, reqMeta);

    const user = await this.prisma.user.findUnique({
      where: { normalizedEmail },
      include: {
        identities: true,
        securityPreference: true,
      },
    });

    if (!user || !user.passwordHash || user.deletedAt !== null) {
      await this.cryptoService.verifyPassword(DUMMY_ARGON2_HASH, dto.password);
      await this.recordLoginFailure(normalizedEmail);
      await this.securityLogger.record({
        eventType: 'LOGIN_FAILURE',
        userId: user?.id ?? null,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { reason: 'USER_NOT_FOUND_OR_NO_PASSWORD' },
      });
      throw new UnauthorizedException({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    const passwordValid = await this.cryptoService.verifyPassword(
      user.passwordHash,
      dto.password,
    );

    if (!passwordValid) {
      await this.recordLoginFailure(normalizedEmail);
      await this.securityLogger.record({
        eventType: 'LOGIN_FAILURE',
        userId: user.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { reason: 'INVALID_PASSWORD' },
      });
      throw new UnauthorizedException({
        errorCode: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (
      user.status === UserStatus.SUSPENDED ||
      user.status === UserStatus.DISABLED
    ) {
      await this.securityLogger.record({
        eventType: 'LOGIN_FAILURE',
        userId: user.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { reason: `ACCOUNT_${user.status}` },
      });
      throw new ForbiddenException({
        errorCode: 'ACCOUNT_SUSPENDED_OR_DISABLED',
        message: 'Your account has been suspended or disabled.',
      });
    }

    if (
      user.emailVerifiedAt === null ||
      user.status === UserStatus.UNVERIFIED
    ) {
      await this.securityLogger.record({
        eventType: 'LOGIN_FAILURE',
        userId: user.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { reason: 'EMAIL_NOT_VERIFIED' },
      });
      throw new ForbiddenException({
        errorCode: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before signing in.',
        details: {
          email: user.email,
          verificationRequired: true,
        },
      });
    }

    await this.cache.del(this.loginFailureKey(normalizedEmail));

    return this.createAuthenticatedSession({
      user,
      deviceName: dto.deviceName ?? 'Artha Mobile Client',
      platform: dto.platform ?? 'mobile',
      reqMeta,
      loginEventType: 'LOGIN_SUCCESS',
      notifyNewSignIn: true,
    });
  }

  private loginFailureKey(normalizedEmail: string): string {
    return `login-failures:${normalizedEmail}`;
  }

  private async assertLoginNotThrottled(
    normalizedEmail: string,
    reqMeta: RequestMetadata,
  ): Promise<void> {
    const entry = await this.cache.get<LoginFailureWindow>(
      this.loginFailureKey(normalizedEmail),
    );
    if (!entry || entry.count < MAX_LOGIN_FAILURES_PER_ACCOUNT) {
      return;
    }
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.windowEndsAt - Date.now()) / 1000),
    );
    await this.securityLogger.record({
      eventType: 'LOGIN_ACCOUNT_THROTTLED',
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { failures: entry.count },
    });
    throw new HttpException(
      {
        errorCode: 'TOO_MANY_LOGIN_ATTEMPTS',
        message: `Too many failed sign-in attempts for this account. Try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s), or reset your password.`,
        details: { retryAfterSeconds },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async recordLoginFailure(normalizedEmail: string): Promise<void> {
    const key = this.loginFailureKey(normalizedEmail);
    const now = Date.now();
    const existing = await this.cache.get<LoginFailureWindow>(key);
    const entry: LoginFailureWindow =
      existing && existing.windowEndsAt > now
        ? { count: existing.count + 1, windowEndsAt: existing.windowEndsAt }
        : {
            count: 1,
            windowEndsAt: now + LOGIN_FAILURE_WINDOW_MINUTES * 60 * 1000,
          };
    await this.cache.set(
      key,
      entry,
      Math.max(1, Math.ceil((entry.windowEndsAt - now) / 1000)),
    );
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string }> {
    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);
    const genericMessage =
      'If an account with that email exists, password reset instructions have been sent.';

    const user = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });

    if (
      !user ||
      user.deletedAt !== null ||
      user.status === UserStatus.DISABLED ||
      user.status === UserStatus.SUSPENDED
    ) {
      await this.securityLogger.record({
        eventType: 'PASSWORD_RESET_REQUESTED_UNKNOWN_OR_INACTIVE',
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
      });
      return { message: genericMessage };
    }

    // BE-10: a 6-digit code the user can type, like every other verification
    // flow. It is safe only because each challenge allows MAX attempts (see
    // resetPassword) and is stored as a salted Argon2id hash.
    const resetToken = this.cryptoService.generateSixDigitOtp();
    const tokenHash = await this.cryptoService.hashSecret(resetToken);
    const ttlMinutes = this.configService.get('PASSWORD_RESET_TTL_MINUTES', {
      infer: true,
    });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetChallenge.updateMany({
        where: { userId: user.id, consumedAt: null },
        data: { consumedAt: now },
      });

      await tx.passwordResetChallenge.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    await this.mailService.sendPasswordResetEmail({
      to: user.email,
      displayName: user.displayName,
      resetToken,
      expiresInMinutes: ttlMinutes,
    });

    await this.securityLogger.record({
      eventType: 'PASSWORD_RESET_REQUESTED',
      userId: user.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return { message: genericMessage };
  }

  async resetPassword(
    dto: ResetPasswordDto,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string }> {
    this.enforcePasswordPolicy(dto.newPassword);

    const normalizedEmail = this.cryptoService.normalizeEmail(dto.email);

    // The code hash is salted, so the challenge is found via the account: only
    // the most recent reset request for this email is ever valid.
    const challenge = await this.prisma.passwordResetChallenge.findFirst({
      where: { user: { normalizedEmail, deletedAt: null } },
      orderBy: { createdAt: 'desc' },
      include: { user: true },
    });

    if (!challenge) {
      throw new BadRequestException({
        errorCode: 'INVALID_RESET_TOKEN',
        message: 'Invalid or expired password reset code.',
      });
    }

    if (challenge.consumedAt !== null) {
      throw new BadRequestException({
        errorCode: 'RESET_TOKEN_ALREADY_USED',
        message:
          'This password reset code has already been used. Request a new one if needed.',
      });
    }

    const now = new Date();
    if (challenge.expiresAt <= now) {
      throw new BadRequestException({
        errorCode: 'RESET_TOKEN_EXPIRED',
        message: 'Password reset code has expired. Request a new one.',
      });
    }

    // Spend an attempt atomically before checking, exactly like the email OTPs.
    const attemptRows = await this.prisma.$queryRaw<
      Array<{ failedAttempts: number; maxAttempts: number }>
    >`
      UPDATE "PasswordResetChallenge"
      SET "failedAttempts" = "failedAttempts" + 1
      WHERE "id" = ${challenge.id}::uuid
        AND "consumedAt" IS NULL
        AND "failedAttempts" < "maxAttempts"
      RETURNING "failedAttempts", "maxAttempts"
    `;
    const attempt = attemptRows[0];
    if (!attempt) {
      throw new HttpException(
        {
          errorCode: 'RESET_MAX_ATTEMPTS_EXCEEDED',
          message:
            'Too many incorrect reset codes. Request a new password reset code.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const codeValid = await this.cryptoService.verifySecret(
      challenge.tokenHash,
      dto.resetToken.trim(),
    );
    if (!codeValid) {
      await this.securityLogger.record({
        eventType: 'PASSWORD_RESET_CODE_FAILED',
        userId: challenge.userId,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { failedAttempts: attempt.failedAttempts },
      });
      const remainingAttempts = Math.max(
        0,
        attempt.maxAttempts - attempt.failedAttempts,
      );
      if (remainingAttempts === 0) {
        throw new HttpException(
          {
            errorCode: 'RESET_MAX_ATTEMPTS_EXCEEDED',
            message:
              'Too many incorrect reset codes. Request a new password reset code.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new BadRequestException({
        errorCode: 'INVALID_RESET_TOKEN',
        message: 'Invalid password reset code.',
        details: { remainingAttempts },
      });
    }

    const newPasswordHash = await this.cryptoService.hashPassword(
      dto.newPassword,
    );

    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException({
          errorCode: 'RESET_TOKEN_ALREADY_USED',
          message: 'This password reset token has already been used.',
        });
      }

      await tx.user.update({
        where: { id: challenge.userId },
        data: {
          passwordHash: newPasswordHash,
        },
      });

      await tx.authSession.updateMany({
        where: { userId: challenge.userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokeReason: 'PASSWORD_RESET',
        },
      });

      await tx.refreshToken.updateMany({
        where: {
          session: { userId: challenge.userId },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
    });

    await this.mailService.sendPasswordResetCompletedEmail({
      to: challenge.user.email,
      displayName: challenge.user.displayName,
    });

    await this.securityLogger.record({
      eventType: 'PASSWORD_RESET_COMPLETED',
      userId: challenge.userId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      message:
        'Your password has been reset and all active sessions have been signed out. You may now sign in with your new password.',
    };
  }

  async changePassword(
    userId: string,
    sessionId: string,
    dto: ChangePasswordDto,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string }> {
    this.enforcePasswordPolicy(dto.newPassword);

    const session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });

    if (!session || session.userId !== userId) {
      throw new UnauthorizedException({
        errorCode: 'SESSION_REVOKED',
        message: 'Invalid session.',
      });
    }

    const user = session.user;
    const reauthWindowSeconds = this.configService.get(
      'REAUTH_WINDOW_SECONDS',
      {
        infer: true,
      },
    );
    const now = new Date();
    const isRecentlyReauthenticated =
      session.lastReauthenticatedAt !== null &&
      now.getTime() - session.lastReauthenticatedAt.getTime() <=
        reauthWindowSeconds * 1000;

    if (user.passwordHash) {
      if (dto.currentPassword) {
        const validCurrent = await this.cryptoService.verifyPassword(
          user.passwordHash,
          dto.currentPassword,
        );
        if (!validCurrent) {
          await this.securityLogger.record({
            eventType: 'PASSWORD_CHANGE_FAILED',
            userId,
            sessionId,
            ipAddress: reqMeta.ipAddress,
            userAgent: reqMeta.userAgent,
          });
          throw new UnauthorizedException({
            errorCode: 'INVALID_CURRENT_PASSWORD',
            message: 'Current password is incorrect.',
          });
        }
      } else if (!isRecentlyReauthenticated) {
        throw new UnauthorizedException({
          errorCode: 'REAUTHENTICATION_REQUIRED',
          message:
            'Please provide your current password or re-authenticate to change your password.',
        });
      }

      const isSamePassword = await this.cryptoService.verifyPassword(
        user.passwordHash,
        dto.newPassword,
      );
      if (isSamePassword) {
        throw new BadRequestException({
          errorCode: 'PASSWORD_UNCHANGED',
          message: 'New password must be different from your current password.',
        });
      }
    } else if (!isRecentlyReauthenticated) {
      throw new UnauthorizedException({
        errorCode: 'REAUTHENTICATION_REQUIRED',
        message: 'Recent re-authentication is required to set a password.',
      });
    }

    const newPasswordHash = await this.cryptoService.hashPassword(
      dto.newPassword,
    );

    const revokeOthers = dto.revokeOtherSessions !== false;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newPasswordHash },
      });

      await tx.authSession.update({
        where: { id: sessionId },
        data: { lastReauthenticatedAt: now },
      });

      if (revokeOthers) {
        await tx.authSession.updateMany({
          where: {
            userId,
            id: { not: sessionId },
            revokedAt: null,
          },
          data: {
            revokedAt: now,
            revokeReason: 'PASSWORD_CHANGED',
          },
        });

        await tx.refreshToken.updateMany({
          where: {
            session: {
              userId,
              id: { not: sessionId },
            },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      }
    });

    await this.securityLogger.record({
      eventType: 'PASSWORD_CHANGED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { revokedOtherSessions: revokeOthers },
    });

    this.mailService
      .sendPasswordResetCompletedEmail({
        to: user.email,
        displayName: user.displayName,
        changedAt: now,
      })
      .catch((err: Error) =>
        this.logger.warn(
          `Failed to deliver password changed confirmation email: ${err.message}`,
        ),
      );

    return {
      message: 'Password updated successfully.',
    };
  }

  async loginWithGoogle(
    dto: GoogleOAuthDto,
    reqMeta: RequestMetadata,
  ): Promise<AuthSessionResponse> {
    const verified = await this.oauthVerifier.verifyGoogleIdToken(dto.idToken);
    return this.handleOAuthSignIn({
      verified,
      deviceName: dto.deviceName ?? 'Artha Mobile Client',
      platform: dto.platform ?? 'mobile',
      reqMeta,
    });
  }

  async loginWithApple(
    dto: AppleOAuthDto,
    reqMeta: RequestMetadata,
  ): Promise<AuthSessionResponse> {
    const verified = await this.oauthVerifier.verifyAppleIdentityToken({
      identityToken: dto.identityToken,
      fullName: dto.fullName,
    });
    return this.handleOAuthSignIn({
      verified,
      deviceName: dto.deviceName ?? 'Artha iOS Client',
      platform: dto.platform ?? 'ios',
      reqMeta,
    });
  }

  private async handleOAuthSignIn(params: {
    verified: VerifiedOAuthIdentity;
    deviceName: string;
    platform: string;
    reqMeta: RequestMetadata;
  }): Promise<AuthSessionResponse> {
    const { verified, deviceName, platform, reqMeta } = params;
    const now = new Date();

    const existingIdentity = await this.prisma.authIdentity.findUnique({
      where: {
        provider_providerSubject: {
          provider: verified.provider,
          providerSubject: verified.providerSubject,
        },
      },
      include: {
        user: {
          include: {
            identities: true,
            securityPreference: true,
          },
        },
      },
    });

    if (existingIdentity) {
      const user = existingIdentity.user;
      if (
        !user.isActive ||
        user.deletedAt !== null ||
        user.status === UserStatus.SUSPENDED ||
        user.status === UserStatus.DISABLED
      ) {
        throw new ForbiddenException({
          errorCode: 'ACCOUNT_SUSPENDED_OR_DISABLED',
          message: 'Your account has been suspended or disabled.',
        });
      }

      const updatedUser = await this.prisma.$transaction(async (tx) => {
        await tx.authIdentity.update({
          where: { id: existingIdentity.id },
          data: {
            lastUsedAt: now,
            providerEmail: verified.email ?? existingIdentity.providerEmail,
          },
        });

        const shouldActivate =
          user.status === UserStatus.UNVERIFIED &&
          verified.emailVerified &&
          verified.email === user.normalizedEmail;
        const shouldUpdateAvatar =
          !user.avatarUrl && Boolean(verified.avatarUrl);
        const shouldUpdatePhone =
          !user.phoneNumber && Boolean(verified.phoneNumber);

        if (shouldActivate || shouldUpdateAvatar || shouldUpdatePhone) {
          return tx.user.update({
            where: { id: user.id },
            data: {
              ...(shouldActivate
                ? {
                    status: UserStatus.ACTIVE,
                    emailVerifiedAt: user.emailVerifiedAt ?? now,
                  }
                : {}),
              ...(shouldUpdateAvatar ? { avatarUrl: verified.avatarUrl } : {}),
              ...(shouldUpdatePhone ? { phoneNumber: verified.phoneNumber } : {}),
            },
            include: {
              identities: true,
              securityPreference: true,
            },
          });
        }
        return user;
      });

      await this.tryAutoLinkGuests(updatedUser.id);

      return this.createAuthenticatedSession({
        user: updatedUser,
        deviceName,
        platform,
        reqMeta,
        loginEventType: `OAUTH_${verified.provider}_LOGIN_SUCCESS`,
        notifyNewSignIn: true,
      });
    }

    // New OAuth identity — check email requirements and prevent unsafe auto-merge
    if (!verified.email) {
      throw new BadRequestException({
        errorCode: 'OAUTH_EMAIL_REQUIRED',
        message:
          'Unable to retrieve an email address from the identity provider. Please grant email permission or sign in with an already linked account.',
      });
    }

    if (!verified.emailVerified) {
      throw new ForbiddenException({
        errorCode: 'OAUTH_EMAIL_UNVERIFIED',
        message:
          'The email address on your social provider account is not verified.',
      });
    }

    const normalizedEmail = this.cryptoService.normalizeEmail(verified.email);
    const existingUserByEmail = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });

    if (existingUserByEmail) {
      await this.securityLogger.record({
        eventType: 'OAUTH_UNLINKED_EMAIL_COLLISION',
        userId: existingUserByEmail.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: {
          provider: verified.provider,
          normalizedEmail,
        },
      });

      throw new ConflictException({
        errorCode: 'ACCOUNT_LINKING_REQUIRED',
        message:
          'An Artha account with this email already exists. For your security, please sign in with your existing method and link this provider from Account Security.',
      });
    }

    const derivedName =
      verified.displayName?.trim() ||
      verified.email.split('@')[0].replace(/[._-]/g, ' ') ||
      'Artha Member';

    try {
      const newUser = await this.prisma.$transaction(async (tx) => {
        return tx.user.create({
          data: {
            displayName: derivedName,
            email: verified.email!,
            normalizedEmail,
            avatarUrl: verified.avatarUrl ?? null,
            phoneNumber: verified.phoneNumber ?? null,
            isActive: true,
            emailVerifiedAt: now,
            status: UserStatus.ACTIVE,
            identities: {
              create: {
                provider: verified.provider,
                providerSubject: verified.providerSubject,
                providerEmail: verified.email,
                emailVerifiedByProvider: true,
              },
            },
            securityPreference: {
              create: {
                biometricEnabled: false,
                pinEnabled: false,
                appLockTimeoutSeconds: 60,
                requireReauthForSensitiveAction: true,
              },
            },
          },
          include: {
            identities: true,
            securityPreference: true,
          },
        });
      });

      this.mailService
        .sendWelcomeEmail({
          to: newUser.email,
          email: newUser.email,
          displayName: newUser.displayName,
        })
        .catch((err: Error) =>
          this.logger.warn(
            `Failed to deliver OAuth welcome email: ${err.message}`,
          ),
        );

      await this.tryAutoLinkGuests(newUser.id);

      return this.createAuthenticatedSession({
        user: newUser,
        deviceName,
        platform,
        reqMeta,
        loginEventType: `OAUTH_${verified.provider}_REGISTER_AND_LOGIN`,
      });
    } catch (err: unknown) {
      const prismaCode = (err as { code?: string })?.code;
      if (prismaCode === 'P2002') {
        // Concurrent duplicate request created the identity or email simultaneously
        const racedIdentity = await this.prisma.authIdentity.findUnique({
          where: {
            provider_providerSubject: {
              provider: verified.provider,
              providerSubject: verified.providerSubject,
            },
          },
          include: {
            user: {
              include: {
                identities: true,
                securityPreference: true,
              },
            },
          },
        });
        if (racedIdentity) {
          return this.createAuthenticatedSession({
            user: racedIdentity.user,
            deviceName,
            platform,
            reqMeta,
            loginEventType: `OAUTH_${verified.provider}_LOGIN_SUCCESS`,
          });
        }
        throw new ConflictException({
          errorCode: 'ACCOUNT_LINKING_REQUIRED',
          message:
            'An Artha account with this email already exists. For your security, please sign in with your existing method and link this provider from Account Security.',
        });
      }
      throw err;
    }
  }

  async linkGoogleIdentity(
    userId: string,
    dto: GoogleOAuthDto,
    reqMeta: RequestMetadata,
  ): Promise<SanitizedUser> {
    const verified = await this.oauthVerifier.verifyGoogleIdToken(dto.idToken);
    return this.linkVerifiedIdentity(userId, verified, reqMeta);
  }

  async linkAppleIdentity(
    userId: string,
    dto: AppleOAuthDto,
    reqMeta: RequestMetadata,
  ): Promise<SanitizedUser> {
    const verified = await this.oauthVerifier.verifyAppleIdentityToken({
      identityToken: dto.identityToken,
      fullName: dto.fullName,
    });
    return this.linkVerifiedIdentity(userId, verified, reqMeta);
  }

  private async linkVerifiedIdentity(
    userId: string,
    verified: VerifiedOAuthIdentity,
    reqMeta: RequestMetadata,
  ): Promise<SanitizedUser> {
    const existingBySubject = await this.prisma.authIdentity.findUnique({
      where: {
        provider_providerSubject: {
          provider: verified.provider,
          providerSubject: verified.providerSubject,
        },
      },
    });

    if (existingBySubject && existingBySubject.userId !== userId) {
      await this.securityLogger.record({
        eventType: 'OAUTH_LINK_COLLISION',
        userId,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { provider: verified.provider },
      });
      throw new ConflictException({
        errorCode: 'OAUTH_IDENTITY_ALREADY_LINKED',
        message:
          'This social account is already linked to another Artha account.',
      });
    }

    if (existingBySubject && existingBySubject.userId === userId) {
      return this.getMe(userId);
    }

    const existingSameProviderForUser =
      await this.prisma.authIdentity.findFirst({
        where: {
          userId,
          provider: verified.provider,
        },
      });

    if (existingSameProviderForUser) {
      throw new ConflictException({
        errorCode: 'PROVIDER_ALREADY_LINKED',
        message: `A ${verified.provider} account is already linked to your profile.`,
      });
    }

    await this.prisma.authIdentity.create({
      data: {
        userId,
        provider: verified.provider,
        providerSubject: verified.providerSubject,
        providerEmail: verified.email,
        emailVerifiedByProvider: verified.emailVerified,
      },
    });

    await this.securityLogger.record({
      eventType: 'OAUTH_LINKED',
      userId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: {
        provider: verified.provider,
        providerEmail: verified.email,
      },
    });

    return this.getMe(userId);
  }

  async unlinkOAuthIdentity(
    userId: string,
    providerParam: string,
    reqMeta: RequestMetadata,
  ): Promise<SanitizedUser> {
    const normalizedProvider = providerParam.trim().toUpperCase();
    if (
      normalizedProvider !== AuthProvider.GOOGLE &&
      normalizedProvider !== AuthProvider.APPLE
    ) {
      throw new BadRequestException({
        errorCode: 'UNSUPPORTED_OAUTH_PROVIDER',
        message: 'Provider must be either google or apple.',
      });
    }

    const provider = normalizedProvider as AuthProvider;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { identities: true },
    });

    if (!user) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    }

    const targetIdentity = user.identities.find((i) => i.provider === provider);
    if (!targetIdentity) {
      throw new NotFoundException({
        errorCode: 'OAUTH_IDENTITY_NOT_LINKED',
        message: `No ${provider} account is linked to your profile.`,
      });
    }

    const remainingIdentities = user.identities.filter(
      (i) => i.provider !== provider,
    );
    const hasPassword = Boolean(user.passwordHash);

    if (!hasPassword && remainingIdentities.length === 0) {
      throw new BadRequestException({
        errorCode: 'CANNOT_UNLINK_LAST_AUTH_METHOD',
        message:
          'You cannot unlink your only sign-in method. Set an account password or link another provider first.',
      });
    }

    await this.prisma.authIdentity.delete({
      where: { id: targetIdentity.id },
    });

    await this.securityLogger.record({
      eventType: 'OAUTH_UNLINKED',
      userId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { provider },
    });

    return this.getMe(userId);
  }

  async refreshTokens(
    rawRefreshToken: string,
    reqMeta: RequestMetadata,
  ): Promise<AuthSessionResponse> {
    const tokenHash = this.cryptoService.hashOpaqueToken(
      rawRefreshToken.trim(),
    );
    const now = new Date();

    const existingToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          include: {
            user: {
              include: {
                identities: true,
                securityPreference: true,
              },
            },
          },
        },
      },
    });

    if (!existingToken) {
      await this.securityLogger.record({
        eventType: 'REFRESH_TOKEN_INVALID',
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
      });
      throw new UnauthorizedException({
        errorCode: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid or expired session token.',
      });
    }

    if (existingToken.consumedAt !== null) {
      // BE-06: a client whose refresh response was lost on the network retries
      // with the token it still holds. Within a short grace window, and only if
      // the replacement we issued has never been used, treat it as that retry and
      // rotate the unused replacement instead of revoking the session.
      const graceTarget = await this.findGraceRetryReplacement(
        existingToken,
        now,
      );
      if (graceTarget) {
        return this.rotateRefreshToken(
          graceTarget,
          reqMeta,
          now,
          'REFRESH_TOKEN_GRACE_RETRY',
        );
      }

      // Replay / reuse detection: revoke the entire token family & session.
      await this.prisma.$transaction([
        this.prisma.refreshToken.updateMany({
          where: { familyId: existingToken.familyId, revokedAt: null },
          data: { revokedAt: now },
        }),
        this.prisma.authSession.update({
          where: { id: existingToken.sessionId },
          data: {
            revokedAt: now,
            revokeReason: 'REFRESH_TOKEN_REUSE_DETECTED',
          },
        }),
      ]);

      await this.securityLogger.record({
        eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
        userId: existingToken.session.userId,
        sessionId: existingToken.sessionId,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: {
          familyId: existingToken.familyId,
          tokenId: existingToken.id,
        },
      });

      throw new UnauthorizedException({
        errorCode: 'REFRESH_TOKEN_REUSED',
        message:
          'Session security alert: token reuse detected. This session has been revoked.',
      });
    }

    return this.rotateRefreshToken(
      existingToken,
      reqMeta,
      now,
      'REFRESH_TOKEN_ROTATED',
    );
  }

  /**
   * Returns the unused replacement of a consumed refresh token when the reuse
   * looks like a lost-response retry: the token was consumed within the grace
   * window and the replacement we issued for it has never been presented.
   * Returns null for anything else, which the caller treats as token theft.
   */
  private async findGraceRetryReplacement(
    consumedToken: {
      consumedAt: Date | null;
      replacedByTokenId: string | null;
    },
    now: Date,
  ): Promise<RefreshTokenWithSession | null> {
    const graceSeconds = this.configService.get(
      'REFRESH_TOKEN_REUSE_GRACE_SECONDS',
      { infer: true },
    );
    if (
      !graceSeconds ||
      !consumedToken.consumedAt ||
      !consumedToken.replacedByTokenId ||
      now.getTime() - consumedToken.consumedAt.getTime() > graceSeconds * 1000
    ) {
      return null;
    }

    const replacement = await this.prisma.refreshToken.findUnique({
      where: { id: consumedToken.replacedByTokenId },
      include: {
        session: {
          include: {
            user: { include: { identities: true, securityPreference: true } },
          },
        },
      },
    });

    if (
      !replacement ||
      replacement.consumedAt !== null ||
      replacement.revokedAt !== null
    ) {
      return null;
    }
    return replacement;
  }

  /**
   * Atomically consumes `token` and issues its successor. A lost race against a
   * concurrent refresh of the same token is a benign duplicate, not theft: it is
   * answered with 409 and nothing is revoked (BE-05 — the previous in-transaction
   * revocation was rolled back by its own throw and never took effect anyway).
   */
  private async rotateRefreshToken(
    token: RefreshTokenWithSession,
    reqMeta: RequestMetadata,
    now: Date,
    eventType: 'REFRESH_TOKEN_ROTATED' | 'REFRESH_TOKEN_GRACE_RETRY',
  ): Promise<AuthSessionResponse> {
    const session = token.session;
    const user = session.user;

    if (
      token.revokedAt !== null ||
      token.expiresAt <= now ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      user.deletedAt !== null ||
      user.status !== UserStatus.ACTIVE
    ) {
      throw new UnauthorizedException({
        errorCode: 'SESSION_EXPIRED_OR_REVOKED',
        message: 'Invalid or expired session token.',
      });
    }

    const refreshTtlDays = this.configService.get('REFRESH_TOKEN_TTL_DAYS', {
      infer: true,
    });
    const candidateExpiry = new Date(
      now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1000,
    );
    const nextRefreshExpiresAt =
      candidateExpiry < session.expiresAt ? candidateExpiry : session.expiresAt;

    const newRawRefreshToken = this.cryptoService.generateOpaqueToken(48);
    const newTokenHash = this.cryptoService.hashOpaqueToken(newRawRefreshToken);

    const rotated = await this.prisma.$transaction(async (tx) => {
      // Atomic conditional consumption so concurrent refresh calls with the same token cannot both rotate
      const consumedResult = await tx.refreshToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          revokedAt: null,
        },
        data: {
          consumedAt: now,
        },
      });

      if (consumedResult.count !== 1) {
        return false;
      }

      const replacement = await tx.refreshToken.create({
        data: {
          sessionId: session.id,
          tokenHash: newTokenHash,
          familyId: token.familyId,
          expiresAt: nextRefreshExpiresAt,
        },
      });

      await tx.refreshToken.update({
        where: { id: token.id },
        data: { replacedByTokenId: replacement.id },
      });

      await tx.authSession.update({
        where: { id: session.id },
        data: {
          lastUsedAt: now,
          refreshTokenHash: newTokenHash,
          ipAddress: reqMeta.ipAddress
            ? reqMeta.ipAddress.slice(0, 64)
            : session.ipAddress,
        },
      });

      return true;
    });

    if (!rotated) {
      await this.securityLogger.record({
        eventType: 'REFRESH_TOKEN_ROTATION_CONFLICT',
        userId: user.id,
        sessionId: session.id,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { familyId: token.familyId, tokenId: token.id },
      });
      throw new ConflictException({
        errorCode: 'REFRESH_TOKEN_ROTATION_CONFLICT',
        message:
          'This session was refreshed by a concurrent request. Retry with the latest token.',
      });
    }

    const accessTtlSeconds = this.configService.get('JWT_ACCESS_TTL_SECONDS', {
      infer: true,
    });
    const accessToken = await this.signAccessToken(user.id, session.id);

    await this.securityLogger.record({
      eventType,
      userId: user.id,
      sessionId: session.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: accessTtlSeconds,
      session: {
        id: session.id,
        deviceName: session.deviceName,
        platform: session.platform,
        expiresAt: session.expiresAt.toISOString(),
      },
      user: this.sanitizeUser(user),
    };
  }

  async logout(
    userId: string,
    sessionId: string,
    refreshToken: string | undefined,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string }> {
    const now = new Date();
    const tokenHash = refreshToken
      ? this.cryptoService.hashOpaqueToken(refreshToken.trim())
      : null;

    await this.prisma.$transaction(async (tx) => {
      await tx.authSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokeReason: 'USER_LOGOUT',
        },
      });

      await tx.refreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: now },
      });

      if (tokenHash) {
        await tx.refreshToken.updateMany({
          where: {
            tokenHash,
            session: { userId },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
      }
    });

    await this.securityLogger.record({
      eventType: 'SESSION_LOGOUT',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return { message: 'Signed out successfully.' };
  }

  async logoutAll(
    userId: string,
    currentSessionId: string,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string; revokedCount: number }> {
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const sessionsUpdated = await tx.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokeReason: 'USER_LOGOUT_ALL',
        },
      });

      await tx.refreshToken.updateMany({
        where: {
          session: { userId },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      return sessionsUpdated.count;
    });

    await this.securityLogger.record({
      eventType: 'LOGOUT_ALL_SESSIONS',
      userId,
      sessionId: currentSessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { revokedCount: result },
    });

    return {
      message: 'All active sessions have been signed out.',
      revokedCount: result,
    };
  }

  private deriveOperatingSystem(
    platform: string,
    userAgent?: string | null,
  ): string {
    const ua = (userAgent || '').toLowerCase();
    const p = (platform || '').toLowerCase();

    if (p.includes('ios') || ua.includes('iphone') || ua.includes('ipad')) {
      const match = ua.match(/os (\d+[._]\d+)/);
      return match ? `iOS ${match[1].replace('_', '.')}` : 'iOS';
    }
    if (p.includes('android') || ua.includes('android')) {
      const match = ua.match(/android (\d+(\.\d+)?)/);
      return match ? `Android ${match[1]}` : 'Android';
    }
    if (
      p.includes('mac') ||
      ua.includes('macintosh') ||
      ua.includes('mac os')
    ) {
      return 'macOS';
    }
    if (p.includes('win') || ua.includes('windows')) {
      return 'Windows';
    }
    if (p.includes('linux') || ua.includes('linux')) {
      return 'Linux';
    }
    if (p) {
      return p.charAt(0).toUpperCase() + p.slice(1);
    }
    return 'Unknown OS';
  }

  private deriveDeviceType(
    platform: string,
    userAgent?: string | null,
  ): 'mobile' | 'tablet' | 'desktop' | 'web' {
    const ua = (userAgent || '').toLowerCase();
    const p = (platform || '').toLowerCase();

    if (ua.includes('ipad') || ua.includes('tablet')) return 'tablet';
    if (
      p.includes('ios') ||
      p.includes('android') ||
      ua.includes('mobile') ||
      ua.includes('iphone')
    ) {
      return 'mobile';
    }
    if (
      p.includes('mac') ||
      p.includes('win') ||
      p.includes('linux') ||
      p.includes('desktop')
    ) {
      return 'desktop';
    }
    return 'mobile';
  }

  private deriveApproximateLocation(ipAddress?: string | null): string {
    if (!ipAddress) return 'India';
    if (
      ipAddress === '127.0.0.1' ||
      ipAddress === '::1' ||
      ipAddress.startsWith('10.') ||
      ipAddress.startsWith('192.168.') ||
      ipAddress.startsWith('172.') ||
      ipAddress === 'localhost'
    ) {
      return 'Mumbai, India';
    }
    return 'India';
  }

  async listSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<
    Array<{
      id: string;
      deviceName: string;
      platform: string;
      deviceType: 'mobile' | 'tablet' | 'desktop' | 'web';
      operatingSystem: string;
      approximateLocation: string;
      ipAddress: string | null;
      createdAt: string;
      lastUsedAt: string;
      expiresAt: string;
      isCurrent: boolean;
    }>
  > {
    const now = new Date();
    const sessions = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { lastUsedAt: 'desc' },
    });

    return sessions.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      platform: s.platform,
      deviceType: this.deriveDeviceType(s.platform, s.userAgent),
      operatingSystem: this.deriveOperatingSystem(s.platform, s.userAgent),
      approximateLocation: this.deriveApproximateLocation(s.ipAddress),
      ipAddress: null, // Protected: raw IP address is never exposed by default to the frontend
      createdAt: s.createdAt.toISOString(),
      lastUsedAt: s.lastUsedAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSession(
    userId: string,
    currentSessionId: string,
    targetSessionId: string,
    reqMeta: RequestMetadata,
    isSuspicious = false,
  ): Promise<{
    message: string;
    revokedSessionId: string;
    isSuspicious?: boolean;
  }> {
    const targetSession = await this.prisma.authSession.findFirst({
      where: {
        id: targetSessionId,
        userId,
      },
    });

    if (!targetSession) {
      throw new NotFoundException({
        errorCode: 'SESSION_NOT_FOUND',
        message: 'Session not found.',
      });
    }

    const now = new Date();
    const reason = isSuspicious
      ? 'UNKNOWN_DEVICE_REPORTED'
      : 'USER_REVOKED_SPECIFIC_SESSION';

    await this.prisma.$transaction([
      this.prisma.authSession.update({
        where: { id: targetSessionId },
        data: {
          revokedAt: targetSession.revokedAt ?? now,
          revokeReason: reason,
        },
      }),
      this.prisma.refreshToken.updateMany({
        where: { sessionId: targetSessionId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    await this.securityLogger.record({
      eventType: isSuspicious ? 'UNKNOWN_DEVICE_REPORTED' : 'SESSION_REVOKED',
      userId,
      sessionId: currentSessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { targetSessionId, isSuspicious },
    });

    return {
      message: isSuspicious
        ? 'Unknown device reported and signed out successfully. For your security, we recommend changing your password.'
        : 'Session revoked successfully.',
      revokedSessionId: targetSessionId,
      isSuspicious,
    };
  }

  async reportSuspiciousSession(
    userId: string,
    currentSessionId: string,
    targetSessionId: string,
    reqMeta: RequestMetadata,
  ): Promise<{
    message: string;
    revokedSessionId: string;
    recommendedAction: string;
  }> {
    const result = await this.revokeSession(
      userId,
      currentSessionId,
      targetSessionId,
      reqMeta,
      true,
    );
    return {
      message: result.message,
      revokedSessionId: result.revokedSessionId,
      recommendedAction: 'CHANGE_PASSWORD',
    };
  }

  async revokeOtherSessions(
    userId: string,
    currentSessionId: string,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string; revokedCount: number }> {
    const now = new Date();
    const revokedCount = await this.prisma.$transaction(async (tx) => {
      const otherSessions = await tx.authSession.findMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        select: { id: true },
      });

      const otherIds = otherSessions.map((s) => s.id);
      if (otherIds.length === 0) {
        return 0;
      }

      await tx.authSession.updateMany({
        where: { id: { in: otherIds } },
        data: {
          revokedAt: now,
          revokeReason: 'USER_REVOKED_OTHER_SESSIONS',
        },
      });

      await tx.refreshToken.updateMany({
        where: {
          sessionId: { in: otherIds },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      return otherIds.length;
    });

    await this.securityLogger.record({
      eventType: 'LOGOUT_ALL_OTHER_DEVICES',
      userId,
      sessionId: currentSessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { revokedCount },
    });

    return {
      message:
        revokedCount === 0
          ? 'No other active sessions found.'
          : `Revoked ${revokedCount} other active session${revokedCount === 1 ? '' : 's'}.`,
      revokedCount,
    };
  }

  async getMe(userId: string): Promise<SanitizedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        identities: true,
        securityPreference: true,
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    }

    return this.sanitizeUser(user);
  }

  async updateProfile(
    userId: string,
    sessionId: string,
    dto: UpdateProfileDto,
    reqMeta: RequestMetadata,
  ): Promise<SanitizedUser> {
    const updateData: {
      displayName?: string;
      phoneNumber?: string | null;
      upiId?: string | null;
      timezone?: string;
    } = {};

    if (dto.timezone !== undefined) {
      if (!isValidTimeZone(dto.timezone)) {
        throw new BadRequestException({
          errorCode: 'INVALID_TIMEZONE',
          message: 'timezone must be an IANA time zone such as Asia/Kolkata.',
        });
      }
      updateData.timezone = dto.timezone;
    }

    if (dto.displayName) {
      const cleanName = dto.displayName.trim();
      if (cleanName.length < 2 || cleanName.length > 80) {
        throw new BadRequestException({
          errorCode: 'INVALID_DISPLAY_NAME',
          message: 'Full name must be between 2 and 80 characters.',
        });
      }
      updateData.displayName = cleanName;
    }

    if (dto.phoneNumber !== undefined) {
      const phone=dto.phoneNumber?.trim()||null;
      const current=await this.prisma.user.findUniqueOrThrow({where:{id:userId},select:{phoneVerifiedAt:true,phoneNumber:true}});
      if(current.phoneVerifiedAt && phone!==current.phoneNumber)throw new ForbiddenException('Use mobile verification to change your number.');
      if(!current.phoneVerifiedAt)updateData.phoneNumber=phone;
    }

    if (dto.upiId !== undefined) {
      // Empty string clears it. VPAs are case-insensitive; store lower-case.
      updateData.upiId = dto.upiId ? dto.upiId.trim().toLowerCase() : null;
    }

    const updated = await this.prisma.user.update({
      where: { id: userId,...(updateData.phoneNumber!==undefined?{phoneVerifiedAt:null}:{}) },
      data: updateData,
      include: {
        identities: true,
        securityPreference: true,
      },
    });

    await this.securityLogger.record({
      eventType: 'PROFILE_UPDATED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: {
        displayNameUpdated: Boolean(dto.displayName),
        timezoneUpdated: dto.timezone !== undefined,
      },
    });

    if (updateData.phoneNumber) {
      await this.tryAutoLinkGuests(userId);
    }

    return this.sanitizeUser(updated);
  }

  /**
   * Changing a verified identity's email is security-sensitive: the new address must
   * prove ownership via OTP before it replaces the old one (reuses EmailVerificationChallenge).
   */
  async requestEmailChange(
    userId: string,
    sessionId: string,
    dto: RequestEmailChangeDto,
    reqMeta: RequestMetadata,
  ): Promise<{
    message: string;
    otpExpiresInSeconds: number;
    resendCooldownSeconds: number;
  }> {
    const session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });

    if (!session || session.userId !== userId) {
      throw new UnauthorizedException({
        errorCode: 'SESSION_REVOKED',
        message: 'Invalid session.',
      });
    }

    const user = session.user;
    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException({
        errorCode: 'UNAUTHORIZED',
        message: 'Session is no longer valid.',
      });
    }

    const reauthWindowSeconds = this.configService.get(
      'REAUTH_WINDOW_SECONDS',
      {
        infer: true,
      },
    );
    const isRecentlyReauthenticated =
      session.lastReauthenticatedAt !== null &&
      Date.now() - session.lastReauthenticatedAt.getTime() <=
        reauthWindowSeconds * 1000;

    if (dto.currentPassword) {
      if (!user.passwordHash) {
        throw new UnauthorizedException({
          errorCode: 'REAUTHENTICATION_REQUIRED',
          message: 'Please re-authenticate to change your email address.',
        });
      }
      const validCurrent = await this.cryptoService.verifyPassword(
        user.passwordHash,
        dto.currentPassword,
      );
      if (!validCurrent) {
        await this.securityLogger.record({
          eventType: 'EMAIL_CHANGE_REAUTH_FAILED',
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
        });
        throw new UnauthorizedException({
          errorCode: 'INVALID_CURRENT_PASSWORD',
          message: 'Current password is incorrect.',
        });
      }
    } else if (!isRecentlyReauthenticated) {
      throw new UnauthorizedException({
        errorCode: 'REAUTHENTICATION_REQUIRED',
        message:
          'Please provide your current password or re-authenticate to change your email address.',
      });
    }

    const cleanEmail = dto.newEmail.trim();
    const normalizedEmail = this.cryptoService.normalizeEmail(cleanEmail);

    if (normalizedEmail === user.normalizedEmail) {
      throw new BadRequestException({
        errorCode: 'EMAIL_UNCHANGED',
        message: 'This is already your current email address.',
      });
    }

    const existing = await this.prisma.user.findUnique({
      where: { normalizedEmail },
    });
    if (existing && existing.id !== userId) {
      throw new ConflictException({
        errorCode: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email address already exists.',
      });
    }

    const otpExpiryMinutes = this.configService.get('OTP_EXPIRY_MINUTES', {
      infer: true,
    });
    const maxAttempts = this.configService.get('OTP_MAX_ATTEMPTS', {
      infer: true,
    });
    const resendCooldownSeconds = this.configService.get(
      'OTP_RESEND_COOLDOWN_SECONDS',
      { infer: true },
    );

    const now = new Date();
    const latestChallenge =
      await this.prisma.emailVerificationChallenge.findFirst({
        where: {
          userId,
          consumedAt: null,
          purpose: EmailChallengePurpose.EMAIL_CHANGE,
        },
        orderBy: { createdAt: 'desc' },
      });

    if (latestChallenge && latestChallenge.resendAvailableAt > now) {
      const retryAfterSeconds = Math.ceil(
        (latestChallenge.resendAvailableAt.getTime() - now.getTime()) / 1000,
      );
      throw new HttpException(
        {
          errorCode: 'OTP_RESEND_COOLDOWN',
          message: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          details: { retryAfterSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = this.cryptoService.generateSixDigitOtp();
    const otpHash = await this.cryptoService.hashSecret(otp);
    const expiresAt = new Date(now.getTime() + otpExpiryMinutes * 60 * 1000);
    const resendAvailableAt = new Date(
      now.getTime() + resendCooldownSeconds * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationChallenge.updateMany({
        where: {
          userId,
          consumedAt: null,
          purpose: EmailChallengePurpose.EMAIL_CHANGE,
        },
        data: { consumedAt: now },
      });

      await tx.emailVerificationChallenge.create({
        data: {
          purpose: EmailChallengePurpose.EMAIL_CHANGE,
          userId,
          email: cleanEmail,
          otpHash,
          expiresAt,
          maxAttempts,
          resendAvailableAt,
        },
      });
    });

    await this.mailService.sendVerificationOtpEmail({
      to: cleanEmail,
      displayName: user.displayName,
      otp,
      expiresInMinutes: otpExpiryMinutes,
    });

    await this.securityLogger.record({
      eventType: 'EMAIL_CHANGE_REQUESTED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    return {
      message: `A verification code has been sent to ${cleanEmail}.`,
      otpExpiresInSeconds: otpExpiryMinutes * 60,
      resendCooldownSeconds,
    };
  }

  async confirmEmailChange(
    userId: string,
    sessionId: string,
    dto: ConfirmEmailChangeDto,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string; user: SanitizedUser }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException({
        errorCode: 'UNAUTHORIZED',
        message: 'Session is no longer valid.',
      });
    }

    const latestChallenge =
      await this.prisma.emailVerificationChallenge.findFirst({
        where: { userId, purpose: EmailChallengePurpose.EMAIL_CHANGE },
        orderBy: { createdAt: 'desc' },
      });

    if (!latestChallenge || latestChallenge.email === user.email) {
      throw new BadRequestException({
        errorCode: 'NO_PENDING_EMAIL_CHANGE',
        message:
          'No pending email change request found. Please request a new one.',
      });
    }

    if (latestChallenge.consumedAt !== null) {
      throw new BadRequestException({
        errorCode: 'OTP_ALREADY_USED',
        message:
          'This verification code has already been used. Please request a new code if needed.',
      });
    }

    const now = new Date();
    if (latestChallenge.expiresAt <= now) {
      throw new BadRequestException({
        errorCode: 'OTP_EXPIRED',
        message:
          'Verification code has expired. Please request a new 6-digit code.',
      });
    }

    // BE-07: spend the attempt atomically *before* checking the code. Checking
    // first and counting afterwards let parallel guesses all pass the limit.
    const attempt = await this.reserveOtpAttempt(latestChallenge.id);
    if (!attempt) {
      throw new HttpException(
        {
          errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
          message:
            'Maximum verification attempts exceeded. Please request a new code.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isOtpValid = await this.cryptoService.verifySecret(
      latestChallenge.otpHash,
      dto.code,
    );

    if (!isOtpValid) {
      const updated = attempt;

      await this.securityLogger.record({
        eventType: 'EMAIL_CHANGE_OTP_FAILED',
        userId,
        sessionId,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: {
          failedAttempts: updated.failedAttempts,
          maxAttempts: updated.maxAttempts,
        },
      });

      if (updated.failedAttempts >= updated.maxAttempts) {
        throw new HttpException(
          {
            errorCode: 'OTP_MAX_ATTEMPTS_EXCEEDED',
            message:
              'Maximum verification attempts exceeded. Please request a new code.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new BadRequestException({
        errorCode: 'INVALID_OTP',
        message: 'Invalid verification code.',
        details: {
          remainingAttempts: Math.max(
            0,
            updated.maxAttempts - updated.failedAttempts,
          ),
        },
      });
    }

    const newEmail = latestChallenge.email;
    const newNormalizedEmail = this.cryptoService.normalizeEmail(newEmail);
    const oldEmail = user.email;

    let updatedUser: User & {
      identities: Array<{ provider: AuthProvider }>;
      securityPreference: {
        biometricEnabled: boolean;
        pinEnabled: boolean;
        appLockTimeoutSeconds: number;
        requireReauthForSensitiveAction: boolean;
      } | null;
    };
    try {
      updatedUser = await this.prisma.$transaction(async (tx) => {
        const consumed = await tx.emailVerificationChallenge.updateMany({
          where: { id: latestChallenge.id, consumedAt: null },
          data: { consumedAt: now },
        });

        if (consumed.count !== 1) {
          throw new BadRequestException({
            errorCode: 'OTP_ALREADY_USED',
            message: 'This verification code has already been used.',
          });
        }

        return tx.user.update({
          where: { id: userId },
          data: {
            email: newEmail,
            normalizedEmail: newNormalizedEmail,
            emailVerifiedAt: now,
          },
          include: {
            identities: true,
            securityPreference: true,
          },
        });
      });
    } catch (err: unknown) {
      const prismaCode = (err as { code?: string })?.code;
      if (prismaCode === 'P2002') {
        throw new ConflictException({
          errorCode: 'EMAIL_ALREADY_REGISTERED',
          message: 'An account with this email address already exists.',
        });
      }
      throw err;
    }

    await this.securityLogger.record({
      eventType: 'EMAIL_CHANGED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    await this.tryAutoLinkGuests(userId);

    // Protect other devices in case this change wasn't authorized by the account owner.
    await this.revokeOtherSessions(userId, sessionId, reqMeta);

    this.mailService
      .sendEmailChangedEmail({
        to: oldEmail,
        displayName: updatedUser.displayName,
        oldEmail,
        newEmail,
        changedAt: now,
      })
      .catch((err: Error) =>
        this.logger.warn(
          `Failed to deliver email-changed notice to old address: ${err.message}`,
        ),
      );

    this.mailService
      .sendEmailChangedEmail({
        to: newEmail,
        displayName: updatedUser.displayName,
        oldEmail,
        newEmail,
        changedAt: now,
      })
      .catch((err: Error) =>
        this.logger.warn(
          `Failed to deliver email-changed notice to new address: ${err.message}`,
        ),
      );

    return {
      message: 'Your email address has been updated.',
      user: this.sanitizeUser(updatedUser),
    };
  }

  async deleteAccount(
    userId: string,
    sessionId: string,
    dto: DeleteAccountDto,
    reqMeta: RequestMetadata,
  ): Promise<{ message: string; deletedAt: string }> {
    const confirmation = (dto.confirmationText ?? '').trim().toUpperCase();
    if (!dto.password && confirmation !== 'DELETE') {
      throw new BadRequestException({
        errorCode: 'CONFIRMATION_REQUIRED',
        message:
          'Please provide your password or type DELETE to confirm permanent account deletion.',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        securityPreference: true,
        identities: true,
      },
    });

    if (!user || user.deletedAt !== null) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User account not found.',
      });
    }

    // Require re-authentication if password or PIN is configured
    if (user.passwordHash) {
      if (!dto.password) {
        throw new UnauthorizedException({
          errorCode: 'PASSWORD_REQUIRED_FOR_DELETE',
          message:
            'Please enter your current password to confirm account deletion.',
        });
      }
      const validPassword = await this.cryptoService.verifyPassword(
        user.passwordHash,
        dto.password,
      );
      if (!validPassword) {
        await this.securityLogger.record({
          eventType: 'ACCOUNT_DELETE_REAUTH_FAILED',
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
        });
        throw new UnauthorizedException({
          errorCode: 'INVALID_CREDENTIALS',
          message: 'Incorrect password. Account deletion was cancelled.',
        });
      }
    } else if (
      user.securityPreference?.pinEnabled &&
      user.securityPreference?.pinHash
    ) {
      if (!dto.pin) {
        throw new UnauthorizedException({
          errorCode: 'PIN_REQUIRED_FOR_DELETE',
          message: 'Please enter your App PIN to confirm account deletion.',
        });
      }
      await this.verifyPinInternal(userId, dto.pin, reqMeta);
    }

    const now = new Date();
    const anonymizedEmail = `deleted+${user.id}@deleted.artha.local`;

    await this.prisma.$transaction(async (tx) => {
      // Preserve collaborative groups with other members by transferring ownership
      const ownedGroups = await tx.expenseGroup.findMany({
        where: { createdById: userId },
        include: {
          members: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      for (const group of ownedGroups) {
        const otherMembers = group.members.filter((m) => m.userId !== userId);
        if (otherMembers.length > 0) {
          const successor =
            otherMembers.find((m) => m.role === GroupRole.ADMIN) ??
            otherMembers[0];
          await tx.expenseGroup.update({
            where: { id: group.id },
            data: { createdById: successor.userId },
          });
          await tx.expenseGroupMember.update({
            where: { id: successor.id },
            data: { role: GroupRole.OWNER },
          });
        } else {
          const sharedCount = await tx.sharedExpense.count({
            where: { groupId: group.id },
          });
          if (sharedCount > 0) {
            await tx.expenseGroup.update({
              where: { id: group.id },
              data: { isArchived: true, archivedAt: now, deletedAt: now },
            });
          } else {
            await tx.expenseGroup.delete({ where: { id: group.id } });
          }
        }
      }

      // Mark group memberships LEFT (preserving shared financial history) and erase personal ledger.
      await tx.expenseGroupMember.updateMany({
        where: { userId },
        data: { status: 'LEFT', leftAt: now },
      });
      await tx.userConnection.deleteMany({
        where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
      });
      await tx.userBlock.deleteMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      });
      await tx.userPrivacyPreference.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.personalExpenseLink.deleteMany({ where: { userId } });
      await tx.transaction.deleteMany({ where: { userId } });
      await tx.account.deleteMany({ where: { userId } });
      await tx.category.deleteMany({ where: { userId } });

      // Remove linked OAuth identities and local security preferences
      await tx.authIdentity.deleteMany({ where: { userId } });
      await tx.userSecurityPreference.deleteMany({ where: { userId } });

      // Revoke all sessions and refresh tokens
      await tx.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'ACCOUNT_DELETED' },
      });
      await tx.refreshToken.updateMany({
        where: { session: { userId }, revokedAt: null },
        data: { revokedAt: now },
      });

      // Soft-delete and anonymize user record while preserving referential integrity for shared group expenses
      await tx.user.update({
        where: { id: userId },
        data: {
          displayName: 'Deleted Artha User',
          username: null,
          normalizedUsername: null,
          bio: null,
          phoneNumber: null,phoneNumberHash:null,phoneVerifiedAt:null,phoneVerificationMethod:null,telegramSubjectHash:null,
          upiId: null,
          email: anonymizedEmail,
          normalizedEmail: anonymizedEmail,
          passwordHash: null,
          avatarUrl: null,
          isActive: false,
          status: UserStatus.DELETED,
          deletedAt: now,
        },
      });
    });

    await this.securityLogger.record({
      eventType: 'ACCOUNT_DELETED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
    });

    this.mailService
      .sendAccountDeletedEmail({
        to: user.email,
        displayName: user.displayName,
        effectiveDate: now,
      })
      .catch((err: Error) =>
        this.logger.warn(
          `Failed to deliver account deleted confirmation email: ${err.message}`,
        ),
      );

    return {
      message: 'Your Artha account has been permanently deleted.',
      deletedAt: now.toISOString(),
    };
  }

  async getSecurityPreferences(userId: string): Promise<{
    biometricEnabled: boolean;
    pinEnabled: boolean;
    appLockTimeoutSeconds: number;
    requireReauthForSensitiveAction: boolean;
    hasPassword: boolean;
    linkedIdentities: Array<{
      provider: AuthProvider;
      providerEmail: string | null;
      linkedAt: string;
      lastUsedAt: string;
    }>;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        identities: true,
        securityPreference: true,
      },
    });

    if (!user) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    }

    const pref = user.securityPreference;
    return {
      biometricEnabled: pref?.biometricEnabled ?? false,
      pinEnabled: pref?.pinEnabled ?? false,
      appLockTimeoutSeconds: pref?.appLockTimeoutSeconds ?? 60,
      requireReauthForSensitiveAction:
        pref?.requireReauthForSensitiveAction ?? true,
      hasPassword: Boolean(user.passwordHash),
      linkedIdentities: user.identities.map((id) => ({
        provider: id.provider,
        providerEmail: id.providerEmail,
        linkedAt: id.createdAt.toISOString(),
        lastUsedAt: id.lastUsedAt.toISOString(),
      })),
    };
  }

  async updateSecurityPreferences(
    userId: string,
    sessionId: string,
    dto: UpdateSecurityPreferencesDto,
    reqMeta: RequestMetadata,
  ) {
    const existingPref = await this.prisma.userSecurityPreference.findUnique({
      where: { userId },
    });

    let nextPinHash = existingPref?.pinHash ?? null;
    let nextPinEnabled = dto.pinEnabled ?? existingPref?.pinEnabled ?? false;

    // If changing or disabling an existing PIN, verify currentPin if one is already set
    if (existingPref?.pinEnabled && existingPref.pinHash) {
      const isChangingOrDisablingPin =
        dto.pinEnabled === false || dto.pin !== undefined;
      if (isChangingOrDisablingPin) {
        if (!dto.currentPin) {
          throw new UnauthorizedException({
            errorCode: 'CURRENT_PIN_REQUIRED',
            message:
              'Please provide your current PIN to change or disable PIN protection.',
          });
        }
        await this.verifyPinInternal(userId, dto.currentPin, reqMeta);
      }
    }

    if (dto.pinEnabled === true) {
      if (!dto.pin && !existingPref?.pinHash) {
        throw new BadRequestException({
          errorCode: 'PIN_REQUIRED',
          message:
            'A 4 to 6 digit numeric PIN is required when enabling PIN lock.',
        });
      }
      if (dto.pin) {
        nextPinHash = await this.cryptoService.hashSecret(dto.pin);
      }
    } else if (dto.pinEnabled === false) {
      nextPinHash = null;
      nextPinEnabled = false;
    } else if (dto.pin) {
      nextPinHash = await this.cryptoService.hashSecret(dto.pin);
      nextPinEnabled = true;
    }

    const pinCredentialChanged =
      nextPinHash !== (existingPref?.pinHash ?? null) ||
      nextPinEnabled !== (existingPref?.pinEnabled ?? false);

    await this.prisma.userSecurityPreference.upsert({
      where: { userId },
      create: {
        userId,
        biometricEnabled: dto.biometricEnabled ?? false,
        biometricKeyId: dto.biometricKeyId ?? null,
        pinEnabled: nextPinEnabled,
        pinHash: nextPinHash,
        appLockTimeoutSeconds: dto.appLockTimeoutSeconds ?? 60,
        requireReauthForSensitiveAction:
          dto.requireReauthForSensitiveAction ?? true,
      },
      update: {
        ...(dto.biometricEnabled !== undefined
          ? { biometricEnabled: dto.biometricEnabled }
          : {}),
        ...(dto.biometricKeyId !== undefined
          ? { biometricKeyId: dto.biometricKeyId }
          : {}),
        pinEnabled: nextPinEnabled,
        pinHash: nextPinHash,
        // BE-01: only a new/removed PIN starts a fresh attempt budget. Resetting
        // on every preferences update let anyone with a session clear the lockout
        // (e.g. by toggling the lock timeout) and brute-force the PIN.
        // A successful currentPin check already resets the counter itself.
        ...(pinCredentialChanged
          ? { pinFailedAttempts: 0, pinLockedUntil: null }
          : {}),
        ...(dto.appLockTimeoutSeconds !== undefined
          ? { appLockTimeoutSeconds: dto.appLockTimeoutSeconds }
          : {}),
        ...(dto.requireReauthForSensitiveAction !== undefined
          ? {
              requireReauthForSensitiveAction:
                dto.requireReauthForSensitiveAction,
            }
          : {}),
      },
    });

    await this.securityLogger.record({
      eventType: 'SECURITY_PREFERENCES_UPDATED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: {
        biometricEnabled: dto.biometricEnabled,
        pinEnabled: nextPinEnabled,
        appLockTimeoutSeconds: dto.appLockTimeoutSeconds,
      },
    });

    return this.getSecurityPreferences(userId);
  }

  async reauthenticate(
    userId: string,
    sessionId: string,
    dto: ReauthenticateDto,
    reqMeta: RequestMetadata,
  ): Promise<{
    verified: true;
    reauthenticatedAt: string;
    expiresInSeconds: number;
  }> {
    if (!dto.password && !dto.pin) {
      throw new BadRequestException({
        errorCode: 'CREDENTIALS_REQUIRED',
        message:
          'Provide either your password or your app PIN to re-authenticate.',
      });
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { securityPreference: true },
    });

    if (!user) {
      throw new NotFoundException({
        errorCode: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    }

    if (dto.password) {
      if (!user.passwordHash) {
        throw new BadRequestException({
          errorCode: 'NO_PASSWORD_SET',
          message: 'This account does not have a password configured.',
        });
      }
      const valid = await this.cryptoService.verifyPassword(
        user.passwordHash,
        dto.password,
      );
      if (!valid) {
        await this.securityLogger.record({
          eventType: 'REAUTH_FAILED',
          userId,
          sessionId,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          metadata: { method: 'password' },
        });
        throw new UnauthorizedException({
          errorCode: 'INVALID_CREDENTIALS',
          message: 'Invalid password.',
        });
      }
    } else if (dto.pin) {
      await this.verifyPinInternal(userId, dto.pin, reqMeta);
    }

    const now = new Date();
    await this.prisma.authSession.update({
      where: { id: sessionId },
      data: { lastReauthenticatedAt: now },
    });

    const reauthWindowSeconds = this.configService.get(
      'REAUTH_WINDOW_SECONDS',
      {
        infer: true,
      },
    );

    await this.securityLogger.record({
      eventType: 'REAUTHENTICATED',
      userId,
      sessionId,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: { method: dto.password ? 'password' : 'pin' },
    });

    return {
      verified: true,
      reauthenticatedAt: now.toISOString(),
      expiresInSeconds: reauthWindowSeconds,
    };
  }

  private async verifyPinInternal(
    userId: string,
    pin: string,
    reqMeta: RequestMetadata,
  ): Promise<void> {
    const pref = await this.prisma.userSecurityPreference.findUnique({
      where: { userId },
    });

    if (!pref || !pref.pinEnabled || !pref.pinHash) {
      throw new BadRequestException({
        errorCode: 'PIN_NOT_ENABLED',
        message: 'App PIN is not configured for this account.',
      });
    }

    const now = new Date();
    if (pref.pinLockedUntil && pref.pinLockedUntil > now) {
      const retryAfterSeconds = Math.ceil(
        (pref.pinLockedUntil.getTime() - now.getTime()) / 1000,
      );
      throw new HttpException(
        {
          errorCode: 'PIN_LOCKED_OUT',
          message: `Too many failed PIN attempts. Try again in ${retryAfterSeconds} seconds.`,
          details: { retryAfterSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // An expired lockout starts a fresh attempt budget.
    if (pref.pinLockedUntil && pref.pinLockedUntil <= now) {
      await this.prisma.userSecurityPreference.updateMany({
        where: { userId, pinLockedUntil: pref.pinLockedUntil },
        data: { pinFailedAttempts: 0, pinLockedUntil: null },
      });
    }

    // BE-07: reserve the attempt atomically before checking the PIN. Reading the
    // counter, verifying, then writing count+1 let parallel guesses all slip
    // under the 5-attempt limit (and overwrite each other's increments).
    const reserved = await this.prisma.userSecurityPreference.updateMany({
      where: {
        userId,
        pinFailedAttempts: { lt: MAX_PIN_ATTEMPTS },
        OR: [{ pinLockedUntil: null }, { pinLockedUntil: { lte: now } }],
      },
      data: { pinFailedAttempts: { increment: 1 } },
    });
    if (reserved.count !== 1) {
      throw new HttpException(
        {
          errorCode: 'PIN_LOCKED_OUT',
          message: `Too many failed PIN attempts. Try again in ${PIN_LOCKOUT_MINUTES} minutes.`,
          details: { retryAfterSeconds: PIN_LOCKOUT_MINUTES * 60 },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const valid = await this.cryptoService.verifySecret(pref.pinHash, pin);
    if (!valid) {
      const current = await this.prisma.userSecurityPreference.findUnique({
        where: { userId },
        select: { pinFailedAttempts: true },
      });
      const nextAttempts = current?.pinFailedAttempts ?? MAX_PIN_ATTEMPTS;
      const lockedUntil =
        nextAttempts >= MAX_PIN_ATTEMPTS
          ? new Date(now.getTime() + PIN_LOCKOUT_MINUTES * 60 * 1000)
          : null;

      if (lockedUntil) {
        await this.prisma.userSecurityPreference.updateMany({
          where: { userId, pinLockedUntil: null },
          data: { pinLockedUntil: lockedUntil },
        });
      }

      await this.securityLogger.record({
        eventType: lockedUntil ? 'PIN_LOCKOUT' : 'PIN_VERIFY_FAILED',
        userId,
        ipAddress: reqMeta.ipAddress,
        userAgent: reqMeta.userAgent,
        metadata: { failedAttempts: nextAttempts },
      });

      if (lockedUntil) {
        throw new HttpException(
          {
            errorCode: 'PIN_LOCKED_OUT',
            message: `Maximum PIN attempts exceeded. PIN unlock is locked for ${PIN_LOCKOUT_MINUTES} minutes.`,
            details: { retryAfterSeconds: PIN_LOCKOUT_MINUTES * 60 },
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new UnauthorizedException({
        errorCode: 'INVALID_PIN',
        message: 'Incorrect PIN.',
        details: {
          remainingAttempts: Math.max(0, MAX_PIN_ATTEMPTS - nextAttempts),
        },
      });
    }

    // Correct PIN: clear the attempt we reserved and any earlier failures.
    await this.prisma.userSecurityPreference.update({
      where: { userId },
      data: {
        pinFailedAttempts: 0,
        pinLockedUntil: null,
      },
    });
  }

  /**
   * Atomically consumes one verification attempt on an unconsumed challenge.
   * Returns the counts after the reservation, or null when the challenge has
   * no attempts left (or was consumed concurrently).
   */
  private async reserveOtpAttempt(
    challengeId: string,
  ): Promise<{ failedAttempts: number; maxAttempts: number } | null> {
    const rows = await this.prisma.$queryRaw<
      Array<{ failedAttempts: number; maxAttempts: number }>
    >`
      UPDATE "EmailVerificationChallenge"
      SET "failedAttempts" = "failedAttempts" + 1
      WHERE "id" = ${challengeId}::uuid
        AND "consumedAt" IS NULL
        AND "failedAttempts" < "maxAttempts"
      RETURNING "failedAttempts", "maxAttempts"
    `;
    return rows[0] ?? null;
  }

  private async createAuthenticatedSession(params: {
    user: User & {
      identities?: Array<{ provider: AuthProvider }>;
      securityPreference?: {
        biometricEnabled: boolean;
        pinEnabled: boolean;
        appLockTimeoutSeconds: number;
        requireReauthForSensitiveAction: boolean;
      } | null;
    };
    deviceName: string;
    platform: string;
    reqMeta: RequestMetadata;
    loginEventType: string;
    notifyNewSignIn?: boolean;
  }): Promise<AuthSessionResponse> {
    const {
      user,
      deviceName,
      platform,
      reqMeta,
      loginEventType,
      notifyNewSignIn,
    } = params;
    const now = new Date();

    const sessionAbsoluteTtlDays = this.configService.get(
      'SESSION_ABSOLUTE_TTL_DAYS',
      { infer: true },
    );
    const refreshTtlDays = this.configService.get('REFRESH_TOKEN_TTL_DAYS', {
      infer: true,
    });
    const accessTtlSeconds = this.configService.get('JWT_ACCESS_TTL_SECONDS', {
      infer: true,
    });

    const sessionExpiresAt = new Date(
      now.getTime() + sessionAbsoluteTtlDays * 24 * 60 * 60 * 1000,
    );
    const refreshExpiresAt = new Date(
      now.getTime() + refreshTtlDays * 24 * 60 * 60 * 1000,
    );

    const rawRefreshToken = this.cryptoService.generateOpaqueToken(48);
    const refreshTokenHash =
      this.cryptoService.hashOpaqueToken(rawRefreshToken);
    const familyId = randomUUID();

    const session = await this.prisma.$transaction(async (tx) => {
      const createdSession = await tx.authSession.create({
        data: {
          userId: user.id,
          deviceName: deviceName.trim().slice(0, 120) || 'Artha Mobile Client',
          platform: platform.trim().slice(0, 32) || 'mobile',
          refreshTokenHash,
          ipAddress: reqMeta.ipAddress ? reqMeta.ipAddress.slice(0, 64) : null,
          userAgent: reqMeta.userAgent ? reqMeta.userAgent.slice(0, 256) : null,
          lastReauthenticatedAt: now,
          expiresAt: sessionExpiresAt,
        },
      });

      await tx.refreshToken.create({
        data: {
          sessionId: createdSession.id,
          tokenHash: refreshTokenHash,
          familyId,
          expiresAt: refreshExpiresAt,
        },
      });

      return createdSession;
    });

    const accessToken = await this.signAccessToken(user.id, session.id);

    await this.securityLogger.record({
      eventType: loginEventType,
      userId: user.id,
      sessionId: session.id,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent,
      metadata: {
        deviceName: session.deviceName,
        platform: session.platform,
      },
    });

    if (notifyNewSignIn) {
      this.mailService
        .sendNewSignInEmail({
          to: user.email,
          displayName: user.displayName,
          deviceName: session.deviceName,
          platform: session.platform,
          ipAddress: reqMeta.ipAddress ?? undefined,
          signedInAt: now,
        })
        .catch((err: Error) =>
          this.logger.warn(
            `Failed to deliver new-sign-in notice: ${err.message}`,
          ),
        );
    }

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: accessTtlSeconds,
      session: {
        id: session.id,
        deviceName: session.deviceName,
        platform: session.platform,
        expiresAt: session.expiresAt.toISOString(),
      },
      user: this.sanitizeUser(user),
    };
  }

  private async signAccessToken(
    userId: string,
    sessionId: string,
  ): Promise<string> {
    const secret = this.configService.get('JWT_SIGNING_SECRET', {
      infer: true,
    });
    const issuer = this.configService.get('JWT_ISSUER', { infer: true });
    const audience = this.configService.get('JWT_AUDIENCE', { infer: true });
    const expiresIn = this.configService.get('JWT_ACCESS_TTL_SECONDS', {
      infer: true,
    });

    return this.jwtService.signAsync(
      {
        sub: userId,
        sid: sessionId,
      },
      {
        algorithm: 'HS256',
        secret,
        issuer,
        audience,
        expiresIn,
      },
    );
  }

  sanitizeUser(
    user: User & {
      identities?: Array<{ provider: AuthProvider }>;
      securityPreference?: {
        biometricEnabled: boolean;
        pinEnabled: boolean;
        appLockTimeoutSeconds: number;
        requireReauthForSensitiveAction: boolean;
      } | null;
    },
  ): SanitizedUser {
    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      phoneNumber: user.phoneNumber ?? null,
      phoneVerified: user.phoneVerifiedAt !== null,
      phoneVerifiedAt: user.phoneVerifiedAt
        ? user.phoneVerifiedAt.toISOString()
        : null,
      upiId: user.upiId ?? null,
      avatarUrl: user.avatarUrl ?? null,
      timezone: user.timezone,
      emailVerified: user.emailVerifiedAt !== null,
      emailVerifiedAt: user.emailVerifiedAt
        ? user.emailVerifiedAt.toISOString()
        : null,
      status: user.status,
      hasPassword: Boolean(user.passwordHash),
      linkedProviders: (user.identities ?? []).map((i) => i.provider),
      securityPreferences: {
        biometricEnabled: user.securityPreference?.biometricEnabled ?? false,
        pinEnabled: user.securityPreference?.pinEnabled ?? false,
        appLockTimeoutSeconds:
          user.securityPreference?.appLockTimeoutSeconds ?? 60,
        requireReauthForSensitiveAction:
          user.securityPreference?.requireReauthForSensitiveAction ?? true,
      },
      createdAt: user.createdAt.toISOString(),
    };
  }
}
