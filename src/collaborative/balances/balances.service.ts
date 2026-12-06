import { Injectable } from '@nestjs/common';
import {
  GroupMemberStatus,
  GroupRole,
  SettlementStatus,
  SharedExpenseContext,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { directPairKeyOf } from '../../social/social.service';
import { CollaborativeLedgerService } from '../ledger/collaborative-ledger.service';
import { computeGroupRepayments, Repayment } from './group-repayments';

export interface ParticipantInfo {
  participantKey: string;
  memberId: string;
  userId: string | null;
  guestIdentityId: string | null;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  upiId: string | null;
}

export type BalanceDirection = 'YOU_OWE' | 'YOU_ARE_OWED' | 'SETTLED';

export function directionOf(net: bigint): BalanceDirection {
  return net > 0n ? 'YOU_ARE_OWED' : net < 0n ? 'YOU_OWE' : 'SETTLED';
}


@Injectable()
export class BalancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly ledger: CollaborativeLedgerService,
  ) {}

  async getMyOverallBalances(userId: string) {
    const userKey = `u:${userId}`;
    const projections = await this.prisma.balanceProjection.findMany({
      where: { participantKey: userKey, netBalanceMinor: { not: 0n } },
      orderBy: [{ currency: 'asc' }, { contextKey: 'asc' }],
    });

    const byCurrency = new Map<
      string,
      {
        currency: string;
        netBalanceMinor: bigint;
        totalReceivableMinor: bigint;
        totalOwedMinor: bigint;
      }
    >();

    for (const p of projections) {
      const entry = byCurrency.get(p.currency) ?? {
        currency: p.currency,
        netBalanceMinor: 0n,
        totalReceivableMinor: 0n,
        totalOwedMinor: 0n,
      };
      entry.netBalanceMinor += p.netBalanceMinor;
      if (p.netBalanceMinor > 0n) {
        entry.totalReceivableMinor += p.netBalanceMinor;
      } else if (p.netBalanceMinor < 0n) {
        entry.totalOwedMinor += -p.netBalanceMinor;
      }
      byCurrency.set(p.currency, entry);
    }

    const groupIds = [
      ...new Set(
        projections
          .filter((p) => p.groupId !== null)
          .map((p) => p.groupId as string),
      ),
    ];
    const groups =
      groupIds.length > 0
        ? await this.prisma.expenseGroup.findMany({
            where: { id: { in: groupIds } },
            select: { id: true, name: true, currency: true },
          })
        : [];
    const groupMap = new Map(groups.map((g) => [g.id, g]));

    return {
      byCurrency: [...byCurrency.values()].map((c) => ({
        currency: c.currency,
        netBalanceMinor: minorToString(c.netBalanceMinor),
        totalReceivableMinor: minorToString(c.totalReceivableMinor),
        totalOwedMinor: minorToString(c.totalOwedMinor),
      })),
      contexts: projections.map((p) => ({
        context: p.context,
        contextKey: p.contextKey,
        groupId: p.groupId,
        groupName: p.groupId ? (groupMap.get(p.groupId)?.name ?? null) : null,
        directPairKey: p.directPairKey,
        currency: p.currency,
        netBalanceMinor: minorToString(p.netBalanceMinor),
      })),
    };
  }

  async getGroupBalances(userId: string, groupId: string) {
    const group = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );

    const [projections, members, groupGuests, expenses, settlements] =
      await Promise.all([
        this.prisma.balanceProjection.findMany({
          where: { groupId },
          orderBy: [{ currency: 'asc' }, { participantKey: 'asc' }],
        }),
        this.prisma.expenseGroupMember.findMany({
          where: { groupId, status: GroupMemberStatus.ACTIVE },
          select: { userId: true },
        }),
        this.prisma.guestIdentity.findMany({
          where: { groupId, claimedByUserId: null },
          select: { id: true },
        }),
        this.prisma.sharedExpense.findMany({
          where: { groupId, isDeleted: false },
          include: { payers: true, splits: true },
          orderBy: [{ expenseDate: 'asc' }, { id: 'asc' }],
        }),
        this.prisma.settlement.findMany({
          where: { groupId, status: SettlementStatus.COMPLETED },
          orderBy: [{ settledAt: 'asc' }, { id: 'asc' }],
        }),
      ]);

    // Everyone who is in the group or still carries a balance in it.
    const keys = new Set<string>();
    for (const m of members) keys.add(`u:${m.userId}`);
    for (const g of groupGuests) keys.add(`g:${g.id}`);
    for (const p of projections) keys.add(p.participantKey);
    const people = await this.loadParticipants([...keys]);

    const currencies = [...new Set(projections.map((p) => p.currency))].sort();
    if (currencies.length === 0) currencies.push(group.currency);
    // Group currency first: that is what the group screen headlines.
    currencies.sort((a, b) =>
      a === group.currency ? -1 : b === group.currency ? 1 : a.localeCompare(b),
    );

    const viewerKey = `u:${userId}`;
    const debtView = (fromKey: string, toKey: string, amount: bigint, currency: string) => {
      const from = people.get(fromKey)!;
      const to = people.get(toKey)!;
      return {
        fromMemberId: from.memberId,
        fromKey,
        fromUserId: from.userId,
        fromGuestId: from.guestIdentityId,
        fromDisplayName: from.displayName,
        toMemberId: to.memberId,
        toKey,
        toUserId: to.userId,
        toGuestId: to.guestIdentityId,
        toDisplayName: to.displayName,
        toUpiId: fromKey === viewerKey ? to.upiId : null,
        amountMinor: minorToString(amount),
        currency,
      };
    };

    const repayments = computeGroupRepayments({
      simplifyDebts: group.simplifyDebts,
      projections,
      expenses,
      settlements,
    });
    const perCurrency = currencies.map((currency) => {
      const rows = projections.filter((p) => p.currency === currency);
      const r = repayments.get(currency);
      const toView = (list: Repayment[]) =>
        list.map((t) => debtView(t.fromKey, t.toKey, t.amountMinor, currency));
      return {
        currency,
        rows,
        rawBalances: toView(r?.raw ?? []),
        simplifiedBalances: toView(r?.simplified ?? []),
        simplified: r?.simplified ?? [],
        optimality: r?.optimality ?? 'OPTIMAL',
      };
    });

    const netOf = (key: string, currency: string) =>
      projections.find((p) => p.participantKey === key && p.currency === currency)
        ?.netBalanceMinor ?? 0n;

    const memberNetBalances = [...people.values()]
      .map((person) => ({
        memberId: person.memberId,
        participantKey: person.participantKey,
        userId: person.userId,
        guestIdentityId: person.guestIdentityId,
        displayName: person.displayName,
        username: person.username,
        avatarUrl: person.avatarUrl,
        isGuest: person.guestIdentityId !== null,
        isCurrentUser: person.userId === userId,
        balancesByCurrency: currencies
          .map((currency) => {
            const net = netOf(person.participantKey, currency);
            return {
              currency,
              netMinor: minorToString(net),
              direction: directionOf(net),
            };
          })
          .filter((b, i) => i === 0 || b.netMinor !== '0'),
      }))
      .sort((a, b) =>
        a.isCurrentUser !== b.isCurrentUser
          ? a.isCurrentUser ? -1 : 1
          : a.displayName.localeCompare(b.displayName),
      );

    const rawBalances = perCurrency.flatMap((c) => c.rawBalances);
    const simplifiedBalances = perCurrency.flatMap((c) => c.simplifiedBalances);

    return {
      groupId,
      groupCurrency: group.currency,
      simplifyDebts: group.simplifyDebts,
      memberNetBalances,
      rawBalances,
      simplifiedBalances,
      // What the settle-up panel should show: the fewest payments when the group
      // opted in to simplification, otherwise who actually owes whom.
      suggestedRepayments: group.simplifyDebts ? simplifiedBalances : rawBalances,
      stats: perCurrency.map((c) => ({
        currency: c.currency,
        rawPaymentCount: c.rawBalances.length,
        simplifiedPaymentCount: c.simplifiedBalances.length,
        optimality: c.optimality,
      })),
      // Legacy shape, kept for older clients.
      simplifyDebtsEnabled: group.simplifyDebts,
      currencies: perCurrency.map((c) => ({
        currency: c.currency,
        memberBalances: c.rows.map((r) => {
          const person = people.get(r.participantKey)!;
          return {
            participantKey: r.participantKey,
            userId: r.userId,
            guestIdentityId: r.guestIdentityId,
            displayName: person.displayName,
            username: person.username,
            netBalanceMinor: minorToString(r.netBalanceMinor),
          };
        }),
        simplifiedRepayments: c.simplified.map((t) => {
          const from = people.get(t.fromKey)!;
          const to = people.get(t.toKey)!;
          return {
            fromKey: t.fromKey,
            fromUserId: from.userId,
            fromGuestId: from.guestIdentityId,
            toKey: t.toKey,
            toUserId: to.userId,
            toGuestId: to.guestIdentityId,
            amountMinor: minorToString(t.amountMinor),
          };
        }),
      })),
    };
  }

  /**
   * Display data for participant keys. `memberId` is the id the client uses for
   * a participant everywhere (expense payers/splits, balances): the userId for
   * a user, the guest id for a guest.
   */
  async loadParticipants(keys: string[]): Promise<Map<string, ParticipantInfo>> {
    const userIds = keys.filter((k) => k.startsWith('u:')).map((k) => k.slice(2));
    const guestIds = keys.filter((k) => k.startsWith('g:')).map((k) => k.slice(2));
    const [users, guests] = await Promise.all([
      userIds.length > 0
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
              upiId: true,
            },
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
    const out = new Map<string, ParticipantInfo>();
    for (const key of keys) {
      const id = key.slice(2);
      if (key.startsWith('u:')) {
        const u = userMap.get(id);
        out.set(key, {
          participantKey: key,
          memberId: id,
          userId: id,
          guestIdentityId: null,
          displayName: u?.displayName ?? 'Artha User',
          username: u?.username ?? null,
          avatarUrl: u?.avatarUrl ?? null,
          upiId: u?.upiId ?? null,
        });
      } else {
        out.set(key, {
          participantKey: key,
          memberId: id,
          userId: null,
          guestIdentityId: id,
          displayName: guestMap.get(id)?.displayName ?? 'Guest',
          username: null,
          avatarUrl: null,
          upiId: null,
        });
      }
    }
    return out;
  }

  async getFriendBalances(userId: string, friendUserId: string) {
    const pairKey = directPairKeyOf(userId, friendUserId);
    const userKey = `u:${userId}`;
    const friendKey = `u:${friendUserId}`;

    // 1. Direct context projections (never double-counted with group balances)
    const directRows = await this.prisma.balanceProjection.findMany({
      where: {
        context: SharedExpenseContext.DIRECT,
        directPairKey: pairKey,
        participantKey: userKey,
      },
    });

    // 2. Shared groups where both users are active members
    const sharedGroups = await this.prisma.expenseGroup.findMany({
      where: {
        deletedAt: null,
        AND: [
          { members: { some: { userId } } },
          { members: { some: { userId: friendUserId } } },
        ],
      },
      select: { id: true, name: true },
    });

    const sharedGroupIds = sharedGroups.map((g) => g.id);
    const groupProjections =
      sharedGroupIds.length > 0
        ? await this.prisma.balanceProjection.findMany({
            where: {
              groupId: { in: sharedGroupIds },
              participantKey: { in: [userKey, friendKey] },
              netBalanceMinor: { not: 0n },
            },
          })
        : [];

    return {
      friendUserId,
      directPairKey: pairKey,
      directBalances: directRows.map((r) => ({
        currency: r.currency,
        netBalanceMinor: minorToString(r.netBalanceMinor),
      })),
      sharedGroups: sharedGroups.map((g) => {
        const rows = groupProjections.filter((p) => p.groupId === g.id);
        return {
          groupId: g.id,
          groupName: g.name,
          myNetBalances: rows
            .filter((r) => r.participantKey === userKey)
            .map((r) => ({
              currency: r.currency,
              netBalanceMinor: minorToString(r.netBalanceMinor),
            })),
          friendNetBalances: rows
            .filter((r) => r.participantKey === friendKey)
            .map((r) => ({
              currency: r.currency,
              netBalanceMinor: minorToString(r.netBalanceMinor),
            })),
        };
      }),
    };
  }

  async reconcileGroup(userId: string, groupId: string) {
    await this.authz.assertGroupMembership(userId, groupId, GroupRole.ADMIN);
    return this.ledger.reconcileContext(`group:${groupId}`);
  }
}
