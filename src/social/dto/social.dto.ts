import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConnectionPolicy, ConnectionRequestPolicy } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CheckUsernameDto {
  @ApiProperty({ example: 'vansh_mehta' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  username!: string;
}

export class UpdateUsernameDto {
  @ApiProperty({ example: 'vansh_mehta' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  username!: string;
}

export class UpdatePrivacyPreferencesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  discoverableByUsername?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  discoverableByDisplayName?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  discoverableByEmail?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  discoverableByPhone?: boolean;

  @ApiPropertyOptional({ enum: ConnectionRequestPolicy })
  @IsOptional()
  @IsEnum(ConnectionRequestPolicy)
  connectionRequestPolicy?: ConnectionRequestPolicy;

  @ApiPropertyOptional({ enum: ConnectionPolicy })
  @IsOptional()
  @IsEnum(ConnectionPolicy)
  allowDirectExpensesFrom?: ConnectionPolicy;
}

export class DiscoverUsersQueryDto {
  @ApiPropertyOptional({ description: 'Search by username or display name' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  query?: string;

  @ApiPropertyOptional({ description: 'Alias for query' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ description: 'Privacy-controlled exact email lookup' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  exactEmail?: string;

  @ApiPropertyOptional({ description: 'Privacy-controlled exact phone lookup' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  exactPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class SendConnectionRequestDto {
  @ApiProperty({ description: 'Target user UUID' })
  @IsUUID()
  recipientId!: string;

  @ApiPropertyOptional({
    enum: ['MANUAL', 'QR'],
    description: 'Set to QR to connect immediately when scanning a friend QR code.',
  })
  @IsOptional()
  @IsIn(['MANUAL', 'QR'])
  source?: 'MANUAL' | 'QR';
}

export class ListConnectionsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class BlockUserDto {
  @ApiProperty({ description: 'UUID of the user to block' })
  @IsUUID()
  userId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class MatchContactEntryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  contactId!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  phones?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  emails?: string[];
}

export class MatchContactsDto {
  @ApiProperty({ type: [MatchContactEntryDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => MatchContactEntryDto)
  contacts!: MatchContactEntryDto[];
}
