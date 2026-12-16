import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  CreateSettlementDto,
  ListSettlementsQueryDto,
  ReverseSettlementDto,
  VerifySettlementDto,
} from './dto/settlements.dto';
import { SettlementsService } from './settlements.service';

@ApiTags('Settlements')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class SettlementsController {
  constructor(private readonly settlementsService: SettlementsService) {}

  @Post('settlements')
  @ApiOperation({ summary: 'Record a group or direct settlement' })
  async createSettlement(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateSettlementDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.settlementsService.createSettlement(
      user.userId,
      dto,
      idempotencyKey,
    );
  }

  @Post('groups/:groupId/settlements')
  @ApiOperation({ summary: 'Record a settlement inside a group' })
  async createGroupSettlement(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: CreateSettlementDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    dto.groupId = groupId;
    return this.settlementsService.createSettlement(
      user.userId,
      dto,
      idempotencyKey,
    );
  }

  @Get('settlements')
  @ApiOperation({ summary: 'List settlements involving the current user' })
  async listMySettlements(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListSettlementsQueryDto,
  ) {
    return this.settlementsService.listMySettlements(user.userId, query);
  }

  @Get('groups/:groupId/settlements')
  @ApiOperation({ summary: 'List settlements for a group' })
  async listGroupSettlements(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Query() query: ListSettlementsQueryDto,
  ) {
    return this.settlementsService.listGroupSettlements(
      user.userId,
      groupId,
      query,
    );
  }

  @Post('settlements/:settlementId/reverse')
  @ApiOperation({ summary: 'Reverse a completed settlement' })
  async reverseSettlement(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body() dto: ReverseSettlementDto,
  ) {
    const settlement = await this.settlementsService.reverseSettlement(
      user.userId,
      settlementId,
      dto.reason,
    );
    return { settlement };
  }

  @Post('settlements/:settlementId/verify')
  @ApiOperation({ summary: 'Confirm or reject a settlement as the receiver' })
  async verifySettlement(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body() dto: VerifySettlementDto,
  ) {
    return this.settlementsService.verifySettlement(
      user.userId,
      settlementId,
      dto.action,
      dto.reason,
    );
  }
}
