import { createHash, randomBytes } from 'node:crypto';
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
  ActivityEventType,
  NotificationType,
  PaymentRequestStatus,
  Prisma,
  ReminderChannel,
  ReminderStatus,
  SharedExpenseContext,
} from '@prisma/client';
import { ValidatedEnvConfig } from '../config/env.validation';
import { SecurityLoggerService } from '../common/logging/security-logger.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePaymentReminderDto,
  CreatePaymentRequestDto,
  UpdatePaymentReminderStatusDto,
} from './dto/payment-requests.dto';

function hashToken(raw: string): string {
  return createHash('sha256').update(`artha:pay-req:v1:${raw}`).digest('hex');
}

function generateSecureToken(): string {
  return randomBytes(24).toString('base64url');
}

import { PeopleBalancesService } from '../collaborative/balances/people-balances.service';
import { SmartSettleService } from '../collaborative/smart-settle/smart-settle.service';
import type { PaymentRequest } from '@prisma/client';

@Injectable()
export class PaymentRequestsService {
  constructor(
    private readonly people: PeopleBalancesService,
    private readonly smart: SmartSettleService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
    private readonly securityLogger: SecurityLoggerService,
  ) {}

  private get expiryDays(): number {
    return this.configService.get('PAYMENT_REQUEST_EXPIRY_DAYS', {
      infer: true,
    });
  }

  private get cooldownHours(): number {
    return this.configService.get('PAYMENT_REMINDER_COOLDOWN_HOURS', {
      infer: true,
    });
  }

  private get publicUrl(): string {
    return this.configService.get('APP_PUBLIC_URL', { infer: true });
  }

  /**
   * Derives the authoritative amount that `debtorId` owes `creditorId` directly
   * from PostgreSQL ledger/projection tables. Never trusts client-provided amounts.
   */
  private async deriveAuthoritativeDebt(
    p: Pick<PaymentRequest, 'creditorId' | 'debtorId' | 'currency'> &
      Partial<
        Pick<PaymentRequest, 'groupId' | 'expenseId' | 'planId' | 'edgeId'>
      >,
  ) {
    const { creditorId, debtorId, currency, planId, edgeId, expenseId } = p;
    const active = await this.prisma.user.count({
      where: {
        id: { in: [creditorId, debtorId] },
        status: 'ACTIVE',
        isActive: true,
        deletedAt: null,
      },
    });
    if (
      active !== 2 ||
      (await this.prisma.userBlock.findFirst({
        where: {
          OR: [
            { blockerId: creditorId, blockedId: debtorId },
            { blockerId: debtorId, blockedId: creditorId },
          ],
        },
      }))
    )
      throw new ForbiddenException('Payment request unavailable');
    let amountMinor = 0n,
      originalAmountMinor: bigint | null = null,
      contextLabel = 'Overall balance';
    let groupId = p.groupId ?? null;
    if (planId || edgeId) {
      if (!planId || !edgeId || groupId || expenseId)
        throw new BadRequestException('Invalid scope');
      const { edge, label } = await this.smart.payableEdge(
        creditorId,
        planId,
        edgeId,
      );
      if (edge.fromUserId !== debtorId || edge.currency !== currency)
        throw new ForbiddenException('Settlement participants changed');
      amountMinor = edge.remainingAmountMinor;
      originalAmountMinor = edge.amountMinor;
      contextLabel = label;
    } else {
      if (expenseId) {
        const exp = await this.prisma.sharedExpense.findUnique({
          where: { id: expenseId },
          include: { splits: true, payers: true },
        });
        if (
          !exp ||
          exp.isDeleted ||
          exp.currency !== currency ||
          (groupId && groupId !== exp.groupId)
        )
          throw new ConflictException('Expense unavailable');
        groupId = exp.groupId;
        const net = (id: string) =>
          exp.payers
            .filter((x) => x.userId === id)
            .reduce((s, x) => s + x.paidAmountMinor, 0n) -
          exp.splits
            .filter((x) => x.userId === id)
            .reduce((s, x) => s + x.owedAmountMinor, 0n);
        const paid = net(creditorId),
          due = -net(debtorId);
        originalAmountMinor = paid < due ? paid : due;
        contextLabel = exp.title;
      }
      const { person } = await this.people.getPerson(
        creditorId,
        'u:' + debtorId,
      );
      const rows = person.breakdown.filter(
        (r) =>
          r.currency === currency &&
          ((!groupId && !expenseId) || r.groupId === groupId),
      );
      if (
        groupId &&
        (await this.prisma.expenseGroupMember.count({
          where: {
            groupId,
            userId: { in: [creditorId, debtorId] },
            status: 'ACTIVE',
            group: { deletedAt: null },
          },
        })) !== 2
      )
        throw new ForbiddenException('Group unavailable');
      await this.smart.assertUnplannedBalance(
        creditorId, debtorId, currency, groupId ? [groupId] : rows.map(r => r.groupId ?? null),
      );
      amountMinor = rows.reduce((s, r) => s + BigInt(r.netMinor), 0n);
      if (originalAmountMinor !== null && amountMinor > originalAmountMinor)
        amountMinor = originalAmountMinor;
      if (groupId && !expenseId) contextLabel = rows[0]?.groupName ?? 'Group';
    }
    if (amountMinor <= 0n)
      throw new BadRequestException({
        errorCode: 'NO_OUTSTANDING_DEBT',
        message: 'No outstanding payment in this scope.',
      });
    const adjustmentMinor =
      originalAmountMinor === null ? null : originalAmountMinor - amountMinor;
    return {
      groupId,
      amountMinor,
      originalAmountMinor,
      adjustmentMinor,
      contextLabel: contextLabel.slice(0, 140),
      smartSettleNote: planId
        ? 'Smart Settle · remaining authorized payment'
        : adjustmentMinor
          ? 'Limited to the current net balance'
          : null,
    };
  }

  private async refresh(row: PaymentRequest) {
    if (row.status !== 'ACTIVE') return;
    let next: PaymentRequestStatus = 'ACTIVE';
    if (row.expiresAt <= new Date()) next = 'EXPIRED';
    else
      try {
        const debt = await this.deriveAuthoritativeDebt(row);
        if (
          debt.amountMinor !== row.amountMinor ||
          debt.contextLabel !== row.contextLabel ||
          debt.originalAmountMinor !== row.originalAmountMinor
        )
          next = 'SUPERSEDED';
      } catch (err) {
        if (!(err instanceof HttpException) || err.getStatus() >= 500)
          throw err;
        next =
          err instanceof BadRequestException &&
          (err.getResponse() as { errorCode?: string }).errorCode ===
            'NO_OUTSTANDING_DEBT'
            ? 'SETTLED'
            : 'SUPERSEDED';
      }
    if (next !== 'ACTIVE') {
      await this.prisma.paymentRequest.updateMany({
        where: { id: row.id, status: 'ACTIVE' },
        data: {
          status: next,
          settledAt: next === 'SETTLED' ? new Date() : null,
        },
      });
      row.status = next;
    }
  }

  private serializePaymentRequest(row: {
    id: string;
    creditorId: string;
    debtorId: string;
    groupId: string | null;
    expenseId: string | null;
    settlementId: string | null;
    planId: string | null;
    edgeId: string | null;
    paidReportedAt: Date | null;
    currency: string;
    amountMinor: bigint;
    originalAmountMinor: bigint | null;
    adjustmentMinor: bigint | null;
    status: PaymentRequestStatus;
    contextLabel: string | null;
    smartSettleNote: string | null;
    expiresAt: Date;
    settledAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    creditor?: {
      id: string;
      displayName: string;
      avatarUrl: string | null;
      upiId?: string | null;
    };
    debtor?: {
      id: string;
      displayName: string;
      avatarUrl: string | null;
      phoneNumber?: string | null;
      phoneVerifiedAt?: Date | null;
      privacyPreference?: { discoverableByPhone: boolean } | null;
      isActive?: boolean;
    };
    reminders?: Array<{
      id: string;
      channel: ReminderChannel;
      tone: string | null;
      amountMinor: bigint;
      currency: string;
      status: ReminderStatus;
      initiatedAt: Date;
      confirmedByUserAt: Date | null;
    }>;
  }) {
    return {
      id: row.id,
      creditorId: row.creditorId,
      debtorId: row.debtorId,
      groupId: row.groupId,
      expenseId: row.expenseId,
      settlementId: row.settlementId,
      planId: row.planId,
      edgeId: row.edgeId,
      paidReportedAt: row.paidReportedAt,
      currency: row.currency,
      amountMinor: row.amountMinor.toString(),
      originalAmountMinor: row.originalAmountMinor?.toString() ?? null,
      adjustmentMinor: row.adjustmentMinor?.toString() ?? null,
      status: row.status,
      contextLabel: row.contextLabel,
      smartSettleNote: row.smartSettleNote,
      expiresAt: row.expiresAt.toISOString(),
      settledAt: row.settledAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...(row.creditor ? { creditor: row.creditor } : {}),
      ...(row.debtor
        ? {
            debtor: {
              id: row.debtor.id,
              displayName: row.debtor.displayName,
              avatarUrl: row.debtor.avatarUrl,
              phoneVerified: Boolean(row.status === 'ACTIVE' && row.debtor.privacyPreference?.discoverableByPhone && row.debtor.phoneVerifiedAt && row.debtor.isActive),
              phoneNumber:
                row.status === 'ACTIVE' && row.debtor.privacyPreference?.discoverableByPhone && row.debtor.phoneVerifiedAt && row.debtor.isActive
                  ? row.debtor.phoneNumber ?? null
                  : null,
            },
          }
        : {}),
      ...(row.reminders
        ? {
            reminders: row.reminders.map((rem) => ({
              id: rem.id,
              channel: rem.channel,
              tone: rem.tone,
              amountMinor: rem.amountMinor.toString(),
              currency: rem.currency,
              status: rem.status,
              initiatedAt: rem.initiatedAt.toISOString(),
              confirmedByUserAt: rem.confirmedByUserAt?.toISOString() ?? null,
            })),
          }
        : {}),
    };
  }

  async createPaymentRequest(creditorId: string, dto: CreatePaymentRequestDto) {
    if (dto.debtorId === creditorId) {
      throw new BadRequestException({
        errorCode: 'SELF_PAYMENT_REQUEST',
        message: 'You cannot create a payment request for yourself.',
      });
    }

    const currency = (dto.currency ?? 'INR').toUpperCase();
    const debt = await this.deriveAuthoritativeDebt({
      creditorId,
      debtorId: dto.debtorId,
      planId: dto.planId,
      edgeId: dto.edgeId,
      groupId: dto.groupId,
      expenseId: dto.expenseId,
      currency,
    });

    // The environment validator restricts HTTP to the local device test server.
    if (!this.publicUrl)
      throw new BadRequestException('Configure APP_PUBLIC_URL for sharing');
    const rawToken = generateSecureToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + this.expiryDays * 24 * 60 * 60 * 1000,
    );

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${creditorId}))`;
      // Keep unchanged links valid. A reported payment must be reviewed first.
      const reported = await tx.paymentRequest.findFirst({
        where: {
          creditorId,
          debtorId: dto.debtorId,
          groupId: debt.groupId,
          expenseId: dto.expenseId ?? null,
          planId: dto.planId ?? null,
          edgeId: dto.edgeId ?? null,
          currency,
          amountMinor: debt.amountMinor,
          status: 'ACTIVE',
          expiresAt: { gt: new Date() },
          paidReportedAt: { not: null },
        },
      });
      if (reported)
        throw new ConflictException(
          'Payment reported. Verify receipt or cancel the request first.',
        );
      await tx.paymentRequest.updateMany({
        where: {
          creditorId,
          debtorId: dto.debtorId,
          groupId: debt.groupId,
          planId: dto.planId ?? null,
          edgeId: dto.edgeId ?? null,
          expenseId: dto.expenseId ?? null,
          currency,
          status: PaymentRequestStatus.ACTIVE,
          amountMinor: { not: debt.amountMinor },
        },
        data: { status: PaymentRequestStatus.SUPERSEDED },
      });

      return tx.paymentRequest.create({
        data: {
          creditorId,
          debtorId: dto.debtorId,
          groupId: debt.groupId,
          planId: dto.planId ?? null,
          edgeId: dto.edgeId ?? null,
          expenseId: dto.expenseId ?? null,
          currency,
          amountMinor: debt.amountMinor,
          originalAmountMinor: debt.originalAmountMinor,
          adjustmentMinor: debt.adjustmentMinor,
          contextLabel: debt.contextLabel,
          smartSettleNote: debt.smartSettleNote,
          tokenHash,
          status: PaymentRequestStatus.ACTIVE,
          expiresAt,
        },
        include: {
          creditor: {
            select: {
              id: true,
              displayName: true,
              avatarUrl: true,
              upiId: true,
            },
          },
          debtor: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            phoneNumber: true,
            phoneVerifiedAt: true,
            privacyPreference: { select: { discoverableByPhone: true } },
            isActive: true,
          },
        },
        },
      });
    });

    return {
      paymentRequest: this.serializePaymentRequest(created),
      paymentUrl: `${this.publicUrl}/pay/${rawToken}`,
      token: rawToken,
    };
  }

  async reportPaid(userId: string, id: string) {
    const { paymentRequest: r } = await this.getById(userId, id);
    if (userId !== r.debtorId || r.status !== 'ACTIVE')
      throw new ForbiddenException('Payment unavailable');
    const symbol = r.currency === 'INR' ? '₹' : `${r.currency} `;
    const major = Number(r.amountMinor) / 100;
    const formattedAmount = `${symbol}${major.toLocaleString('en-IN', {
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.paymentRequest.updateMany({
        where: { id, status: 'ACTIVE', paidReportedAt: null },
        data: { paidReportedAt: now },
      });
      if (changed.count)
        await tx.notification.create({
          data: {
            userId: r.creditorId,
            metadata: {
              actorId: r.debtorId,
              groupId: r.groupId ?? null,
              expenseId: r.expenseId ?? null,
            },
            type: 'PAYMENT_REMINDER',
            title: `Confirm payment (${formattedAmount})`,
            body: `${r.debtor?.displayName ?? 'A friend'} says they paid ${formattedAmount}. Tap to confirm or decline in Groups.`,
            deepLink: '/groups/confirmations',
            dedupeKey: `reported:${id}:${now.getTime()}`,
          },
        });
    });
    return {
      reported: true,
      id,
      creditorName: r.creditor?.displayName ?? 'them',
    };
  }

  async reportPaidForPerson(
    debtorId: string,
    dto: { creditorId: string; groupId?: string; currency?: string },
  ) {
    if (dto.creditorId === debtorId) {
      throw new BadRequestException({
        errorCode: 'SELF_PAYMENT_REQUEST',
        message: 'You cannot report a payment to yourself.',
      });
    }
    const currency = (dto.currency ?? 'INR').toUpperCase();
    const existing = await this.prisma.paymentRequest.findFirst({
      where: {
        creditorId: dto.creditorId,
        debtorId,
        groupId: dto.groupId ?? null,
        currency,
        status: PaymentRequestStatus.ACTIVE,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    const reqId = existing
      ? existing.id
      : (
          await this.createPaymentRequest(dto.creditorId, {
            debtorId,
            groupId: dto.groupId,
            currency,
          })
        ).paymentRequest.id;
    return this.reportPaid(debtorId, reqId);
  }

  async dismissPaid(userId: string, id: string) {
    const { paymentRequest: r } = await this.getById(userId, id);
    if (userId !== r.creditorId || r.status !== 'ACTIVE') {
      throw new ForbiddenException('Only the recipient can decline this confirmation.');
    }
    const symbol = r.currency === 'INR' ? '₹' : `${r.currency} `;
    const major = Number(r.amountMinor) / 100;
    const formattedAmount = `${symbol}${major.toLocaleString('en-IN', {
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.paymentRequest.updateMany({
        where: { id, status: 'ACTIVE', paidReportedAt: { not: null } },
        data: { paidReportedAt: null },
      });
      if (changed.count) {
        await tx.notification.create({
          data: {
            userId: r.debtorId,
            metadata: {
              actorId: r.creditorId,
              groupId: r.groupId ?? null,
              expenseId: r.expenseId ?? null,
            },
            type: 'PAYMENT_REMINDER',
            title: 'Payment not received',
            body: `${r.creditor?.displayName ?? 'Recipient'} could not confirm your ${formattedAmount} payment. Please check and try again.`,
            deepLink: r.groupId ? `/groups/${r.groupId}` : '/groups',
            dedupeKey: `dismissed:${id}:${now.getTime()}`,
          },
        });
      }
    });
    return { dismissed: true, id };
  }

  async getById(userId: string, id: string) {
    const row = await this.prisma.paymentRequest.findUnique({
      where: { id },
      include: {
        creditor: {
          select: { id: true, displayName: true, avatarUrl: true, upiId: true },
        },
        debtor: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            phoneNumber: true,
            phoneVerifiedAt: true,
            privacyPreference: { select: { discoverableByPhone: true } },
            isActive: true,
          },
        },
        reminders: { orderBy: { initiatedAt: 'desc' }, take: 20 },
      },
    });
    if (!row) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_REQUEST_NOT_FOUND',
        message: 'Payment request not found.',
      });
    }
    if (row.creditorId !== userId && row.debtorId !== userId) {
      throw new ForbiddenException({
        errorCode: 'PAYMENT_REQUEST_FORBIDDEN',
        message: 'You do not have access to this payment request.',
      });
    }

    // Lazily update expiration
    await this.refresh(row);

    if (row.status !== 'ACTIVE') row.creditor.upiId = null;
    const details =
      row.status === 'ACTIVE' && !row.planId
        ? (
            await this.people.getPerson(row.creditorId, 'u:' + row.debtorId)
          ).person.breakdown
            .filter(
              (x) =>
                x.currency === row.currency &&
                ((!row.groupId && !row.expenseId) || x.groupId === row.groupId),
            )
            .map((x) => ({
              label: x.groupName ?? 'Direct',
              netMinor: x.netMinor,
            }))
        : [];
    const history = await this.prisma.settlement.findMany({
      where: {
        payerUserId: row.debtorId,
        recipientUserId: row.creditorId,
        currency: row.currency,
        groupId: row.groupId ?? undefined,
        status: 'COMPLETED',
      },
      orderBy: { settledAt: 'desc' },
      take: 10,
      select: { amountMinor: true, settledAt: true },
    });
    return {
      paymentRequest: {
        ...this.serializePaymentRequest(row),
        details,
        history: history.map((x) => ({
          ...x,
          amountMinor: x.amountMinor.toString(),
        })),
      },
    };
  }

  async getByToken(userId: string, rawToken: string) {
    const tokenHash = hashToken(rawToken.trim());
    const row = await this.prisma.paymentRequest.findUnique({
      where: { tokenHash },
      select: { id: true, creditorId: true, debtorId: true },
    });
    if (!row) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_REQUEST_NOT_FOUND',
        message: 'This payment link is invalid or has expired.',
      });
    }
    if (row.creditorId !== userId && row.debtorId !== userId) {
      throw new ForbiddenException({
        errorCode: 'PAYMENT_REQUEST_FORBIDDEN',
        message: 'This payment request is meant for another account.',
      });
    }

    return this.getById(userId, row.id);
  }

  async listIncoming(userId: string) {
    const rows = await this.prisma.paymentRequest.findMany({
      where: { debtorId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        creditor: {
          select: { id: true, displayName: true, avatarUrl: true, upiId: true },
        },
      },
    });
    for (const row of rows)
      if (row.status === 'ACTIVE' && row.expiresAt <= new Date())
        row.status = PaymentRequestStatus.EXPIRED;
    return {
      paymentRequests: rows.map((r) => this.serializePaymentRequest(r)),
    };
  }

  async listOutgoing(userId: string) {
    const rows = await this.prisma.paymentRequest.findMany({
      where: { creditorId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        debtor: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
            phoneNumber: true,
            phoneVerifiedAt: true,
            privacyPreference: { select: { discoverableByPhone: true } },
            isActive: true,
          },
        },
        reminders: { orderBy: { initiatedAt: 'desc' }, take: 5 },
      },
    });
    for (const row of rows)
      if (row.status === 'ACTIVE' && row.expiresAt <= new Date())
        row.status = PaymentRequestStatus.EXPIRED;
    return {
      paymentRequests: rows.map((r) => this.serializePaymentRequest(r)),
    };
  }

  async cancel(userId: string, id: string) {
    const row = await this.prisma.paymentRequest.findUnique({
      where: { id },
      select: { id: true, creditorId: true, status: true },
    });
    if (!row) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_REQUEST_NOT_FOUND',
        message: 'Payment request not found.',
      });
    }
    if (row.creditorId !== userId) {
      throw new ForbiddenException({
        errorCode: 'PAYMENT_REQUEST_FORBIDDEN',
        message: 'Only the requester can cancel this payment request.',
      });
    }
    if (row.status !== PaymentRequestStatus.ACTIVE) {
      throw new ConflictException({
        errorCode: 'PAYMENT_REQUEST_NOT_ACTIVE',
        message: `Cannot cancel a request that is ${row.status.toLowerCase()}.`,
      });
    }
    const updated = await this.prisma.paymentRequest.update({
      where: { id, status: 'ACTIVE' },
      data: {
        status: PaymentRequestStatus.CANCELLED,
        cancelledAt: new Date(),
      },
    });
    return { paymentRequest: this.serializePaymentRequest(updated) };
  }

  async createReminder(
    userId: string,
    paymentRequestId: string,
    dto: CreatePaymentReminderDto,
  ) {
    const req = await this.prisma.paymentRequest.findUnique({
      where: { id: paymentRequestId },
      include: {
        debtor: { select: { id: true, displayName: true } },
      },
    });
    if (!req) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_REQUEST_NOT_FOUND',
        message: 'Payment request not found.',
      });
    }
    if (req.creditorId !== userId) {
      throw new ForbiddenException({
        errorCode: 'PAYMENT_REQUEST_FORBIDDEN',
        message: 'Only the creditor can send reminders for this request.',
      });
    }
    await this.refresh(req);
    if (req.status !== PaymentRequestStatus.ACTIVE || req.paidReportedAt) {
      throw new BadRequestException({
        errorCode: 'PAYMENT_REQUEST_NOT_ACTIVE',
        message: 'Cannot remind for a settled, expired, or cancelled request.',
      });
    }
    if (req.expiresAt.getTime() <= Date.now()) {
      await this.prisma.paymentRequest.update({
        where: { id: req.id },
        data: { status: PaymentRequestStatus.EXPIRED },
      });
      throw new BadRequestException({
        errorCode: 'PAYMENT_REQUEST_EXPIRED',
        message: 'This payment request has expired.',
      });
    }

    // Enforce cooldown strictly after USER_CONFIRMED_SENT reminders.
    // Failed or cancelled attempts never block a legitimate retry.
    const cooldownStart = new Date(
      Date.now() - this.cooldownHours * 60 * 60 * 1000,
    );
    const reminder = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      const current = await tx.paymentRequest.findUniqueOrThrow({
        where: { id: req.id },
      });
      if (
        current.status !== 'ACTIVE' ||
        current.expiresAt <= new Date() ||
        current.paidReportedAt
      )
        throw new ConflictException('Request is no longer active');
      if (
        (await tx.paymentReminder.count({
          where: {
            initiatedById: userId,
            initiatedAt: { gt: new Date(Date.now() - 3600000) },
          },
        })) >= 30
      )
        throw new HttpException('Too many reminder attempts', 429);
      if (
        await tx.paymentReminder.count({
          where: {
            paymentRequestId: req.id,
            status: { in: ['CREATED', 'WHATSAPP_OPENED'] },
            initiatedAt: { gt: new Date(Date.now() - 5000) },
          },
        })
      )
        throw new ConflictException('Reminder already in progress');
      const recentConfirmed = await tx.paymentReminder.findFirst({
        where: {
          initiatedById: userId,
          recipientId: req.debtorId,
          paymentRequest: {
            groupId: req.groupId,
            expenseId: req.expenseId,
            currency: req.currency,
            planId: req.planId,
            edgeId: req.edgeId,
          },
          status: ReminderStatus.USER_CONFIRMED_SENT,
          confirmedByUserAt: { gte: cooldownStart },
        },
        orderBy: { confirmedByUserAt: 'desc' },
      });

      if (recentConfirmed) {
        const nextAllowedAt = new Date(
          (
            recentConfirmed.confirmedByUserAt ?? recentConfirmed.initiatedAt
          ).getTime() +
            this.cooldownHours * 60 * 60 * 1000,
        );
        throw new HttpException(
          {
            errorCode: 'REMINDER_COOLDOWN_ACTIVE',
            message: `You already sent a reminder recently. You can remind again after ${nextAllowedAt.toISOString()}.`,
            nextAllowedAt: nextAllowedAt.toISOString(),
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      return tx.paymentReminder.create({
        data: {
          paymentRequestId: req.id,
          initiatedById: userId,
          recipientId: req.debtorId,
          channel: dto.channel ?? ReminderChannel.WHATSAPP,
          tone: dto.tone?.slice(0, 20) ?? 'FRIENDLY',
          amountMinor: req.amountMinor,
          currency: req.currency,
          status: ReminderStatus.CREATED,
        },
      });
    });
    await this.securityLogger.record({
      eventType: 'PAYMENT_REMINDER_CREATED',
      userId,
      metadata: {
        paymentRequestId: req.id,
        reminderId: reminder.id,
        channel: reminder.channel,
      },
    });

    return {
      reminder: {
        id: reminder.id,
        paymentRequestId: reminder.paymentRequestId,
        channel: reminder.channel,
        tone: reminder.tone,
        amountMinor: reminder.amountMinor.toString(),
        currency: reminder.currency,
        status: reminder.status,
        initiatedAt: reminder.initiatedAt.toISOString(),
        confirmedByUserAt: reminder.confirmedByUserAt?.toISOString() ?? null,
      },
    };
  }

  async updateReminderStatus(
    userId: string,
    paymentRequestId: string,
    reminderId: string,
    dto: UpdatePaymentReminderStatusDto,
  ) {
    const rem = await this.prisma.paymentReminder.findFirst({
      where: {
        id: reminderId,
        paymentRequestId,
        initiatedById: userId,
      },
    });
    if (!rem) {
      throw new NotFoundException({
        errorCode: 'REMINDER_NOT_FOUND',
        message: 'Reminder not found.',
      });
    }

    const now = new Date();
    if (
      dto.status === 'CREATED' ||
      (dto.status === 'WHATSAPP_OPENED' && rem.channel !== 'WHATSAPP')
    )
      throw new BadRequestException('Invalid reminder transition');
    if (!['CREATED', 'WHATSAPP_OPENED'].includes(rem.status)) {
      throw new ConflictException('Reminder already closed');
    }
    const updated = await this.prisma.paymentReminder.update({
      where: { id: rem.id, status: rem.status },
      data: {
        status: dto.status,
        ...(dto.status === ReminderStatus.USER_CONFIRMED_SENT
          ? { confirmedByUserAt: now }
          : {}),
      },
    });

    // Only emit an in-app notification & activity event when the user explicitly confirms they sent it.
    if (dto.status === ReminderStatus.USER_CONFIRMED_SENT) {
      const req = await this.prisma.paymentRequest.findUnique({
        where: { id: paymentRequestId },
        select: {
          groupId: true,
          contextLabel: true,
          creditor: { select: { displayName: true } },
        },
      });
      await this.prisma.activityEvent
        .create({
          data: {
            eventType: ActivityEventType.PAYMENT_REMINDER_SENT,
            actorId: userId,
            groupId: req?.groupId ?? null,
            targetUserId: rem.recipientId,
            summary: `Sent a payment reminder${req?.contextLabel ? ` for ${req.contextLabel}` : ''}`,
            metadata: { paymentRequestId, reminderId } as Prisma.InputJsonValue,
          },
        })
        .catch(() => {});

      await this.prisma.notification
        .create({
          data: {
            userId: rem.recipientId,
            type: NotificationType.PAYMENT_REMINDER,
            title: 'Payment reminder',
            body: `${req?.creditor?.displayName ?? 'A friend'} reminded you about a pending balance${req?.contextLabel ? ` (${req.contextLabel})` : ''}.`,
            dedupeKey: `pay-rem:${reminderId}`,
          },
        })
        .catch(() => {});
    }

    return {
      reminder: {
        id: updated.id,
        paymentRequestId: updated.paymentRequestId,
        channel: updated.channel,
        tone: updated.tone,
        amountMinor: updated.amountMinor.toString(),
        currency: updated.currency,
        status: updated.status,
        initiatedAt: updated.initiatedAt.toISOString(),
        confirmedByUserAt: updated.confirmedByUserAt?.toISOString() ?? null,
      },
    };
  }

  async listReminders(userId: string, paymentRequestId: string) {
    const req = await this.prisma.paymentRequest.findUnique({
      where: { id: paymentRequestId },
      select: {
        creditorId: true,
        debtorId: true,
        groupId: true,
        expenseId: true,
        planId: true,
        edgeId: true,
        currency: true,
      },
    });
    if (!req) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_REQUEST_NOT_FOUND',
        message: 'Payment request not found.',
      });
    }
    if (req.creditorId !== userId && req.debtorId !== userId) {
      throw new ForbiddenException({
        errorCode: 'PAYMENT_REQUEST_FORBIDDEN',
        message: 'You do not have access to this reminder history.',
      });
    }
    const reminders = await this.prisma.paymentReminder.findMany({
      where: {
        initiatedById: req.creditorId,
        recipientId: req.debtorId,
        paymentRequest: {
          groupId: req.groupId,
          expenseId: req.expenseId,
          planId: req.planId,
          edgeId: req.edgeId,
          currency: req.currency,
        },
      },
      orderBy: { initiatedAt: 'desc' },
      take: 50,
    });
    return {
      reminders: reminders.map((rem) => ({
        id: rem.id,
        paymentRequestId: rem.paymentRequestId,
        channel: rem.channel,
        tone: rem.tone,
        amountMinor: rem.amountMinor.toString(),
        currency: rem.currency,
        status: rem.status,
        initiatedAt: rem.initiatedAt.toISOString(),
        confirmedByUserAt: rem.confirmedByUserAt?.toISOString() ?? null,
      })),
    };
  }

  /** Used by public web landing page — returns zero sensitive financial data! */
  async getPublicLandingMetadata(rawToken: string) {
    const tokenHash = hashToken(rawToken.trim());
    const row = await this.prisma.paymentRequest.findUnique({
      where: { tokenHash },
      select: { status: true, expiresAt: true },
    });
    if (!row) return { valid: false, status: 'INVALID' };
    const status =
      row.status === PaymentRequestStatus.ACTIVE &&
      row.expiresAt.getTime() <= Date.now()
        ? 'EXPIRED'
        : row.status;
    return { valid: status === 'ACTIVE', status };
  }
}

export { SharedExpenseContext };
