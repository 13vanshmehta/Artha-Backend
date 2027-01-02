import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AdjustmentDirection,
  PaymentMethod,
  TransactionType,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  IsNonNegativeMinorAmount,
  IsPositiveMinorAmount,
  MAX_AMOUNT_MINOR,
  toMinorUnits,
} from '../../common/money/money';
import {
  toStringList,
  trimToNull,
} from '../../common/validation/query-transforms';
import { DateRangeQueryDto } from '../shared/date-range';

/** ISO-8601 instant with an explicit offset, e.g. 2026-11-15T14:30:00+05:30 or …Z. */
const INSTANT_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const CLIENT_TXN_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Validation shared by create and update. Nullable = may be cleared on PATCH. */
class TransactionFieldsDto {
  @ApiPropertyOptional({
    type: String,
    example: '50025',
    description: 'Minor units (paise) as an integer string.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor?: bigint;

  @ApiPropertyOptional({
    example: '2026-11-15T14:30:00+05:30',
    description: 'Instant with explicit offset or Z.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsISO8601(
    { strict: true },
    { message: 'occurredAt must be an ISO-8601 date-time.' },
  )
  @Matches(INSTANT_WITH_OFFSET, {
    message:
      'occurredAt must include a time and an explicit UTC offset (e.g. +05:30 or Z).',
  })
  occurredAt?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'EXPENSE / TRANSFER: account money leaves.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  sourceAccountId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'INCOME / TRANSFER / REFUND: account money arrives in.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  destinationAccountId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ADJUSTMENT only: the account being corrected.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({
    enum: AdjustmentDirection,
    description: 'ADJUSTMENT only.',
  })
  @ValidateIf((_, v) => v !== undefined)
  @IsEnum(AdjustmentDirection)
  direction?: AdjustmentDirection;

  @ApiPropertyOptional({
    enum: PaymentMethod,
    nullable: true,
    description:
      'How the money moved. Must be allowed for the paying/receiving account type; defaults by account type (CASH→CASH, WALLET→WALLET, CREDIT_CARD→CREDIT_CARD). Required for an EXPENSE from a BANK account.',
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'A payment instrument on the paying/receiving account (see /accounts/:id/payment-instruments). Sets paymentMethod.',
  })
  @IsOptional()
  @IsUUID()
  paymentInstrumentId?: string | null;

  @ApiPropertyOptional({
    maxLength: 120,
    nullable: true,
    example: 'Blue Tokai',
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(120)
  payee?: string | null;

  @ApiPropertyOptional({
    maxLength: 500,
    nullable: true,
    description: 'Required for ADJUSTMENT (the reason).',
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({
    maxLength: 500,
    nullable: true,
    description: 'Alias for note (required reason for ADJUSTMENT).',
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  // ---- Legacy client aliases. Validated exactly like the field they stand
  // for; the canonical field wins when both are sent.

  @ApiPropertyOptional({
    description:
      'Legacy alias for amountMinor, in major units (e.g. 500.25). Ignored when amountMinor is sent.',
  })
  @IsOptional()
  @IsNumber(
    { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
    { message: 'amount must be a number with at most 2 decimal places.' },
  )
  @Min(0.01)
  @Max(Number(MAX_AMOUNT_MINOR / 100n))
  amount?: number;

  @ApiPropertyOptional({ description: 'Legacy alias for occurredAt.' })
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'incurredAt must be an ISO-8601 date-time.' },
  )
  incurredAt?: string;

  @ApiPropertyOptional({
    description:
      'Category name, used only when categoryId is not sent. Must match one of your active categories of the right type.',
  })
  @IsOptional()
  @Transform(trimToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(40)
  category?: string | null;

  @ApiPropertyOptional({ description: 'Legacy alias for payee.' })
  @IsOptional()
  @Transform(trimToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  merchant?: string | null;

  @ApiPropertyOptional({ description: 'Legacy alias for note.' })
  @IsOptional()
  @Transform(trimToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiPropertyOptional({
    description: 'Legacy alias for relatedTransactionId.',
  })
  @IsOptional()
  @IsUUID()
  originalTransactionId?: string | null;

  @ApiPropertyOptional({ description: 'Legacy alias for direction.' })
  @IsOptional()
  @IsEnum(AdjustmentDirection)
  adjustmentDirection?: AdjustmentDirection | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'REFUND (required), REIMBURSEMENT or CASHBACK (optional): the EXPENSE it relates to.',
  })
  @IsOptional()
  @IsUUID()
  relatedTransactionId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '80000',
    description:
      'EXPENSE only: how much of it you expect to be paid back (a work claim, or what friends owe you). null clears.',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  expectedReimbursementMinor?: bigint | null;
}

/** One part of a purchase paid from several accounts (or income split into several). */
export class TransactionPaymentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  accountId!: string;

  @ApiProperty({ type: String, example: '40000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor!: bigint;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  paymentInstrumentId?: string;
}

export class CreateTransactionDto extends TransactionFieldsDto {
  @ApiProperty({
    example: '0f8e7c4e-4a9b-4c9e-9a77-3b1d2a5c6e10',
    description:
      'Client-generated idempotency key (UUID recommended), unique per user. 8–64 chars of A-Z a-z 0-9 _ -.',
  })
  @Matches(CLIENT_TXN_ID, {
    message:
      'clientTransactionId must be 8–64 characters of A-Z, a-z, 0-9, _ or -.',
  })
  clientTransactionId!: string;

  @ApiProperty({ enum: TransactionType })
  @IsEnum(TransactionType)
  type!: TransactionType;

  @ApiPropertyOptional({
    type: [TransactionPaymentDto],
    description:
      'EXPENSE or INCOME only: 2–5 parts when one purchase was paid from several accounts (e.g. cash + UPI). Replaces sourceAccountId/destinationAccountId, paymentMethod and paymentInstrumentId. Recorded as one entry: one row per part sharing entryGroupId. amountMinor, if sent, must equal the sum. clientTransactionId must then be at most 60 characters.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => TransactionPaymentDto)
  payments?: TransactionPaymentDto[];
}

/** Type is immutable; delete and re-create to change it. */
export class UpdateTransactionDto extends TransactionFieldsDto {
  @ApiPropertyOptional({
    type: [TransactionPaymentDto],
    description:
      'EXPENSE or INCOME only: 1–5 parts that replace how the whole entry was paid. One part makes it a plain single-account transaction. amountMinor, if sent, must equal the sum.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => TransactionPaymentDto)
  payments?: TransactionPaymentDto[];
}

export const TRANSACTION_SORTS = [
  'NEWEST',
  'OLDEST',
  'HIGHEST_AMOUNT',
  'LOWEST_AMOUNT',
] as const;
export type TransactionSort = (typeof TRANSACTION_SORTS)[number];

export class ListTransactionsQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({
    enum: TransactionType,
    isArray: true,
    description: 'Comma-separated or repeated.',
  })
  @IsOptional()
  @Transform(toStringList)
  @ArrayMaxSize(7)
  @IsEnum(TransactionType, { each: true })
  type?: TransactionType[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Comma-separated or repeated UUIDs.',
  })
  @IsOptional()
  @Transform(toStringList)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  categoryIds?: string[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Matches source OR destination account.',
  })
  @IsOptional()
  @Transform(toStringList)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  accountIds?: string[];

  @ApiPropertyOptional({ enum: PaymentMethod, isArray: true })
  @IsOptional()
  @Transform(toStringList)
  @ArrayMaxSize(7)
  @IsEnum(PaymentMethod, { each: true })
  paymentMethods?: PaymentMethod[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Comma-separated payment instrument UUIDs (e.g. one card).',
  })
  @IsOptional()
  @Transform(toStringList)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  paymentInstrumentIds?: string[];

  // Single-value aliases some clients send; merged into the lists above.
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Alias: adds one account to accountIds (source OR destination).',
  })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Alias of accountId.' })
  @IsOptional()
  @IsUUID()
  sourceAccountId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Alias of accountId.' })
  @IsOptional()
  @IsUUID()
  destinationAccountId?: string;

  @ApiPropertyOptional({
    enum: PaymentMethod,
    description: 'Alias: adds one method to paymentMethods.',
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ type: String, description: 'Inclusive, minor units.' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  minAmount?: bigint;

  @ApiPropertyOptional({ type: String, description: 'Inclusive, minor units.' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  maxAmount?: bigint;

  @ApiPropertyOptional({
    maxLength: 100,
    description: 'Case-insensitive match on payee, note, category name.',
  })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: TRANSACTION_SORTS, default: 'NEWEST' })
  @IsOptional()
  @IsIn(TRANSACTION_SORTS as unknown as string[])
  sort?: TransactionSort;

  @ApiPropertyOptional({
    description: 'Opaque; pass nextCursor from the previous page unchanged.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
