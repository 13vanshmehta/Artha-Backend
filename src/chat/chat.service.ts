import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ChatEventKind,
  ChatMediaStatus,
  ChatMessage,
  ConversationKind,
  GroupMemberStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SocialService } from '../social/social.service';
import { ChatSignal } from './chat-signal';
import { deleteChatMediaObjects, s3ConfigFromEnv } from './s3-presign';
import {
  ChatHistoryQueryDto,
  ChatSyncQueryDto,
  RegisterChatDeviceDto,
  ReportMessageDto,
  SendChatMessageDto,
  UpdateConversationDto,
} from './chat.dto';

export const MAX_DEVICES_PER_USER = 10;
const SYNC_PAGE = 200;
const EVENT_PAGE = 500;
/** "Delete for everyone" window, like the big messengers. */
const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000;
/** lastSeenAt is written at most this often per device. */
const SEEN_WRITE_INTERVAL_MS = 60 * 60 * 1000;
const LONG_POLL_STEP_MS = 800;
/**
 * Chat writes take this transaction-scoped advisory lock before drawing from
 * chat_global_seq, so sequence order equals commit order and a sync cursor
 * can never skip a row that commits late. Writes are a few ms each.
 */
const CHAT_WRITE_LOCK = 724_001;
const LONG_POLL_STEP_NO_REDIS_MS = 2_500;

const directPairKey = (a: string, b: string) => [a, b].sort().join(':');

export interface ChatMessageView {
  id: string;
  conversationId: string;
  seq: string;
  cursor: string;
  senderId: string;
  senderDeviceId: string;
  clientMessageId: string;
  kind: string;
  ciphertext: string | null;
  nonce: string | null;
  /** This device's sealed copy of the message key; null = not sent to this device. */
  key: { wrappedKey: string; nonce: string; senderPublicKey: string | null } | null;
  replyToId: string | null;
  mediaId: string | null;
  deleted: boolean;
  createdAt: string;
}

/** Who may see and write to a conversation, decided live on every call. */
interface Access {
  conversationId: string;
  kind: ConversationKind;
  memberIds: string[];
  canPost: boolean;
  groupId: string | null;
  lastSeq: bigint;
}

/**
 * End-to-end encrypted chat for groups and friend pairs.
 *
 * The server never sees message content: it stores ciphertext plus, per
 * recipient device, the message key sealed to that device's public key. The
 * sealed-key rows double as each device's inbox, so sync is one indexed range
 * scan ("my keys after cursor"), and removed members stop receiving new
 * messages because no key is sealed for them.
 *
 * Ordering: every message gets a gapless per-conversation `seq` (row lock on
 * the conversation) and a global `globalSeq` (Postgres sequence) that is the
 * sync cursor. Redis holds a per-user "latest globalSeq" hint so idle syncs
 * and long-polls do not hit the database.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly social: SocialService,
    private readonly signal: ChatSignal,
  ) {}

  // ------------------------------------------------------------ devices

  async registerDevice(userId: string, dto: RegisterChatDeviceDto) {
    const existing = await this.prisma.chatDevice.findUnique({
      where: { userId_publicKey: { userId, publicKey: dto.publicKey } },
    });
    if (existing) {
      const device = await this.prisma.chatDevice.update({
        where: { id: existing.id },
        data: {
          label: dto.label,
          platform: dto.platform,
          revokedAt: null,
          lastSeenAt: new Date(),
        },
      });
      return this.deviceView(device);
    }
    const active = await this.prisma.chatDevice.count({
      where: { userId, revokedAt: null },
    });
    if (active >= MAX_DEVICES_PER_USER) {
      throw new ConflictException({
        errorCode: 'TOO_MANY_DEVICES',
        message: `You can use chat on up to ${MAX_DEVICES_PER_USER} devices. Remove one in Settings first.`,
      });
    }
    const device = await this.prisma.chatDevice.create({
      data: { userId, ...dto },
    });
    return this.deviceView(device);
  }

  async listDevices(userId: string) {
    const rows = await this.prisma.chatDevice.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    return { devices: rows.map((d) => this.deviceView(d)) };
  }

  async revokeDevice(userId: string, deviceId: string) {
    const res = await this.prisma.chatDevice.updateMany({
      where: { id: deviceId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) {
      throw new NotFoundException({
        errorCode: 'DEVICE_NOT_FOUND',
        message: 'Device not found.',
      });
    }
    return { revoked: true };
  }

  /** The calling device, checked to be the user's own and active. */
  async requireDevice(userId: string, deviceId: string | undefined) {
    if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) {
      throw new BadRequestException({
        errorCode: 'CHAT_DEVICE_REQUIRED',
        message: 'Send the X-Chat-Device header (register with POST /chat/devices).',
      });
    }
    const device = await this.prisma.chatDevice.findFirst({
      where: { id: deviceId, userId, revokedAt: null },
    });
    if (!device) {
      throw new ForbiddenException({
        errorCode: 'CHAT_DEVICE_REVOKED',
        message: 'This device is not registered for chat. Register it again.',
      });
    }
    if (Date.now() - device.lastSeenAt.getTime() > SEEN_WRITE_INTERVAL_MS) {
      await this.prisma.chatDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      });
    }
    return device;
  }

  private deviceView(d: {
    id: string;
    publicKey: string;
    label: string;
    platform: string;
    createdAt: Date;
    lastSeenAt: Date;
  }) {
    return {
      id: d.id,
      publicKey: d.publicKey,
      label: d.label,
      platform: d.platform,
      createdAt: d.createdAt.toISOString(),
      lastSeenAt: d.lastSeenAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ conversations

  /** Every chat the user can see: their groups, and friends they have talked to. */
  async listConversations(userId: string) {
    const groups = await this.prisma.expenseGroup.findMany({
      where: {
        deletedAt: null,
        members: { some: { userId, status: GroupMemberStatus.ACTIVE } },
      },
      select: {
        id: true,
        name: true,
        isArchived: true,
        conversation: { select: { id: true } },
      },
    });
    // Create missing group conversations in one go.
    const missing = groups.filter((g) => !g.conversation);
    if (missing.length > 0) {
      await this.prisma.conversation.createMany({
        data: missing.map((g) => ({ kind: ConversationKind.GROUP, groupId: g.id })),
        skipDuplicates: true,
      });
    }
    const groupConvs = await this.prisma.conversation.findMany({
      where: { groupId: { in: groups.map((g) => g.id) } },
    });
    await this.prisma.conversationMember.createMany({
      data: groupConvs.map((c) => ({ conversationId: c.id, userId })),
      skipDuplicates: true,
    });

    const directMemberships = await this.prisma.conversationMember.findMany({
      where: { userId, conversation: { kind: ConversationKind.DIRECT } },
      select: { conversationId: true },
    });
    const directConvs = directMemberships.length
      ? await this.prisma.conversation.findMany({
          where: { id: { in: directMemberships.map((m) => m.conversationId) } },
        })
      : [];

    const all = [...groupConvs, ...directConvs];
    const memberships = await this.prisma.conversationMember.findMany({
      where: { userId, conversationId: { in: all.map((c) => c.id) } },
    });
    const mine = new Map(memberships.map((m) => [m.conversationId, m]));

    const friendIds = directConvs
      .map((c) => c.directPairKey?.split(':').find((id) => id !== userId))
      .filter((v): v is string => Boolean(v));
    const friends = friendIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: friendIds } },
          select: { id: true, displayName: true, username: true, avatarUrl: true },
        })
      : [];
    const friendById = new Map(friends.map((f) => [f.id, f]));
    const groupById = new Map(groups.map((g) => [g.id, g]));

    const items = all.map((c) => {
      const m = mine.get(c.id);
      const lastRead = m?.lastReadSeq ?? 0n;
      const cleared = m?.clearedBeforeSeq ?? 0n;
      const unread = c.lastSeq > lastRead ? c.lastSeq - lastRead : 0n;
      const friendId = c.directPairKey?.split(':').find((id) => id !== userId) ?? null;
      const friend = friendId ? friendById.get(friendId) : undefined;
      const group = c.groupId ? groupById.get(c.groupId) : undefined;
      return {
        id: c.id,
        kind: c.kind,
        groupId: c.groupId,
        friendUserId: friendId,
        title: group?.name ?? friend?.displayName ?? 'Chat',
        subtitle: friend?.username ? `@${friend.username}` : null,
        // Only real URLs here; inline (base64) pictures would bloat the list.
        avatarUrl:
          friend?.avatarUrl && /^https?:\/\//.test(friend.avatarUrl)
            ? friend.avatarUrl
            : null,
        isArchived: group?.isArchived ?? false,
        lastSeq: c.lastSeq.toString(),
        lastReadSeq: lastRead.toString(),
        clearedBeforeSeq: cleared.toString(),
        unreadCount: Number(unread > 999n ? 999n : unread),
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        mutedUntil: m?.mutedUntil?.toISOString() ?? null,
      };
    });
    items.sort((a, b) =>
      (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''),
    );
    return { conversations: items };
  }

  /** Opens (or creates) the one-to-one chat with a friend. */
  async openDirect(userId: string, friendId: string) {
    if (friendId === userId) {
      throw new BadRequestException({
        errorCode: 'CHAT_SELF',
        message: 'You cannot chat with yourself.',
      });
    }
    await this.assertCanDirect(userId, friendId);
    const key = directPairKey(userId, friendId);
    let conv = await this.prisma.conversation.findUnique({
      where: { directPairKey: key },
    });
    if (!conv) {
      try {
        conv = await this.prisma.conversation.create({
          data: { kind: ConversationKind.DIRECT, directPairKey: key },
        });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          conv = await this.prisma.conversation.findUniqueOrThrow({
            where: { directPairKey: key },
          });
        } else throw err;
      }
    }
    await this.prisma.conversationMember.createMany({
      data: [
        { conversationId: conv.id, userId },
        { conversationId: conv.id, userId: friendId },
      ],
      skipDuplicates: true,
    });
    return { conversationId: conv.id };
  }

  /** Opens (or creates) a group's chat. */
  async openGroup(userId: string, groupId: string) {
    const member = await this.prisma.expenseGroupMember.findFirst({
      where: {
        groupId,
        userId,
        status: GroupMemberStatus.ACTIVE,
        group: { deletedAt: null },
      },
    });
    if (!member) throw this.noAccess();
    let conv = await this.prisma.conversation.findUnique({ where: { groupId } });
    if (!conv) {
      await this.prisma.conversation.createMany({
        data: [{ kind: ConversationKind.GROUP, groupId }],
        skipDuplicates: true,
      });
      conv = await this.prisma.conversation.findUniqueOrThrow({ where: { groupId } });
    }
    await this.prisma.conversationMember.createMany({
      data: [{ conversationId: conv.id, userId }],
      skipDuplicates: true,
    });
    return { conversationId: conv.id };
  }

  private async assertCanDirect(userId: string, friendId: string) {
    if (await this.social.isBlockedEitherWay(userId, friendId)) {
      throw new ForbiddenException({
        errorCode: 'USER_BLOCKED',
        message: 'You cannot chat with this person.',
      });
    }
    if (!(await this.social.areConnected(userId, friendId))) {
      throw new ForbiddenException({
        errorCode: 'NOT_CONNECTED',
        message: 'You can only chat with your friends on Artha.',
      });
    }
  }

  private noAccess() {
    return new ForbiddenException({
      errorCode: 'CHAT_ACCESS_DENIED',
      message: 'You are not part of this chat.',
    });
  }

  /**
   * Live membership: group chats follow group membership; friend chats need
   * an accepted connection and no block. Former members may still read what
   * they already have on their device, but the server gives them nothing new.
   */
  async access(userId: string, conversationId: string): Promise<Access> {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
    });
    if (!conv) throw this.noAccess();
    if (conv.kind === ConversationKind.GROUP) {
      const group = await this.prisma.expenseGroup.findFirst({
        where: { id: conv.groupId as string, deletedAt: null },
        select: {
          isArchived: true,
          members: {
            where: { status: GroupMemberStatus.ACTIVE },
            select: { userId: true },
          },
        },
      });
      const memberIds = group?.members.map((m) => m.userId) ?? [];
      if (!memberIds.includes(userId)) throw this.noAccess();
      return {
        conversationId: conv.id,
        kind: conv.kind,
        memberIds,
        canPost: !group?.isArchived,
        groupId: conv.groupId,
        lastSeq: conv.lastSeq,
      };
    }
    const ids = (conv.directPairKey ?? '').split(':');
    if (!ids.includes(userId) || ids.length !== 2) throw this.noAccess();
    const friendId = ids.find((id) => id !== userId) as string;
    const blocked = await this.social.isBlockedEitherWay(userId, friendId);
    if (blocked) throw this.noAccess();
    const connected = await this.social.areConnected(userId, friendId);
    return {
      conversationId: conv.id,
      kind: conv.kind,
      memberIds: ids,
      canPost: connected,
      groupId: null,
      lastSeq: conv.lastSeq,
    };
  }

  /** Public keys of every device the sender must seal the message key for. */
  async recipientDevices(userId: string, conversationId: string) {
    const acc = await this.access(userId, conversationId);
    const devices = await this.prisma.chatDevice.findMany({
      where: { userId: { in: acc.memberIds }, revokedAt: null },
      select: { id: true, userId: true, publicKey: true },
      orderBy: { createdAt: 'asc' },
    });
    return {
      conversationId,
      devices: devices.map((d) => ({
        deviceId: d.id,
        userId: d.userId,
        publicKey: d.publicKey,
      })),
    };
  }

  async updateConversation(
    userId: string,
    conversationId: string,
    dto: UpdateConversationDto,
  ) {
    await this.access(userId, conversationId);
    await this.prisma.conversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      create: {
        conversationId,
        userId,
        mutedUntil: dto.mutedUntil ? new Date(dto.mutedUntil) : null,
      },
      update: {
        ...(dto.mutedUntil !== undefined
          ? { mutedUntil: dto.mutedUntil ? new Date(dto.mutedUntil) : null }
          : {}),
      },
    });
    return { ok: true };
  }

  /** Hides everything up to now for this user only. */
  async clearConversation(userId: string, conversationId: string) {
    const acc = await this.access(userId, conversationId);
    await this.prisma.conversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      create: {
        conversationId,
        userId,
        clearedBeforeSeq: acc.lastSeq,
        lastReadSeq: acc.lastSeq,
      },
      update: { clearedBeforeSeq: acc.lastSeq, lastReadSeq: acc.lastSeq },
    });
    return { clearedBeforeSeq: acc.lastSeq.toString() };
  }

  // ------------------------------------------------------------ messages

  async send(
    userId: string,
    deviceId: string | undefined,
    conversationId: string,
    dto: SendChatMessageDto,
  ) {
    const device = await this.requireDevice(userId, deviceId);

    // A retry of a message that already went through returns it as-is.
    const prior = await this.prisma.chatMessage.findUnique({
      where: {
        senderId_clientMessageId: {
          senderId: userId,
          clientMessageId: dto.clientMessageId,
        },
      },
    });
    if (prior) {
      if (prior.conversationId !== conversationId) {
        throw new ConflictException({
          errorCode: 'CLIENT_MESSAGE_ID_REUSED',
          message: 'This message id was already used in another chat.',
        });
      }
      return { message: await this.viewFor(prior, device.id), replayed: true };
    }

    const acc = await this.access(userId, conversationId);
    if (!acc.canPost) {
      throw new ForbiddenException({
        errorCode: 'CHAT_READ_ONLY',
        message:
          acc.kind === ConversationKind.GROUP
            ? 'This group is archived. Restore it to send messages.'
            : 'You are no longer friends, so you cannot send messages here.',
      });
    }

    // The sealed keys must cover exactly the current devices of the members.
    const devices = await this.prisma.chatDevice.findMany({
      where: { userId: { in: acc.memberIds }, revokedAt: null },
      select: { id: true, userId: true, publicKey: true },
    });
    const expected = new Set(devices.map((d) => d.id));
    const given = new Set(dto.keys.map((k) => k.deviceId));
    const stale =
      given.size !== dto.keys.length ||
      expected.size !== given.size ||
      [...expected].some((id) => !given.has(id));
    if (stale) {
      throw new ConflictException({
        errorCode: 'DEVICE_LIST_CHANGED',
        message: 'Someone added or removed a device. Seal the message for the current list and resend.',
        details: {
          devices: devices.map((d) => ({
            deviceId: d.id,
            userId: d.userId,
            publicKey: d.publicKey,
          })),
        },
      });
    }

    if (dto.replyToId) {
      const parent = await this.prisma.chatMessage.findFirst({
        where: { id: dto.replyToId, conversationId },
        select: { id: true },
      });
      if (!parent) {
        throw new BadRequestException({
          errorCode: 'REPLY_NOT_FOUND',
          message: 'The message you are replying to is not in this chat.',
        });
      }
    }
    if (dto.mediaId) {
      const media = await this.prisma.chatMedia.findFirst({
        where: {
          id: dto.mediaId,
          conversationId,
          uploaderId: userId,
          status: ChatMediaStatus.READY,
        },
        select: { id: true },
      });
      if (!media) {
        throw new BadRequestException({
          errorCode: 'MEDIA_NOT_READY',
          message: 'Finish uploading the attachment first.',
        });
      }
    }

    let message: ChatMessage;
    try {
      message = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAT_WRITE_LOCK})`;
        // Row lock on the conversation gives a gapless per-chat order.
        const [{ lastSeq }] = await tx.$queryRaw<Array<{ lastSeq: bigint }>>`
          UPDATE "Conversation"
             SET "lastSeq" = "lastSeq" + 1, "lastMessageAt" = now(), "updatedAt" = now()
           WHERE "id" = ${conversationId}::uuid
       RETURNING "lastSeq"`;
        const [{ g }] = await tx.$queryRaw<Array<{ g: bigint }>>`
          SELECT nextval('chat_global_seq') AS g`;
        const created = await tx.chatMessage.create({
          data: {
            conversationId,
            seq: lastSeq,
            globalSeq: g,
            senderId: userId,
            senderDeviceId: device.id,
            clientMessageId: dto.clientMessageId,
            kind: dto.kind,
            ciphertext: dto.ciphertext,
            nonce: dto.nonce,
            replyToId: dto.replyToId ?? null,
            mediaId: dto.mediaId ?? null,
          },
        });
        await tx.chatMessageKey.createMany({
          data: dto.keys.map((k) => ({
            messageId: created.id,
            deviceId: k.deviceId,
            globalSeq: g,
            wrappedKey: k.wrappedKey,
            nonce: k.nonce,
          })),
        });
        // Everyone in the chat gets a read-state row; the sender has read it.
        await tx.conversationMember.createMany({
          data: acc.memberIds.map((uid) => ({ conversationId, userId: uid })),
          skipDuplicates: true,
        });
        await tx.conversationMember.update({
          where: { conversationId_userId: { conversationId, userId } },
          data: { lastReadSeq: lastSeq },
        });
        return created;
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // A concurrent retry won the race.
        const winner = await this.prisma.chatMessage.findUnique({
          where: {
            senderId_clientMessageId: {
              senderId: userId,
              clientMessageId: dto.clientMessageId,
            },
          },
        });
        if (winner) {
          return { message: await this.viewFor(winner, device.id), replayed: true };
        }
      }
      throw err;
    }

    await this.signal.raise(acc.memberIds, message.globalSeq);
    return { message: await this.viewFor(message, device.id), replayed: false };
  }

  /** Older messages of one chat, newest first, as this device can read them. */
  async history(
    userId: string,
    deviceId: string | undefined,
    conversationId: string,
    q: ChatHistoryQueryDto,
  ) {
    const device = await this.requireDevice(userId, deviceId);
    await this.access(userId, conversationId);
    const member = await this.prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { clearedBeforeSeq: true },
    });
    const limit = q.limit ?? 40;
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        conversationId,
        seq: {
          gt: member?.clearedBeforeSeq ?? 0n,
          ...(q.beforeSeq ? { lt: BigInt(q.beforeSeq) } : {}),
        },
      },
      orderBy: { seq: 'desc' },
      take: limit + 1,
      include: { keys: { where: { deviceId: device.id } } },
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const senderKeys = await this.senderKeys(page.map((m) => m.senderDeviceId));
    return {
      messages: page.map((m) => this.view(m, m.keys[0] ?? null, senderKeys)),
      hasMore,
    };
  }

  /**
   * Everything new for this device since `cursor`: messages sealed for it and
   * chat events (deletions, read receipts) in its chats. Optionally waits
   * (long-poll) until something arrives.
   */
  async sync(
    userId: string,
    deviceId: string | undefined,
    q: ChatSyncQueryDto,
  ) {
    const device = await this.requireDevice(userId, deviceId);
    let cursor = BigInt(q.cursor ?? '0');
    const deadline = Date.now() + (q.waitMs ?? 0);
    // Highest activity already checked in the database during this call.
    let checked = cursor;

    for (;;) {
      const hint = await this.signal.latest(userId);
      if (hint !== null && hint <= checked) {
        if (Date.now() >= deadline) return this.emptySync(cursor);
        await sleep(LONG_POLL_STEP_MS);
        continue;
      }
      // Writes are serialized (CHAT_WRITE_LOCK) and the hint is raised after
      // commit, so everything up to `hint` is visible to this query.
      const result = await this.syncFromDb(userId, device.id, cursor);
      const found = result.messages.length > 0 || result.events.length > 0;
      if (hint === null) {
        await this.signal.seed(userId, BigInt(result.cursor));
      } else if (!result.hasMore && BigInt(result.cursor) < hint) {
        // Nothing for this device up to the hint (e.g. activity in a chat
        // cleared here): move past it.
        result.cursor = hint.toString();
      }
      if (found || result.hasMore || Date.now() >= deadline) return result;
      cursor = BigInt(result.cursor);
      checked = hint ?? cursor;
      // No Redis (local dev): poll the database, gently.
      await sleep(
        this.signal.enabled ? LONG_POLL_STEP_MS : LONG_POLL_STEP_NO_REDIS_MS,
      );
    }
  }

  private emptySync(cursor: bigint) {
    return { cursor: cursor.toString(), messages: [], events: [], hasMore: false };
  }

  private async syncFromDb(userId: string, deviceId: string, cursor: bigint) {
    const memberships = await this.prisma.conversationMember.findMany({
      where: { userId },
      select: { conversationId: true, clearedBeforeSeq: true },
    });
    const convIds = memberships.map((m) => m.conversationId);
    const [keys, events] = await Promise.all([
      this.prisma.chatMessageKey.findMany({
        where: { deviceId, globalSeq: { gt: cursor } },
        orderBy: { globalSeq: 'asc' },
        take: SYNC_PAGE + 1,
        include: { message: true },
      }),
      convIds.length
        ? this.prisma.chatEvent.findMany({
            where: { conversationId: { in: convIds }, globalSeq: { gt: cursor } },
            orderBy: { globalSeq: 'asc' },
            take: EVENT_PAGE + 1,
          })
        : Promise.resolve([]),
    ]);
    const moreKeys = keys.length > SYNC_PAGE;
    const moreEvents = events.length > EVENT_PAGE;
    const keyPage = keys.slice(0, SYNC_PAGE);
    const eventPage = events.slice(0, EVENT_PAGE);

    // The new cursor must not skip anything left on a truncated page.
    let next = cursor;
    for (const k of keyPage) if (k.globalSeq > next) next = k.globalSeq;
    for (const e of eventPage) if (e.globalSeq > next) next = e.globalSeq;
    if (moreKeys) {
      const lastKey = keyPage[keyPage.length - 1].globalSeq;
      if (lastKey < next) next = lastKey;
    }
    if (moreEvents) {
      const lastEvent = eventPage[eventPage.length - 1].globalSeq;
      if (lastEvent < next) next = lastEvent;
    }

    const cleared = new Map(memberships.map((m) => [m.conversationId, m.clearedBeforeSeq]));
    const msgs = keyPage.filter(
      (k) =>
        k.globalSeq <= next &&
        k.message.seq > (cleared.get(k.message.conversationId) ?? 0n),
    );
    const senderKeys = await this.senderKeys(msgs.map((k) => k.message.senderDeviceId));
    return {
      cursor: next.toString(),
      messages: msgs.map((k) => this.view(k.message, k, senderKeys)),
      events: eventPage
        .filter((e) => e.globalSeq <= next)
        .map((e) => ({
          conversationId: e.conversationId,
          kind: e.kind,
          actorId: e.actorId,
          messageId: e.messageId,
          seq: e.seq?.toString() ?? null,
          cursor: e.globalSeq.toString(),
          createdAt: e.createdAt.toISOString(),
        })),
      hasMore: moreKeys || moreEvents,
    };
  }

  private readonly typingState = new Map<
    string,
    {
      version: number;
      users: Map<string, { expiresAt: number; timer: ReturnType<typeof setTimeout> }>;
      waiters: Set<() => void>;
    }
  >();
  private readonly TYPING_TTL_MS = 4_500;

  private getOrCreateTypingRoom(conversationId: string) {
    let room = this.typingState.get(conversationId);
    if (!room) {
      room = { version: 0, users: new Map(), waiters: new Set() };
      this.typingState.set(conversationId, room);
    }
    return room;
  }

  private notifyTypingRoom(conversationId: string) {
    const room = this.typingState.get(conversationId);
    if (!room) return;
    room.version += 1;
    const waiters = [...room.waiters];
    room.waiters.clear();
    for (const wake of waiters) wake();
  }

  private activeTypers(conversationId: string, excludeUserId: string) {
    const room = this.typingState.get(conversationId);
    if (!room) return { typingUserIds: [] as string[], version: 0 };
    const now = Date.now();
    const ids: string[] = [];
    for (const [uid, entry] of room.users.entries()) {
      if (entry.expiresAt <= now) {
        clearTimeout(entry.timer);
        room.users.delete(uid);
      } else if (uid !== excludeUserId) {
        ids.push(uid);
      }
    }
    return { typingUserIds: ids, version: room.version };
  }

  async setTyping(
    userId: string,
    conversationId: string,
    isTyping = true,
  ): Promise<{ ok: true }> {
    await this.access(userId, conversationId);
    const room = this.getOrCreateTypingRoom(conversationId);
    const prev = room.users.get(userId);

    if (!isTyping) {
      if (prev) {
        clearTimeout(prev.timer);
        room.users.delete(userId);
        this.notifyTypingRoom(conversationId);
      }
      return { ok: true };
    }

    const wasTyping = Boolean(prev);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      const current = this.typingState.get(conversationId);
      if (!current) return;
      const entry = current.users.get(userId);
      if (entry && entry.expiresAt <= Date.now()) {
        current.users.delete(userId);
        this.notifyTypingRoom(conversationId);
      }
    }, this.TYPING_TTL_MS);
    if (typeof timer.unref === 'function') timer.unref();

    room.users.set(userId, { expiresAt: Date.now() + this.TYPING_TTL_MS, timer });
    // Notify immediately when user starts typing (no delay on heartbeats).
    if (!wasTyping) this.notifyTypingRoom(conversationId);
    return { ok: true };
  }

  async getTyping(
    userId: string,
    conversationId: string,
    since?: number,
    waitMs?: number,
  ): Promise<{ typingUserIds: string[]; version: number }> {
    await this.access(userId, conversationId);
    const initial = this.activeTypers(conversationId, userId);
    const clampedWait = Math.min(Math.max(Number(waitMs) || 0, 0), 15_000);

    if (
      clampedWait <= 0 ||
      since === undefined ||
      Number.isNaN(since) ||
      initial.version !== since
    ) {
      return initial;
    }

    const room = this.getOrCreateTypingRoom(conversationId);
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        room.waiters.delete(finish);
        resolve();
      };
      const timeout = setTimeout(finish, clampedWait);
      if (typeof timeout.unref === 'function') timeout.unref();
      room.waiters.add(finish);
    });

    return this.activeTypers(conversationId, userId);
  }

  async markRead(userId: string, conversationId: string, seqRaw: string) {
    const acc = await this.access(userId, conversationId);
    let seq = BigInt(seqRaw);
    if (seq > acc.lastSeq) seq = acc.lastSeq;
    const updated = await this.prisma.conversationMember.updateMany({
      where: { conversationId, userId, lastReadSeq: { lt: seq } },
      data: { lastReadSeq: seq },
    });
    if (updated.count === 0) {
      // First read in this chat, or nothing new: make sure the row exists.
      await this.prisma.conversationMember.createMany({
        data: [{ conversationId, userId, lastReadSeq: seq }],
        skipDuplicates: true,
      });
      return { lastReadSeq: seq.toString() };
    }
    const g = await this.prisma.$transaction((tx) =>
      this.emitEvent(conversationId, ChatEventKind.READ, userId, { seq, tx }),
    );
    await this.signal.raise(acc.memberIds, g);
    return { lastReadSeq: seq.toString() };
  }

  /** Delete for everyone: the sender, within 48 hours. The content is erased. */
  async deleteMessage(userId: string, messageId: string) {
    const m = await this.prisma.chatMessage.findUnique({ where: { id: messageId } });
    if (!m || m.senderId !== userId) {
      throw new NotFoundException({
        errorCode: 'MESSAGE_NOT_FOUND',
        message: 'Message not found.',
      });
    }
    if (m.deletedAt) return { deleted: true };
    if (Date.now() - m.createdAt.getTime() > DELETE_WINDOW_MS) {
      throw new ForbiddenException({
        errorCode: 'DELETE_WINDOW_PASSED',
        message: 'Messages can only be deleted for everyone within 48 hours.',
      });
    }
    const acc = await this.access(userId, m.conversationId);
    let removedMedia: { id: string; storage: string; chunkCount: number } | null = null;
    const g = await this.prisma.$transaction(async (tx) => {
      await tx.chatMessage.update({
        where: { id: m.id },
        data: { deletedAt: new Date(), ciphertext: '', nonce: '', mediaId: null },
      });
      await tx.chatMessageKey.deleteMany({ where: { messageId: m.id } });
      if (m.mediaId) {
        removedMedia = await tx.chatMedia.findUnique({
          where: { id: m.mediaId },
          select: { id: true, storage: true, chunkCount: true },
        });
        await tx.chatMedia.deleteMany({ where: { id: m.mediaId } });
      }
      return this.emitEvent(m.conversationId, ChatEventKind.MESSAGE_DELETED, userId, {
        messageId: m.id,
        seq: m.seq,
        tx,
      });
    });
    await this.signal.raise(acc.memberIds, g);
    // After the commit: free the encrypted file in object storage (best effort).
    const media = removedMedia as { id: string; storage: string; chunkCount: number } | null;
    const s3 = s3ConfigFromEnv();
    if (media && media.storage === 's3' && s3) {
      await deleteChatMediaObjects(s3, media.id, media.chunkCount);
    }
    return { deleted: true };
  }

  async report(userId: string, messageId: string, dto: ReportMessageDto) {
    const m = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, conversationId: true, senderId: true },
    });
    if (!m) {
      throw new NotFoundException({
        errorCode: 'MESSAGE_NOT_FOUND',
        message: 'Message not found.',
      });
    }
    await this.access(userId, m.conversationId);
    await this.prisma.chatReport.upsert({
      where: { reporterId_messageId: { reporterId: userId, messageId } },
      create: {
        reporterId: userId,
        conversationId: m.conversationId,
        messageId,
        reason: dto.reason,
        evidence: dto.evidence ?? null,
      },
      update: { reason: dto.reason, evidence: dto.evidence ?? null },
    });
    return { reported: true };
  }

  // ------------------------------------------------------------ helpers

  private async emitEvent(
    conversationId: string,
    kind: ChatEventKind,
    actorId: string,
    opts: { messageId?: string; seq?: bigint; tx: Prisma.TransactionClient },
  ): Promise<bigint> {
    const db = opts.tx;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(${CHAT_WRITE_LOCK})`;
    const [{ g }] = await db.$queryRaw<Array<{ g: bigint }>>`
      SELECT nextval('chat_global_seq') AS g`;
    await db.chatEvent.create({
      data: {
        conversationId,
        globalSeq: g,
        kind,
        actorId,
        messageId: opts.messageId ?? null,
        seq: opts.seq ?? null,
      },
    });
    return g;
  }

  private async senderKeys(deviceIds: string[]): Promise<Map<string, string>> {
    const ids = [...new Set(deviceIds)];
    if (ids.length === 0) return new Map();
    // Revoked devices included: their old messages must still verify.
    const rows = await this.prisma.chatDevice.findMany({
      where: { id: { in: ids } },
      select: { id: true, publicKey: true },
    });
    return new Map(rows.map((r) => [r.id, r.publicKey]));
  }

  private async viewFor(m: ChatMessage, deviceId: string): Promise<ChatMessageView> {
    const key = await this.prisma.chatMessageKey.findUnique({
      where: { messageId_deviceId: { messageId: m.id, deviceId } },
    });
    const senderKeys = await this.senderKeys([m.senderDeviceId]);
    return this.view(m, key, senderKeys);
  }

  private view(
    m: ChatMessage,
    key: { wrappedKey: string; nonce: string } | null,
    senderKeys: Map<string, string>,
  ): ChatMessageView {
    const deleted = m.deletedAt !== null;
    return {
      id: m.id,
      conversationId: m.conversationId,
      seq: m.seq.toString(),
      cursor: m.globalSeq.toString(),
      senderId: m.senderId,
      senderDeviceId: m.senderDeviceId,
      clientMessageId: m.clientMessageId,
      kind: m.kind,
      ciphertext: deleted ? null : m.ciphertext,
      nonce: deleted ? null : m.nonce,
      key:
        key && !deleted
          ? {
              wrappedKey: key.wrappedKey,
              nonce: key.nonce,
              senderPublicKey: senderKeys.get(m.senderDeviceId) ?? null,
            }
          : null,
      replyToId: m.replyToId,
      mediaId: m.mediaId,
      deleted,
      createdAt: m.createdAt.toISOString(),
    };
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
