import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityEventType,
  GroupRole,
  NotificationType,
  SettlementStatus,
} from '@prisma/client';
import { minorToString } from '../../common/money/money';
import { GroupAuthorizationService } from '../../groups/group-authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SharedExpensesService } from '../expenses/shared-expenses.service';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const PRIVATE_RECEIPTS_DIR = path.resolve(process.cwd(), 'uploads', 'receipts');

function sanitizeCsvCell(raw: string): string {
  const escaped = raw.replace(/"/g, '""');
  // Prevent CSV formula injection in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(escaped) ? `'${escaped}` : escaped;
  return `"${safe}"`;
}

@Injectable()
export class ExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: GroupAuthorizationService,
    private readonly sharedExpenses: SharedExpensesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Comments
  // ---------------------------------------------------------------------------

  async listComments(userId: string, expenseId: string) {
    await this.sharedExpenses.getExpense(userId, expenseId);
    const comments = await this.prisma.expenseComment.findMany({
      where: { expenseId, isDeleted: false },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return { items: comments };
  }

  async addComment(userId: string, expenseId: string, body: string) {
    const expense = await this.sharedExpenses.getExpense(userId, expenseId);
    const cleanBody = body.trim();
    if (!cleanBody) {
      throw new BadRequestException({
        errorCode: 'EMPTY_COMMENT',
        message: 'Comment body cannot be empty.',
      });
    }

    const comment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.expenseComment.create({
        data: {
          expenseId,
          authorId: userId,
          body: cleanBody,
        },
      });

      await tx.activityEvent.create({
        data: {
          eventType: ActivityEventType.COMMENT_ADDED,
          actorId: userId,
          groupId: expense.groupId,
          expenseId,
          summary: `Commented on "${expense.title}"`,
        },
      });

      const participantUserIds = new Set<string>();
      for (const p of expense.payers) {
        if (p.userId && p.userId !== userId) participantUserIds.add(p.userId);
      }
      for (const s of expense.splits) {
        if (s.userId && s.userId !== userId) participantUserIds.add(s.userId);
      }

      for (const uid of participantUserIds) {
        await tx.notification.create({
          data: {
            userId: uid,
            type: NotificationType.EXPENSE_COMMENT,
            title: `New comment on "${expense.title}"`,
            body: cleanBody.slice(0, 140),
            deepLink: `/shared-expenses/${expenseId}`,
            dedupeKey: `comment:${created.id}:${uid}`,
          },
        });
      }

      return created;
    });

    return { comment };
  }

  async deleteComment(userId: string, expenseId: string, commentId: string) {
    const expense = await this.sharedExpenses.getExpense(userId, expenseId);
    const comment = await this.prisma.expenseComment.findUnique({
      where: { id: commentId },
    });
    if (!comment || comment.expenseId !== expenseId || comment.isDeleted) {
      throw new NotFoundException({
        errorCode: 'COMMENT_NOT_FOUND',
        message: 'Comment not found.',
      });
    }

    if (comment.authorId !== userId) {
      if (expense.groupId) {
        await this.authz.assertGroupMembership(
          userId,
          expense.groupId,
          GroupRole.ADMIN,
        );
      } else {
        throw new ForbiddenException({
          errorCode: 'FORBIDDEN_COMMENT_DELETE',
          message: 'Only the comment author can delete this comment.',
        });
      }
    }

    await this.prisma.expenseComment.update({
      where: { id: commentId },
      data: { isDeleted: true },
    });
    return { deleted: true, commentId };
  }

  // ---------------------------------------------------------------------------
  // Receipt Attachments (private storage, authorized download only)
  // ---------------------------------------------------------------------------

  async uploadAttachment(
    userId: string,
    expenseId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    await this.sharedExpenses.getExpense(userId, expenseId);

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException({
        errorCode: 'UNSUPPORTED_FILE_TYPE',
        message: 'Only JPEG, PNG, WebP, and PDF receipts are allowed.',
      });
    }
    if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
      throw new BadRequestException({
        errorCode: 'INVALID_FILE_SIZE',
        message: 'Receipt file size must be between 1 byte and 5 MB.',
      });
    }

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
    const storageKey = `${expenseId}/${randomUUID()}${safeExt}`;
    const fullPath = path.resolve(PRIVATE_RECEIPTS_DIR, storageKey);

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.buffer);

    const attachment = await this.prisma.expenseAttachment.create({
      data: {
        expenseId,
        uploadedById: userId,
        fileName: path.basename(file.originalname).slice(0, 255),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        sha256,
      },
    });

    return { attachment };
  }

  async listAttachments(userId: string, expenseId: string) {
    await this.sharedExpenses.getExpense(userId, expenseId);
    const items = await this.prisma.expenseAttachment.findMany({
      where: { expenseId },
      orderBy: { createdAt: 'desc' },
    });
    return { items };
  }

  async getAuthorizedAttachmentFile(
    userId: string,
    expenseId: string,
    attachmentId: string,
  ) {
    await this.sharedExpenses.getExpense(userId, expenseId);
    const att = await this.prisma.expenseAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!att || att.expenseId !== expenseId) {
      throw new NotFoundException({
        errorCode: 'ATTACHMENT_NOT_FOUND',
        message: 'Receipt attachment not found.',
      });
    }

    const fullPath = path.resolve(PRIVATE_RECEIPTS_DIR, att.storageKey);
    if (!fullPath.startsWith(PRIVATE_RECEIPTS_DIR)) {
      throw new ForbiddenException({
        errorCode: 'INVALID_STORAGE_PATH',
        message: 'Invalid attachment path.',
      });
    }
    const buffer = await fs.readFile(fullPath);
    return { attachment: att, buffer };
  }

  async deleteAttachment(
    userId: string,
    expenseId: string,
    attachmentId: string,
  ) {
    const expense = await this.sharedExpenses.getExpense(userId, expenseId);
    const att = await this.prisma.expenseAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!att || att.expenseId !== expenseId) {
      throw new NotFoundException({
        errorCode: 'ATTACHMENT_NOT_FOUND',
        message: 'Receipt attachment not found.',
      });
    }
    if (att.uploadedById !== userId && expense.groupId) {
      await this.authz.assertGroupMembership(
        userId,
        expense.groupId,
        GroupRole.ADMIN,
      );
    }

    const fullPath = path.resolve(PRIVATE_RECEIPTS_DIR, att.storageKey);
    await fs.unlink(fullPath).catch(() => {});
    await this.prisma.expenseAttachment.delete({ where: { id: attachmentId } });
    return { deleted: true, attachmentId };
  }

  // ---------------------------------------------------------------------------
  // Group Reports & CSV Export
  // ---------------------------------------------------------------------------

  async getGroupSummaryReport(
    userId: string,
    groupId: string,
    params: { from?: string; to?: string; currency?: string },
  ) {
    const group = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );

    const currency = (params.currency || group.currency).trim().toUpperCase();
    const dateFilter: { gte?: Date; lte?: Date } = {};
    if (params.from) dateFilter.gte = new Date(params.from);
    if (params.to) dateFilter.lte = new Date(params.to);

    const [expenses, settlements] = await Promise.all([
      this.prisma.sharedExpense.findMany({
        where: {
          groupId,
          isDeleted: false,
          currency,
          ...(params.from || params.to ? { expenseDate: dateFilter } : {}),
        },
        include: { payers: true, splits: true },
        orderBy: { expenseDate: 'desc' },
      }),
      this.prisma.settlement.findMany({
        where: {
          groupId,
          status: SettlementStatus.COMPLETED,
          currency,
          ...(params.from || params.to ? { settledAt: dateFilter } : {}),
        },
        orderBy: { settledAt: 'desc' },
      }),
    ]);

    let totalGroupSpendingMinor = 0n;
    const categoryTotals = new Map<string, bigint>();
    const memberStats = new Map<
      string,
      { paidMinor: bigint; shareMinor: bigint }
    >();

    for (const e of expenses) {
      totalGroupSpendingMinor += e.totalAmountMinor;
      const cat = e.categoryKey || 'uncategorized';
      categoryTotals.set(
        cat,
        (categoryTotals.get(cat) ?? 0n) + e.totalAmountMinor,
      );

      for (const p of e.payers) {
        const cur = memberStats.get(p.participantKey) ?? {
          paidMinor: 0n,
          shareMinor: 0n,
        };
        cur.paidMinor += p.paidAmountMinor;
        memberStats.set(p.participantKey, cur);
      }
      for (const s of e.splits) {
        const cur = memberStats.get(s.participantKey) ?? {
          paidMinor: 0n,
          shareMinor: 0n,
        };
        cur.shareMinor += s.owedAmountMinor;
        memberStats.set(s.participantKey, cur);
      }
    }

    const totalSettlementVolumeMinor = settlements.reduce(
      (acc, s) => acc + s.amountMinor,
      0n,
    );

    return {
      groupId,
      currency,
      expenseCount: expenses.length,
      settlementCount: settlements.length,
      totalGroupSpendingMinor: minorToString(totalGroupSpendingMinor),
      totalSettlementVolumeMinor: minorToString(totalSettlementVolumeMinor),
      byCategory: [...categoryTotals.entries()].map(([categoryKey, total]) => ({
        categoryKey,
        totalMinor: minorToString(total),
      })),
      byMember: [...memberStats.entries()].map(([participantKey, st]) => ({
        participantKey,
        totalPaidMinor: minorToString(st.paidMinor),
        totalShareMinor: minorToString(st.shareMinor),
        netContributionMinor: minorToString(st.paidMinor - st.shareMinor),
      })),
    };
  }

  async exportGroupExpensesCsv(
    userId: string,
    groupId: string,
    params: { from?: string; to?: string; currency?: string },
  ): Promise<string> {
    const group = await this.authz.assertGroupMembership(
      userId,
      groupId,
      GroupRole.MEMBER,
    );
    const dateFilter: { gte?: Date; lte?: Date } = {};
    if (params.from) dateFilter.gte = new Date(params.from);
    if (params.to) dateFilter.lte = new Date(params.to);

    const expenses = await this.prisma.sharedExpense.findMany({
      where: {
        groupId,
        isDeleted: false,
        ...(params.currency
          ? { currency: params.currency.trim().toUpperCase() }
          : {}),
        ...(params.from || params.to ? { expenseDate: dateFilter } : {}),
      },
      orderBy: { expenseDate: 'desc' },
    });

    const header = [
      'Expense ID',
      'Group',
      'Date',
      'Title',
      'Category',
      'Split Method',
      'Currency',
      'Total Minor Units',
    ].join(',');

    const lines = expenses.map((e) =>
      [
        sanitizeCsvCell(e.id),
        sanitizeCsvCell(group.name),
        sanitizeCsvCell(e.expenseDate.toISOString()),
        sanitizeCsvCell(e.title),
        sanitizeCsvCell(e.categoryKey ?? ''),
        sanitizeCsvCell(e.splitMethod),
        sanitizeCsvCell(e.currency),
        sanitizeCsvCell(minorToString(e.totalAmountMinor)),
      ].join(','),
    );

    return [header, ...lines].join('\n');
  }
}
