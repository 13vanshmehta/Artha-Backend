import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { WRITE_THROTTLE } from '../shared/throttle';
import {
  CreateAccountDto,
  CreatePaymentInstrumentDto,
  ListAccountsQueryDto,
  UpdateAccountDto,
  UpdatePaymentInstrumentDto,
} from './accounts.dto';
import { AccountsService } from './accounts.service';
import { PaymentInstrumentsService } from './payment-instruments.service';

@ApiTags('Accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly instruments: PaymentInstrumentsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'List your accounts with current balances (creates a Cash account on first use)',
  })
  async list(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListAccountsQueryDto,
  ) {
    return {
      accounts: await this.accounts.list(
        user.userId,
        query.includeArchived ?? false,
      ),
    };
  }

  @Post()
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({ summary: 'Create an account' })
  async create(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateAccountDto,
  ) {
    return { account: await this.accounts.create(user.userId, dto) };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one of your accounts' })
  async get(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return { account: await this.accounts.get(user.userId, id) };
  }

  @Patch(':id')
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({
    summary:
      'Rename, retype, set default, change opening balance, or un-archive',
  })
  async update(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return { account: await this.accounts.update(user.userId, id, dto) };
  }

  @Delete(':id')
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({
    summary: 'Archive an account (history is kept; never hard-deleted)',
  })
  async archive(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return { account: await this.accounts.archive(user.userId, id) };
  }

  // ------------------------------------------------ payment instruments

  @Get(':id/payment-instruments')
  @ApiOperation({
    summary: 'List the payment methods defined on one of your accounts',
  })
  async listInstruments(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: ListAccountsQueryDto,
  ) {
    return {
      paymentInstruments: await this.instruments.list(
        user.userId,
        id,
        query.includeArchived ?? false,
      ),
    };
  }

  @Post(':id/payment-instruments')
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({
    summary:
      'Add a payment method (card, UPI handle, ...) to a bank, card, wallet or other account',
  })
  async createInstrument(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreatePaymentInstrumentDto,
  ) {
    return {
      paymentInstrument: await this.instruments.create(user.userId, id, dto),
    };
  }

  @Patch(':id/payment-instruments/:instrumentId')
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({ summary: 'Rename a payment method or change its kind' })
  async updateInstrument(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('instrumentId', new ParseUUIDPipe()) instrumentId: string,
    @Body() dto: UpdatePaymentInstrumentDto,
  ) {
    return {
      paymentInstrument: await this.instruments.update(
        user.userId,
        id,
        instrumentId,
        dto,
      ),
    };
  }

  @Delete(':id/payment-instruments/:instrumentId')
  @Throttle(WRITE_THROTTLE)
  @ApiOperation({
    summary: 'Remove a payment method (archived; past entries keep it)',
  })
  async archiveInstrument(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('instrumentId', new ParseUUIDPipe()) instrumentId: string,
  ) {
    return {
      paymentInstrument: await this.instruments.archive(
        user.userId,
        id,
        instrumentId,
      ),
    };
  }
}
