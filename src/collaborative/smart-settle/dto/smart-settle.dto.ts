import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, SmartSettleScopeType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MyPaymentDto } from '../../pet/personal-sync.dto';
import { IsPositiveMinorAmount, toMinorUnits } from '../../../common/money/money';
import type { SmartSettleStrategy } from '../optimization-engine';

export const SMART_SETTLE_STRATEGIES: SmartSettleStrategy[] = ['MIN_TRANSFERS', 'DIRECT_ONLY'];

export class SmartSettlePreviewDto {
  @ApiProperty({ enum: SmartSettleScopeType })
  @IsEnum(SmartSettleScopeType)
  scopeType!: SmartSettleScopeType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  groupIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  friendUserId?: string;

  @ApiProperty({ example: 'INR' })
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency!: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  memberIds?: string[];

  @ApiPropertyOptional({
    enum: SMART_SETTLE_STRATEGIES,
    description:
      'MIN_TRANSFERS (default): provably fewest payments, preferring people you already share expenses with. DIRECT_ONLY: everyone pays only people they directly owe.',
  })
  @IsOptional()
  @IsIn(SMART_SETTLE_STRATEGIES)
  strategy?: SmartSettleStrategy;
}

export class HypotheticalPaymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  edgeId!: string;

  @ApiProperty({ example: '10000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor!: bigint;
}

export class SmartSettleSimulateDto extends SmartSettlePreviewDto {
  @ApiProperty({ type: [HypotheticalPaymentDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => HypotheticalPaymentDto)
  hypotheticalPayments!: HypotheticalPaymentDto[];
}

export class CreateSmartSettlePlanDto extends SmartSettlePreviewDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  clientRequestId!: string;
}

export class AuthorizeSmartSettlePlanDto {
  @ApiProperty()
  @IsBoolean()
  approve!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  comment?: string;
}

export class CancelSmartSettlePlanDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class RecordSmartSettlePaymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  clientRequestId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  edgeId!: string;

  @ApiProperty({ example: '300000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor!: bigint;

  @ApiProperty()
  @IsDateString()
  settledAt!: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  proofUrl?: string;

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

export class ConfirmSmartSettlePaymentDto {
  @ApiProperty()
  @IsBoolean()
  confirmed!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
