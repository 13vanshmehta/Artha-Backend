import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  GroupRole,
  Prisma,
  RecurrenceFrequency,
  RecurringStatus,
  SharedExpenseContext,
  SplitMethod,
} from '@prisma/client';
import { normalizeCurrencyCode } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { isValidTimeZone } from '../../common/time/local-calendar';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { directPairKeyOf } from '../../social/social.service';
import { CreateSharedExpenseDto } from '../expenses/dto/shared-expenses.dto';
import { SharedExpensesService } from '../expenses/shared-expenses.service';
import { calculateSplits, parsePercentageToScaled } from '../split-engine/split-engine';

export function computeNextExecutionDate(
  current: Date,
  frequency: RecurrenceFrequency,
): Date {
  const next = new Date(current.getTime());
  switch (frequency) {
    case RecurrenceFrequency.DAILY:
      next.setUTCDate(next.getUTCDate() + 1);
      break;
    case RecurrenceFrequency.WEEKLY:
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case RecurrenceFrequency.BIWEEKLY:
      next.setUTCDate(next.getUTCDate() + 14);
      break;
    case RecurrenceFrequency.MONTHLY:
      next.setUTCMonth(next.getUTCMonth() + 1);
      break;
    case RecurrenceFrequency.YEARLY:
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      break;
  }
  return next;
}

@Injectable()
export class RecurringExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly sharedExpenses: SharedExpensesService,
  ) {}

  async createRecurring(
    userId: string,
    dto: {
      context: SharedExpenseContext;
      groupId?: string;
      counterpartyUserId?: string;
      title: string;
      description?: string;
      totalAmountMinor: bigint;
      currency?: string;
      categoryKey?: string;
      splitMethod: SplitMethod;
      frequency: RecurrenceFrequency;
      timezone?: string;
      startDate: string;
      endDate?: string;
      payers: CreateSharedExpenseDto['payers'];
      participants?: CreateSharedExpenseDto['participants'];
    },
  ) {
    const timezone = dto.timezone?.trim() || 'Asia/Kolkata';
    if (!isValidTimeZone(timezone)) {
      throw new BadRequestException({
        errorCode: 'INVALID_TIMEZONE',
        message: 'Invalid IANA timezone.',
      });
    }

    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException({
        errorCode: 'INVALID_DATE_RANGE',
        message: 'endDate must be after startDate.',
      });
    }

    // Validate split template upfront
    calculateSplits({
      totalAmountMinor: dto.totalAmountMinor,
      splitMethod: dto.splitMethod,
      payers: dto.payers.map((p) => ({
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        paidAmountMinor: p.paidAmountMinor,
      })),
      participants: dto.participants?.map((p) => ({
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        exactAmountMinor: p.exactAmountMinor,
        percentageScaled:
          p.percentageScaled !== undefined
            ? p.percentageScaled
            : p.percentage !== undefined
              ? parsePercentageToScaled(p.percentage)
              : undefined,
        shares: p.shares,
        adjustmentMinor: p.adjustmentMinor,
      })),
    });

    let directPairKey: string | null = null;
    if (dto.context === SharedExpenseContext.GROUP) {
      if (!dto.groupId) {
        throw new BadRequestException({
          errorCode: 'GROUP_ID_REQUIRED',
          message: 'groupId is required for GROUP recurring expenses.',
        });
      }
      await this.authz.assertGroupMembership(
        userId,
        dto.groupId,
        GroupRole.MEMBER,
      );
    } else {
      if (!dto.counterpartyUserId || dto.counterpartyUserId === userId) {
        throw new BadRequestException({
          errorCode: 'COUNTERPARTY_REQUIRED',
          message: 'counterpartyUserId is required for DIRECT recurring expenses.',
        });
      }
      directPairKey = directPairKeyOf(userId, dto.counterpartyUserId);
    }

    const templatePayload = {
      counterpartyUserId: dto.counterpartyUserId,
      payers: dto.payers.map((p) => ({
        ...p,
        paidAmountMinor: p.paidAmountMinor.toString(),
      })),
      participants: (dto.participants ?? []).map((p) => ({
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        exactAmountMinor: p.exactAmountMinor?.toString(),
        percentageScaled: p.percentageScaled,
        percentage: p.percentage,
        shares: p.shares,
        adjustmentMinor: p.adjustmentMinor?.toString(),
        explicitAdditionalMinor: p.explicitAdditionalMinor?.toString(),
      })),
    };

    const created = await this.prisma.recurringExpense.create({
      data: {
        context: dto.context,
        groupId: dto.groupId ?? null,
        directPairKey,
        createdById: userId,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        totalAmountMinor: dto.totalAmountMinor,
        currency: normalizeCurrencyCode(dto.currency ?? 'INR'),
        categoryKey: dto.categoryKey?.trim() || null,
        splitMethod: dto.splitMethod,
        frequency: dto.frequency,
        timezone,
        startDate,
        endDate,
        nextExecutionAt: startDate,
        status: RecurringStatus.ACTIVE,
        templatePayload: templatePayload as Prisma.InputJsonValue,
      },
    });

    return {
      ...created,
      totalAmountMinor: minorToString(created.totalAmountMinor),
    };
  }

  async listMyRecurring(userId: string) {
    const rows = await this.prisma.recurringExpense.findMany({
      where: { createdById: userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return {
      items: rows.map((r) => ({
        ...r,
        totalAmountMinor: minorToString(r.totalAmountMinor),
      })),
    };
  }

  async setStatus(
    userId: string,
    id: string,
    status: RecurringStatus,
  ) {
    const rec = await this.prisma.recurringExpense.findUnique({ where: { id } });
    if (!rec) {
      throw new NotFoundException({
        errorCode: 'RECURRING_EXPENSE_NOT_FOUND',
        message: 'Recurring expense not found.',
      });
    }
    if (rec.createdById !== userId) {
      throw new ForbiddenException({
        errorCode: 'NOT_RECURRING_CREATOR',
        message: 'Only the creator can pause or resume this recurring expense.',
      });
    }
    const updated = await this.prisma.recurringExpense.update({
      where: { id },
      data: { status },
    });
    return {
      ...updated,
      totalAmountMinor: minorToString(updated.totalAmountMinor),
    };
  }

  /**
   * Durable, idempotent processor for due recurring expenses.
   * Uses optimistic compare-and-swap on `nextExecutionAt` + idempotencyKey so
   * concurrent calls or retries never create duplicate expenses.
   */
  async processDueRecurring(asOf = new Date()) {
    const due = await this.prisma.recurringExpense.findMany({
      where: {
        status: RecurringStatus.ACTIVE,
        nextExecutionAt: { lte: asOf },
      },
      take: 50,
    });

    let generated = 0;
    let markedInvalid = 0;

    for (const rec of due) {
      const nextAt = computeNextExecutionDate(rec.nextExecutionAt, rec.frequency);
      const nextStatus =
        rec.endDate && nextAt > rec.endDate
          ? RecurringStatus.COMPLETED
          : RecurringStatus.ACTIVE;

      // Claim this execution slot atomically
      const claimed = await this.prisma.recurringExpense.updateMany({
        where: {
          id: rec.id,
          status: RecurringStatus.ACTIVE,
          nextExecutionAt: rec.nextExecutionAt,
        },
        data: {
          lastExecutedAt: rec.nextExecutionAt,
          nextExecutionAt: nextAt,
          status: nextStatus,
        },
      });

      if (claimed.count === 0) continue; // Another worker already claimed this slot

      try {
        const payload = rec.templatePayload as {
          counterpartyUserId?: string;
          payers: Array<{
            userId?: string;
            guestIdentityId?: string;
            paidAmountMinor: string;
          }>;
          participants: Array<{
            userId?: string;
            guestIdentityId?: string;
            exactAmountMinor?: string;
            percentageScaled?: number;
            percentage?: string | number;
            shares?: number;
            adjustmentMinor?: string;
          }>;
        };

        const idempotencyKey = `recurring:${rec.id}:${rec.nextExecutionAt.toISOString()}`;
        const createDto: CreateSharedExpenseDto = {
          context: rec.context,
          groupId: rec.groupId ?? undefined,
          counterpartyUserId: payload.counterpartyUserId,
          title: rec.title,
          description: rec.description ?? undefined,
          currency: rec.currency,
          expenseDate: rec.nextExecutionAt.toISOString(),
          categoryKey: rec.categoryKey ?? undefined,
          totalAmountMinor: rec.totalAmountMinor,
          splitMethod: rec.splitMethod,
          payers: payload.payers.map((p) => ({
            userId: p.userId,
            guestIdentityId: p.guestIdentityId,
            paidAmountMinor: BigInt(p.paidAmountMinor),
          })),
          participants: payload.participants.map((p) => ({
            userId: p.userId,
            guestIdentityId: p.guestIdentityId,
            exactAmountMinor: p.exactAmountMinor
              ? BigInt(p.exactAmountMinor)
              : undefined,
            percentageScaled: p.percentageScaled,
            percentage: p.percentage,
            shares: p.shares,
            adjustmentMinor: p.adjustmentMinor
              ? BigInt(p.adjustmentMinor)
              : undefined,
          })),
        };

        const { expense, replayed } = await this.sharedExpenses.createExpense(
          rec.createdById,
          createDto,
          idempotencyKey,
        );
        if (!replayed) {
          await this.prisma.sharedExpense.update({
            where: { id: expense.id },
            data: { recurringExpenseId: rec.id },
          });
          generated++;
        }
      } catch {
        // Safely mark invalid if group membership changed or template became invalid
        await this.prisma.recurringExpense.update({
          where: { id: rec.id },
          data: { status: RecurringStatus.INVALID },
        });
        markedInvalid++;
      }
    }

    return { processed: due.length, generated, markedInvalid };
  }
}
