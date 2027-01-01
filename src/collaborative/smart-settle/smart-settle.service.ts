import { PersonalSyncService } from '../pet/personal-sync.service';
import { createHash, randomUUID } from 'node:crypto';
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
  PaymentMethod,
  Prisma,
  SettlementStatus,
  SharedExpenseContext,
  SmartSettleApprovalStatus,
  SmartSettleEdgeStatus,
  SmartSettlePlanStatus,
  SmartSettleScopeType,
} from '@prisma/client';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { normalizeCurrencyCode } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { directPairKeyOf, SocialService } from '../../social/social.service';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';
import { derivePairwiseEdges } from '../balances/pairwise-obligations';
import { postContextSettlementTx } from '../settlements/post-context-settlement';
import { SettlementsService } from '../settlements/settlements.service';
import {
  AuthorizeSmartSettlePlanDto,
  CreateSmartSettlePlanDto,
  RecordSmartSettlePaymentDto,
  SmartSettlePreviewDto,
  SmartSettleSimulateDto,
} from './dto/smart-settle.dto';
import {
  EngineObligationInput,
  EngineOptimizationResult,
  EngineParticipant,
  runDebtOptimization,
} from './optimization-engine';
import { RouteLeg, sliceRoutes, TransferRoute } from './settlement-solver';

const PLAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class SmartSettleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly socialService: SocialService,
    private readonly ledger: CollaborativeLedgerService,
    private readonly settlementsService: SettlementsService,
    private readonly idempotency: IdempotencyService,
    private readonly personalSync: PersonalSyncService,
  ) {}

  private async resolveScopeAndObligations(
    userId: string,
    dto: SmartSettlePreviewDto,
    options: { excludeSettlementIds?: Set<string> } = {},
  ): Promise<{
    scopeType: SmartSettleScopeType;
    scopeLabel: string;
    groupIds: string[];
    friendUserId: string | null;
    currency: string;
    participants: EngineParticipant[];
    obligations: EngineObligationInput[];
    sourceRevisionHash: string;
    contextLabels: Record<string, string>;
  }> {
    const currency = normalizeCurrencyCode(dto.currency);
    let groupIds: string[] = [];
    let friendUserId: string | null = null;
    let scopeLabel = 'Group Optimization';

    if (dto.scopeType === SmartSettleScopeType.GROUP) {
      if (!dto.groupId) {
        throw new BadRequestException({
          errorCode: 'GROUP_ID_REQUIRED',
          message: 'groupId is required for GROUP scope.',
        });
      }
      const group = await this.authz.assertGroupMembership(
        userId,
        dto.groupId,
        GroupRole.MEMBER,
      );
      groupIds = [dto.groupId];
      scopeLabel = group.name;
    } else if (dto.scopeType === SmartSettleScopeType.FRIEND_DIRECT) {
      if (!dto.friendUserId || dto.friendUserId === userId) {
        throw new BadRequestException({
          errorCode: 'FRIEND_USER_ID_REQUIRED',
          message: 'A distinct friendUserId is required for FRIEND_DIRECT scope.',
        });
      }
      if (
        await this.socialService.isBlockedEitherWay(userId, dto.friendUserId)
      ) {
        throw new ForbiddenException({
          errorCode: 'USER_BLOCKED',
          message: 'Cannot optimize balances with a blocked user.',
        });
      }
      friendUserId = dto.friendUserId;
      scopeLabel = 'Direct Friend Balance';
    } else {
      // SELECTED_GROUPS or CROSS_GROUP
      if (dto.groupIds && dto.groupIds.length > 0) {
        for (const gid of dto.groupIds) {
          await this.authz.assertGroupMembership(
            userId,
            gid,
            GroupRole.MEMBER,
          );
        }
        groupIds = [...new Set(dto.groupIds)];
      } else {
        const memberships = await this.prisma.expenseGroupMember.findMany({
          where: {
            userId,
            status: GroupMemberStatus.ACTIVE,
            group: { deletedAt: null, isArchived: false },
          },
          select: { groupId: true },
        });
        groupIds = memberships.map((m) => m.groupId);
      }
      scopeLabel =
        dto.scopeType === SmartSettleScopeType.CROSS_GROUP
          ? 'Cross-Group Optimization'
          : `${groupIds.length} Selected Groups`;
    }

    // Load active expenses & completed settlements in scope
    const whereExpense: Prisma.SharedExpenseWhereInput = {
      isDeleted: false,
      currency,
      ...(dto.scopeType === SmartSettleScopeType.FRIEND_DIRECT
        ? {
            context: SharedExpenseContext.DIRECT,
            directPairKey: directPairKeyOf(userId, friendUserId!),
          }
        : {
            context: SharedExpenseContext.GROUP,
            groupId: { in: groupIds.length > 0 ? groupIds : ['00000000-0000-0000-0000-000000000000'] },
          }),
    };

    const whereSettlement: Prisma.SettlementWhereInput = {
      status: SettlementStatus.COMPLETED,
      currency,
      ...(dto.scopeType === SmartSettleScopeType.FRIEND_DIRECT
        ? {
            context: SharedExpenseContext.DIRECT,
            directPairKey: directPairKeyOf(userId, friendUserId!),
          }
        : {
            context: SharedExpenseContext.GROUP,
            groupId: { in: groupIds.length > 0 ? groupIds : ['00000000-0000-0000-0000-000000000000'] },
          }),
    };

    const [expenses, settlements] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: whereExpense,
        include: { payers: true, splits: true },
        orderBy: [{ expenseDate: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.settlement.findMany({
        where: whereSettlement,
        orderBy: [{ settledAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    // Derive pairwise obligations from expenses & apply settlements
    const revisionParts: string[] = [];
    for (const exp of expenses) revisionParts.push(`E:${exp.id}:${exp.version}`);
    for (const st of settlements) {
      // A plan's own bookings are excluded from its staleness fingerprint, so
      // recording plan payments does not make the plan look outdated.
      if (!options.excludeSettlementIds?.has(st.id)) {
        revisionParts.push(`S:${st.id}:${st.version}`);
      }
    }
    const { edges: edgeAccum, participantKeys } = derivePairwiseEdges(
      expenses,
      settlements,
    );

    // Load participant display metadata
    const userIds = [...participantKeys]
      .filter((k) => k.startsWith('u:'))
      .map((k) => k.slice(2));
    const guestIds = [...participantKeys]
      .filter((k) => k.startsWith('g:'))
      .map((k) => k.slice(2));

    const [users, guests] = await Promise.all([
      userIds.length > 0
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, displayName: true, avatarUrl: true },
          })
        : [],
      guestIds.length > 0
        ? this.prisma.guestIdentity.findMany({
            where: { id: { in: guestIds } },
            select: { id: true, displayName: true },
          })
        : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const guestMap = new Map(guests.map((g) => [g.id, g]));

    const participants: EngineParticipant[] = [...participantKeys].map((k) => {
      if (k.startsWith('u:')) {
        const uid = k.slice(2);
        const u = userMap.get(uid);
        return {
          participantKey: k,
          userId: uid,
          guestIdentityId: null,
          displayName: u?.displayName ?? 'Artha User',
          avatarUrl: u?.avatarUrl ?? null,
        };
      }
      const gid = k.slice(2);
      const g = guestMap.get(gid);
      return {
        participantKey: k,
        userId: null,
        guestIdentityId: gid,
        displayName: g?.displayName ?? 'Guest',
        avatarUrl: null,
      };
    });

    const obligations: EngineObligationInput[] = [];
    for (const [edgeKey, val] of edgeAccum.entries()) {
      if (val.amountMinor <= 0n) continue;
      obligations.push({
        obligationId: edgeKey,
        contextKey: val.contextKey,
        fromKey: val.fromKey,
        toKey: val.toKey,
        amountMinor: val.amountMinor,
        supportingExpenseRefs: val.refs,
      });
    }

    const sourceRevisionHash = createHash('sha256')
      .update(revisionParts.sort().join('|') || 'EMPTY')
      .digest('hex');

    const contextLabels: Record<string, string> = {};
    if (groupIds.length > 0) {
      const groups = await this.prisma.expenseGroup.findMany({
        where: { id: { in: groupIds } },
        select: { id: true, name: true },
      });
      for (const g of groups) contextLabels[`group:${g.id}`] = g.name;
    }
    for (const o of obligations) {
      if (o.contextKey.startsWith('direct:') && !contextLabels[o.contextKey]) {
        contextLabels[o.contextKey] = 'Direct balance';
      }
    }

    return {
      scopeType: dto.scopeType,
      scopeLabel,
      groupIds,
      friendUserId,
      currency,
      participants,
      obligations,
      sourceRevisionHash,
      contextLabels,
    };
  }

  private toPlanView(params: {
    id: string;
    version: number;
    status: SmartSettlePlanStatus;
    scopeType: SmartSettleScopeType;
    scopeLabel: string;
    currency: string;
    isStale: boolean;
    invalidationReason: string | null;
    expiresAt: Date | null;
    strategy: string;
    nettingAppliedAt: Date | null;
    engine: Omit<EngineOptimizationResult, 'allocationsByEdgeId'>;
    approvals: Array<{
      userId: string;
      displayName: string;
      status: SmartSettleApprovalStatus;
      respondedAt: Date | null;
    }>;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: params.id,
      version: params.version,
      status: params.status,
      scopeType: params.scopeType,
      scopeLabel: params.scopeLabel,
      currency: params.currency,
      isStale: params.isStale,
      invalidationReason: params.invalidationReason,
      expiresAt: params.expiresAt?.toISOString() ?? null,
      algorithmVersion: params.engine.algorithmVersion,
      strategy: params.strategy,
      metrics: params.engine.metrics,
      nodes: params.engine.nodes,
      originalEdges: params.engine.originalEdges,
      optimizedEdges: params.engine.optimizedEdges.map((e) => ({
        ...e,
        relationship: e.explanation?.relationship ?? null,
        bookings: e.explanation?.bookings ?? [],
      })),
      circularCycles: params.engine.circularCycles,
      nettingEntries: params.engine.nettingEntries,
      nettingAppliedAt: params.nettingAppliedAt?.toISOString() ?? null,
      transformationSteps: params.engine.transformationSteps,
      approvals: params.approvals.map((a) => ({
        userId: a.userId,
        displayName: a.displayName,
        status: a.status,
        respondedAt: a.respondedAt?.toISOString() ?? null,
      })),
      createdAt: params.createdAt.toISOString(),
      updatedAt: params.updatedAt.toISOString(),
    };
  }

  async preview(userId: string, dto: SmartSettlePreviewDto) {
    const scope = await this.resolveScopeAndObligations(userId, dto);
    const result = runDebtOptimization({ ...scope, strategy: dto.strategy });
    const now = new Date();
    return this.toPlanView({
      id: 'preview',
      version: 1,
      status: SmartSettlePlanStatus.PREVIEW,
      scopeType: scope.scopeType,
      scopeLabel: scope.scopeLabel,
      currency: scope.currency,
      isStale: false,
      invalidationReason: null,
      expiresAt: null,
      strategy: result.metrics.strategy,
      nettingAppliedAt: null,
      engine: result,
      approvals: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  async simulate(userId: string, dto: SmartSettleSimulateDto) {
    const plan = await this.preview(userId, dto);
    const nodeNet = new Map<string, bigint>();
    const nodeName = new Map<string, string>();
    for (const n of plan.nodes) {
      nodeNet.set(n.memberId, BigInt(n.netBalanceMinor));
      nodeName.set(n.memberId, n.displayName);
    }

    for (const hp of dto.hypotheticalPayments) {
      const edge = plan.optimizedEdges.find((e) => e.id === hp.edgeId);
      if (!edge) {
        throw new BadRequestException({
          errorCode: 'EDGE_NOT_FOUND',
          message: `Optimized edge ${hp.edgeId} not found in plan.`,
        });
      }
      const edgeRem = BigInt(edge.remainingAmountMinor);
      const payAmt = hp.amountMinor > edgeRem ? edgeRem : hp.amountMinor;
      edge.remainingAmountMinor = minorToString(edgeRem - payAmt);
      nodeNet.set(edge.fromMemberId, (nodeNet.get(edge.fromMemberId) ?? 0n) + payAmt);
      nodeNet.set(edge.toMemberId, (nodeNet.get(edge.toMemberId) ?? 0n) - payAmt);
    }

    const simulatedRemainingMovement = plan.optimizedEdges.reduce(
      (acc, e) => acc + BigInt(e.remainingAmountMinor),
      0n,
    );

    return {
      plan,
      simulatedRemainingBalances: [...nodeNet.entries()].map(
        ([memberId, net]) => ({
          memberId,
          displayName: nodeName.get(memberId) ?? memberId,
          remainingNetMinor: minorToString(net),
        }),
      ),
      simulatedRemainingMovementMinor: minorToString(
        simulatedRemainingMovement,
      ),
    };
  }

  async createPlan(
    userId: string,
    actorName: string,
    dto: CreateSmartSettlePlanDto,
  ) {
    const scope = await this.resolveScopeAndObligations(userId, dto);
    const engine = runDebtOptimization({ ...scope, strategy: dto.strategy });

    const { result } = await this.idempotency.execute({
      userId,
      operation: 'SMART_SETTLE_PLAN_CREATE',
      idempotencyKey: dto.clientRequestId,
      payload: {
        scopeType: dto.scopeType,
        groupId: dto.groupId,
        groupIds: dto.groupIds,
        friendUserId: dto.friendUserId,
        currency: scope.currency,
        strategy: engine.metrics.strategy,
      },
      run: async (tx) => {
        const snapshotPayload = {
          nodes: engine.nodes,
          originalEdges: engine.originalEdges,
          circularCycles: engine.circularCycles,
          nettingEntries: engine.nettingEntries,
          transformationSteps: engine.transformationSteps,
          metrics: engine.metrics,
        };
        const snapshotHash = createHash('sha256')
          .update(JSON.stringify(snapshotPayload))
          .digest('hex');

        // Affected registered users require approval (creator auto-approved)
        const affectedUserIds = new Set<string>();
        for (const e of engine.optimizedEdges) {
          if (e.fromUserId) affectedUserIds.add(e.fromUserId);
          if (e.toUserId) affectedUserIds.add(e.toUserId);
          // Bridged members' group balances change too: they must consent.
          for (const r of e.explanation?.routes ?? []) {
            for (const l of r.legs) {
              for (const k of [l.fromKey, l.toKey]) {
                if (k.startsWith('u:')) affectedUserIds.add(k.slice(2));
              }
            }
          }
        }
        for (const n of engine.nettingEntries) {
          for (const uid of n.participantUserIds) affectedUserIds.add(uid);
        }
        if (affectedUserIds.size === 0) {
          affectedUserIds.add(userId);
        }

        const participantUsers = await tx.user.findMany({
          where: { id: { in: [...affectedUserIds] } },
          select: { id: true, displayName: true },
        });
        const nameMap = new Map(
          participantUsers.map((u) => [u.id, u.displayName]),
        );

        const allApproved =
          affectedUserIds.size === 1 && affectedUserIds.has(userId);
        const initialStatus =
          engine.optimizedEdges.length === 0 && engine.nettingEntries.length === 0
            ? SmartSettlePlanStatus.COMPLETED
            : allApproved
              ? SmartSettlePlanStatus.READY
              : SmartSettlePlanStatus.PENDING_AUTHORIZATION;

        const plan = await tx.debtOptimizationPlan.create({
          data: {
            status: initialStatus,
            scopeType: scope.scopeType,
            scopeLabel: scope.scopeLabel,
            groupIds: scope.groupIds,
            friendUserId: scope.friendUserId,
            currency: scope.currency,
            algorithmVersion: engine.algorithmVersion,
            strategy: engine.metrics.strategy,
            sourceRevisionHash: scope.sourceRevisionHash,
            snapshotHash,
            createdById: userId,
            expiresAt: new Date(Date.now() + PLAN_TTL_MS),
            snapshotPayload: snapshotPayload as unknown as Prisma.InputJsonValue,
            approvals: {
              create: [...affectedUserIds].map((uid) => ({
                userId: uid,
                displayName: nameMap.get(uid) ?? 'Artha User',
                status:
                  uid === userId
                    ? SmartSettleApprovalStatus.APPROVED
                    : SmartSettleApprovalStatus.PENDING,
                respondedAt: uid === userId ? new Date() : null,
              })),
            },
            auditEvents: {
              create: {
                action: 'PLAN_CREATED',
                actorId: userId,
                actorDisplayName: actorName,
                details: `Created Smart Settle plan (${engine.metrics.originalTransferCount} obligations -> ${engine.metrics.optimizedTransferCount} payments, ${engine.metrics.optimality === 'OPTIMAL' ? 'proven minimal' : 'best found'}${engine.nettingEntries.length > 0 ? `, ${engine.nettingEntries.length} zero-cash netting cycle(s)` : ''}).`,
              },
            },
          },
          include: { approvals: true },
        });

        for (const edge of engine.optimizedEdges) {
          const allocs = engine.allocationsByEdgeId.get(edge.id) ?? [];
          await tx.optimizedPaymentInstruction.create({
            data: {
              planId: plan.id,
              edgeId: edge.id,
              fromParticipantKey: edge.fromMemberId,
              fromUserId: edge.fromUserId,
              fromGuestId: edge.fromMemberId.startsWith('g:')
                ? edge.fromMemberId.slice(2)
                : null,
              fromDisplayName: edge.fromDisplayName,
              toParticipantKey: edge.toMemberId,
              toUserId: edge.toUserId,
              toGuestId: edge.toMemberId.startsWith('g:')
                ? edge.toMemberId.slice(2)
                : null,
              toDisplayName: edge.toDisplayName,
              amountMinor: BigInt(edge.amountMinor),
              remainingAmountMinor: BigInt(edge.remainingAmountMinor),
              currency: edge.currency,
              status: allApproved
                ? SmartSettleEdgeStatus.AUTHORIZED
                : SmartSettleEdgeStatus.PROPOSED,
              explanationPayload:
                edge.explanation as unknown as Prisma.InputJsonValue,
              supportingObligationIds: edge.supportingObligationIds,
              allocations: {
                create: allocs.map((a) => ({
                  obligationId: a.obligationId,
                  contextKey: a.contextKey,
                  fromParticipantKey: a.fromParticipantKey,
                  toParticipantKey: a.toParticipantKey,
                  originalObligationMinor: a.originalObligationMinor,
                  allocatedMinor: a.allocatedMinor,
                  remainingAfterMinor: a.remainingAfterMinor,
                })),
              },
            },
          });
        }

        return plan.id;
      },
    });

    return this.getPlan(userId, result);
  }

  private async loadPlanAndCheckAccess(userId: string, planId: string) {
    const plan = await this.prisma.debtOptimizationPlan.findUnique({
      where: { id: planId },
      include: {
        instructions: { orderBy: { edgeId: 'asc' } },
        approvals: true,
      },
    });

    if (!plan) {
      throw new NotFoundException({
        errorCode: 'SMART_SETTLE_PLAN_NOT_FOUND',
        message: 'Smart Settle plan not found.',
      });
    }

    const isParticipant =
      plan.createdById === userId ||
      plan.approvals.some((a) => a.userId === userId) ||
      plan.instructions.some(
        (i) => i.fromUserId === userId || i.toUserId === userId,
      );

    if (!isParticipant) {
      if (plan.groupIds.length > 0) {
        await this.authz.assertGroupMembership(
          userId,
          plan.groupIds[0],
          GroupRole.MEMBER,
        );
      } else {
        throw new ForbiddenException({
          errorCode: 'FORBIDDEN_SMART_SETTLE_PLAN',
          message: 'You do not have access to this Smart Settle plan.',
        });
      }
    }

    return plan;
  }

  private static readonly ACTIVE_STATUSES: SmartSettlePlanStatus[] = [
    SmartSettlePlanStatus.PENDING_AUTHORIZATION,
    SmartSettlePlanStatus.READY,
    SmartSettlePlanStatus.IN_PROGRESS,
    SmartSettlePlanStatus.PARTIALLY_COMPLETED,
  ];

  private static readonly EXECUTABLE_STATUSES: SmartSettlePlanStatus[] = [
    SmartSettlePlanStatus.READY,
    SmartSettlePlanStatus.IN_PROGRESS,
    SmartSettlePlanStatus.PARTIALLY_COMPLETED,
  ];

  /**
   * A plan is stale when expenses or settlements in its scope changed for any
   * reason other than the plan's own bookings. Checked across the whole active
   * lifecycle (not just while pending) so a READY plan is never executed
   * against balances it was not computed from.
   */
  private async computeStaleness(
    plan: Awaited<ReturnType<SmartSettleService['loadPlanAndCheckAccess']>>,
  ): Promise<string | null> {
    if (!SmartSettleService.ACTIVE_STATUSES.includes(plan.status)) return null;
    if (plan.expiresAt && plan.expiresAt.getTime() < Date.now()) {
      return 'This plan expired. Refresh to compute a new one.';
    }
    const links = await this.prisma.smartSettlePaymentLink.findMany({
      where: { planId: plan.id },
      select: { settlementId: true },
    });
    const exclude = new Set([
      ...links.map((l) => l.settlementId),
      ...plan.nettingSettlementIds,
    ]);
    // Rebuild the scope as the plan's creator: the scope (and, for direct
    // plans, the pair key) is defined from their perspective, not the viewer's.
    let currentScope: Awaited<ReturnType<SmartSettleService['resolveScopeAndObligations']>>;
    try {
      currentScope = await this.resolveScopeAndObligations(
      plan.createdById,
      {
        scopeType: plan.scopeType,
        groupId: plan.groupIds[0],
        groupIds: plan.groupIds,
        friendUserId: plan.friendUserId ?? undefined,
        currency: plan.currency,
      },
      { excludeSettlementIds: exclude },
    );
    } catch {
      return 'The plan creator no longer has access to every group in this plan.';
    }
    return currentScope.sourceRevisionHash !== plan.sourceRevisionHash
      ? 'Underlying expenses or settlements changed since this plan was generated.'
      : null;
  }

  activePlans(userId: string) {
    return this.prisma.debtOptimizationPlan.findMany({
      where: {
        status: { in: ['PENDING_AUTHORIZATION', 'READY', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'] },
        OR: [
          { createdById: userId },
          { approvals: { some: { userId } } },
          { instructions: { some: { OR: [{ fromUserId: userId }, { toUserId: userId }] } } },
        ],
      },
      select: { id: true, scopeLabel: true, status: true, currency: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 30,
    });
  }

  async getPlan(userId: string, planId: string) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    const snap = plan.snapshotPayload as unknown as {
      nodes: EngineOptimizationResult['nodes'];
      originalEdges: EngineOptimizationResult['originalEdges'];
      circularCycles: EngineOptimizationResult['circularCycles'];
      nettingEntries?: EngineOptimizationResult['nettingEntries'];
      transformationSteps: EngineOptimizationResult['transformationSteps'];
      metrics: EngineOptimizationResult['metrics'];
    };

    const staleReason = await this.computeStaleness(plan);
    const isStale = staleReason !== null;
    const invalidationReason = plan.invalidationReason ?? staleReason;

    const pendingLinks = await this.prisma.smartSettlePaymentLink.findMany({
      where: { planId: plan.id, confirmed: false },
      orderBy: { createdAt: 'asc' },
    });
    const pendingByInstruction = new Map<
      string,
      Array<{ settlementId: string; amountMinor: string; recordedAt: string }>
    >();
    const seenBatches = new Set<string>();
    for (const l of pendingLinks) {
      const batch = l.batchId ?? l.id;
      if (seenBatches.has(batch)) continue; // any settlement of a batch confirms the batch
      seenBatches.add(batch);
      const list = pendingByInstruction.get(l.instructionId) ?? [];
      list.push({
        settlementId: l.settlementId,
        amountMinor: minorToString(l.amountMinor),
        recordedAt: l.createdAt.toISOString(),
      });
      pendingByInstruction.set(l.instructionId, list);
    }

    const optimizedEdges = plan.instructions.map((inst) => ({
      pendingConfirmations: pendingByInstruction.get(inst.id) ?? [],
      id: inst.edgeId,
      fromMemberId: inst.fromParticipantKey,
      fromUserId: inst.fromUserId,
      fromDisplayName: inst.fromDisplayName,
      toMemberId: inst.toParticipantKey,
      toUserId: inst.toUserId,
      toDisplayName: inst.toDisplayName,
      amountMinor: minorToString(inst.amountMinor),
      remainingAmountMinor: minorToString(inst.remainingAmountMinor),
      currency: inst.currency,
      isOptimized: true,
      status: inst.status,
      supportingObligationIds: inst.supportingObligationIds,
      explanation:
        inst.explanationPayload as unknown as EngineOptimizationResult['optimizedEdges'][0]['explanation'],
    }));

    return this.toPlanView({
      id: plan.id,
      version: plan.version,
      status: plan.status,
      scopeType: plan.scopeType,
      scopeLabel: plan.scopeLabel,
      currency: plan.currency,
      isStale,
      invalidationReason,
      expiresAt: plan.expiresAt,
      strategy: plan.strategy,
      nettingAppliedAt: plan.nettingAppliedAt,
      engine: {
        algorithmVersion: plan.algorithmVersion,
        scopeType: plan.scopeType,
        scopeLabel: plan.scopeLabel,
        currency: plan.currency,
        status: plan.status,
        nodes: snap.nodes,
        originalEdges: snap.originalEdges,
        optimizedEdges,
        circularCycles: snap.circularCycles,
        nettingEntries: snap.nettingEntries ?? [],
        transformationSteps: snap.transformationSteps,
        metrics: snap.metrics,
      },
      approvals: plan.approvals,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    });
  }

  async authorizePlan(
    userId: string,
    actorName: string,
    planId: string,
    dto: AuthorizeSmartSettlePlanDto,
  ) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    if (
      plan.status !== SmartSettlePlanStatus.PENDING_AUTHORIZATION &&
      plan.status !== SmartSettlePlanStatus.READY
    ) {
      throw new BadRequestException({
        errorCode: 'INVALID_PLAN_STATE',
        message: `Cannot authorize a plan in ${plan.status} state.`,
      });
    }

    const approval = plan.approvals.find((a) => a.userId === userId);
    if (!approval) {
      throw new ForbiddenException({
        errorCode: 'NOT_PLAN_APPROVER',
        message: 'Only affected participants can authorize this plan.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.settlementPlanApproval.update({
        where: { id: approval.id },
        data: {
          status: dto.approve
            ? SmartSettleApprovalStatus.APPROVED
            : SmartSettleApprovalStatus.REJECTED,
          comment: dto.comment?.trim() || null,
          respondedAt: new Date(),
        },
      });

      if (!dto.approve) {
        await tx.debtOptimizationPlan.update({
          where: { id: planId },
          data: {
            status: SmartSettlePlanStatus.CANCELLED,
            invalidationReason: dto.comment?.trim() || 'Rejected by participant',
            version: { increment: 1 },
          },
        });
        await tx.optimizationAuditEvent.create({
          data: {
            planId,
            action: 'PLAN_REJECTED',
            actorId: userId,
            actorDisplayName: actorName,
            details: dto.comment?.trim() || 'Participant rejected the plan.',
          },
        });
        return;
      }

      const remainingPending = await tx.settlementPlanApproval.count({
        where: {
          planId,
          status: { not: SmartSettleApprovalStatus.APPROVED },
        },
      });

      if (remainingPending === 0) {
        await tx.debtOptimizationPlan.update({
          where: { id: planId },
          data: {
            status: SmartSettlePlanStatus.READY,
            version: { increment: 1 },
          },
        });
        await tx.optimizedPaymentInstruction.updateMany({
          where: { planId, status: SmartSettleEdgeStatus.PROPOSED },
          data: { status: SmartSettleEdgeStatus.AUTHORIZED },
        });
      }

      await tx.optimizationAuditEvent.create({
        data: {
          planId,
          action: 'PLAN_APPROVED',
          actorId: userId,
          actorDisplayName: actorName,
          details:
            remainingPending === 0
              ? 'All affected participants approved. Plan is READY.'
              : 'Participant approved the plan.',
        },
      });
    });

    return this.getPlan(userId, planId);
  }

  async cancelPlan(
    userId: string,
    actorName: string,
    planId: string,
    reason?: string,
  ) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    if (plan.status === SmartSettlePlanStatus.COMPLETED) {
      throw new BadRequestException({
        errorCode: 'PLAN_ALREADY_COMPLETED',
        message: 'Completed plans cannot be cancelled.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.debtOptimizationPlan.update({
        where: { id: planId },
        data: {
          status: SmartSettlePlanStatus.CANCELLED,
          invalidationReason: reason?.trim() || 'Cancelled by user',
          version: { increment: 1 },
        },
      });
      await tx.optimizationAuditEvent.create({
        data: {
          planId,
          action: 'PLAN_CANCELLED',
          actorId: userId,
          actorDisplayName: actorName,
          details: reason?.trim() || 'Plan cancelled.',
        },
      });
    });

    return this.getPlan(userId, planId);
  }

  /** An authorized plan can reroute a debt to a different payee. */
  async assertUnplannedBalance(
    creditorId: string,
    debtorId: string,
    currency: string,
    groups: (string | null)[],
  ) {
    const groupIds = groups.filter((id): id is string => !!id);
    const candidates = await this.prisma.debtOptimizationPlan.findMany({
      where: {
        currency,
        status: { in: SmartSettleService.EXECUTABLE_STATUSES },
        AND: [creditorId, debtorId].map(userId => ({ approvals: { some: { userId } } })),
        OR: [
          { groupIds: { hasSome: groupIds } },
          ...(groups.includes(null) ? [{ scopeType: SmartSettleScopeType.FRIEND_DIRECT }] : []),
        ],
      },
      select: { id: true },
    });
    for (const { id } of candidates) {
      const plan = await this.loadPlanAndCheckAccess(creditorId, id);
      if (SmartSettleService.EXECUTABLE_STATUSES.includes(plan.status) &&
          !(await this.computeStaleness(plan))) {
        throw new ConflictException({
          errorCode: 'USE_AUTHORIZED_PLAN',
          message: 'Open Smart Settle and view your active plans for the current payee and amount.',
        });
      }
    }
  }

  async payableEdge(userId:string,planId:string,edgeId:string){
    const plan=await this.loadPlanAndCheckAccess(userId,planId);
    await this.assertExecutable(userId,plan);
    const edge=plan.instructions.find(i=>i.edgeId===edgeId && i.toUserId===userId);
    if(!edge) throw new ForbiddenException('Invalid settlement recipient');
    return {edge,label:plan.scopeLabel};
  }

  private async assertExecutable(
    userId: string,
    plan: Awaited<ReturnType<SmartSettleService['loadPlanAndCheckAccess']>>,
  ) {
    if (!SmartSettleService.EXECUTABLE_STATUSES.includes(plan.status)) {
      throw new BadRequestException({
        errorCode:
          plan.status === SmartSettlePlanStatus.PENDING_AUTHORIZATION
            ? 'PLAN_NOT_AUTHORIZED'
            : 'PLAN_NOT_EXECUTABLE',
        message:
          plan.status === SmartSettlePlanStatus.PENDING_AUTHORIZATION
            ? 'Every affected participant must approve this plan before it can be executed.'
            : `Cannot execute a plan in ${plan.status} state.`,
      });
    }
    const stale = await this.computeStaleness(plan);
    if (stale) {
      throw new ConflictException({
        errorCode: 'PLAN_STALE',
        message: `${stale} Refresh Smart Settle to get an up-to-date plan.`,
      });
    }
  }

  /**
   * Book one per-context settlement (cash or debt novation) and its ledger
   * postings. Mirrors SettlementsService.createSettlement's posting rules.
   */
  private async bookContextSettlement(
    tx: Prisma.TransactionClient,
    params: {
      planId: string;
      currency: string;
      actorId: string;
      leg: RouteLeg & { amountMinor: bigint };
      settledAt: Date;
      paymentMethod: PaymentMethod;
      notes: string;
      proofUrl?: string | null;
      idempotencyKey: string;
    },
  ) {
    const { leg } = params;
    const settlement = await postContextSettlementTx(tx, this.ledger, {
      contextKey: leg.contextKey,
      fromKey: leg.fromKey,
      toKey: leg.toKey,
      amountMinor: leg.amountMinor,
      currency: params.currency,
      actorId: params.actorId,
      settledAt: params.settledAt,
      paymentMethod: params.paymentMethod,
      notes: params.notes,
      proofUrl: params.proofUrl,
      idempotencyKey: params.idempotencyKey,
      auditRef: `smart-settle:${params.planId}:settlement:{id}`,
      activitySummary: `Smart Settle: ${minorToString(leg.amountMinor)} ${params.currency} settled`,
    });

    return settlement;
  }

  /** Mark the plan COMPLETED once every instruction is confirmed and netting is applied. */
  private async refreshPlanCompletion(tx: Prisma.TransactionClient, planId: string) {
    const plan = await tx.debtOptimizationPlan.findUniqueOrThrow({
      where: { id: planId },
      select: { snapshotPayload: true, nettingAppliedAt: true, status: true },
    });
    const netting =
      (plan.snapshotPayload as { nettingEntries?: unknown[] }).nettingEntries ?? [];
    const openInstructions = await tx.optimizedPaymentInstruction.count({
      where: {
        planId,
        OR: [
          { remainingAmountMinor: { gt: 0n } },
          { status: { not: SmartSettleEdgeStatus.CONFIRMED } },
        ],
      },
    });
    const done = openInstructions === 0 && (netting.length === 0 || plan.nettingAppliedAt !== null);
    const anyActivity =
      (await tx.smartSettlePaymentLink.count({ where: { planId } })) > 0 ||
      plan.nettingAppliedAt !== null;
    await tx.debtOptimizationPlan.update({
      where: { id: planId },
      data: {
        status: done
          ? SmartSettlePlanStatus.COMPLETED
          : anyActivity
            ? SmartSettlePlanStatus.PARTIALLY_COMPLETED
            : SmartSettlePlanStatus.READY,
        version: { increment: 1 },
      },
    });
  }

  async recordPayment(
    userId: string,
    actorName: string,
    planId: string,
    dto: RecordSmartSettlePaymentDto,
  ) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);

    const instruction = plan.instructions.find((i) => i.edgeId === dto.edgeId);
    if (!instruction) {
      throw new NotFoundException({
        errorCode: 'INSTRUCTION_NOT_FOUND',
        message: `Payment instruction ${dto.edgeId} not found in plan.`,
      });
    }
    if (
      instruction.fromUserId !== userId &&
      instruction.toUserId !== userId &&
      plan.createdById !== userId
    ) {
      throw new ForbiddenException({
        errorCode: 'NOT_PAYMENT_PARTY',
        message: 'Only the payer, the recipient, or the plan creator can record this payment.',
      });
    }

    await this.assertExecutable(userId, plan);

    const actorSide =
      instruction.fromUserId === userId
        ? 'OUT'
        : instruction.toUserId === userId
          ? 'IN'
          : null;
    const myPayment = actorSide
      ? await this.personalSync.preparePayment(userId, dto.myPayment, actorSide)
      : undefined;

    if (dto.amountMinor > instruction.remainingAmountMinor) {
      throw new BadRequestException({
        errorCode: 'PAYMENT_EXCEEDS_INSTRUCTION',
        message: `Amount exceeds remaining instruction balance (${instruction.remainingAmountMinor}).`,
      });
    }

    const explanation = instruction.explanationPayload as {
      routes?: Array<{ amountMinor: string; legs: RouteLeg[] }>;
    } | null;
    // Pre-v2 plans have no routes: book into the primary context as before.
    const routes: TransferRoute[] =
      explanation?.routes && explanation.routes.length > 0
        ? explanation.routes.map((r) => ({ amountMinor: BigInt(r.amountMinor), legs: r.legs }))
        : [
            {
              amountMinor: instruction.amountMinor,
              legs: [
                {
                  contextKey:
                    plan.scopeType === SmartSettleScopeType.FRIEND_DIRECT &&
                    instruction.fromUserId &&
                    instruction.toUserId
                      ? `direct:${directPairKeyOf(instruction.fromUserId, instruction.toUserId)}`
                      : `group:${plan.groupIds[0]}`,
                  fromKey: instruction.fromParticipantKey,
                  toKey: instruction.toParticipantKey,
                },
              ],
            },
          ];
    const alreadyPaid = instruction.amountMinor - instruction.remainingAmountMinor;
    const legs = sliceRoutes(routes, alreadyPaid, dto.amountMinor);

    const { result } = await this.idempotency.execute({
      userId,
      operation: 'SMART_SETTLE_RECORD_PAYMENT',
      idempotencyKey: dto.clientRequestId,
      payload: {
        planId,
        edgeId: dto.edgeId,
        amountMinor: dto.amountMinor.toString(),
      },
      run: async (tx) => {
        // Re-read inside the transaction: guards against concurrent payments.
        const fresh = await tx.optimizedPaymentInstruction.findUniqueOrThrow({
          where: { id: instruction.id },
        });
        if (fresh.remainingAmountMinor !== instruction.remainingAmountMinor) {
          throw new ConflictException({
            errorCode: 'INSTRUCTION_CHANGED',
            message: 'Another payment was recorded for this instruction. Refresh and try again.',
          });
        }

        const batchId = randomUUID();
        let primarySettlementId: string | null = null;
        for (const leg of legs) {
          const isCash = leg.fromKey === instruction.fromParticipantKey;
          const settlement = await this.bookContextSettlement(tx, {
            planId: plan.id,
            currency: plan.currency,
            actorId: userId,
            leg,
            settledAt: new Date(dto.settledAt),
            paymentMethod: isCash ? dto.paymentMethod : PaymentMethod.OTHER,
            notes: isCash
              ? dto.notes?.trim() ||
                `Smart Settle: ${instruction.fromDisplayName} paid ${instruction.toDisplayName}`
              : `Smart Settle debt transfer (no cash): ${instruction.fromDisplayName} paid ${instruction.toDisplayName} on this member's behalf`,
            proofUrl: isCash ? dto.proofUrl : null,
            idempotencyKey: dto.clientRequestId,
          });
          if (
            !primarySettlementId ||
            (isCash && leg.toKey === instruction.toParticipantKey)
          ) {
            primarySettlementId = settlement.id;
          }
          await tx.smartSettlePaymentLink.create({
            data: {
              planId: plan.id,
              instructionId: instruction.id,
              settlementId: settlement.id,
              batchId,
              amountMinor: dto.amountMinor,
              confirmed: false,
            },
          });
        }

        // However the debt was routed across groups, the cash itself went
        // from the instruction's payer to its recipient: mark it once.
        if (primarySettlementId && (instruction.fromUserId || instruction.toUserId)) {
          await tx.settlement.update({
            where: { id: primarySettlementId },
            data: {
              cashPayerUserId: instruction.fromUserId,
              cashRecipientUserId: instruction.toUserId,
              cashAmountMinor: dto.amountMinor,
            },
          });
        }

        const newRemaining = instruction.remainingAmountMinor - dto.amountMinor;
        await tx.optimizedPaymentInstruction.update({
          where: { id: instruction.id },
          data: {
            remainingAmountMinor: newRemaining,
            status:
              newRemaining === 0n
                ? SmartSettleEdgeStatus.REPORTED
                : SmartSettleEdgeStatus.AUTHORIZED,
          },
        });

        await tx.debtOptimizationPlan.update({
          where: { id: plan.id },
          data: {
            status: SmartSettlePlanStatus.IN_PROGRESS,
            version: { increment: 1 },
          },
        });

        const contexts = new Set(legs.map((l) => l.contextKey)).size;
        await tx.optimizationAuditEvent.create({
          data: {
            planId: plan.id,
            action: 'PAYMENT_RECORDED',
            actorId: userId,
            actorDisplayName: actorName,
            details: `Recorded ${minorToString(dto.amountMinor)} ${plan.currency} for ${instruction.fromDisplayName} -> ${instruction.toDisplayName} (${legs.length} booking(s) across ${contexts} context(s)).`,
          },
        });

        return primarySettlementId!;
      },
    });

    await this.personalSync.syncSettlementSafely(result, {
      userId,
      payment: myPayment,
    });

    const updatedPlan = await this.getPlan(userId, planId);
    return { plan: updatedPlan, settlementId: result };
  }

  async confirmPayment(
    userId: string,
    actorName: string,
    planId: string,
    settlementId: string,
    confirmed: boolean,
    reason?: string,
  ) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    const link = await this.prisma.smartSettlePaymentLink.findUnique({
      where: { settlementId },
      include: { instruction: true },
    });
    if (!link || link.planId !== planId) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_LINK_NOT_FOUND',
        message: 'Payment link not found in this Smart Settle plan.',
      });
    }

    // Only the person who received the money can confirm or dispute it. For a
    // guest recipient (no account) the plan creator vouches for them.
    const inst = link.instruction;
    const canConfirm =
      inst.toUserId === userId || (inst.toUserId === null && plan.createdById === userId);
    if (!canConfirm) {
      throw new ForbiddenException({
        errorCode: 'NOT_PAYMENT_RECIPIENT',
        message: 'Only the recipient of this payment can confirm or reject it.',
      });
    }

    const batch = await this.prisma.smartSettlePaymentLink.findMany({
      where: link.batchId ? { batchId: link.batchId } : { id: link.id },
    });
    if (batch.some((l) => l.confirmed)) {
      throw new BadRequestException({
        errorCode: 'PAYMENT_ALREADY_CONFIRMED',
        message: 'This payment was already confirmed.',
      });
    }

    if (!confirmed) {
      await this.prisma.$transaction(async (tx) => {
        const settlements = await tx.settlement.findMany({
          where: { id: { in: batch.map((l) => l.settlementId) } },
        });
        if (settlements.some((st) => st.status === SettlementStatus.REVERSED)) {
          throw new BadRequestException({
            errorCode: 'SETTLEMENT_ALREADY_REVERSED',
            message: 'This payment has already been reversed.',
          });
        }
        // Reverse every per-context booking of the payment atomically.
        for (const st of settlements) {
          await tx.settlement.update({
            where: { id: st.id },
            data: {
              status: SettlementStatus.REVERSED,
              reversedAt: new Date(),
              reversedById: userId,
              reversalReason: reason?.trim() || 'Rejected during Smart Settle confirmation',
              version: { increment: 1 },
            },
          });
          await this.ledger.postEntriesTx(tx, {
            entryType: LedgerEntryType.SETTLEMENT_REVERSAL,
            context: st.context,
            contextKey:
              st.context === SharedExpenseContext.GROUP
                ? `group:${st.groupId}`
                : `direct:${st.directPairKey}`,
            groupId: st.groupId,
            directPairKey: st.directPairKey,
            settlementId: st.id,
            actorId: userId,
            currency: st.currency,
            auditRef: `settlement:${st.id}:reverse`,
            items: [
              {
                userId: st.payerUserId,
                guestIdentityId: st.payerGuestId,
                participantKey: st.payerKey,
                deltaMinor: -st.amountMinor,
              },
              {
                userId: st.recipientUserId,
                guestIdentityId: st.recipientGuestId,
                participantKey: st.recipientKey,
                deltaMinor: st.amountMinor,
              },
            ],
          });
          await tx.activityEvent.create({
            data: {
              eventType: ActivityEventType.SETTLEMENT_REVERSED,
              actorId: userId,
              groupId: st.groupId,
              settlementId: st.id,
              summary: `Smart Settle payment of ${minorToString(st.amountMinor)} ${st.currency} rejected`,
            },
          });
        }
        await tx.smartSettlePaymentLink.deleteMany({
          where: { id: { in: batch.map((l) => l.id) } },
        });
        await tx.optimizedPaymentInstruction.update({
          where: { id: link.instructionId },
          data: {
            remainingAmountMinor: { increment: link.amountMinor },
            status: SmartSettleEdgeStatus.AUTHORIZED,
          },
        });
        await tx.optimizationAuditEvent.create({
          data: {
            planId,
            action: 'PAYMENT_REJECTED_REVERSED',
            actorId: userId,
            actorDisplayName: actorName,
            details:
              reason?.trim() ||
              `Rejected & reversed ${minorToString(link.amountMinor)} ${plan.currency} (${settlements.length} booking(s)).`,
          },
        });
        await this.refreshPlanCompletion(tx, planId);
      });
      return this.getPlan(userId, planId);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.smartSettlePaymentLink.updateMany({
        where: { id: { in: batch.map((l) => l.id) } },
        data: {
          confirmed: true,
          confirmedAt: new Date(),
          confirmedById: userId,
        },
      });

      const unconfirmed = await tx.smartSettlePaymentLink.count({
        where: { instructionId: link.instructionId, confirmed: false },
      });
      const fresh = await tx.optimizedPaymentInstruction.findUniqueOrThrow({
        where: { id: link.instructionId },
      });
      if (fresh.remainingAmountMinor === 0n && unconfirmed === 0) {
        await tx.optimizedPaymentInstruction.update({
          where: { id: link.instructionId },
          data: { status: SmartSettleEdgeStatus.CONFIRMED },
        });
      }

      await tx.optimizationAuditEvent.create({
        data: {
          planId: plan.id,
          action: 'PAYMENT_CONFIRMED',
          actorId: userId,
          actorDisplayName: actorName,
          details: `Confirmed ${minorToString(link.amountMinor)} ${plan.currency} from ${inst.fromDisplayName}.`,
        },
      });
      await this.refreshPlanCompletion(tx, plan.id);
    });

    return this.getPlan(userId, planId);
  }

  /**
   * Book the plan's zero-cash netting cycles: debts in different groups that
   * cancel out are cleared in every group at once, without any money moving.
   */
  async applyNetting(userId: string, actorName: string, planId: string) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    if (!plan.approvals.some((a) => a.userId === userId)) {
      throw new ForbiddenException({
        errorCode: 'NOT_PLAN_APPROVER',
        message: 'Only participants of this plan can apply its netting.',
      });
    }
    if (plan.nettingAppliedAt) {
      throw new BadRequestException({
        errorCode: 'NETTING_ALREADY_APPLIED',
        message: 'Netting for this plan has already been applied.',
      });
    }
    const netting =
      (plan.snapshotPayload as unknown as {
        nettingEntries?: EngineOptimizationResult['nettingEntries'];
      }).nettingEntries ?? [];
    if (netting.length === 0) {
      throw new BadRequestException({
        errorCode: 'NO_NETTING',
        message: 'This plan has no cross-group netting to apply.',
      });
    }
    await this.assertExecutable(userId, plan);

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.debtOptimizationPlan.updateMany({
        where: { id: planId, nettingAppliedAt: null },
        data: { nettingAppliedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new ConflictException({
          errorCode: 'NETTING_ALREADY_APPLIED',
          message: 'Netting for this plan has already been applied.',
        });
      }
      const agg = new Map<string, RouteLeg & { amountMinor: bigint }>();
      for (const entry of netting) {
        for (const l of entry.legs) {
          const k = `${l.contextKey}|${l.fromMemberId}|${l.toMemberId}`;
          const cur = agg.get(k) ?? {
            contextKey: l.contextKey,
            fromKey: l.fromMemberId,
            toKey: l.toMemberId,
            amountMinor: 0n,
          };
          cur.amountMinor += BigInt(l.amountMinor);
          agg.set(k, cur);
        }
      }
      const ids: string[] = [];
      for (const leg of agg.values()) {
        const st = await this.bookContextSettlement(tx, {
          planId,
          currency: plan.currency,
          actorId: userId,
          leg,
          settledAt: new Date(),
          paymentMethod: PaymentMethod.OTHER,
          notes: 'Smart Settle cross-group netting (no money moved)',
          idempotencyKey: `smart-settle-netting:${planId}`,
        });
        ids.push(st.id);
      }
      await tx.debtOptimizationPlan.update({
        where: { id: planId },
        data: { nettingSettlementIds: ids },
      });
      await tx.optimizationAuditEvent.create({
        data: {
          planId,
          action: 'NETTING_APPLIED',
          actorId: userId,
          actorDisplayName: actorName,
          details: `Applied ${netting.length} zero-cash netting cycle(s) as ${ids.length} per-group booking(s).`,
        },
      });
      await this.refreshPlanCompletion(tx, planId);
    });

    return this.getPlan(userId, planId);
  }

  async getAudit(userId: string, planId: string) {
    const plan = await this.loadPlanAndCheckAccess(userId, planId);
    const snap = plan.snapshotPayload as unknown as {
      metrics: EngineOptimizationResult['metrics'];
    };
    const events = await this.prisma.optimizationAuditEvent.findMany({
      where: { planId },
      orderBy: { createdAt: 'asc' },
    });

    return {
      planId: plan.id,
      version: plan.version,
      calculationExplanation: `Algorithm ${plan.algorithmVersion} reduced ${snap.metrics.originalTransferCount} obligation(s) to ${snap.metrics.optimizedTransferCount} payment(s) (${snap.metrics.improvementPercent}% gross movement reduction).`,
      originalObligationCount: snap.metrics.originalTransferCount,
      optimizedTransferCount: snap.metrics.optimizedTransferCount,
      events: events.map((e) => ({
        id: e.id,
        action: e.action,
        actorDisplayName: e.actorDisplayName,
        details: e.details,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }
}
