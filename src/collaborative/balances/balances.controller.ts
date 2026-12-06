import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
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
import { BalancesService } from './balances.service';
import { SettleWithPersonDto } from './dto/people-balances.dto';
import { PeopleBalancesService } from './people-balances.service';

@ApiTags('Collaborative Balances')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class BalancesController {
  constructor(
    private readonly balancesService: BalancesService,
    private readonly people: PeopleBalancesService,
  ) {}

  @Get('balances/people')
  @ApiOperation({
    summary:
      'Net balance with each person across all shared groups and direct expenses, with a per-context breakdown',
  })
  async listPeople(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.people.listPeople(user.userId);
  }

  @Get('balances/people/:counterpartyKey')
  @ApiOperation({ summary: 'Balance with one person (u:<userId> or g:<guestId>)' })
  async getPerson(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('counterpartyKey') counterpartyKey: string,
  ) {
    if (!/^[ug]:[0-9a-f-]{36}$/i.test(counterpartyKey)) {
      throw new BadRequestException({
        errorCode: 'INVALID_COUNTERPARTY',
        message: 'counterpartyKey must be u:<userId> or g:<guestId>.',
      });
    }
    return this.people.getPerson(user.userId, counterpartyKey);
  }

  @Post('balances/people/settle')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Settle up with one person across every shared group and direct balance (one payment, booked per context)',
  })
  async settleWithPerson(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: SettleWithPersonDto,
  ) {
    return this.people.settleWithPerson(user.userId, dto);
  }

  @Get('balances')
  @ApiOperation({
    summary:
      'Get current user overall collaborative balances per currency and context',
  })
  async getMyBalances(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.balancesService.getMyOverallBalances(user.userId);
  }

  @Get('groups/:groupId/balances')
  @ApiOperation({
    summary: 'Get group member balances and simplified repayment suggestions',
  })
  async getGroupBalances(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.balancesService.getGroupBalances(user.userId, groupId);
  }

  @Post('groups/:groupId/balances/reconcile')
  @ApiOperation({
    summary:
      'Rebuild and reconcile group BalanceProjection from authoritative CollaborativeLedgerEntry',
  })
  async reconcileGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.balancesService.reconcileGroup(user.userId, groupId);
  }

  @Get('friends/:userId/balances')
  @ApiOperation({
    summary:
      'Get direct and shared-group balance summary with a specific friend',
  })
  async getFriendBalances(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('userId', new ParseUUIDPipe()) friendUserId: string,
  ) {
    return this.balancesService.getFriendBalances(user.userId, friendUserId);
  }
}
