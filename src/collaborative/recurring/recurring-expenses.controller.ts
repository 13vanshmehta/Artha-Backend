import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  RecurrenceFrequency,
  RecurringStatus,
  SharedExpenseContext,
  SplitMethod,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { IsPositiveMinorAmount, toMinorUnits } from '../../common/money/money';
import {
  PayerDto,
  SplitParticipantDto,
} from '../expenses/dto/shared-expenses.dto';
import { RecurringExpensesService } from './recurring-expenses.service';

export class CreateRecurringExpenseDto {
  @ApiProperty({ enum: SharedExpenseContext })
  @IsEnum(SharedExpenseContext)
  context!: SharedExpenseContext;

  @ApiPropertyOptional() @IsOptional() @IsUUID() groupId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() counterpartyUserId?: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) description?: string;

  @ApiProperty({ example: '150000' })
  @Transform(toMinorUnits)
  @IsPositiveMinorAmount()
  totalAmountMinor!: bigint;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) categoryKey?: string;

  @ApiProperty({ enum: SplitMethod })
  @IsEnum(SplitMethod)
  splitMethod!: SplitMethod;

  @ApiProperty({ enum: RecurrenceFrequency })
  @IsEnum(RecurrenceFrequency)
  frequency!: RecurrenceFrequency;

  @ApiPropertyOptional({ default: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiProperty() @IsDateString() startDate!: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() endDate?: string;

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
}

@ApiTags('Recurring Shared Expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('recurring-expenses')
export class RecurringExpensesController {
  constructor(private readonly service: RecurringExpensesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a recurring shared expense schedule' })
  async create(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateRecurringExpenseDto,
  ) {
    const recurringExpense = await this.service.createRecurring(
      user.userId,
      dto,
    );
    return { recurringExpense };
  }

  @Get()
  @ApiOperation({ summary: 'List recurring shared expenses created by user' })
  async list(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.service.listMyRecurring(user.userId);
  }

  @Post(':id/pause')
  @ApiOperation({ summary: 'Pause a recurring shared expense' })
  async pause(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const recurringExpense = await this.service.setStatus(
      user.userId,
      id,
      RecurringStatus.PAUSED,
    );
    return { recurringExpense };
  }

  @Post(':id/resume')
  @ApiOperation({ summary: 'Resume a paused recurring shared expense' })
  async resume(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const recurringExpense = await this.service.setStatus(
      user.userId,
      id,
      RecurringStatus.ACTIVE,
    );
    return { recurringExpense };
  }

  @Post('process-due')
  @ApiOperation({ summary: 'Trigger idempotent processing of due recurring expenses' })
  async processDue() {
    return this.service.processDueRecurring(new Date());
  }
}
