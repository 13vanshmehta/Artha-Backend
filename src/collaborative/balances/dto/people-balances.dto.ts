import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MyPaymentDto } from '../../pet/personal-sync.dto';
import { IsPositiveMinorAmount, toMinorUnits } from '../../../common/money/money';

const PARTICIPANT_KEY =
  /^[ug]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SettleWithPersonDto {
  @ApiPropertyOptional({ description: 'Idempotency key for safe retries' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clientRequestId?: string;

  @ApiProperty({ example: 'u:7d4f…', description: 'u:<userId> or g:<guestId>' })
  @Matches(PARTICIPANT_KEY)
  counterpartyKey!: string;

  @ApiProperty({ example: 'INR' })
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency!: string;

  @ApiProperty({
    example: '-45000',
    description:
      'The net the client showed (positive: they owe you). A mismatch returns 409 BALANCE_CHANGED.',
  })
  @Matches(/^-?\d{1,18}$/)
  expectedNetMinor!: string;

  @ApiPropertyOptional({ description: 'Cash amount. Omit to settle in full.' })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  amountMinor?: bigint;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.UPI })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  settledAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({
    type: () => MyPaymentDto,
    description: 'How you paid or received the cash, for your personal tracker.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => MyPaymentDto)
  myPayment?: MyPaymentDto;
}
