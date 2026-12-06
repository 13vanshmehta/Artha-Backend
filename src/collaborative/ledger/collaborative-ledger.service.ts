import { Injectable } from '@nestjs/common';
import {
  LedgerEntryType,
  Prisma,
  SharedExpenseContext,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface LedgerPostingItem {
  userId: string | null;
  guestIdentityId: string | null;
  participantKey: string;
  deltaMinor: bigint;
}

export interface PostLedgerParams {
  entryType: LedgerEntryType;
  context: SharedExpenseContext;
  contextKey: string;
  groupId?: string | null;
  directPairKey?: string | null;
  expenseId?: string | null;
  settlementId?: string | null;
  actorId: string;
  currency: string;
  idempotencyKey?: string | null;
  auditRef: string;
  items: LedgerPostingItem[];
}

@Injectable()
export class CollaborativeLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async postEntriesTx(
    tx: Prisma.TransactionClient,
    params: PostLedgerParams,
  ): Promise<void> {
    if (params.items.length === 0) return;

    const sum = params.items.reduce((acc, i) => acc + i.deltaMinor, 0n);
    if (sum !== 0n) {
      throw new Error(
        `CollaborativeLedgerService zero-sum invariant violated for ${params.auditRef}: sum=${sum}`,
      );
    }

    await tx.collaborativeLedgerEntry.createMany({
      data: params.items.map((item) => ({
        entryType: params.entryType,
        context: params.context,
        contextKey: params.contextKey,
        groupId: params.groupId ?? null,
        directPairKey: params.directPairKey ?? null,
        expenseId: params.expenseId ?? null,
        settlementId: params.settlementId ?? null,
        actorId: params.actorId,
        userId: item.userId,
        guestIdentityId: item.guestIdentityId,
        participantKey: item.participantKey,
        currency: params.currency,
        deltaMinor: item.deltaMinor,
        idempotencyKey: params.idempotencyKey ?? null,
        auditRef: params.auditRef,
      })),
    });

    for (const item of params.items) {
      if (item.deltaMinor === 0n) continue;
      await tx.balanceProjection.upsert({
        where: {
          contextKey_currency_participantKey: {
            contextKey: params.contextKey,
            currency: params.currency,
            participantKey: item.participantKey,
          },
        },
        create: {
          context: params.context,
          contextKey: params.contextKey,
          groupId: params.groupId ?? null,
          directPairKey: params.directPairKey ?? null,
          userId: item.userId,
          guestIdentityId: item.guestIdentityId,
          participantKey: item.participantKey,
          currency: params.currency,
          netBalanceMinor: item.deltaMinor,
        },
        update: {
          netBalanceMinor: { increment: item.deltaMinor },
        },
      });
    }
  }

  /**
   * Recomputes authoritative balances directly from append-only CollaborativeLedgerEntry
   * and verifies/reconciles BalanceProjection for a contextKey.
   */
  async reconcileContext(contextKey: string): Promise<{
    contextKey: string;
    reconciledCount: number;
    driftedCount: number;
  }> {
    return this.prisma.$transaction(async (tx) => {
      const grouped = await tx.collaborativeLedgerEntry.groupBy({
        by: ['currency', 'participantKey', 'context', 'groupId', 'directPairKey', 'userId', 'guestIdentityId'],
        where: { contextKey },
        _sum: { deltaMinor: true },
      });

      const existing = await tx.balanceProjection.findMany({
        where: { contextKey },
      });
      const existingMap = new Map<string, bigint>();
      for (const e of existing) {
        existingMap.set(`${e.currency}:${e.participantKey}`, e.netBalanceMinor);
      }

      let driftedCount = 0;
      const seenKeys = new Set<string>();

      for (const row of grouped) {
        const net = row._sum.deltaMinor ?? 0n;
        const mapKey = `${row.currency}:${row.participantKey}`;
        seenKeys.add(mapKey);
        const prev = existingMap.get(mapKey);
        if (prev !== net) {
          driftedCount++;
          await tx.balanceProjection.upsert({
            where: {
              contextKey_currency_participantKey: {
                contextKey,
                currency: row.currency,
                participantKey: row.participantKey,
              },
            },
            create: {
              context: row.context,
              contextKey,
              groupId: row.groupId,
              directPairKey: row.directPairKey,
              userId: row.userId,
              guestIdentityId: row.guestIdentityId,
              participantKey: row.participantKey,
              currency: row.currency,
              netBalanceMinor: net,
            },
            update: {
              netBalanceMinor: net,
            },
          });
        }
      }

      for (const e of existing) {
        const mapKey = `${e.currency}:${e.participantKey}`;
        if (!seenKeys.has(mapKey) && e.netBalanceMinor !== 0n) {
          driftedCount++;
          await tx.balanceProjection.update({
            where: { id: e.id },
            data: { netBalanceMinor: 0n },
          });
        }
      }

      return {
        contextKey,
        reconciledCount: grouped.length,
        driftedCount,
      };
    });
  }
}
