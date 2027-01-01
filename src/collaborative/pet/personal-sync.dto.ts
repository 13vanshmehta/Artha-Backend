import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

/**
 * How you paid (or received) group money, so it lands correctly in your own
 * tracker. Send it with a group/friend expense or a settlement you record.
 * Omit it to use your "record group money" preferences.
 */
export class MyPaymentDto {
  @ApiPropertyOptional({
    default: true,
    description: 'false = keep this out of my personal tracker.',
  })
  @IsOptional()
  @IsBoolean()
  record?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The account the money left (or arrived in): cash, a bank, a wallet, a card.',
  })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A saved card/UPI on that account.' })
  @IsOptional()
  @IsUUID()
  paymentInstrumentId?: string;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({
    maxLength: 120,
    description: 'Who you paid (the restaurant, the hotel). Defaults to the expense title.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  payee?: string;

  @ApiPropertyOptional({ maxLength: 500, description: 'A private note for your own tracker.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Your own expense category. Defaults to the one matching the group expense category.',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class UpdatePersonalSyncPreferencesDto {
  @ApiPropertyOptional({
    description:
      'true (default): group money you pay or receive is recorded in your tracker automatically.',
  })
  @IsOptional()
  @IsBoolean()
  autoRecord?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Account to use when you do not pick one. null = your default account.',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  defaultAccountId?: string | null;
}

export class RecordPendingDto {
  @ApiProperty({ enum: ['SHARED_EXPENSE', 'SETTLEMENT'] })
  @IsIn(['SHARED_EXPENSE', 'SETTLEMENT'])
  kind!: 'SHARED_EXPENSE' | 'SETTLEMENT';

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ type: MyPaymentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => MyPaymentDto)
  payment?: MyPaymentDto;
}
