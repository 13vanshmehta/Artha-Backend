import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import type { InsightsPeriod } from './insights.types';

export const INSIGHTS_PERIODS = ['WEEK', 'MONTH', 'YEAR'] as const;

const upper = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  typeof obj[key] === 'string'
    ? (obj[key] as string).trim().toUpperCase()
    : obj[key];

const trimStr = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  typeof obj[key] === 'string' ? (obj[key] as string).trim() : obj[key];

export class InsightsQueryDto {
  @ApiPropertyOptional({
    enum: INSIGHTS_PERIODS,
    default: 'MONTH',
  })
  @IsOptional()
  @Transform(upper)
  @IsIn(INSIGHTS_PERIODS as unknown as string[])
  period?: InsightsPeriod;

  @ApiPropertyOptional({
    description: 'Local ISO calendar date (YYYY-MM-DD) within the target period.',
    example: '2026-12-20',
  })
  @IsOptional()
  @Transform(trimStr)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'anchor must be a YYYY-MM-DD local calendar date.',
  })
  anchor?: string;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @Transform(upper)
  @Matches(/^[A-Z]{3}$/, {
    message: 'currency must be a 3-letter ISO 4217 code.',
  })
  currency?: string;
}

export class InsightsEvidenceQueryDto {
  @ApiProperty({
    description: 'Opaque HMAC-signed evidence reference returned by /ledger/insights.',
  })
  @IsString()
  @Transform(trimStr)
  ref!: string;

  @ApiPropertyOptional({
    description: 'Cursor for the next page of evidence items.',
  })
  @IsOptional()
  @IsString()
  @Transform(trimStr)
  cursor?: string;

  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
