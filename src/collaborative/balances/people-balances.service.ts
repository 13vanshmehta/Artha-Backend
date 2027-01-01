import { PersonalSyncService } from '../pet/personal-sync.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  GroupMemberStatus,
  NotificationType,
  PaymentMethod,
  SettlementStatus,
  SharedExpenseContext,
} from '@prisma/client';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { normalizeCurrencyCode } from '../../common/money/currency';
import { minorToString } from '../../common/money/money';
import { PrismaService } from '../../prisma/prisma.service';
import { SocialService } from '../../social/social.service';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';
import {
  postContextSettlementTx,
} from '../settlements/post-context-settlement';
import { serializeSettlement } from '../settlements/settlements.service';
import { BalancesService, directionOf, ParticipantInfo } from './balances.service';
import { computeGroupRepayments } from './group-repayments';
import { SettleWithPersonDto } from './dto/people-balances.dto';

/** One context's share of what I and a counterparty owe each other. */
export interface PersonContextBalance {
  contextKey: string;
  contextType: 'GROUP' | 'DIRECT';
  groupId: string | null;
  groupName: string | null;
  isArchived: boolean;
  currency: string;
  /** Positive: they owe me. Negative: I owe them. */
  netMinor: bigint;
}

interface PersonAccumulator {
  counterpartyKey: string;
  contexts: PersonContextBalance[];
}

/**
 * The People hub: one net balance per person across every group and direct
 * expense I share with them, per currency.
 *
 * Group amounts are the group's own suggested repayments (the same numbers the
 * group screen shows), so the two screens never disagree. Direct amounts are
 * the direct-pair ledger balance.
 */
@Injectable()
export class PeopleBalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly balances: BalancesService,
    private readonly ledger: CollaborativeLedgerService,
    private readonly idempotency: IdempotencyService,
    private readonly social: SocialService,
    private readonly personalSync: PersonalSyncService,
  ) {}

  private async collect(userId: string): Promise<Map<string, PersonAccumulator>> {
    const me = `u:${userId}`;
    const memberships = await this.prisma.expenseGroupMember.findMany({
      where: { userId, status: GroupMemberStatus.ACTIVE, group: { deletedAt: null } },
      select: {
        group: {
          select: { id: true, name: true, simplifyDebts: true, isArchived: true },
        },
      },
    });
    const groups = memberships.map((m) => m.group);
    const groupIds = groups.map((g) => g.id);

    const [projections, expenses, settlements, directRows] = await Promise.all([
      groupIds.length
        ? this.prisma.balanceProjection.findMany({
            where: { groupId: { in: groupIds }, netBalanceMinor: { not: 0n } },
          })
        : [],
      groupIds.length
        ? this.prisma.sharedExpense.findMany({
            where: { groupId: { in: groupIds }, isDeleted: false },
            include: { payers: true, splits: true },
            orderBy: [{ expenseDate: 'asc' }, { id: 'asc' }],
          })
        : [],
      groupIds.length
        ? this.prisma.settlement.findMany({
            where: { groupId: { in: groupIds }, status: SettlementStatus.COMPLETED },
            orderBy: [{ settledAt: 'asc' }, { id: 'asc' }],
          })
        : [],
      this.prisma.balanceProjection.findMany({
        where: {
          participantKey: me,
          context: SharedExpenseContext.DIRECT,
          netBalanceMinor: { not: 0n },
        },
      }),
    ]);

    const people = new Map<string, PersonAccumulator>();
    const add = (counterpartyKey: string, entry: PersonContextBalance) => {
      const acc = people.get(counterpartyKey) ?? { counterpartyKey, contexts: [] };
      acc.contexts.push(entry);
      people.set(counterpartyKey, acc);
    };

    for (const g of groups) {
      const groupProjections = projections.filter((p) => p.groupId === g.id);
      if (!groupProjections.some((p) => p.participantKey === me)) continue;
      const repayments = computeGroupRepayments({
        simplifyDebts: g.simplifyDebts,
        projections: groupProjections,
        expenses: expenses.filter((e) => e.groupId === g.id),
        settlements: settlements.filter((st) => st.groupId === g.id),
      });
      for (const r of repayments.values()) {
        const perPerson = new Map<string, bigint>();
        for (const t of r.suggested) {
          if (t.fromKey === me) {
            perPerson.set(t.toKey, (perPerson.get(t.toKey) ?? 0n) - t.amountMinor);
          } else if (t.toKey === me) {
            perPerson.set(t.fromKey, (perPerson.get(t.fromKey) ?? 0n) + t.amountMinor);
          }
        }
        for (const [key, net] of perPerson) {
          if (net === 0n) continue;
          add(key, {
            contextKey: `group:${g.id}`,
            contextType: 'GROUP',
            groupId: g.id,
            groupName: g.name,
            isArchived: g.isArchived,
            currency: r.currency,
            netMinor: net,
          });
        }
      }
    }

    for (const row of directRows) {
      const [a, b] = (row.directPairKey ?? '').split(':');
      const other = a === userId ? b : a;
      if (!other) continue;
      add(`u:${other}`, {
        contextKey: row.contextKey,
        contextType: 'DIRECT',
        groupId: null,
        groupName: null,
        isArchived: false,
        currency: row.currency,
        netMinor: row.netBalanceMinor,
      });
    }
    return people;
  }

  private personView(
    acc: PersonAccumulator,
    info: ParticipantInfo,
  ) {
    const byCurrency = new Map<string, bigint>();
    for (const c of acc.contexts) {
      byCurrency.set(c.currency, (byCurrency.get(c.currency) ?? 0n) + c.netMinor);
    }
    const iOweSomething = [...byCurrency.values()].some((v) => v < 0n);
    const contexts = acc.contexts
      .slice()
      .sort((x, y) => (x.netMinor < 0n ? -x.netMinor : x.netMinor) > (y.netMinor < 0n ? -y.netMinor : y.netMinor) ? -1 : 1);
    return {
      counterpartyKey: acc.counterpartyKey,
      userId: info.userId,
      guestIdentityId: info.guestIdentityId,
      isGuest: info.guestIdentityId !== null,
      displayName: info.displayName,
      username: info.username,
      avatarUrl: info.avatarUrl,
      // A payee address is only useful (and only shared) when I owe them.
      upiId: iOweSomething ? info.upiId : null,
      balancesByCurrency: [...byCurrency.entries()]
        .filter(([, v]) => v !== 0n)
        .map(([currency, net]) => ({
          currency,
          netMinor: minorToString(net),
          direction: directionOf(net),
        })),
      breakdown: contexts.map((c) => ({
        contextKey: c.contextKey,
        contextType: c.contextType,
        groupId: c.groupId,
        groupName: c.groupName,
        isArchived: c.isArchived,
        currency: c.currency,
        netMinor: minorToString(c.netMinor),
        direction: directionOf(c.netMinor),
      })),
      // Netting contexts in opposite directions saves real payments.
      offsetsAvailable: [...byCurrency.keys()].some((cur) => {
        const signs = new Set(
          acc.contexts.filter((c) => c.currency === cur).map((c) => c.netMinor > 0n),
        );
        return signs.size > 1;
      }),
    };
  }

  async listPeople(userId: string) {
    const people = await this.collect(userId);
    const infos = await this.balances.loadParticipants([...people.keys()]);
    const items = [...people.values()]
      .map((acc) => this.personView(acc, infos.get(acc.counterpartyKey)!))
      .filter((p) => p.balancesByCurrency.length > 0);

    const totals = new Map<string, { owe: bigint; owed: bigint }>();
    for (const p of items) {
      for (const b of p.balancesByCurrency) {
        const t = totals.get(b.currency) ?? { owe: 0n, owed: 0n };
        const v = BigInt(b.netMinor);
        if (v < 0n) t.owe += -v;
        else t.owed += v;
        totals.set(b.currency, t);
      }
    }
    // People I owe first (that is what needs action), then largest amounts.
    const weight = (p: (typeof items)[number]) => {
      const v = BigInt(p.balancesByCurrency[0].netMinor);
      return v < 0n ? -v : v;
    };
    items.sort((a, b) => {
      const ao = a.balancesByCurrency.some((x) => x.direction === 'YOU_OWE');
      const bo = b.balancesByCurrency.some((x) => x.direction === 'YOU_OWE');
      if (ao !== bo) return ao ? -1 : 1;
      const d = weight(b) - weight(a);
      return d > 0n ? 1 : d < 0n ? -1 : a.displayName.localeCompare(b.displayName);
    });

    return {
      people: items,
      totalsByCurrency: [...totals.entries()].map(([currency, t]) => ({
        currency,
        youOweMinor: minorToString(t.owe),
        youAreOwedMinor: minorToString(t.owed),
        netMinor: minorToString(t.owed - t.owe),
      })),
    };
  }

  async getPerson(userId: string, counterpartyKey: string) {
    const people = await this.collect(userId);
    const acc = people.get(counterpartyKey) ?? { counterpartyKey, contexts: [] };
    const infos = await this.balances.loadParticipants([counterpartyKey]);
    return { person: this.personView(acc, infos.get(counterpartyKey)!) };
  }

  /**
   * Settle up with one person across every shared context in one currency.
   *
   * Full settle: every context is cleared. Contexts where they owe me are
   * booked as zero-cash offsets against contexts where I owe them, so only the
   * net amount changes hands. This is a bilateral offset between the same two
   * people, so nobody else's balance changes.
   *
   * Partial settle: books only contexts in the payment's direction, largest
   * first, so no offset is implied for money that did not move.
   */
  async settleWithPerson(userId: string, dto: SettleWithPersonDto) {
    const me = `u:${userId}`;
    const currency = normalizeCurrencyCode(dto.currency);
    // Positive expected net: they owe you, so you are the one receiving cash.
    const myPayment = await this.personalSync.preparePayment(
      userId,
      dto.myPayment,
      dto.expectedNetMinor.startsWith('-') ? 'OUT' : 'IN',
    );
    if (dto.counterpartyKey === me) {
      throw new BadRequestException({
        errorCode: 'SELF_SETTLEMENT_NOT_ALLOWED',
        message: 'You cannot settle with yourself.',
      });
    }
    if (dto.counterpartyKey.startsWith('u:')) {
      if (await this.social.isBlockedEitherWay(userId, dto.counterpartyKey.slice(2))) {
        throw new ForbiddenException({
          errorCode: 'USER_BLOCKED',
          message: 'Settlements are not permitted between blocked users.',
        });
      }
    }

    const { result, replayed } = await this.idempotency.execute({
      userId,
      operation: 'PEOPLE_SETTLE',
      idempotencyKey: dto.clientRequestId,
      payload: dto,
      run: async (tx) => {
        // Recomputed inside the request so the amounts match live balances.
        const people = await this.collect(userId);
        const contexts = (people.get(dto.counterpartyKey)?.contexts ?? []).filter(
          (c) => c.currency === currency,
        );
        const net = contexts.reduce((s, c) => s + c.netMinor, 0n);

        if (net.toString() !== dto.expectedNetMinor) {
          throw new ConflictException({
            errorCode: 'BALANCE_CHANGED',
            message: 'Your balance with this person changed. Review the new amount.',
            details: { currentNetMinor: net.toString() },
          });
        }
        if (net === 0n) {
          throw new BadRequestException({
            errorCode: 'NOTHING_TO_SETTLE',
            message: 'You are already settled up with this person.',
          });
        }

        const total = net < 0n ? -net : net;
        const amount = dto.amountMinor ?? total;
        if (amount <= 0n || amount > total) {
          throw new BadRequestException({
            errorCode: 'SETTLEMENT_EXCEEDS_BALANCE',
            message: 'The amount is more than the balance between you.',
            details: { maxAmountMinor: total.toString() },
          });
        }
        const iPay = net < 0n;
        const isFull = amount === total;

        // Legs in the payment direction, largest first.
        const sameDir = contexts
          .filter((c) => (iPay ? c.netMinor < 0n : c.netMinor > 0n))
          .sort((a, b) => {
            const av = a.netMinor < 0n ? -a.netMinor : a.netMinor;
            const bv = b.netMinor < 0n ? -b.netMinor : b.netMinor;
            return av > bv ? -1 : av < bv ? 1 : a.contextKey.localeCompare(b.contextKey);
          });
        const opposite = contexts.filter((c) => (iPay ? c.netMinor > 0n : c.netMinor < 0n));

        // cash: money actually moved. reverse: the leg clears what the other
        // side owed (creditor → debtor), as part of a bilateral offset.
        const legs: Array<{
          ctx: PersonContextBalance;
          amount: bigint;
          cash: boolean;
          reverse: boolean;
        }> = [];
        const absOf = (v: bigint) => (v < 0n ? -v : v);
        let cashLeft = amount;
        for (const c of sameDir) {
          const a = absOf(c.netMinor);
          const cashPart = a < cashLeft ? a : cashLeft;
          if (cashPart > 0n) legs.push({ ctx: c, amount: cashPart, cash: true, reverse: false });
          cashLeft -= cashPart;
          // Only a full settle clears the rest of this context by offset.
          if (isFull && a > cashPart) {
            legs.push({ ctx: c, amount: a - cashPart, cash: false, reverse: false });
          }
        }
        if (cashLeft > 0n) {
          // Cannot happen (|net| ≤ same-direction total); guard anyway.
          throw new BadRequestException({
            errorCode: 'PARTIAL_NEEDS_FULL_SETTLE',
            message: 'Settle the full amount to use balances that cancel out.',
          });
        }
        if (isFull) {
          for (const c of opposite) {
            legs.push({ ctx: c, amount: absOf(c.netMinor), cash: false, reverse: true });
          }
        }

        const debtorKey = iPay ? me : dto.counterpartyKey;
        const creditorKey = iPay ? dto.counterpartyKey : me;
        const settledAt = dto.settledAt ? new Date(dto.settledAt) : new Date();
        const method = dto.paymentMethod ?? PaymentMethod.UPI;
        const counterpartyUserId = dto.counterpartyKey.startsWith('u:')
          ? dto.counterpartyKey.slice(2)
          : null;

        const actor = await tx.user.findUnique({
          where: { id: userId },
          select: { displayName: true },
        });
        const actorName = actor?.displayName || 'Your friend';
        const fmtMoney = (minor: bigint) => {
          const major = Number(minor) / 100;
          const sym = currency === 'INR' ? '₹' : `${currency} `;
          return `${sym}${major.toLocaleString('en-IN', {
            minimumFractionDigits: major % 1 === 0 ? 0 : 2,
            maximumFractionDigits: 2,
          })}`;
        };

        const booked = [];
        for (const [i, leg] of legs.entries()) {
          const fromKey = leg.reverse ? creditorKey : debtorKey;
          const toKey = leg.reverse ? debtorKey : creditorKey;
          const settlement = await postContextSettlementTx(tx, this.ledger, {
            contextKey: leg.ctx.contextKey,
            fromKey,
            toKey,
            amountMinor: leg.amount,
            currency,
            actorId: userId,
            settledAt,
            paymentMethod: leg.cash ? method : PaymentMethod.OTHER,
            notes: leg.cash
              ? dto.notes?.trim() || null
              : 'Offset against balances in other groups (no cash moved)',
            idempotencyKey: dto.clientRequestId ? `${dto.clientRequestId}:${i}` : null,
            auditRef: `people-settle:${dto.counterpartyKey}:settlement:{id}`,
            activitySummary: !leg.cash
              ? `Offset ${fmtMoney(leg.amount)} across groups`
              : `Recorded settlement of ${fmtMoney(leg.amount)}`,
            activityTargetUserId: counterpartyUserId,
            cash: leg.cash
              ? {
                  payerUserId: fromKey.startsWith('u:') ? fromKey.slice(2) : null,
                  recipientUserId: toKey.startsWith('u:') ? toKey.slice(2) : null,
                  amountMinor: leg.amount,
                }
              : null,
          });
          booked.push({
            settlement: serializeSettlement(settlement),
            contextKey: leg.ctx.contextKey,
            groupName: leg.ctx.groupName,
            isOffset: !leg.cash,
          });
        }

        if (counterpartyUserId) {
          const formatted = fmtMoney(amount);
          await tx.notification.create({
            data: {
              userId: counterpartyUserId,
              type: NotificationType.SETTLEMENT_CREATED,
              title: iPay
                ? `Verify payment of ${formatted}`
                : `Payment received (${formatted})`,
              body: iPay
                ? `${actorName} marked ${formatted} as paid. Please confirm you received it, or reject if not received.`
                : `${actorName} marked your ${formatted} payment as received.`,
              deepLink: '/groups',
              dedupeKey: `people-settle:${booked[0]?.settlement.id}:${counterpartyUserId}`,
            },
          });
        }

        return {
          direction: iPay ? 'YOU_PAID' : 'YOU_RECEIVED',
          cashAmountMinor: minorToString(amount),
          currency,
          isFullSettle: isFull,
          offsetAmountMinor: minorToString(
            legs.filter((l) => !l.cash && l.reverse).reduce((s, l) => s + l.amount, 0n),
          ),
          settlements: booked,
        };
      },
    });
    for (const b of result.settlements) {
      if (b.isOffset) continue;
      await this.personalSync.syncSettlementSafely(b.settlement.id, {
        userId,
        payment: myPayment,
      });
    }
    return { ...result, replayed };
  }
}
