import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ReminderChannel, ReminderStatus } from '@prisma/client';

export class CreatePaymentRequestDto {
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @IsString() @MaxLength(80) edgeId?: string;
  @ApiProperty({
    description: 'Debtor user ID who owes the authenticated creditor',
  })
  @IsUUID()
  debtorId!: string;

  @ApiPropertyOptional({ description: 'Optional group scope for the debt' })
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ description: 'Optional specific shared expense ID' })
  @IsOptional()
  @IsUUID()
  expenseId?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class CreatePaymentReminderDto {
  @ApiPropertyOptional({
    enum: ReminderChannel,
    default: ReminderChannel.WHATSAPP,
  })
  @IsOptional()
  @IsEnum(ReminderChannel)
  channel?: ReminderChannel;

  @ApiPropertyOptional({ example: 'FRIENDLY' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  tone?: string;
}

export class UpdatePaymentReminderStatusDto {
  @ApiProperty({ enum: ReminderStatus })
  @IsEnum(ReminderStatus)
  status!: ReminderStatus;
}

export class ReportPaidForPersonDto {
  @ApiProperty({
    description: 'Creditor user ID who should confirm receiving payment',
  })
  @IsUUID()
  creditorId!: string;

  @ApiPropertyOptional({ description: 'Optional group scope' })
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}
