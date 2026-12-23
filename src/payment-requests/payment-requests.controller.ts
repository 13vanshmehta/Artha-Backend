import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  CreatePaymentReminderDto,
  CreatePaymentRequestDto,
  ReportPaidForPersonDto,
  UpdatePaymentReminderStatusDto,
} from './dto/payment-requests.dto';
import { PaymentRequestsService } from './payment-requests.service';

@ApiTags('Payment Requests & Reminders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('payment-requests')
export class PaymentRequestsController {
  constructor(private readonly service: PaymentRequestsService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a secure payment request link with server-verified amount',
  })
  async create(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreatePaymentRequestDto,
  ) {
    return this.service.createPaymentRequest(user.userId, dto);
  }

  @Get('incoming')
  @ApiOperation({
    summary: 'List payment requests owed by the authenticated user',
  })
  async listIncoming(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.service.listIncoming(user.userId);
  }

  @Get('outgoing')
  @ApiOperation({
    summary: 'List payment requests sent by the authenticated user',
  })
  async listOutgoing(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.service.listOutgoing(user.userId);
  }

  @Get('link/:token')
  @ApiOperation({
    summary: 'Resolve a secure payment request link for the intended recipient',
  })
  async getByToken(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('token') token: string,
  ) {
    return this.service.getByToken(user.userId, token);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get payment request details' })
  async getById(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.getById(user.userId, id);
  }

  @Post('report-paid-person')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Debtor notifies creditor that they paid, asking for confirmation',
  })
  reportPaidForPerson(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: ReportPaidForPersonDto,
  ) {
    return this.service.reportPaidForPerson(user.userId, dto);
  }

  @Post(':id/report-paid')
  report(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.reportPaid(user.userId, id);
  }

  @Post(':id/dismiss-paid')
  @ApiOperation({
    summary: 'Creditor declines a reported payment claim (not received)',
  })
  dismissPaid(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.dismissPaid(user.userId, id);
  }
  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel an active payment request' })
  async cancel(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.cancel(user.userId, id);
  }

  @Post(':id/reminders')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Create a reminder attempt (enforces cooldown after user-confirmed sends)',
  })
  async createReminder(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreatePaymentReminderDto,
  ) {
    return this.service.createReminder(user.userId, id, dto);
  }

  @Patch(':id/reminders/:reminderId')
  @ApiOperation({
    summary:
      'Record honest user-confirmed status after returning from WhatsApp',
  })
  async updateReminderStatus(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('reminderId', new ParseUUIDPipe()) reminderId: string,
    @Body() dto: UpdatePaymentReminderStatusDto,
  ) {
    return this.service.updateReminderStatus(user.userId, id, reminderId, dto);
  }

  @Get(':id/reminders')
  @ApiOperation({ summary: 'Get reminder history for a payment request' })
  async listReminders(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.listReminders(user.userId, id);
  }
}
