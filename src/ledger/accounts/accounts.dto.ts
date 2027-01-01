import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, PaymentMethod } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { IsSignedMinorAmount, toMinorUnits } from '../../common/money/money';
import {
  toStrictBoolean,
  trimOrNull,
  trimToNull,
} from '../../common/validation/query-transforms';

export class CreateAccountDto {
  @ApiProperty({ example: 'HDFC Savings', maxLength: 60 })
  @Transform(trimOrNull)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @ApiProperty({ enum: AccountType })
  @IsEnum(AccountType)
  type!: AccountType;

  @ApiPropertyOptional({
    example: 'INR',
    default: 'INR',
    description: 'ISO 4217; immutable after creation.',
  })
  @IsOptional()
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
    typeof obj[key] === 'string'
      ? (obj[key] as string).trim().toUpperCase()
      : obj[key],
  )
  @Matches(/^[A-Z]{3}$/, {
    message: 'currency must be a 3-letter ISO 4217 code.',
  })
  currency?: string;

  @ApiPropertyOptional({
    type: String,
    example: '250000',
    description:
      'Minor units as an integer string; may be negative (e.g. card balance owed). Default "0".',
  })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  openingBalanceMinor?: bigint;

  @ApiPropertyOptional({
    type: String,
    example: '250000',
    description: 'Alias for openingBalanceMinor.',
  })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  initialBalanceMinor?: bigint;

  @ApiPropertyOptional({
    description: 'Alias for openingBalanceMinor.',
  })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  initialBalance?: bigint;

  @ApiPropertyOptional({
    maxLength: 60,
    nullable: true,
    example: 'HDFC Bank',
    description: 'Bank or provider, e.g. "HDFC Bank" or "Amazon Pay".',
  })
  @IsOptional()
  @Transform(trimToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  institution?: string | null;

  @ApiPropertyOptional({
    description: 'Make this the default account (unsets the previous default).',
  })
  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateAccountDto {
  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ enum: AccountType })
  @IsOptional()
  @IsEnum(AccountType)
  type?: AccountType;

  @ApiPropertyOptional({
    maxLength: 60,
    nullable: true,
    description: 'null clears.',
  })
  @IsOptional()
  @Transform(trimToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  institution?: string | null;

  @ApiPropertyOptional({
    type: String,
    example: '250000',
    description:
      'Only while the account has no starting balance yet (openingBalanceLocked = false); it can then be set once. Sending the current value is ignored.',
  })
  @IsOptional()
  @Transform(toMinorUnits)
  @IsSignedMinorAmount()
  openingBalanceMinor?: bigint;

  @ApiPropertyOptional({
    description:
      '`true` makes this the default. `false` is ignored on a non-default account and rejected on the default (make another account default instead).',
  })
  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({
    description: '`false` un-archives. Archive with DELETE /accounts/:id.',
  })
  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean()
  isArchived?: boolean;
}

export class ListAccountsQueryDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(toStrictBoolean)
  @IsBoolean()
  includeArchived?: boolean;
}

export class CreatePaymentInstrumentDto {
  @ApiProperty({
    enum: PaymentMethod,
    description:
      'Must be allowed for the account type (see AccountView.paymentMethods.allowed).',
  })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @ApiProperty({ example: 'HDFC Debit ••4821', maxLength: 60 })
  @Transform(trimOrNull)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label!: string;
}

export class UpdatePaymentInstrumentDto {
  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;
}
