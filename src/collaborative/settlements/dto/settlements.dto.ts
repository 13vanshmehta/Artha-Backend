import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod, SharedExpenseContext } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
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
import { IsPositiveMinorAmount, toMinorUnits } from '../../../common/money/money';

export class CreateSettlementDto {
  @ApiProperty({ enum: SharedExpenseContext })
  @IsEnum(SharedExpenseContext)
  context!: SharedExpenseContext;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  payerUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  payerGuestId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  recipientUserId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  recipientGuestId?: string;

  @ApiProperty({ example: '40000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor!: bigint;

  @ApiPropertyOptional({ example: 'INR', default: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  settledAt?: string;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.UPI })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowOverpayment?: boolean;

  @ApiPropertyOptional()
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

export class ReverseSettlementDto {
  @ApiPropertyOptional({ example: 'Recorded wrong amount' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class VerifySettlementDto {
  @ApiProperty({ enum: ['CONFIRM', 'REJECT'] })
  @IsEnum(['CONFIRM', 'REJECT'])
  action!: 'CONFIRM' | 'REJECT';

  @ApiPropertyOptional({ example: 'Did not receive in my bank/UPI yet' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ListSettlementsQueryDto {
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
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  friendUserId?: string;
}
