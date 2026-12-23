import { Injectable } from '@nestjs/common';
import {
  ActivityEventType,
  ConnectionPolicy,
  ConnectionRequestPolicy,
  ConnectionStatus,
  NotificationType,
  Prisma,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  hashPhoneNumber,
  normalizePhoneE164,
} from '../common/phone/phone.utils';
import {
  DiscoverUsersQueryDto,
  ListConnectionsQueryDto,
  MatchContactsDto,
  UpdatePrivacyPreferencesDto,
} from './dto/social.dto';
import { SocialErrors } from './social.errors';
import {
  normalizeAndValidateUsername,
  USERNAME_CHANGE_COOLDOWN_DAYS,
} from './username.rules';

export interface PublicProfileView {
  id: string;
  username: string | null;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  connectionStatus:
    | 'SELF'
    | 'NONE'
    | 'PENDING_OUTGOING'
    | 'PENDING_INCOMING'
    | 'ACCEPTED';
  connectionId: string | null;
  mutualConnectionCount: number;
  profileShareUrl: string;
  qrPayload: string;
}

export function canonicalPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function directPairKeyOf(a: string, b: string): string {
  const [low, high] = canonicalPair(a, b);
  return `${low}:${high}`;
}

@Injectable()
export class SocialService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ensures a user always has a unique default `@username` saved in PostgreSQL.
   * Leaves `usernameUpdatedAt` null so the user can change this auto-assigned
   * handle right away without triggering the 30-day change cooldown.
   */
  async ensureDefaultUsername(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, displayName: true, email: true },
    });
    if (!user) return null;
    if (user.username) return user.username;

    const rawSource = user.displayName || user.email?.split('@')[0] || 'artha_user';
    const base =
      rawSource
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 22) || 'artha_user';

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const suffix =
        attempt === 0
          ? ''
          : `_${Math.floor(100 + Math.random() * 9000)}`;
      const candidate = `${base.length < 3 ? `user_${base}` : base}${suffix}`.slice(
        0,
        30,
      );
      const normalizedCandidate = candidate.toLowerCase();
      try {
        const updated = await this.prisma.user.update({
          where: { id: userId },
          data: {
            username: candidate,
            normalizedUsername: normalizedCandidate,
          },
          select: { username: true },
        });
        return updated.username;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          continue;
        }
        throw err;
      }
    }
    return null;
  }

  async checkUsernameAvailability(
    rawUsername: string,
    currentUserId?: string,
  ): Promise<{
    username: string;
    normalizedUsername: string;
    available: boolean;
  }> {
    const { username, normalizedUsername } =
      normalizeAndValidateUsername(rawUsername);

    const existing = await this.prisma.user.findUnique({
      where: { normalizedUsername },
      select: { id: true },
    });

    const available = !existing || existing.id === currentUserId;
    return { username, normalizedUsername, available };
  }

  async updateUsername(
    userId: string,
    rawUsername: string,
  ): Promise<{
    id: string;
    username: string;
    normalizedUsername: string;
    usernameUpdatedAt: string;
  }> {
    const { username, normalizedUsername } =
      normalizeAndValidateUsername(rawUsername);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        normalizedUsername: true,
        usernameUpdatedAt: true,
        deletedAt: true,
      },
    });

    if (!user || user.deletedAt !== null) {
      throw SocialErrors.userNotFound();
    }

    if (user.normalizedUsername === normalizedUsername) {
      // Allow case-only cosmetic update if unchanged normalized
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: { username },
        select: {
          id: true,
          username: true,
          normalizedUsername: true,
          usernameUpdatedAt: true,
        },
      });
      return {
        id: updated.id,
        username: updated.username!,
        normalizedUsername: updated.normalizedUsername!,
        usernameUpdatedAt: (
          updated.usernameUpdatedAt ?? new Date()
        ).toISOString(),
      };
    }

    // Enforce cooldown only if username was previously changed
    if (user.usernameUpdatedAt) {
      const nextAllowed = new Date(
        user.usernameUpdatedAt.getTime() +
          USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000,
      );
      if (nextAllowed > new Date()) {
        throw SocialErrors.usernameCooldown(nextAllowed);
      }
    }

    try {
      const now = new Date();
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: {
          username,
          normalizedUsername,
          usernameUpdatedAt: now,
        },
        select: {
          id: true,
          username: true,
          normalizedUsername: true,
          usernameUpdatedAt: true,
        },
      });
      return {
        id: updated.id,
        username: updated.username!,
        normalizedUsername: updated.normalizedUsername!,
        usernameUpdatedAt: updated.usernameUpdatedAt!.toISOString(),
      };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw SocialErrors.usernameTaken();
      }
      throw err;
    }
  }

  async getPrivacyPreferences(userId: string) {
    const existing = await this.prisma.userPrivacyPreference.findUnique({
      where: { userId },
    });
    if (existing) return existing;

    return this.prisma.userPrivacyPreference.create({
      data: { userId },
    });
  }

  async updatePrivacyPreferences(
    userId: string,
    dto: UpdatePrivacyPreferencesDto,
  ) {
    return this.prisma.userPrivacyPreference.upsert({
      where: { userId },
      create: {
        userId,
        ...dto,
      },
      update: {
        ...dto,
      },
    });
  }

  async isBlockedEitherWay(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const block = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: userA, blockedId: userB },
          { blockerId: userB, blockedId: userA },
        ],
      },
      select: { id: true },
    });
    return block !== null;
  }

  async areConnected(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    const [userLowId, userHighId] = canonicalPair(userA, userB);
    const conn = await this.prisma.userConnection.findUnique({
      where: { userLowId_userHighId: { userLowId, userHighId } },
      select: { status: true },
    });
    return conn?.status === ConnectionStatus.ACCEPTED;
  }

  async canCreateDirectExpense(
    creatorId: string,
    counterpartyId: string,
  ): Promise<{ allowed: boolean; reason?: string }> {
    if (await this.isBlockedEitherWay(creatorId, counterpartyId)) {
      return {
        allowed: false,
        reason: 'Direct expenses are not allowed between blocked users.',
      };
    }

    const pref = await this.prisma.userPrivacyPreference.findUnique({
      where: { userId: counterpartyId },
      select: { allowDirectExpensesFrom: true },
    });
    const policy =
      pref?.allowDirectExpensesFrom ?? ConnectionPolicy.CONNECTIONS_ONLY;

    if (policy === ConnectionPolicy.CONNECTIONS_ONLY) {
      const connected = await this.areConnected(creatorId, counterpartyId);
      if (!connected) {
        return {
          allowed: false,
          reason:
            'You must be mutually connected with this user to add a direct expense.',
        };
      }
    }

    return { allowed: true };
  }

  private async getBlockedIdsSet(userId: string): Promise<Set<string>> {
    const blocks = await this.prisma.userBlock.findMany({
      where: {
        OR: [{ blockerId: userId }, { blockedId: userId }],
      },
      select: { blockerId: true, blockedId: true },
    });
    const set = new Set<string>();
    for (const b of blocks) {
      set.add(b.blockerId === userId ? b.blockedId : b.blockerId);
    }
    return set;
  }

  private async getAcceptedFriendIds(userId: string): Promise<Set<string>> {
    const conns = await this.prisma.userConnection.findMany({
      where: {
        status: ConnectionStatus.ACCEPTED,
        OR: [{ userLowId: userId }, { userHighId: userId }],
      },
      select: { userLowId: true, userHighId: true },
    });
    const set = new Set<string>();
    for (const c of conns) {
      set.add(c.userLowId === userId ? c.userHighId : c.userLowId);
    }
    return set;
  }

  async getPublicProfile(
    viewerId: string,
    identifier: string,
  ): Promise<PublicProfileView> {
    const clean = identifier.trim();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        clean,
      );

    const normalizedLookup = clean.replace(/^@+/, '').toLowerCase();
    const target = await this.prisma.user.findFirst({
      where: isUuid
        ? { id: clean, deletedAt: null, status: UserStatus.ACTIVE }
        : {
            OR: [
              { normalizedUsername: normalizedLookup },
              { username: { equals: normalizedLookup, mode: 'insensitive' } },
            ],
            deletedAt: null,
            status: UserStatus.ACTIVE,
          },
      select: {
        id: true,
        username: true,
        displayName: true,
        bio: true,
        avatarUrl: true,
      },
    });

    if (!target) {
      throw SocialErrors.userNotFound();
    }

    if (target.id === viewerId && !target.username) {
      const assigned = await this.ensureDefaultUsername(target.id);
      if (assigned) target.username = assigned;
    }

    if (target.id !== viewerId && (await this.isBlockedEitherWay(viewerId, target.id))) {
      throw SocialErrors.userNotFound();
    }

    let connectionStatus: PublicProfileView['connectionStatus'] = 'NONE';
    let connectionId: string | null = null;
    let mutualConnectionCount = 0;

    if (target.id === viewerId) {
      connectionStatus = 'SELF';
    } else {
      const [userLowId, userHighId] = canonicalPair(viewerId, target.id);
      const conn = await this.prisma.userConnection.findUnique({
        where: { userLowId_userHighId: { userLowId, userHighId } },
        select: { id: true, status: true, requesterId: true },
      });
      if (conn) {
        if (conn.status === ConnectionStatus.ACCEPTED) {
          connectionStatus = 'ACCEPTED';
          connectionId = conn.id;
        } else if (conn.status === ConnectionStatus.PENDING) {
          connectionStatus =
            conn.requesterId === viewerId
              ? 'PENDING_OUTGOING'
              : 'PENDING_INCOMING';
          connectionId = conn.id;
        }
      }

      const [viewerFriends, targetFriends] = await Promise.all([
        this.getAcceptedFriendIds(viewerId),
        this.getAcceptedFriendIds(target.id),
      ]);
      for (const f of viewerFriends) {
        if (targetFriends.has(f)) mutualConnectionCount++;
      }
    }

    const shareHandle = target.username ? `@${target.username}` : target.id;
    const profileShareUrl = `artha://u/${target.username ?? target.id}`;
    const qrPayload = `artha://u/${target.username ?? target.id}`;

    return {
      id: target.id,
      username: target.username,
      displayName: target.displayName,
      bio: target.bio,
      avatarUrl: target.avatarUrl,
      connectionStatus,
      connectionId,
      mutualConnectionCount,
      profileShareUrl,
      qrPayload: `${qrPayload}|${shareHandle}`,
    };
  }

  async discoverUsers(viewerId: string, query: DiscoverUsersQueryDto) {
    const limit = query.limit ?? 20;
    const blockedIds = await this.getBlockedIdsSet(viewerId);
    const excludeIds = [viewerId, ...blockedIds];

    const where: Prisma.UserWhereInput = {
      id: { notIn: excludeIds },
      deletedAt: null,
      status: UserStatus.ACTIVE,
      isActive: true,
    };

    const rawQuery = query.query ?? query.q;
    if (query.exactEmail) {
      const normalizedEmail = query.exactEmail.trim().toLowerCase();
      where.normalizedEmail = normalizedEmail;
      where.privacyPreference = {
        is: { discoverableByEmail: true },
      };
    } else if (query.exactPhone) {
      const hash=hashPhoneNumber(query.exactPhone);
      if(!hash || !await this.prisma.user.count({where:{id:viewerId,phoneVerifiedAt:{not:null}}}))return {items:[],nextCursor:null};
      where.privacyPreference = { is: { discoverableByPhone: true } };
      where.phoneNumberHash = hash;
      where.phoneVerifiedAt = { not: null };
    } else if (rawQuery && rawQuery.trim().length > 0) {
      const q = rawQuery.trim();
      const normQ = q.replace(/^@+/, '').toLowerCase();
      const orFilters: Prisma.UserWhereInput[] = [
        {
          normalizedUsername: { startsWith: normQ },
          OR: [
            { privacyPreference: null },
            { privacyPreference: { is: { discoverableByUsername: true } } },
          ],
        },
        {
          displayName: { contains: q, mode: 'insensitive' },
          OR: [
            { privacyPreference: null },
            { privacyPreference: { is: { discoverableByDisplayName: true } } },
          ],
        },
      ];
      if (q.includes('@') && q.includes('.')) {
        orFilters.push({
          normalizedEmail: q.toLowerCase(),
          OR: [
            { privacyPreference: null },
            { privacyPreference: { is: { discoverableByEmail: true } } },
          ],
        });
      }
      where.OR = orFilters;
    } else {
      where.OR = [
        { privacyPreference: null },
        { privacyPreference: { is: { discoverableByUsername: true } } },
      ];
    }

    const users = await this.prisma.user.findMany({
      where,
      select: {
        id: true,
        username: true,
        displayName: true,
        bio: true,
        avatarUrl: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = users.length > limit;
    const slice = hasMore ? users.slice(0, limit) : users;
    const nextCursor = hasMore ? slice[slice.length - 1].id : null;

    // Attach connectionStatus in a single batch query
    const candidateIds = slice.map((u) => u.id);
    const connections =
      candidateIds.length > 0
        ? await this.prisma.userConnection.findMany({
            where: {
              OR: [
                { userLowId: viewerId, userHighId: { in: candidateIds } },
                { userHighId: viewerId, userLowId: { in: candidateIds } },
              ],
            },
            select: {
              id: true,
              userLowId: true,
              userHighId: true,
              requesterId: true,
              status: true,
            },
          })
        : [];

    const connByOther = new Map<
      string,
      { id: string; status: ConnectionStatus; requesterId: string }
    >();
    for (const c of connections) {
      const other = c.userLowId === viewerId ? c.userHighId : c.userLowId;
      connByOther.set(other, c);
    }

    const items = slice.map((u) => {
      const conn = connByOther.get(u.id);
      let connectionStatus: PublicProfileView['connectionStatus'] = 'NONE';
      if (conn) {
        if (conn.status === ConnectionStatus.ACCEPTED) {
          connectionStatus = 'ACCEPTED';
        } else if (conn.status === ConnectionStatus.PENDING) {
          connectionStatus =
            conn.requesterId === viewerId
              ? 'PENDING_OUTGOING'
              : 'PENDING_INCOMING';
        }
      }
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        bio: u.bio,
        avatarUrl: u.avatarUrl,
        connectionStatus,
        connectionId: conn?.id ?? null,
      };
    });

    return { items, nextCursor, hasMore };
  }

  async matchContacts(viewerId: string, dto: MatchContactsDto) {
    const blockedIds = await this.getBlockedIdsSet(viewerId);
    const excludeIds = [viewerId, ...blockedIds];

    const emailSet = new Set<string>();
    const phoneHashSet = new Set<string>();

    for (const entry of dto.contacts) {
      for (const em of entry.emails ?? []) {
        const norm = em.trim().toLowerCase();
        if (norm) emailSet.add(norm);
      }
      for (const ph of entry.phones ?? []) {
        const h = hashPhoneNumber(ph);
        if (h) phoneHashSet.add(h);
      }
    }

    if (emailSet.size === 0 && phoneHashSet.size === 0) {
      return { matches: [] };
    }

    const orClauses: Prisma.UserWhereInput[] = [];
    if (emailSet.size > 0) {
      orClauses.push({
        normalizedEmail: { in: Array.from(emailSet) },
        OR: [
          { privacyPreference: null },
          { privacyPreference: { is: { discoverableByEmail: true } } },
        ],
      });
    }
    if (phoneHashSet.size > 0 && await this.prisma.user.count({where:{id:viewerId,phoneVerifiedAt:{not:null}}})) {
      orClauses.push({
        privacyPreference: { is: { discoverableByPhone: true } },
        phoneNumberHash: { in: Array.from(phoneHashSet) },
        phoneVerifiedAt: { not: null },
      });
    }

    const users = await this.prisma.user.findMany({
      where: {
        id: { notIn: excludeIds },
        deletedAt: null,
        status: UserStatus.ACTIVE,
        isActive: true,
        OR: orClauses,
      },
      select: {
        id: true,
        username: true,
        displayName: true,
        avatarUrl: true,
        normalizedEmail: true,
        phoneNumberHash: true,phoneVerifiedAt:true,privacyPreference:true,
      },
    });

    if (users.length === 0) {
      return { matches: [] };
    }

    const candidateIds = users.map((u) => u.id);
    const connections = await this.prisma.userConnection.findMany({
      where: {
        OR: [
          { userLowId: viewerId, userHighId: { in: candidateIds } },
          { userHighId: viewerId, userLowId: { in: candidateIds } },
        ],
      },
      select: {
        id: true,
        userLowId: true,
        userHighId: true,
        requesterId: true,
        status: true,
      },
    });

    const connByOther = new Map<
      string,
      { id: string; status: ConnectionStatus; requesterId: string }
    >();
    for (const c of connections) {
      const other = c.userLowId === viewerId ? c.userHighId : c.userLowId;
      connByOther.set(other, c);
    }

    const byEmail = new Map<string, typeof users[number]>();
    const byPhoneHash = new Map<string, typeof users[number]>();
    for (const u of users) {
      if (u.normalizedEmail) byEmail.set(u.normalizedEmail, u);
      if (u.phoneNumberHash && u.phoneVerifiedAt && u.privacyPreference?.discoverableByPhone) byPhoneHash.set(u.phoneNumberHash, u);
    }

    const matches: Array<{
      contactId: string;
      user: {
        id: string;
        username: string | null;
        displayName: string;
        avatarUrl: string | null;
        connectionStatus: PublicProfileView['connectionStatus'];
        requestId: string | null;
      };
    }> = [];

    for (const entry of dto.contacts) {
      let matchedUser: typeof users[number] | undefined;
      for (const em of entry.emails ?? []) {
        const u = byEmail.get(em.trim().toLowerCase());
        if (u) {
          matchedUser = u;
          break;
        }
      }
      if (!matchedUser) {
        for (const ph of entry.phones ?? []) {
          const h = hashPhoneNumber(ph);
          const u = h ? byPhoneHash.get(h) : undefined;
          if (u) {
            matchedUser = u;
            break;
          }
        }
      }

      if (matchedUser) {
        const conn = connByOther.get(matchedUser.id);
        let connectionStatus: PublicProfileView['connectionStatus'] = 'NONE';
        if (conn) {
          if (conn.status === ConnectionStatus.ACCEPTED) {
            connectionStatus = 'ACCEPTED';
          } else if (conn.status === ConnectionStatus.PENDING) {
            connectionStatus =
              conn.requesterId === viewerId
                ? 'PENDING_OUTGOING'
                : 'PENDING_INCOMING';
          }
        }
        matches.push({
          contactId: entry.contactId,
          user: {
            id: matchedUser.id,
            username: matchedUser.username,
            displayName: matchedUser.displayName,
            avatarUrl: matchedUser.avatarUrl,
            connectionStatus,
            requestId: conn?.id ?? null,
          },
        });
      }
    }

    return { matches };
  }

  /**
   * POST /contacts/match — index-mapped, privacy-preserving contact discovery.
   * Requires the caller to have a verified mobile number, never persists
   * unmatched numbers, and only returns verified, active, discoverable users.
   */
  async matchPhoneNumbers(viewerId: string, rawPhoneNumbers: string[]) {
    const viewer = await this.prisma.user.findUnique({
      where: { id: viewerId },
      select: { phoneVerifiedAt: true },
    });
    if (!viewer?.phoneVerifiedAt) {
      return {
        matches: [],
        requiresPhoneVerification: true,
      };
    }

    const blockedIds = await this.getBlockedIdsSet(viewerId);
    const excludeIds = [viewerId, ...blockedIds];

    const bounded = rawPhoneNumbers.slice(0, 500);
    const hashByIndex = new Map<number, string>();
    const uniqueHashes = new Set<string>();

    bounded.forEach((raw, idx) => {
      const e164 = normalizePhoneE164(raw);
      const h = e164 ? hashPhoneNumber(e164) : null;
      if (h) {
        hashByIndex.set(idx, h);
        uniqueHashes.add(h);
      }
    });

    if (uniqueHashes.size === 0) {
      return { matches: [] };
    }

    const users = await this.prisma.user.findMany({
      where: {
        id: { notIn: excludeIds },
        deletedAt: null,
        status: UserStatus.ACTIVE,
        isActive: true,
        phoneVerifiedAt: { not: null },
        privacyPreference: { is: { discoverableByPhone: true } },
        phoneNumberHash: { in: Array.from(uniqueHashes) },
      },
      select: {
        id: true,
        displayName: true,
        username: true,
        avatarUrl: true,
        phoneNumberHash: true,
      },
    });

    if (users.length === 0) {
      return { matches: [] };
    }

    const byHash = new Map<string, (typeof users)[number]>();
    for (const u of users) {
      if (u.phoneNumberHash) byHash.set(u.phoneNumberHash, u);
    }

    const candidateIds = users.map((u) => u.id);
    const connections = await this.prisma.userConnection.findMany({
      where: {
        OR: [
          { userLowId: viewerId, userHighId: { in: candidateIds } },
          { userHighId: viewerId, userLowId: { in: candidateIds } },
        ],
      },
      select: {
        id: true,
        userLowId: true,
        userHighId: true,
        requesterId: true,
        status: true,
      },
    });
    const connByOther = new Map<
      string,
      { id: string; status: ConnectionStatus; requesterId: string }
    >();
    for (const c of connections) {
      const other = c.userLowId === viewerId ? c.userHighId : c.userLowId;
      connByOther.set(other, c);
    }

    const matches: Array<{
      contactIndex: number;
      userId: string;
      displayName: string;
      username: string | null;
      avatarUrl: string | null;
      friendshipStatus:
        | 'NONE'
        | 'PENDING_SENT'
        | 'PENDING_RECEIVED'
        | 'ACCEPTED'
        | 'BLOCKED';
      requestId: string | null;
    }> = [];

    for (const [contactIndex, h] of hashByIndex.entries()) {
      const matched = byHash.get(h);
      if (!matched) continue;
      const conn = connByOther.get(matched.id);
      let friendshipStatus:
        | 'NONE'
        | 'PENDING_SENT'
        | 'PENDING_RECEIVED'
        | 'ACCEPTED'
        | 'BLOCKED' = 'NONE';
      if (conn) {
        if (conn.status === ConnectionStatus.ACCEPTED) {
          friendshipStatus = 'ACCEPTED';
        } else if (conn.status === ConnectionStatus.PENDING) {
          friendshipStatus =
            conn.requesterId === viewerId ? 'PENDING_SENT' : 'PENDING_RECEIVED';
        }
      }
      matches.push({
        contactIndex,
        userId: matched.id,
        displayName: matched.displayName,
        username: matched.username,
        avatarUrl: matched.avatarUrl,
        friendshipStatus,
        requestId: conn?.id ?? null,
      });
    }

    return { matches };
  }

  async sendConnectionRequest(
    requesterId: string,
    recipientId: string,
    source: 'MANUAL' | 'QR' = 'MANUAL',
  ) {
    const isInstantQr = source === 'QR';
    if (requesterId === recipientId) {
      throw SocialErrors.selfActionNotAllowed('connect with');
    }

    const recipient = await this.prisma.user.findFirst({
      where: { id: recipientId, deletedAt: null, status: UserStatus.ACTIVE },
      include: { privacyPreference: true },
    });

    if (!recipient) {
      throw SocialErrors.userNotFound();
    }

    if (await this.isBlockedEitherWay(requesterId, recipientId)) {
      throw SocialErrors.userBlocked();
    }

    const policy =
      recipient.privacyPreference?.connectionRequestPolicy ??
      ConnectionRequestPolicy.EVERYONE;

    if (policy === ConnectionRequestPolicy.NOBODY) {
      throw SocialErrors.connectionPolicyBlocked();
    }

    if (policy === ConnectionRequestPolicy.MUTUAL_CONNECTIONS) {
      const [reqFriends, recFriends] = await Promise.all([
        this.getAcceptedFriendIds(requesterId),
        this.getAcceptedFriendIds(recipientId),
      ]);
      let hasMutual = false;
      for (const f of reqFriends) {
        if (recFriends.has(f)) {
          hasMutual = true;
          break;
        }
      }
      if (!hasMutual) {
        throw SocialErrors.connectionPolicyBlocked();
      }
    }

    const [userLowId, userHighId] = canonicalPair(requesterId, recipientId);

    return this.prisma.$transaction(async (tx) => {
      const requester = await tx.user.findUnique({
        where: { id: requesterId },
        select: { displayName: true, username: true },
      });
      const requesterLabel = requester?.username
        ? `${requester.displayName} (@${requester.username})`
        : requester?.displayName || 'Someone';

      const existing = await tx.userConnection.findUnique({
        where: { userLowId_userHighId: { userLowId, userHighId } },
      });

      if (existing) {
        if (existing.status === ConnectionStatus.ACCEPTED) {
          throw SocialErrors.connectionAlreadyExists();
        }
        if (existing.status === ConnectionStatus.PENDING) {
          if (existing.requesterId === requesterId && !isInstantQr) {
            throw SocialErrors.connectionPending();
          }
          // Simultaneous cross-request or QR instant add: deterministically accept!
          const now = new Date();
          const accepted = await tx.userConnection.update({
            where: { id: existing.id },
            data: {
              status: ConnectionStatus.ACCEPTED,
              respondedAt: now,
            },
          });
          await tx.activityEvent.create({
            data: {
              eventType: ActivityEventType.CONNECTION_ACCEPTED,
              actorId: requesterId,
              targetUserId: recipientId,
              summary: isInstantQr ? 'Connected via QR code' : 'Connection request accepted',
            },
          });
          await tx.notification.create({
            data: {
              userId: recipientId,
              type: NotificationType.CONNECTION_ACCEPTED,
              title: isInstantQr ? 'New friend added' : 'Friend request accepted',
              body: isInstantQr
                ? `${requesterLabel} added you via QR code. You can now split expenses together!`
                : `${requesterLabel} accepted your friend request. You can now split expenses together!`,
              deepLink: `/users/${requesterId}`,
              dedupeKey: `conn-accepted:${existing.id}`,
            },
          });
          return { connection: accepted, autoAccepted: true };
        }

        // DECLINED or CANCELLED -> re-request (or instant accept for QR)
        const reopened = await tx.userConnection.update({
          where: { id: existing.id },
          data: {
            requesterId,
            recipientId,
            status: isInstantQr ? ConnectionStatus.ACCEPTED : ConnectionStatus.PENDING,
            respondedAt: isInstantQr ? new Date() : null,
          },
        });
        await tx.notification.create({
          data: {
            userId: recipientId,
            type: isInstantQr
              ? NotificationType.CONNECTION_ACCEPTED
              : NotificationType.CONNECTION_REQUEST,
            title: isInstantQr ? 'New friend added' : 'New friend request',
            body: isInstantQr
              ? `${requesterLabel} added you via QR code. You can now split expenses together!`
              : `${requesterLabel} wants to be your friend on Artha.`,
            deepLink: isInstantQr ? `/users/${requesterId}` : `/connections/requests`,
            dedupeKey: `conn-req:${reopened.id}:${reopened.updatedAt.getTime()}`,
          },
        });
        return { connection: reopened, autoAccepted: isInstantQr };
      }

      const created = await tx.userConnection.create({
        data: {
          userLowId,
          userHighId,
          requesterId,
          recipientId,
          status: isInstantQr ? ConnectionStatus.ACCEPTED : ConnectionStatus.PENDING,
          respondedAt: isInstantQr ? new Date() : null,
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: isInstantQr
            ? ActivityEventType.CONNECTION_ACCEPTED
            : ActivityEventType.CONNECTION_REQUESTED,
          actorId: requesterId,
          targetUserId: recipientId,
          summary: isInstantQr ? 'Connected via QR code' : 'Connection request sent',
        },
      });
      await tx.notification.create({
        data: {
          userId: recipientId,
          type: isInstantQr
            ? NotificationType.CONNECTION_ACCEPTED
            : NotificationType.CONNECTION_REQUEST,
          title: isInstantQr ? 'New friend added' : 'New friend request',
          body: isInstantQr
            ? `${requesterLabel} added you via QR code. You can now split expenses together!`
            : `${requesterLabel} wants to be your friend on Artha.`,
          deepLink: isInstantQr ? `/users/${requesterId}` : `/connections/requests`,
          dedupeKey: `conn-req:${created.id}`,
        },
      });

      return { connection: created, autoAccepted: isInstantQr };
    });
  }

  async acceptConnectionRequest(userId: string, connectionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const conn = await tx.userConnection.findUnique({
        where: { id: connectionId },
      });
      if (!conn) throw SocialErrors.connectionNotFound();
      if (conn.recipientId !== userId) {
        throw SocialErrors.invalidTransition(
          'Only the recipient can accept a connection request.',
        );
      }
      if (conn.status !== ConnectionStatus.PENDING) {
        throw SocialErrors.invalidTransition(
          `Cannot accept a connection in ${conn.status} state.`,
        );
      }
      if (await this.isBlockedEitherWay(conn.requesterId, conn.recipientId)) {
        throw SocialErrors.userBlocked();
      }

      const updated = await tx.userConnection.update({
        where: { id: connectionId },
        data: {
          status: ConnectionStatus.ACCEPTED,
          respondedAt: new Date(),
        },
      });

      const accepter = await tx.user.findUnique({
        where: { id: userId },
        select: { displayName: true, username: true },
      });
      const accepterLabel = accepter?.username
        ? `${accepter.displayName} (@${accepter.username})`
        : accepter?.displayName || 'Your friend';

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.CONNECTION_ACCEPTED,
          actorId: userId,
          targetUserId: conn.requesterId,
          summary: `${accepterLabel} accepted your friend request`,
        },
      });
      await tx.notification.create({
        data: {
          userId: conn.requesterId,
          type: NotificationType.CONNECTION_ACCEPTED,
          title: 'Friend request accepted',
          body: `${accepterLabel} accepted your friend request. You can now split expenses together!`,
          deepLink: `/users/${userId}`,
          dedupeKey: `conn-accepted:${connectionId}`,
        },
      });

      return updated;
    });
  }

  async declineConnectionRequest(userId: string, connectionId: string) {
    const conn = await this.prisma.userConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) throw SocialErrors.connectionNotFound();
    if (conn.recipientId !== userId) {
      throw SocialErrors.invalidTransition(
        'Only the recipient can decline a connection request.',
      );
    }
    if (conn.status !== ConnectionStatus.PENDING) {
      throw SocialErrors.invalidTransition(
        `Cannot decline a connection in ${conn.status} state.`,
      );
    }

    return this.prisma.userConnection.update({
      where: { id: connectionId },
      data: {
        status: ConnectionStatus.DECLINED,
        respondedAt: new Date(),
      },
    });
  }

  async cancelConnectionRequest(userId: string, connectionId: string) {
    const conn = await this.prisma.userConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) throw SocialErrors.connectionNotFound();
    if (conn.requesterId !== userId) {
      throw SocialErrors.invalidTransition(
        'Only the requester can cancel an outgoing connection request.',
      );
    }
    if (conn.status !== ConnectionStatus.PENDING) {
      throw SocialErrors.invalidTransition(
        `Cannot cancel a connection in ${conn.status} state.`,
      );
    }

    return this.prisma.userConnection.update({
      where: { id: connectionId },
      data: {
        status: ConnectionStatus.CANCELLED,
        respondedAt: new Date(),
      },
    });
  }

  async removeConnection(userId: string, targetUserId: string) {
    if (userId === targetUserId) {
      throw SocialErrors.selfActionNotAllowed('disconnect from');
    }
    const [userLowId, userHighId] = canonicalPair(userId, targetUserId);
    const conn = await this.prisma.userConnection.findUnique({
      where: { userLowId_userHighId: { userLowId, userHighId } },
    });
    if (!conn || conn.status !== ConnectionStatus.ACCEPTED) {
      throw SocialErrors.connectionNotFound();
    }

    await this.prisma.userConnection.delete({ where: { id: conn.id } });
    return { removed: true, userId: targetUserId };
  }

  async listConnections(userId: string, query: ListConnectionsQueryDto) {
    const limit = query.limit ?? 25;
    const rows = await this.prisma.userConnection.findMany({
      where: {
        status: ConnectionStatus.ACCEPTED,
        OR: [{ userLowId: userId }, { userHighId: userId }],
      },
      include: {
        userLow: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            deletedAt: true,
          },
        },
        userHigh: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
            deletedAt: true,
          },
        },
      },
      orderBy: [{ respondedAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? slice[slice.length - 1].id : null;

    const search = query.search?.trim().toLowerCase();
    const items = slice
      .map((c) => {
        const peer = c.userLowId === userId ? c.userHigh : c.userLow;
        return {
          connectionId: c.id,
          connectedAt: (c.respondedAt ?? c.createdAt).toISOString(),
          user: {
            id: peer.id,
            username: peer.username,
            displayName: peer.displayName,
            avatarUrl: peer.avatarUrl,
          },
        };
      })
      .filter((item) => {
        if (!search) return true;
        return (
          item.user.displayName.toLowerCase().includes(search) ||
          (item.user.username ?? '').toLowerCase().includes(search)
        );
      });

    return { items, nextCursor, hasMore };
  }

  async listIncomingRequests(userId: string, query: ListConnectionsQueryDto) {
    const limit = query.limit ?? 25;
    const rows = await this.prisma.userConnection.findMany({
      where: {
        recipientId: userId,
        status: ConnectionStatus.PENDING,
      },
      include: {
        userLow: {
          select: { id: true, username: true, displayName: true, avatarUrl: true },
        },
        userHigh: {
          select: { id: true, username: true, displayName: true, avatarUrl: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? slice[slice.length - 1].id : null;

    return {
      items: slice.map((c) => {
        const requester =
          c.requesterId === c.userLowId ? c.userLow : c.userHigh;
        return {
          id: c.id,
          createdAt: c.createdAt.toISOString(),
          requester,
        };
      }),
      nextCursor,
      hasMore,
    };
  }

  async listOutgoingRequests(userId: string, query: ListConnectionsQueryDto) {
    const limit = query.limit ?? 25;
    const rows = await this.prisma.userConnection.findMany({
      where: {
        requesterId: userId,
        status: ConnectionStatus.PENDING,
      },
      include: {
        userLow: {
          select: { id: true, username: true, displayName: true, avatarUrl: true },
        },
        userHigh: {
          select: { id: true, username: true, displayName: true, avatarUrl: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? slice[slice.length - 1].id : null;

    return {
      items: slice.map((c) => {
        const recipient =
          c.recipientId === c.userLowId ? c.userLow : c.userHigh;
        return {
          id: c.id,
          createdAt: c.createdAt.toISOString(),
          recipient,
        };
      }),
      nextCursor,
      hasMore,
    };
  }

  async blockUser(blockerId: string, blockedId: string, reason?: string) {
    if (blockerId === blockedId) {
      throw SocialErrors.selfActionNotAllowed('block');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: blockedId },
      select: { id: true, deletedAt: true },
    });
    if (!target || target.deletedAt !== null) {
      throw SocialErrors.userNotFound();
    }

    const [userLowId, userHighId] = canonicalPair(blockerId, blockedId);

    return this.prisma.$transaction(async (tx) => {
      const block = await tx.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId, blockedId } },
        create: {
          blockerId,
          blockedId,
          reason: reason?.trim() || null,
        },
        update: {
          reason: reason?.trim() || null,
        },
      });

      // Remove any existing connection or pending request without touching financial history
      await tx.userConnection.deleteMany({
        where: { userLowId, userHighId },
      });

      return block;
    });
  }

  async unblockUser(blockerId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({
      where: { blockerId, blockedId },
    });
    return { unblocked: true, userId: blockedId };
  }

  async listBlockedUsers(blockerId: string) {
    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerId },
      include: {
        blocked: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: blocks.map((b) => ({
        id: b.id,
        blockedAt: b.createdAt.toISOString(),
        reason: b.reason,
        user: b.blocked,
      })),
    };
  }
}
