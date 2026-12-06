import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { PaymentMethod, PersonalLinkRole } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PetIntegrationService } from './pet-integration.service';

export class LinkSharedExpenseRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() existingTransactionId?: string;
  @ApiPropertyOptional({ enum: PersonalLinkRole })
  @IsOptional()
  @IsEnum(PersonalLinkRole)
  linkRole?: PersonalLinkRole;
  @ApiPropertyOptional() @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) payee?: string;
}

export class LinkSettlementRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() existingTransactionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  relatedExpenseTransactionId?: string;
}

@ApiTags('Personal Expense Tracker Integration')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class PetIntegrationController {
  constructor(private readonly petService: PetIntegrationService) {}

  @Get('shared-expenses/:expenseId/personal-impact')
  @ApiOperation({
    summary:
      'Inspect cash outflow, personal consumption, receivable, and payable for a shared expense',
  })
  async getPersonalImpact(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
  ) {
    return this.petService.getPersonalImpact(user.userId, expenseId);
  }

  @Post('shared-expenses/:expenseId/link-personal')
  @ApiOperation({
    summary:
      'Link a shared expense to an existing or new Personal Expense Tracker transaction without double-counting',
  })
  async linkSharedExpense(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('expenseId', new ParseUUIDPipe()) expenseId: string,
    @Body() dto: LinkSharedExpenseRequestDto,
  ) {
    return this.petService.linkSharedExpenseToPersonal(
      user.userId,
      expenseId,
      dto,
    );
  }

  @Post('settlements/:settlementId/link-personal')
  @ApiOperation({
    summary:
      'Link a settlement cash movement to a Personal Expense Tracker transaction or reimbursement refund',
  })
  async linkSettlement(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body() dto: LinkSettlementRequestDto,
  ) {
    return this.petService.linkSettlementToPersonal(
      user.userId,
      settlementId,
      dto,
    );
  }
}
