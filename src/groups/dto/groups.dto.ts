import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GroupCategory, GroupRole } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateGroupDto {
  @ApiProperty({ example: 'Roommates' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ enum: GroupCategory, default: GroupCategory.OTHER })
  @IsOptional()
  @IsEnum(GroupCategory)
  category?: GroupCategory;

  @ApiPropertyOptional({ example: 'https://cdn.artha.app/groups/flat.png' })
  @IsOptional()
  @IsString()
  @MaxLength(1_800_000)
  @Matches(/^(?:https?:\/\/.+|data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+)?$/i, {
    message: 'imageUrl must be an http(s) URL or a valid base64 image.',
  })
  imageUrl?: string;

  @ApiPropertyOptional({
    description:
      'Wide cover image for the group page: an http(s) URL or a base64 data URI (jpeg/png/webp), up to ~1.3 MB.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1_800_000)
  @Matches(/^(?:https?:\/\/.+|data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+)?$/i, {
    message: 'bannerUrl must be an http(s) URL or a valid base64 image.',
  })
  bannerUrl?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, {
    message: 'currency must be a 3-letter ISO 4217 currency code.',
  })
  currency?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  simplifyDebts?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowMemberInvites?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowMemberExpenseEdit?: boolean;
}

export class UpdateGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ enum: GroupCategory })
  @IsOptional()
  @IsEnum(GroupCategory)
  category?: GroupCategory;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1_800_000)
  @Matches(/^(?:https?:\/\/.+|data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+)?$/i, {
    message: 'imageUrl must be an http(s) URL or a valid base64 image.',
  })
  imageUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'null or "" removes the banner.' })
  @IsOptional()
  @IsString()
  @MaxLength(1_800_000)
  @Matches(/^(?:https?:\/\/.+|data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+)?$/i, {
    message: 'bannerUrl must be an http(s) URL or a valid base64 image.',
  })
  bannerUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  simplifyDebts?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowMemberInvites?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowMemberExpenseEdit?: boolean;

  @ApiPropertyOptional({ description: 'Optimistic concurrency version' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}

export class ListGroupsQueryDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeArchived?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;
}

export class AddGroupMemberDto {
  @ApiProperty({ description: 'UUID of the user to add to the group' })
  @IsUUID()
  userId!: string;

  @ApiPropertyOptional({ enum: GroupRole, default: GroupRole.MEMBER })
  @IsOptional()
  @IsEnum(GroupRole)
  role?: GroupRole;
}

export class UpdateGroupMemberRoleDto {
  @ApiProperty({ enum: [GroupRole.ADMIN, GroupRole.MEMBER] })
  @IsEnum(GroupRole)
  role!: GroupRole;
}

export class TransferGroupOwnershipDto {
  @ApiProperty({ description: 'UUID of the new group owner (must be an active member)' })
  @IsUUID()
  newOwnerUserId!: string;
}
