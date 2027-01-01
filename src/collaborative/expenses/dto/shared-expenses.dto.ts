import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AdditionalChargeAllocation,
  SharedExpenseContext,
  SharedExpenseKind,
  SplitMethod,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MyPaymentDto } from '../../pet/personal-sync.dto';
import {
  IsNonNegativeMinorAmount,
  IsPositiveMinorAmount,
  IsSignedMinorAmount,
  toMinorUnits,
} from '../../../common/money/money';

export class PayerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  guestIdentityId?: string;

  @ApiProperty({ example: '120000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  paidAmountMinor!: bigint;
}

export class SplitParticipantDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  guestIdentityId?: string;

  @ApiPropertyOptional({ example: '40000' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  exactAmountMinor?: bigint;

  @ApiPropertyOptional({
    description: 'Percentage scaled by 10,000 (100% = 1000000) or decimal string/number',
    example: 500000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  percentageScaled?: number;

  @ApiPropertyOptional({
    description: 'Decimal percentage (e.g. "33.33" or 50), alternative to percentageScaled',
  })
  @IsOptional()
  percentage?: string | number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  shares?: number;

  @ApiPropertyOptional({ example: '10000' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  adjustmentMinor?: bigint;

  @ApiPropertyOptional({ example: '5000' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  explicitAdditionalMinor?: bigint;
}

export class ItemAllocationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  guestIdentityId?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  shares?: number;
}

export class ExpenseItemDto {
  @ApiProperty({ example: 'Margherita Pizza' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: '45000' })
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  unitPriceMinor!: bigint;

  @ApiProperty({ example: 2, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional({ example: '90000' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  totalPriceMinor?: bigint;

  @ApiProperty({ type: [ItemAllocationDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ItemAllocationDto)
  allocations!: ItemAllocationDto[];
}

export class PreviewSplitDto {
  @ApiProperty({ example: '120000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  totalAmountMinor!: bigint;

  @ApiProperty({ enum: SplitMethod })
  @IsEnum(SplitMethod)
  splitMethod!: SplitMethod;

  @ApiProperty({ type: [PayerDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PayerDto)
  payers!: PayerDto[];

  @ApiPropertyOptional({ type: [SplitParticipantDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SplitParticipantDto)
  participants?: SplitParticipantDto[];

  @ApiPropertyOptional({ type: [ExpenseItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExpenseItemDto)
  items?: ExpenseItemDto[];

  @ApiPropertyOptional({ enum: AdditionalChargeAllocation })
  @IsOptional()
  @IsEnum(AdditionalChargeAllocation)
  additionalChargeAllocation?: AdditionalChargeAllocation;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  taxMinor?: bigint;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  tipMinor?: bigint;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  serviceChargeMinor?: bigint;

  @ApiPropertyOptional({ example: '0' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsNonNegativeMinorAmount()
  discountMinor?: bigint;
}

export class CreateSharedExpenseDto extends PreviewSplitDto {
  @ApiProperty({ enum: SharedExpenseContext })
  @IsEnum(SharedExpenseContext)
  context!: SharedExpenseContext;

  @ApiPropertyOptional({
    enum: SharedExpenseKind,
    default: SharedExpenseKind.SPLIT,
    description:
      'SPLIT: a shared bill. PAID_FOR: one person paid a bill for the others (the payer owes nothing). ' +
      'MONEY_GIVEN: one person handed money (cash/UPI) to the others, to be paid back. ' +
      'PAID_FOR and MONEY_GIVEN need exactly one payer who is not among the participants. Fixed after creation.',
  })
  @IsOptional()
  @IsEnum(SharedExpenseKind)
  kind?: SharedExpenseKind;

  @ApiPropertyOptional({ description: 'Required when context is GROUP' })
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ description: 'Required when context is DIRECT' })
  @IsOptional()
  @IsUUID()
  counterpartyUserId?: string;

  @ApiProperty({ example: 'Dinner at Barbeque Nation' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ example: 'INR', default: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiPropertyOptional({ example: '2026-12-05T19:30:00.000Z' })
  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @ApiPropertyOptional({ example: 'food_dining' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  categoryKey?: string;

  @ApiPropertyOptional({ description: 'Client idempotency key' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;

  @ApiPropertyOptional({
    type: () => MyPaymentDto,
    description:
      'How YOU paid or received this, so it is recorded in your personal tracker (account, card/UPI, who you paid, a private note). Omit to use your tracker preferences; { "record": false } to skip.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => MyPaymentDto)
  myPayment?: MyPaymentDto;
}

export class UpdateSharedExpenseDto extends PreviewSplitDto {
  @ApiPropertyOptional({ example: 'Dinner at Barbeque Nation (Updated)' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  categoryKey?: string | null;

  @ApiPropertyOptional({ description: 'Optimistic concurrency version' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;

  @ApiPropertyOptional({
    type: () => MyPaymentDto,
    description:
      'How YOU paid or received this, so it is recorded in your personal tracker (account, card/UPI, who you paid, a private note). Omit to use your tracker preferences; { "record": false } to skip.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => MyPaymentDto)
  myPayment?: MyPaymentDto;
}

export class ListSharedExpensesQueryDto {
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

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  paidByMemberId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  friendUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  to?: string;
}

export class DuplicateCheckDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ description: 'For direct expenses: the other person' })
  @IsOptional()
  @IsUUID()
  counterpartyUserId?: string;

  @ApiProperty({ example: '90000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  totalAmountMinor!: bigint;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @ApiPropertyOptional({ description: 'Ignore this expense (when editing)' })
  @IsOptional()
  @IsUUID()
  excludeExpenseId?: string;
}
