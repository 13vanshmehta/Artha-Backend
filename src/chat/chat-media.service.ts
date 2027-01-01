import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ChatMediaStatus, ChatMessageKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ChatService } from './chat.service';
import { CreateChatMediaDto } from './chat.dto';
import {
  chatMediaObjectKey as objectKey,
  deleteChatMediaObjects,
  presignS3Url,
  s3ConfigFromEnv,
  S3Config,
} from './s3-presign';

/** Plaintext bytes per chunk; each encrypted chunk is 16 bytes larger (MAC). */
export const CHAT_MEDIA_CHUNK_SIZE = 768 * 1024;
const MAC_BYTES = 16;
const MB = 1024 * 1024;

/** Upper bounds on the encrypted size, per kind. */
export const CHAT_MEDIA_LIMITS: Record<string, number> = {
  [ChatMessageKind.IMAGE]: 15 * MB,
  [ChatMessageKind.AUDIO]: 16 * MB,
  [ChatMessageKind.FILE]: 25 * MB,
  [ChatMessageKind.VIDEO]: 64 * MB,
};

const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const URL_TTL_SECONDS = 15 * 60;

/**
 * Encrypted attachments. Clients encrypt each chunk on the device
 * (nacl.secretbox with a per-file key that travels inside the encrypted
 * message), so the server only ever stores ciphertext.
 *
 * Storage: S3-compatible object storage when CHAT_S3_* is configured (clients
 * upload and download directly with short-lived presigned URLs, so large
 * videos never pass through the API), otherwise Postgres (chunks in
 * ChatMediaChunk) so it works out of the box.
 */
@Injectable()
export class ChatMediaService {
  private readonly logger = new Logger(ChatMediaService.name);
  private readonly s3: S3Config | null = s3ConfigFromEnv();

  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
  ) {}

  async create(userId: string, dto: CreateChatMediaDto) {
    const acc = await this.chat.access(userId, dto.conversationId);
    if (!acc.canPost) {
      throw new ForbiddenException({
        errorCode: 'CHAT_READ_ONLY',
        message: 'You cannot send attachments in this chat.',
      });
    }
    const limit = CHAT_MEDIA_LIMITS[dto.kind];
    if (!limit || dto.sizeBytes > limit) {
      throw new PayloadTooLargeException({
        errorCode: 'MEDIA_TOO_LARGE',
        message: `That file is too large. The limit for ${dto.kind.toLowerCase()} is ${Math.floor((limit ?? 0) / MB)} MB.`,
      });
    }
    const expectedChunks = Math.ceil(
      dto.sizeBytes / (CHAT_MEDIA_CHUNK_SIZE + MAC_BYTES),
    );
    if (dto.chunkCount !== expectedChunks) {
      throw new BadRequestException({
        errorCode: 'MEDIA_CHUNKS_MISMATCH',
        message: `A file of ${dto.sizeBytes} encrypted bytes is ${expectedChunks} chunk(s).`,
      });
    }
    await this.sweepStale();

    const storage = this.s3 ? 's3' : 'db';
    const media = await this.prisma.chatMedia.create({
      data: {
        conversationId: dto.conversationId,
        uploaderId: userId,
        kind: dto.kind,
        sizeBytes: dto.sizeBytes,
        chunkCount: dto.chunkCount,
        storage,
      },
    });
    return {
      mediaId: media.id,
      storage,
      chunkSize: CHAT_MEDIA_CHUNK_SIZE,
      // s3: PUT each encrypted chunk's raw bytes to its URL.
      uploadUrls: this.s3
        ? Array.from({ length: dto.chunkCount }, (_, i) =>
            presignS3Url(this.s3 as S3Config, 'PUT', objectKey(media.id, i), URL_TTL_SECONDS),
          )
        : null,
    };
  }

  /** db storage only: one encrypted chunk, base64. Re-uploading a chunk replaces it. */
  async putChunk(userId: string, mediaId: string, index: number, base64: string) {
    const media = await this.ownedPending(userId, mediaId);
    if (media.storage !== 'db') {
      throw new BadRequestException({
        errorCode: 'MEDIA_USE_UPLOAD_URLS',
        message: 'Upload this file with the upload URLs you were given.',
      });
    }
    if (!Number.isInteger(index) || index < 0 || index >= media.chunkCount) {
      throw new BadRequestException({
        errorCode: 'MEDIA_CHUNK_INDEX',
        message: 'Chunk index out of range.',
      });
    }
    const data = Buffer.from(base64, 'base64');
    const maxChunk = CHAT_MEDIA_CHUNK_SIZE + MAC_BYTES;
    if (data.length === 0 || data.length > maxChunk) {
      throw new BadRequestException({
        errorCode: 'MEDIA_CHUNK_SIZE',
        message: 'Chunk has the wrong size.',
      });
    }
    await this.prisma.chatMediaChunk.upsert({
      where: { mediaId_index: { mediaId, index } },
      create: { mediaId, index, data },
      update: { data },
    });
    return { received: index };
  }

  async complete(userId: string, mediaId: string) {
    const media = await this.ownedPending(userId, mediaId, true);
    if (media.status === ChatMediaStatus.READY) return { mediaId, ready: true };
    if (media.storage === 'db') {
      const agg = await this.prisma.$queryRaw<Array<{ n: bigint; bytes: bigint | null }>>`
        SELECT count(*)::bigint AS n, sum(octet_length("data"))::bigint AS bytes
          FROM "ChatMediaChunk" WHERE "mediaId" = ${mediaId}::uuid`;
      const n = Number(agg[0]?.n ?? 0n);
      const bytes = Number(agg[0]?.bytes ?? 0n);
      if (n !== media.chunkCount || bytes !== media.sizeBytes) {
        throw new BadRequestException({
          errorCode: 'MEDIA_INCOMPLETE',
          message: `Upload incomplete: ${n}/${media.chunkCount} chunks received.`,
        });
      }
    }
    await this.prisma.chatMedia.update({
      where: { id: mediaId },
      data: { status: ChatMediaStatus.READY, completedAt: new Date() },
    });
    return { mediaId, ready: true };
  }

  /** Where to download a READY attachment from (members of its chat only). */
  async describe(userId: string, mediaId: string) {
    const media = await this.readable(userId, mediaId);
    return {
      mediaId,
      kind: media.kind,
      sizeBytes: media.sizeBytes,
      chunkCount: media.chunkCount,
      chunkSize: CHAT_MEDIA_CHUNK_SIZE,
      storage: media.storage,
      downloadUrls:
        media.storage === 's3' && this.s3
          ? Array.from({ length: media.chunkCount }, (_, i) =>
              presignS3Url(this.s3 as S3Config, 'GET', objectKey(media.id, i), URL_TTL_SECONDS),
            )
          : null,
    };
  }

  /** db storage: one encrypted chunk, base64. */
  async getChunk(userId: string, mediaId: string, index: number) {
    const media = await this.readable(userId, mediaId);
    if (media.storage !== 'db') {
      throw new BadRequestException({
        errorCode: 'MEDIA_USE_DOWNLOAD_URLS',
        message: 'Download this file with its download URLs.',
      });
    }
    const chunk = await this.prisma.chatMediaChunk.findUnique({
      where: { mediaId_index: { mediaId, index } },
    });
    if (!chunk) {
      throw new NotFoundException({
        errorCode: 'MEDIA_CHUNK_NOT_FOUND',
        message: 'Chunk not found.',
      });
    }
    return { index, data: Buffer.from(chunk.data).toString('base64') };
  }

  private async ownedPending(userId: string, mediaId: string, allowReady = false) {
    const media = await this.prisma.chatMedia.findUnique({ where: { id: mediaId } });
    if (!media || media.uploaderId !== userId) {
      throw new NotFoundException({
        errorCode: 'MEDIA_NOT_FOUND',
        message: 'Attachment not found.',
      });
    }
    if (!allowReady && media.status !== ChatMediaStatus.PENDING) {
      throw new BadRequestException({
        errorCode: 'MEDIA_ALREADY_COMPLETE',
        message: 'This attachment is already uploaded.',
      });
    }
    return media;
  }

  private async readable(userId: string, mediaId: string) {
    const media = await this.prisma.chatMedia.findUnique({ where: { id: mediaId } });
    if (!media || media.status !== ChatMediaStatus.READY) {
      throw new NotFoundException({
        errorCode: 'MEDIA_NOT_FOUND',
        message: 'Attachment not found.',
      });
    }
    await this.chat.access(userId, media.conversationId);
    return media;
  }

  /** Lazily drops abandoned uploads (a few per call, so it never gets slow). */
  private async sweepStale(): Promise<void> {
    try {
      const stale = await this.prisma.chatMedia.findMany({
        where: {
          status: ChatMediaStatus.PENDING,
          createdAt: { lt: new Date(Date.now() - PENDING_TTL_MS) },
        },
        select: { id: true, storage: true, chunkCount: true },
        take: 20,
      });
      if (stale.length) {
        await this.prisma.chatMedia.deleteMany({
          where: { id: { in: stale.map((m) => m.id) } },
        });
        if (this.s3) {
          const s3 = this.s3;
          await Promise.all(
            stale
              .filter((m) => m.storage === 's3')
              .map((m) => deleteChatMediaObjects(s3, m.id, m.chunkCount)),
          );
        }
      }
    } catch (err) {
      this.logger.warn(`chat media sweep failed: ${(err as Error).message}`);
    }
  }
}
