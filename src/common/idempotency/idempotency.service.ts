import { createHash } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

export function stableJsonStringify(value: unknown): string {
  if (value === null || value === undefined) return JSON.stringify(value);
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableJsonStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableJsonStringify(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256')
    .update(stableJsonStringify(payload))
    .digest('hex');
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute<T>(params: {
    userId: string;
    operation: string;
    idempotencyKey?: string;
    payload: unknown;
    statusCode?: number;
    run: (tx: Prisma.TransactionClient) => Promise<T>;
  }): Promise<{ result: T; replayed: boolean }> {
    const key = params.idempotencyKey?.trim();
    if (!key) {
      const result = await this.prisma.$transaction((tx) => params.run(tx));
      return { result, replayed: false };
    }

    const requestHash = hashRequestPayload(params.payload);

    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: {
        userId_operation_idempotencyKey: {
          userId: params.userId,
          operation: params.operation,
          idempotencyKey: key,
        },
      },
    });

    if (existing && existing.expiresAt > new Date()) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException({
          errorCode: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          message:
            'This idempotency key was already used with a different request payload.',
        });
      }
      return {
        result: existing.responseBody as unknown as T,
        replayed: true,
      };
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        if (existing) {
          await tx.idempotencyRecord.delete({ where: { id: existing.id } });
        }
        const output = await params.run(tx);
        await tx.idempotencyRecord.create({
          data: {
            userId: params.userId,
            operation: params.operation,
            idempotencyKey: key,
            requestHash,
            statusCode: params.statusCode ?? 201,
            responseBody: JSON.parse(
              stableJsonStringify(output),
            ) as Prisma.InputJsonValue,
            expiresAt: new Date(Date.now() + DEFAULT_TTL_MS),
          },
        });
        return output;
      });
      return { result, replayed: false };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const concurrent = await this.prisma.idempotencyRecord.findUnique({
          where: {
            userId_operation_idempotencyKey: {
              userId: params.userId,
              operation: params.operation,
              idempotencyKey: key,
            },
          },
        });
        if (concurrent) {
          if (concurrent.requestHash !== requestHash) {
            throw new ConflictException({
              errorCode: 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
              message:
                'This idempotency key was already used with a different request payload.',
            });
          }
          return {
            result: concurrent.responseBody as unknown as T,
            replayed: true,
          };
        }
      }
      throw err;
    }
  }
}
