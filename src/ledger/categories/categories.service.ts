import { Injectable } from '@nestjs/common';
import { Category, CategoryType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerErrors } from '../shared/ledger-errors';
import { CreateCategoryDto, UpdateCategoryDto } from './categories.dto';

export interface CategoryView {
  id: string;
  name: string;
  type: CategoryType;
  icon: string | null;
  color: string | null;
  isSystem: boolean;
  /** Convenience inverse of isSystem: created by this user. */
  isCustom: boolean;
  systemKey: string | null;
  /** Archived (custom) or hidden by this user (system). Not offered in pickers. */
  isArchived: boolean;
  /** System category this user removed from their pickers. */
  isHidden: boolean;
  sortOrder: number;
}

export const MAX_ACTIVE_CUSTOM_CATEGORIES = 100;

type Db = PrismaService | Prisma.TransactionClient;

/** Categories a user may see: every system category plus their own. */
export function visibleTo(userId: string): Prisma.CategoryWhereInput {
  return { OR: [{ isSystem: true }, { userId }] };
}

/** Excludes system categories this user has hidden. */
export function notHiddenBy(userId: string): Prisma.CategoryWhereInput {
  return { hiddenBy: { none: { userId } } };
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    filter: { type?: CategoryType; includeArchived: boolean },
  ): Promise<CategoryView[]> {
    const categories = await this.prisma.category.findMany({
      where: {
        AND: [
          visibleTo(userId),
          filter.type ? { type: filter.type } : {},
          filter.includeArchived
            ? {}
            : { isArchived: false, ...notHiddenBy(userId) },
        ],
      },
      include: { hiddenBy: { where: { userId }, select: { userId: true } } },
      // System categories first in their curated order, then the user's own.
      orderBy: [
        { type: 'asc' },
        { isSystem: 'desc' },
        { sortOrder: 'asc' },
        { name: 'asc' },
        { id: 'asc' },
      ],
    });
    return categories.map((c) =>
      CategoriesService.serialize(c, c.hiddenBy.length > 0),
    );
  }

  async create(userId: string, dto: CreateCategoryDto): Promise<CategoryView> {
    await this.assertNameFree(userId, dto.type, dto.name);
    await this.assertBelowLimit(userId);
    try {
      const created = await this.prisma.category.create({
        data: {
          userId,
          name: dto.name,
          type: dto.type,
          icon: dto.icon ?? null,
          color: dto.color ?? null,
          sortOrder: dto.sortOrder ?? 500,
          isSystem: false,
        },
      });
      return CategoriesService.serialize(created);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw LedgerErrors.duplicateName('category');
      }
      throw err;
    }
  }

  async update(
    userId: string,
    categoryId: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryView> {
    const visible = await this.findVisible(userId, categoryId);
    if (visible.isSystem) {
      // The only change a user may make to a built-in category is to show it
      // again after hiding it.
      const onlyUnhide =
        dto.isArchived === false &&
        dto.name === undefined &&
        dto.icon === undefined &&
        dto.color === undefined &&
        dto.sortOrder === undefined;
      if (!onlyUnhide) throw LedgerErrors.systemCategoryReadOnly();
      await this.prisma.userHiddenCategory.deleteMany({
        where: { userId, categoryId: visible.id },
      });
      return CategoriesService.serialize(visible, false);
    }
    const current = visible;
    if (dto.isArchived === false && current.isArchived) {
      await this.assertBelowLimit(userId);
    }
    const nextName = dto.name ?? current.name;
    const nextArchived = dto.isArchived ?? current.isArchived;
    const nameOrStateChanged =
      nextName.toLowerCase() !== current.name.toLowerCase() ||
      (current.isArchived && !nextArchived);
    if (!nextArchived && nameOrStateChanged) {
      await this.assertNameFree(userId, current.type, nextName, current.id);
    }
    try {
      const updated = await this.prisma.category.update({
        where: { id: current.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
          ...(dto.color !== undefined ? { color: dto.color } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isArchived !== undefined
            ? { isArchived: dto.isArchived }
            : {}),
        },
      });
      return CategoriesService.serialize(updated);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw LedgerErrors.duplicateName('category');
      }
      throw err;
    }
  }

  /**
   * Removes a category from this user's pickers. Custom categories are
   * archived; built-in ones are hidden for this user only. Either way past
   * transactions and analytics keep the category.
   */
  async archive(userId: string, categoryId: string): Promise<CategoryView> {
    const visible = await this.findVisible(userId, categoryId);
    if (visible.isSystem) {
      await this.prisma.userHiddenCategory.upsert({
        where: { userId_categoryId: { userId, categoryId: visible.id } },
        create: { userId, categoryId: visible.id },
        update: {},
      });
      return CategoriesService.serialize(visible, true);
    }
    const current = visible;
    const updated = current.isArchived
      ? current
      : await this.prisma.category.update({
          where: { id: current.id },
          data: { isArchived: true },
        });
    return CategoriesService.serialize(updated);
  }

  /** A category the user may reference: system or their own. */
  async findVisible(
    userId: string,
    categoryId: string,
    db: Db = this.prisma,
  ): Promise<Category> {
    const category = await db.category.findFirst({
      where: { AND: [{ id: categoryId }, visibleTo(userId)] },
    });
    if (!category) throw LedgerErrors.categoryNotFound();
    return category;
  }

  private async assertBelowLimit(userId: string): Promise<void> {
    const active = await this.prisma.category.count({
      where: { userId, isSystem: false, isArchived: false },
    });
    if (active >= MAX_ACTIVE_CUSTOM_CATEGORIES) {
      throw LedgerErrors.limitReached(
        'custom categories',
        MAX_ACTIVE_CUSTOM_CATEGORIES,
      );
    }
  }

  /**
   * Custom names are unique per user and type (case-insensitive) among active
   * categories, and may not shadow a system category of the same type.
   */
  private async assertNameFree(
    userId: string,
    type: CategoryType,
    name: string,
    excludeId?: string,
  ): Promise<void> {
    // No catch-all bucket: every entry should get a meaningful category.
    if (/^others?$/i.test(name.trim())) throw LedgerErrors.vagueCategoryName();
    const clash = await this.prisma.category.findFirst({
      where: {
        AND: [
          visibleTo(userId),
          notHiddenBy(userId),
          {
            type,
            isArchived: false,
            name: { equals: name, mode: 'insensitive' },
          },
          excludeId ? { id: { not: excludeId } } : {},
        ],
      },
      select: { id: true },
    });
    if (clash) throw LedgerErrors.duplicateName('category');
  }

  static serialize(c: Category, hidden = false): CategoryView {
    return {
      id: c.id,
      name: c.name,
      type: c.type,
      icon: c.icon,
      color: c.color,
      isSystem: c.isSystem,
      isCustom: !c.isSystem,
      systemKey: c.systemKey,
      isArchived: c.isArchived || hidden,
      isHidden: hidden,
      sortOrder: c.sortOrder,
    };
  }
}
