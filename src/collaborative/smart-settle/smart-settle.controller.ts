import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  AuthorizeSmartSettlePlanDto,
  CancelSmartSettlePlanDto,
  ConfirmSmartSettlePaymentDto,
  CreateSmartSettlePlanDto,
  RecordSmartSettlePaymentDto,
  SmartSettlePreviewDto,
  SmartSettleSimulateDto,
} from './dto/smart-settle.dto';
import { SmartSettleService } from './smart-settle.service';

@ApiTags('Smart Settle & Debt Optimization')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('smart-settle')
export class SmartSettleController {
  constructor(private readonly smartSettle: SmartSettleService) {}

  @Post('preview')
  @ApiOperation({
    summary:
      'Read-only preview of optimized repayment plan, graph, and calculation provenance',
  })
  async preview(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: SmartSettlePreviewDto,
  ) {
    const preview = await this.smartSettle.preview(user.userId, dto);
    return { preview };
  }

  @Post('simulate')
  @ApiOperation({
    summary:
      'Simulate partial or full hypothetical payments without modifying balances',
  })
  async simulate(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: SmartSettleSimulateDto,
  ) {
    const simulation = await this.smartSettle.simulate(user.userId, dto);
    return { simulation };
  }

  @Post('plans')
  @ApiOperation({ summary: 'Persist a versioned Smart Settle optimization plan' })
  async createPlan(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateSmartSettlePlanDto,
  ) {
    const plan = await this.smartSettle.createPlan(
      user.userId,
      user.displayName || 'Artha Member',
      dto,
    );
    return { plan };
  }

  @Get('plans')
  async activePlans(@CurrentUser() user: AuthenticatedPrincipal) {
    return { plans: await this.smartSettle.activePlans(user.userId) };
  }

  @Get('plans/:planId')
  @ApiOperation({ summary: 'Retrieve a Smart Settle plan with staleness check' })
  async getPlan(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ) {
    const plan = await this.smartSettle.getPlan(user.userId, planId);
    return { plan };
  }

  @Get('plans/:planId/graph')
  @ApiOperation({ summary: 'Retrieve graph nodes and edges for Money Flow UI' })
  async getGraph(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ) {
    const plan = await this.smartSettle.getPlan(user.userId, planId);
    return {
      nodes: plan.nodes,
      originalEdges: plan.originalEdges,
      optimizedEdges: plan.optimizedEdges,
      circularCycles: plan.circularCycles,
      nettingEntries: plan.nettingEntries,
    };
  }

  @Get('plans/:planId/explanation')
  @ApiOperation({ summary: 'Retrieve transformation steps and metrics for a plan' })
  async getExplanation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ) {
    const plan = await this.smartSettle.getPlan(user.userId, planId);
    return {
      metrics: plan.metrics,
      transformationSteps: plan.transformationSteps,
      circularCycles: plan.circularCycles,
    };
  }

  @Get('plans/:planId/payments/:paymentId/explanation')
  @ApiOperation({ summary: 'Retrieve provenance explanation for a single payment edge' })
  async getPaymentExplanation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Param('paymentId') paymentId: string,
  ) {
    const plan = await this.smartSettle.getPlan(user.userId, planId);
    const edge = plan.optimizedEdges.find((e) => e.id === paymentId);
    if (!edge) {
      throw new NotFoundException({
        errorCode: 'PAYMENT_EDGE_NOT_FOUND',
        message: 'Optimized payment instruction not found in plan.',
      });
    }
    return { explanation: edge.explanation, edge };
  }

  @Post('plans/:planId/authorize')
  @ApiOperation({ summary: 'Approve or reject a Smart Settle plan' })
  async authorizePlan(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body() dto: AuthorizeSmartSettlePlanDto,
  ) {
    const plan = await this.smartSettle.authorizePlan(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
      dto,
    );
    return { plan };
  }

  @Post('plans/:planId/approve')
  @ApiOperation({ summary: 'Approve a Smart Settle plan (alias for authorize)' })
  async approvePlan(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body() dto: AuthorizeSmartSettlePlanDto,
  ) {
    const plan = await this.smartSettle.authorizePlan(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
      { approve: dto.approve ?? true, comment: dto.comment },
    );
    return { plan };
  }

  @Post('plans/:planId/cancel')
  @ApiOperation({ summary: 'Cancel an active Smart Settle plan' })
  async cancelPlan(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body() dto: CancelSmartSettlePlanDto,
  ) {
    const plan = await this.smartSettle.cancelPlan(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
      dto.reason,
    );
    return { plan };
  }

  @Post('plans/:planId/payments')
  @ApiOperation({ summary: 'Record a payment against an optimized plan instruction' })
  async recordPayment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Body() dto: RecordSmartSettlePaymentDto,
  ) {
    return this.smartSettle.recordPayment(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
      dto,
    );
  }

  @Post('plans/:planId/payments/:settlementId/confirm')
  @ApiOperation({ summary: 'Confirm or reject/reverse a recorded Smart Settle payment' })
  async confirmPayment(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
    @Param('settlementId', new ParseUUIDPipe()) settlementId: string,
    @Body() dto: ConfirmSmartSettlePaymentDto,
  ) {
    const plan = await this.smartSettle.confirmPayment(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
      settlementId,
      dto.confirmed,
      dto.reason,
    );
    return { plan };
  }

  @Post('plans/:planId/netting/apply')
  @ApiOperation({
    summary:
      'Apply zero-cash cross-group netting: clears debts that cancel across groups without moving money',
  })
  async applyNetting(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ) {
    const plan = await this.smartSettle.applyNetting(
      user.userId,
      user.displayName || 'Artha Member',
      planId,
    );
    return { plan };
  }

  @Get('plans/:planId/audit')
  @ApiOperation({ summary: 'Retrieve audit trail and calculation summary for a plan' })
  async getAudit(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ) {
    const audit = await this.smartSettle.getAudit(user.userId, planId);
    return { audit };
  }
}
