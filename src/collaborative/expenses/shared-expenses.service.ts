import { PersonalSyncService } from '../pet/personal-sync.service';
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
  LedgerEntryType,
  NotificationType,
  Prisma,
  SharedExpenseContext,
  UserStatus,
  SharedExpenseKind,
} from '@prisma/client';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { normalizeCurrencyCode } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { directPairKeyOf, SocialService } from '../../social/social.service';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';
import {
  calculateSplits,
  parsePercentageToScaled,
  SplitCalculationInput,
  SplitCalculationResult,
} from '../split-engine/split-engine';
import {
  CreateSharedExpenseDto,
  DuplicateCheckDto,
  ListSharedExpensesQueryDto,
  PreviewSplitDto,
  UpdateSharedExpenseDto,
} from './dto/shared-expenses.dto';

function toSplitInput(dto: PreviewSplitDto): SplitCalculationInput {
  return {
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
      explicitAdditionalMinor: p.explicitAdditionalMinor,
    })),
    items: dto.items?.map((item) => ({
      name: item.name,
      unitPriceMinor: item.unitPriceMinor,
      quantity: item.quantity,
      totalPriceMinor: item.totalPriceMinor,
      allocations: item.allocations.map((a) => ({
        userId: a.userId,
        guestIdentityId: a.guestIdentityId,
        shares: a.shares,
      })),
    })),
    additionalChargeAllocation: dto.additionalChargeAllocation,
    taxMinor: dto.taxMinor,
    tipMinor: dto.tipMinor,
    serviceChargeMinor: dto.serviceChargeMinor,
    discountMinor: dto.discountMinor,
  };
}

export function serializeSplitPreview(calc: SplitCalculationResult) {
  return {
    totalAmountMinor: minorToString(calc.totalAmountMinor),
    splitMethod: calc.splitMethod,
    taxMinor: minorToString(calc.taxMinor),
    tipMinor: minorToString(calc.tipMinor),
    serviceChargeMinor: minorToString(calc.serviceChargeMinor),
    discountMinor: minorToString(calc.discountMinor),
    additionalChargeAllocation: calc.additionalChargeAllocation,
    payers: calc.payers.map((p) => ({
      userId: p.userId,
      guestIdentityId: p.guestIdentityId,
      participantKey: p.participantKey,
      paidAmountMinor: minorToString(p.paidAmountMinor),
    })),
    splits: calc.splits.map((s) => ({
      userId: s.userId,
      guestIdentityId: s.guestIdentityId,
      participantKey: s.participantKey,
      owedAmountMinor: minorToString(s.owedAmountMinor),
      exactAmountMinor:
        s.exactAmountMinor !== null ? minorToString(s.exactAmountMinor) : null,
      percentageScaled: s.percentageScaled,
      shares: s.shares,
      adjustmentMinor:
        s.adjustmentMinor !== null ? minorToString(s.adjustmentMinor) : null,
    })),
    items: calc.items.map((item) => ({
      name: item.name,
      unitPriceMinor: minorToString(item.unitPriceMinor),
      quantity: item.quantity,
      totalPriceMinor: minorToString(item.totalPriceMinor),
      sortOrder: item.sortOrder,
      allocations: item.allocations.map((a) => ({
        userId: a.userId,
        guestIdentityId: a.guestIdentityId,
        participantKey: a.participantKey,
        shares: a.shares,
        allocatedMinor: minorToString(a.allocatedMinor),
      })),
    })),
    netPositions: calc.netPositions.map((n) => ({
      userId: n.userId,
      guestIdentityId: n.guestIdentityId,
      participantKey: n.participantKey,
      paidAmountMinor: minorToString(n.paidAmountMinor),
      owedAmountMinor: minorToString(n.owedAmountMinor),
      netPositionMinor: minorToString(n.netPositionMinor),
    })),
  };
}

type FullExpenseRecord = Prisma.SharedExpenseGetPayload<{
  include: {
    payers: true;
    splits: true;
    items: { include: { allocations: true } };
  };
}>;

/**
 * PAID_FOR / MONEY_GIVEN: exactly one payer, who owes nothing of it (the whole
 * amount is owed by the others). SPLIT has no extra rule.
 */
export function assertKindShape(
  kind: SharedExpenseKind,
  calc: {
    payers: Array<{ participantKey: string }>;
    splits: Array<{ participantKey: string; owedAmountMinor: bigint }>;
  },
): void {
  if (kind === SharedExpenseKind.SPLIT) return;
  const label = kind === SharedExpenseKind.PAID_FOR ? 'A "paid for"' : 'A "money given"';
  if (calc.payers.length !== 1) {
    throw new BadRequestException({
      errorCode: 'INVALID_PAID_FOR',
      message: `${label} entry has exactly one person who paid.`,
    });
  }
  const payerKey = calc.payers[0].participantKey;
  const owing = calc.splits.filter((s) => s.owedAmountMinor > 0n);
  if (owing.length === 0 || owing.some((s) => s.participantKey === payerKey)) {
    throw new BadRequestException({
      errorCode: 'INVALID_PAID_FOR',
      message: `${label} entry is owed in full by the other people; the payer can't owe part of it.`,
    });
  }
}

/** Which way money moved for the actor, to check their account choice. */
function actorDirection(
  kind: SharedExpenseKind,
  userId: string,
  payers: Array<{ userId?: string | null; participantKey?: string }>,
): 'OUT' | 'IN' {
  if (kind !== SharedExpenseKind.MONEY_GIVEN) return 'OUT';
  const paid = payers.some(
    (p) => p.userId === userId || p.participantKey === `u:${userId}`,
  );
  return paid ? 'OUT' : 'IN';
}

export function serializeSharedExpense(e: FullExpenseRecord) {
  return {
    id: e.id,
    context: e.context,
    groupId: e.groupId,
    directPairKey: e.directPairKey,
    createdById: e.createdById,
    title: e.title,
    description: e.description,
    notes: e.notes,
    totalAmountMinor: minorToString(e.totalAmountMinor),
    currency: e.currency,
    expenseDate: e.expenseDate.toISOString(),
    categoryKey: e.categoryKey,
    splitMethod: e.splitMethod,
    kind: e.kind,
    additionalChargeAllocation: e.additionalChargeAllocation,
    taxMinor: minorToString(e.taxMinor),
    tipMinor: minorToString(e.tipMinor),
    serviceChargeMinor: minorToString(e.serviceChargeMinor),
    discountMinor: minorToString(e.discountMinor),
    recurringExpenseId: e.recurringExpenseId,
    version: e.version,
    isDeleted: e.isDeleted,
    deletedAt: e.deletedAt?.toISOString() ?? null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    payers: e.payers.map((p) => ({
      id: p.id,
      userId: p.userId,
      guestIdentityId: p.guestIdentityId,
      participantKey: p.participantKey,
      paidAmountMinor: minorToString(p.paidAmountMinor),
    })),
    splits: e.splits.map((s) => ({
      id: s.id,
      userId: s.userId,
      guestIdentityId: s.guestIdentityId,
      participantKey: s.participantKey,
      owedAmountMinor: minorToString(s.owedAmountMinor),
      exactAmountMinor:
        s.exactAmountMinor !== null ? minorToString(s.exactAmountMinor) : null,
      percentageScaled: s.percentageScaled,
      shares: s.shares,
      adjustmentMinor:
        s.adjustmentMinor !== null ? minorToString(s.adjustmentMinor) : null,
    })),
    items: e.items.map((i) => ({
      id: i.id,
      name: i.name,
      unitPriceMinor: minorToString(i.unitPriceMinor),
      quantity: i.quantity,
      totalPriceMinor: minorToString(i.totalPriceMinor),
      sortOrder: i.sortOrder,
      allocations: i.allocations.map((a) => ({
        id: a.id,
        userId: a.userId,
        guestIdentityId: a.guestIdentityId,
        participantKey: a.participantKey,
        shares: a.shares,
        allocatedMinor: minorToString(a.allocatedMinor),
      })),
    })),
  };
}

@Injectable()
export class SharedExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly socialService: SocialService,
    private readonly ledger: CollaborativeLedgerService,
    private readonly idempotency: IdempotencyService,
    private readonly personalSync: PersonalSyncService,
  ) {}

  previewSplits(dto: PreviewSplitDto) {
    const calc = calculateSplits(toSplitInput(dto));
    return serializeSplitPreview(calc);
  }

  private async validateParticipantsForContext(params: {
    context: SharedExpenseContext;
    actorId: string;
    groupId?: string | null;
    counterpartyUserId?: string | null;
    calc: SplitCalculationResult;
  }): Promise<{
    contextKey: string;
    groupId: string | null;
    directPairKey: string | null;
    groupName: string | null;
    recipientUserIds: string[];
    /** The group's currency; used when an expense omits its currency. */
    defaultCurrency?: string;
  }> {
    const allUserIds = new Set<string>();
    const allGuestIds = new Set<string>();

    for (const p of params.calc.payers) {
      if (p.userId) allUserIds.add(p.userId);
      if (p.guestIdentityId) allGuestIds.add(p.guestIdentityId);
    }
    for (const s of params.calc.splits) {
      if (s.userId) allUserIds.add(s.userId);
      if (s.guestIdentityId) allGuestIds.add(s.guestIdentityId);
    }

    if (params.context === SharedExpenseContext.GROUP) {
      if (!params.groupId) {
        throw new BadRequestException({
          errorCode: 'GROUP_ID_REQUIRED',
          message: 'groupId is required for GROUP expenses.',
        });
      }

      const group = await this.authz.assertGroupMembership(
        params.actorId,
        params.groupId,
        GroupRole.MEMBER,
      );
      if (group.isArchived) {
        throw new BadRequestException({
          errorCode: 'GROUP_ARCHIVED',
          message: 'Cannot add or edit expenses in an archived group.',
        });
      }

      if (allUserIds.size > 0) {
        const activeMembers = await this.prisma.expenseGroupMember.findMany({
          where: {
            groupId: params.groupId,
            status: GroupMemberStatus.ACTIVE,
            userId: { in: [...allUserIds] },
          },
          select: { userId: true },
        });
        const memberSet = new Set(activeMembers.map((m) => m.userId));
        for (const uid of allUserIds) {
          if (!memberSet.has(uid)) {
            throw new BadRequestException({
              errorCode: 'PARTICIPANT_NOT_GROUP_MEMBER',
              message: `User ${uid} is not an active member of this group.`,
            });
          }
        }
      }

      if (allGuestIds.size > 0) {
        const guests = await this.prisma.guestIdentity.findMany({
          where: {
            groupId: params.groupId,
            claimedByUserId: null,
            id: { in: [...allGuestIds] },
          },
          select: { id: true },
        });
        const guestSet = new Set(guests.map((g) => g.id));
        for (const gid of allGuestIds) {
          if (!guestSet.has(gid)) {
            throw new BadRequestException({
              errorCode: 'INVALID_GUEST_PARTICIPANT',
              message: `Guest ${gid} is not an active unclaimed guest of this group.`,
            });
          }
        }
      }

      const recipientUserIds = [...allUserIds].filter(
        (id) => id !== params.actorId,
      );
      return {
        contextKey: `group:${params.groupId}`,
        groupId: params.groupId,
        directPairKey: null,
        groupName: group.name,
        recipientUserIds,
        defaultCurrency: group.currency,
      };
    }

    // DIRECT expense
    if (allGuestIds.size > 0) {
      throw new BadRequestException({
        errorCode: 'GUEST_NOT_ALLOWED_IN_DIRECT',
        message: 'Guest participants are only supported inside groups.',
      });
    }

    let counterpartyId = params.counterpartyUserId ?? null;
    if (!counterpartyId) {
      const others = [...allUserIds].filter((id) => id !== params.actorId);
      if (others.length === 1) {
        counterpartyId = others[0];
      }
    }

    if (!counterpartyId || counterpartyId === params.actorId) {
      throw new BadRequestException({
        errorCode: 'COUNTERPARTY_REQUIRED',
        message:
          'A distinct counterpartyUserId is required for DIRECT expenses.',
      });
    }

    const counterparty = await this.prisma.user.findFirst({
      where: {
        id: counterpartyId,
        deletedAt: null,
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!counterparty) {
      throw new NotFoundException({
        errorCode: 'COUNTERPARTY_NOT_FOUND',
        message: 'Counterparty user not found or inactive.',
      });
    }

    const allowedUsers = new Set([params.actorId, counterpartyId]);
    for (const uid of allUserIds) {
      if (!allowedUsers.has(uid)) {
        throw new BadRequestException({
          errorCode: 'INVALID_DIRECT_PARTICIPANT',
          message:
            'Direct expenses may only involve you and the selected counterparty.',
        });
      }
    }

    const perm = await this.socialService.canCreateDirectExpense(
      params.actorId,
      counterpartyId,
    );
    if (!perm.allowed) {
      throw new ForbiddenException({
        errorCode: 'DIRECT_EXPENSE_NOT_ALLOWED',
        message: perm.reason ?? 'Direct expense not permitted.',
      });
    }

    const pairKey = directPairKeyOf(params.actorId, counterpartyId);
    return {
      contextKey: `direct:${pairKey}`,
      groupId: null,
      directPairKey: pairKey,
      groupName: null,
      recipientUserIds: [counterpartyId],
    };
  }

  /**
   * Likely duplicates: same context, same total and currency, dated within a
   * day either side. Logging the same bill twice is a common shared-expense
   * mistake, especially when two people both add it.
   */
  async findLikelyDuplicates(userId: string, dto: DuplicateCheckDto) {
    let where: Prisma.SharedExpenseWhereInput;
    if (dto.groupId) {
      await this.authz.assertGroupMembership(userId, dto.groupId, GroupRole.MEMBER);
      where = { groupId: dto.groupId };
    } else if (dto.counterpartyUserId && dto.counterpartyUserId !== userId) {
      where = {
        context: SharedExpenseContext.DIRECT,
        directPairKey: directPairKeyOf(userId, dto.counterpartyUserId),
      };
    } else {
      throw new BadRequestException({
        errorCode: 'CONTEXT_REQUIRED',
        message: 'Pass groupId or counterpartyUserId.',
      });
    }
    const at = dto.expenseDate ? new Date(dto.expenseDate) : new Date();
    const DAY = 24 * 60 * 60 * 1000;
    const rows = await this.prisma.sharedExpense.findMany({
      where: {
        ...where,
        isDeleted: false,
        totalAmountMinor: dto.totalAmountMinor,
        ...(dto.currency ? { currency: normalizeCurrencyCode(dto.currency) } : {}),
        expenseDate: { gte: new Date(at.getTime() - DAY), lte: new Date(at.getTime() + DAY) },
        ...(dto.excludeExpenseId ? { id: { not: dto.excludeExpenseId } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        title: true,
        totalAmountMinor: true,
        currency: true,
        expenseDate: true,
        createdAt: true,
        createdById: true,
      },
    });
    const creators = rows.length
      ? await this.prisma.user.findMany({
          where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } },
          select: { id: true, displayName: true },
        })
      : [];
    const names = new Map(creators.map((u) => [u.id, u.displayName]));
    return {
      duplicates: rows.map((r) => ({
        id: r.id,
        title: r.title,
        totalAmountMinor: minorToString(r.totalAmountMinor),
        currency: r.currency,
        expenseDate: r.expenseDate.toISOString(),
        createdAt: r.createdAt.toISOString(),
        createdById: r.createdById,
        createdByName: r.createdById === userId ? 'You' : (names.get(r.createdById) ?? 'Someone'),
      })),
    };
  }

  async createExpense(
    userId: string,
    dto: CreateSharedExpenseDto,
    headerIdempotencyKey?: string,
  ) {
    const calc = calculateSplits(toSplitInput(dto));
    const kind = dto.kind ?? SharedExpenseKind.SPLIT;
    assertKindShape(kind, calc);
    // Check the personal payment choice before anything is written.
    const myPayment = await this.personalSync.preparePayment(
      userId,
      dto.myPayment,
      actorDirection(kind, userId, calc.payers),
    );
    const ctx = await this.validateParticipantsForContext({
      context: dto.context,
      actorId: userId,
      groupId: dto.groupId,
      counterpartyUserId: dto.counterpartyUserId,
      calc,
    });

    const currency = normalizeCurrencyCode(dto.currency ?? ctx.defaultCurrency ?? 'INR');
    const expenseDate = dto.expenseDate
      ? new Date(dto.expenseDate)
      : new Date();
    const idempotencyKey = headerIdempotencyKey || dto.idempotencyKey;

    const { result, replayed } = await this.idempotency.execute({
      userId,
      operation: 'SHARED_EXPENSE_CREATE',
      idempotencyKey,
      payload: {
        ...dto,
        currency,
        totalAmountMinor: dto.totalAmountMinor.toString(),
      },
      run: async (tx) => {
        const created = await tx.sharedExpense.create({
          data: {
            context: dto.context,
            groupId: ctx.groupId,
            directPairKey: ctx.directPairKey,
            createdById: userId,
            title: dto.title.trim(),
            description: dto.description?.trim() || null,
            notes: dto.notes?.trim() || null,
            totalAmountMinor: calc.totalAmountMinor,
            currency,
            expenseDate,
            categoryKey: dto.categoryKey?.trim() || null,
            splitMethod: calc.splitMethod,
            kind,
            additionalChargeAllocation: calc.additionalChargeAllocation,
            taxMinor: calc.taxMinor,
            tipMinor: calc.tipMinor,
            serviceChargeMinor: calc.serviceChargeMinor,
            discountMinor: calc.discountMinor,
            payers: {
              create: calc.payers.map((p) => ({
                userId: p.userId,
                guestIdentityId: p.guestIdentityId,
                participantKey: p.participantKey,
                paidAmountMinor: p.paidAmountMinor,
              })),
            },
            splits: {
              create: calc.splits.map((s) => ({
                userId: s.userId,
                guestIdentityId: s.guestIdentityId,
                participantKey: s.participantKey,
                owedAmountMinor: s.owedAmountMinor,
                exactAmountMinor: s.exactAmountMinor,
                percentageScaled: s.percentageScaled,
                shares: s.shares,
                adjustmentMinor: s.adjustmentMinor,
              })),
            },
            items: {
              create: calc.items.map((item) => ({
                name: item.name,
                unitPriceMinor: item.unitPriceMinor,
                quantity: item.quantity,
                totalPriceMinor: item.totalPriceMinor,
                sortOrder: item.sortOrder,
                allocations: {
                  create: item.allocations.map((a) => ({
                    userId: a.userId,
                    guestIdentityId: a.guestIdentityId,
                    participantKey: a.participantKey,
                    shares: a.shares,
                    allocatedMinor: a.allocatedMinor,
                  })),
                },
              })),
            },
          },
          include: {
            payers: true,
            splits: true,
            items: { include: { allocations: true } },
          },
        });

        await this.ledger.postEntriesTx(tx, {
          entryType: LedgerEntryType.EXPENSE_POSTING,
          context: dto.context,
          contextKey: ctx.contextKey,
          groupId: ctx.groupId,
          directPairKey: ctx.directPairKey,
          expenseId: created.id,
          actorId: userId,
          currency,
          idempotencyKey: idempotencyKey ?? null,
          auditRef: `expense:${created.id}:v1:create`,
          items: calc.netPositions.map((n) => ({
            userId: n.userId,
            guestIdentityId: n.guestIdentityId,
            participantKey: n.participantKey,
            deltaMinor: n.netPositionMinor,
          })),
        });

        await tx.activityEvent.create({
          data: {
            eventType: ActivityEventType.EXPENSE_CREATED,
            actorId: userId,
            groupId: ctx.groupId,
            expenseId: created.id,
            summary: `Added expense "${created.title}"`,
          },
        });

        const actor = await tx.user.findUnique({
          where: { id: userId },
          select: { displayName: true },
        });
        const actorName = actor?.displayName || 'Someone';
        const majorAmt = Number(dto.totalAmountMinor) / 100;
        const amtSymbol = currency === 'INR' ? '₹' : `${currency} `;
        const amtFormatted = `${amtSymbol}${majorAmt.toLocaleString('en-IN', {
          minimumFractionDigits: majorAmt % 1 === 0 ? 0 : 2,
          maximumFractionDigits: 2,
        })}`;

        for (const uid of ctx.recipientUserIds) {
          await tx.notification.create({
            data: {
              userId: uid,
              type: NotificationType.EXPENSE_CREATED,
              title: ctx.groupName
                ? `New expense in ${ctx.groupName}`
                : 'New shared expense',
              body: `${actorName} added "${created.title}" (${amtFormatted}).`,
              deepLink: `/shared-expenses/${created.id}`,
              dedupeKey: `expense-created:${created.id}:${uid}`,
            },
          });
        }

        return serializeSharedExpense(created);
      },
    });

    // Mirror into each payer's personal tracker (idempotent, so replays are safe).
    await this.personalSync.syncExpenseSafely(result.id, {
      userId,
      payment: myPayment,
    });

    const [named] = await this.withDisplayData([result]);
    return { expense: named, replayed };
  }

  private async loadAuthorizedExpense(
    userId: string,
    expenseId: string,
    requireEditPermission = false,
  ): Promise<FullExpenseRecord & { contextKey: string }> {
    const expense = await this.prisma.sharedExpense.findUnique({
      where: { id: expenseId },
      include: {
        payers: true,
        splits: true,
        items: { include: { allocations: true } },
      },
    });

    if (!expense) {
      throw new NotFoundException({
        errorCode: 'SHARED_EXPENSE_NOT_FOUND',
        message: 'Shared expense not found.',
      });
    }

    if (expense.context === SharedExpenseContext.GROUP && expense.groupId) {
      const groupCtx = await this.authz.assertGroupMembership(
        userId,
        expense.groupId,
        GroupRole.MEMBER,
      );
      if (requireEditPermission) {
        if (groupCtx.isArchived) {
          throw new BadRequestException({
            errorCode: 'GROUP_ARCHIVED',
            message: 'Cannot modify expenses in an archived group.',
          });
        }
        const canEdit =
          expense.createdById === userId ||
          groupCtx.membership.role !== GroupRole.MEMBER ||
          groupCtx.allowMemberExpenseEdit;
        if (!canEdit) {
          throw new ForbiddenException({
            errorCode: 'INSUFFICIENT_EXPENSE_PERMISSION',
            message: 'You do not have permission to edit this expense.',
          });
        }
      }
      return { ...expense, contextKey: `group:${expense.groupId}` };
    }

    // DIRECT expense
    const userKey = `u:${userId}`;
    const isParty =
      expense.createdById === userId ||
      expense.payers.some((p) => p.participantKey === userKey) ||
      expense.splits.some((s) => s.participantKey === userKey);

    if (!isParty) {
      throw new ForbiddenException({
        errorCode: 'NOT_EXPENSE_PARTICIPANT',
        message: 'You do not have access to this shared expense.',
      });
    }

    return {
      ...expense,
      contextKey: `direct:${expense.directPairKey}`,
    };
  }

  /**
   * Adds what the client renders without extra calls: participant display
   * names on payers/splits, the group name, the creator's name and the number
   * of comments.
   */
  async withDisplayData<T extends ReturnType<typeof serializeSharedExpense>>(rows: T[]) {
    if (rows.length === 0) return [];
    const keys = new Set<string>();
    for (const r of rows) {
      for (const p of r.payers) keys.add(p.participantKey);
      for (const sp of r.splits) keys.add(sp.participantKey);
      keys.add(`u:${r.createdById}`);
    }
    const userIds = [...keys].filter((k) => k.startsWith('u:')).map((k) => k.slice(2));
    const guestIds = [...keys].filter((k) => k.startsWith('g:')).map((k) => k.slice(2));
    const groupIds = [...new Set(rows.map((r) => r.groupId).filter((g): g is string => !!g))];
    const [users, guests, groups, comments] = await Promise.all([
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, displayName: true },
          })
        : [],
      guestIds.length
        ? this.prisma.guestIdentity.findMany({
            where: { id: { in: guestIds } },
            select: { id: true, displayName: true },
          })
        : [],
      groupIds.length
        ? this.prisma.expenseGroup.findMany({
            where: { id: { in: groupIds } },
            select: { id: true, name: true },
          })
        : [],
      this.prisma.expenseComment.groupBy({
        by: ['expenseId'],
        where: { expenseId: { in: rows.map((r) => r.id) }, isDeleted: false },
        _count: { _all: true },
      }),
    ]);
    const names = new Map<string, string>();
    for (const u of users) names.set(`u:${u.id}`, u.displayName);
    for (const g of guests) names.set(`g:${g.id}`, g.displayName);
    const groupNames = new Map(groups.map((g) => [g.id, g.name]));
    const commentCounts = new Map(comments.map((c) => [c.expenseId, c._count._all]));
    const nameOf = (key: string) =>
      names.get(key) ?? (key.startsWith('g:') ? 'Guest' : 'Artha User');
    return rows.map((r) => ({
      ...r,
      groupName: r.groupId ? (groupNames.get(r.groupId) ?? null) : null,
      createdByName: nameOf(`u:${r.createdById}`),
      commentCount: commentCounts.get(r.id) ?? 0,
      payers: r.payers.map((p) => ({ ...p, displayName: nameOf(p.participantKey) })),
      splits: r.splits.map((sp) => ({ ...sp, displayName: nameOf(sp.participantKey) })),
    }));
  }

  async getExpense(userId: string, expenseId: string) {
    const expense = await this.loadAuthorizedExpense(userId, expenseId, false);
    const [named] = await this.withDisplayData([serializeSharedExpense(expense)]);
    return named;
  }

  async listGroupExpenses(
    userId: string,
    groupId: string,
    query: ListSharedExpensesQueryDto,
  ) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.MEMBER);
    const limit = query.limit ?? 25;
    const search = query.search?.trim();

    const rows = await this.prisma.sharedExpense.findMany({
      where: {
        groupId,
        isDeleted: false,
        ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
        ...(query.category ? { categoryKey: query.category } : {}),
        ...(query.paidByMemberId
          ? { payers: { some: { participantKey: query.paidByMemberId } } }
          : {}),
        ...(query.from || query.to
          ? {
              expenseDate: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      include: {
        payers: true,
        splits: true,
        items: { include: { allocations: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withDisplayData(slice.map(serializeSharedExpense)),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async listMySharedExpenses(
    userId: string,
    query: ListSharedExpensesQueryDto,
  ) {
    const limit = query.limit ?? 25;
    const userKey = `u:${userId}`;

    const rows = await this.prisma.sharedExpense.findMany({
      where: {
        isDeleted: false,
        ...(query.friendUserId
          ? {
              context: SharedExpenseContext.DIRECT,
              directPairKey: directPairKeyOf(userId, query.friendUserId),
            }
          : {
              OR: [
                { createdById: userId },
                { payers: { some: { participantKey: userKey } } },
                { splits: { some: { participantKey: userKey } } },
              ],
            }),
      },
      include: {
        payers: true,
        splits: true,
        items: { include: { allocations: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: await this.withDisplayData(slice.map(serializeSharedExpense)),
      nextCursor: hasMore ? slice[slice.length - 1].id : null,
      hasMore,
    };
  }

  async updateExpense(
    userId: string,
    expenseId: string,
    dto: UpdateSharedExpenseDto,
  ) {
    const existing = await this.loadAuthorizedExpense(userId, expenseId, true);

    if (existing.isDeleted) {
      throw new BadRequestException({
        errorCode: 'EXPENSE_DELETED',
        message: 'Restore the expense before editing it.',
      });
    }

    if (dto.version !== undefined && dto.version !== existing.version) {
      throw new ConflictException({
        errorCode: 'VERSION_CONFLICT',
        message: 'Expense was modified concurrently. Please refresh and retry.',
      });
    }

    const calc = calculateSplits(toSplitInput(dto));
    assertKindShape(existing.kind, calc);
    const myPayment = await this.personalSync.preparePayment(
      userId,
      dto.myPayment,
      actorDirection(existing.kind, userId, calc.payers),
    );
    let counterpartyUserId: string | null = null;
    if (existing.context === SharedExpenseContext.DIRECT && existing.directPairKey) {
      const [a, b] = existing.directPairKey.split(':');
      counterpartyUserId = a === userId ? b : a;
    }

    await this.validateParticipantsForContext({
      context: existing.context,
      actorId: userId,
      groupId: existing.groupId,
      counterpartyUserId,
      calc,
    });

    const oldNetMap = new Map<
      string,
      { userId: string | null; guestIdentityId: string | null; net: bigint }
    >();
    for (const p of existing.payers) {
      oldNetMap.set(p.participantKey, {
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        net: p.paidAmountMinor,
      });
    }
    for (const s of existing.splits) {
      const cur = oldNetMap.get(s.participantKey);
      if (cur) {
        cur.net -= s.owedAmountMinor;
      } else {
        oldNetMap.set(s.participantKey, {
          userId: s.userId,
          guestIdentityId: s.guestIdentityId,
          net: -s.owedAmountMinor,
        });
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Reverse old ledger impact
      await this.ledger.postEntriesTx(tx, {
        entryType: LedgerEntryType.EXPENSE_REVERSAL,
        context: existing.context,
        contextKey: existing.contextKey,
        groupId: existing.groupId,
        directPairKey: existing.directPairKey,
        expenseId: existing.id,
        actorId: userId,
        currency: existing.currency,
        auditRef: `expense:${existing.id}:v${existing.version}:reversal`,
        items: [...oldNetMap.entries()].map(([participantKey, v]) => ({
          userId: v.userId,
          guestIdentityId: v.guestIdentityId,
          participantKey,
          deltaMinor: -v.net,
        })),
      });

      // 2. Replace payers, splits, items
      await tx.expensePayer.deleteMany({ where: { expenseId: existing.id } });
      await tx.expenseSplit.deleteMany({ where: { expenseId: existing.id } });
      await tx.expenseItem.deleteMany({ where: { expenseId: existing.id } });

      const updated = await tx.sharedExpense.update({
        where: { id: existing.id },
        data: {
          title: dto.title?.trim() ?? existing.title,
          description:
            dto.description !== undefined
              ? dto.description?.trim() || null
              : existing.description,
          notes:
            dto.notes !== undefined
              ? dto.notes?.trim() || null
              : existing.notes,
          expenseDate: dto.expenseDate
            ? new Date(dto.expenseDate)
            : existing.expenseDate,
          categoryKey:
            dto.categoryKey !== undefined
              ? dto.categoryKey?.trim() || null
              : existing.categoryKey,
          totalAmountMinor: calc.totalAmountMinor,
          splitMethod: calc.splitMethod,
          additionalChargeAllocation: calc.additionalChargeAllocation,
          taxMinor: calc.taxMinor,
          tipMinor: calc.tipMinor,
          serviceChargeMinor: calc.serviceChargeMinor,
          discountMinor: calc.discountMinor,
          version: { increment: 1 },
          payers: {
            create: calc.payers.map((p) => ({
              userId: p.userId,
              guestIdentityId: p.guestIdentityId,
              participantKey: p.participantKey,
              paidAmountMinor: p.paidAmountMinor,
            })),
          },
          splits: {
            create: calc.splits.map((s) => ({
              userId: s.userId,
              guestIdentityId: s.guestIdentityId,
              participantKey: s.participantKey,
              owedAmountMinor: s.owedAmountMinor,
              exactAmountMinor: s.exactAmountMinor,
              percentageScaled: s.percentageScaled,
              shares: s.shares,
              adjustmentMinor: s.adjustmentMinor,
            })),
          },
          items: {
            create: calc.items.map((item) => ({
              name: item.name,
              unitPriceMinor: item.unitPriceMinor,
              quantity: item.quantity,
              totalPriceMinor: item.totalPriceMinor,
              sortOrder: item.sortOrder,
              allocations: {
                create: item.allocations.map((a) => ({
                  userId: a.userId,
                  guestIdentityId: a.guestIdentityId,
                  participantKey: a.participantKey,
                  shares: a.shares,
                  allocatedMinor: a.allocatedMinor,
                })),
              },
            })),
          },
        },
        include: {
          payers: true,
          splits: true,
          items: { include: { allocations: true } },
        },
      });

      // 3. Post replacement ledger entries
      await this.ledger.postEntriesTx(tx, {
        entryType: LedgerEntryType.EXPENSE_REPLACEMENT,
        context: existing.context,
        contextKey: existing.contextKey,
        groupId: existing.groupId,
        directPairKey: existing.directPairKey,
        expenseId: existing.id,
        actorId: userId,
        currency: existing.currency,
        auditRef: `expense:${existing.id}:v${updated.version}:replacement`,
        items: calc.netPositions.map((n) => ({
          userId: n.userId,
          guestIdentityId: n.guestIdentityId,
          participantKey: n.participantKey,
          deltaMinor: n.netPositionMinor,
        })),
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.EXPENSE_UPDATED,
          actorId: userId,
          groupId: existing.groupId,
          expenseId: existing.id,
          summary: `Updated expense "${updated.title}"`,
        },
      });

      return serializeSharedExpense(updated);
    });
    await this.personalSync.syncExpenseSafely(expenseId, {
      userId,
      payment: myPayment,
    });
    return result;
  }

  async deleteExpense(userId: string, expenseId: string) {
    const existing = await this.loadAuthorizedExpense(userId, expenseId, true);
    if (existing.isDeleted) {
      return serializeSharedExpense(existing);
    }

    const oldNetMap = new Map<
      string,
      { userId: string | null; guestIdentityId: string | null; net: bigint }
    >();
    for (const p of existing.payers) {
      oldNetMap.set(p.participantKey, {
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        net: p.paidAmountMinor,
      });
    }
    for (const s of existing.splits) {
      const cur = oldNetMap.get(s.participantKey);
      if (cur) {
        cur.net -= s.owedAmountMinor;
      } else {
        oldNetMap.set(s.participantKey, {
          userId: s.userId,
          guestIdentityId: s.guestIdentityId,
          net: -s.owedAmountMinor,
        });
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await this.ledger.postEntriesTx(tx, {
        entryType: LedgerEntryType.EXPENSE_REVERSAL,
        context: existing.context,
        contextKey: existing.contextKey,
        groupId: existing.groupId,
        directPairKey: existing.directPairKey,
        expenseId: existing.id,
        actorId: userId,
        currency: existing.currency,
        auditRef: `expense:${existing.id}:v${existing.version}:delete`,
        items: [...oldNetMap.entries()].map(([participantKey, v]) => ({
          userId: v.userId,
          guestIdentityId: v.guestIdentityId,
          participantKey,
          deltaMinor: -v.net,
        })),
      });

      const updated = await tx.sharedExpense.update({
        where: { id: existing.id },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
          deletedById: userId,
          version: { increment: 1 },
        },
        include: {
          payers: true,
          splits: true,
          items: { include: { allocations: true } },
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.EXPENSE_DELETED,
          actorId: userId,
          groupId: existing.groupId,
          expenseId: existing.id,
          summary: `Deleted expense "${existing.title}"`,
        },
      });

      return serializeSharedExpense(updated);
    });
    await this.personalSync.syncExpenseSafely(expenseId);
    return result;
  }

  async restoreExpense(userId: string, expenseId: string) {
    const existing = await this.loadAuthorizedExpense(userId, expenseId, true);
    if (!existing.isDeleted) {
      return serializeSharedExpense(existing);
    }

    const netMap = new Map<
      string,
      { userId: string | null; guestIdentityId: string | null; net: bigint }
    >();
    for (const p of existing.payers) {
      netMap.set(p.participantKey, {
        userId: p.userId,
        guestIdentityId: p.guestIdentityId,
        net: p.paidAmountMinor,
      });
    }
    for (const s of existing.splits) {
      const cur = netMap.get(s.participantKey);
      if (cur) {
        cur.net -= s.owedAmountMinor;
      } else {
        netMap.set(s.participantKey, {
          userId: s.userId,
          guestIdentityId: s.guestIdentityId,
          net: -s.owedAmountMinor,
        });
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await this.ledger.postEntriesTx(tx, {
        entryType: LedgerEntryType.EXPENSE_POSTING,
        context: existing.context,
        contextKey: existing.contextKey,
        groupId: existing.groupId,
        directPairKey: existing.directPairKey,
        expenseId: existing.id,
        actorId: userId,
        currency: existing.currency,
        auditRef: `expense:${existing.id}:v${existing.version}:restore`,
        items: [...netMap.entries()].map(([participantKey, v]) => ({
          userId: v.userId,
          guestIdentityId: v.guestIdentityId,
          participantKey,
          deltaMinor: v.net,
        })),
      });

      const updated = await tx.sharedExpense.update({
        where: { id: existing.id },
        data: {
          isDeleted: false,
          deletedAt: null,
          deletedById: null,
          version: { increment: 1 },
        },
        include: {
          payers: true,
          splits: true,
          items: { include: { allocations: true } },
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.EXPENSE_RESTORED,
          actorId: userId,
          groupId: existing.groupId,
          expenseId: existing.id,
          summary: `Restored expense "${existing.title}"`,
        },
      });

      return serializeSharedExpense(updated);
    });
    await this.personalSync.syncExpenseSafely(expenseId);
    return result;
  }

  async duplicateExpense(
    userId: string,
    expenseId: string,
    idempotencyKey?: string,
  ) {
    const existing = await this.loadAuthorizedExpense(userId, expenseId, false);
    let counterpartyUserId: string | undefined;
    if (existing.context === SharedExpenseContext.DIRECT && existing.directPairKey) {
      const [a, b] = existing.directPairKey.split(':');
      counterpartyUserId = a === userId ? b : a;
    }

    const dto: CreateSharedExpenseDto = {
      context: existing.context,
      groupId: existing.groupId ?? undefined,
      counterpartyUserId,
      title: existing.title,
      description: existing.description ?? undefined,
      notes: existing.notes ?? undefined,
      currency: existing.currency,
      expenseDate: new Date().toISOString(),
      categoryKey: existing.categoryKey ?? undefined,
      totalAmountMinor: existing.totalAmountMinor,
      splitMethod: existing.splitMethod,
      additionalChargeAllocation: existing.additionalChargeAllocation,
      taxMinor: existing.taxMinor,
      tipMinor: existing.tipMinor,
      serviceChargeMinor: existing.serviceChargeMinor,
      discountMinor: existing.discountMinor,
      payers: existing.payers.map((p) => ({
        userId: p.userId ?? undefined,
        guestIdentityId: p.guestIdentityId ?? undefined,
        paidAmountMinor: p.paidAmountMinor,
      })),
      participants: existing.splits.map((s) => ({
        userId: s.userId ?? undefined,
        guestIdentityId: s.guestIdentityId ?? undefined,
        exactAmountMinor: s.exactAmountMinor ?? undefined,
        percentageScaled: s.percentageScaled ?? undefined,
        shares: s.shares ?? undefined,
        adjustmentMinor: s.adjustmentMinor ?? undefined,
      })),
      items:
        existing.items.length > 0
          ? existing.items.map((item) => ({
              name: item.name,
              unitPriceMinor: item.unitPriceMinor,
              quantity: item.quantity,
              totalPriceMinor: item.totalPriceMinor,
              allocations: item.allocations.map((a) => ({
                userId: a.userId ?? undefined,
                guestIdentityId: a.guestIdentityId ?? undefined,
                shares: a.shares,
              })),
            }))
          : undefined,
    };

    return this.createExpense(userId, dto, idempotencyKey);
  }
}
