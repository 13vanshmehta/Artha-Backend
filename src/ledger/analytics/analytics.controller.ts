import {
  Body,
  Controller,
  Delete,
  Get,
  Put,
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
  CurrencyQueryDto,
  SummaryQueryDto,
  UpsertSpendGoalDto,
} from './analytics.dto';
import { AnalyticsService } from './analytics.service';

@ApiTags('Home & Analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('home')
  @ApiOperation({
    summary: 'Home screen: this month, today, top categories, recent, balances, spend goal',
  })
  async home(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: CurrencyQueryDto,
  ) {
    return this.analytics.home(
      user.userId,
      user.timezone,
      query.currency ?? 'INR',
    );
  }

  @Get('summary')
  @ApiOperation({
    summary: 'Totals, category breakdown and time series for a period',
  })
  async summary(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: SummaryQueryDto,
  ) {
    return this.analytics.summary(user.userId, user.timezone, query);
  }

  @Get('spend-goal')
  @ApiOperation({
    summary: 'Get the authenticated user monthly spend goal with server-side analysis',
  })
  async getSpendGoal(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: CurrencyQueryDto,
  ) {
    return this.analytics.getSpendGoal(
      user.userId,
      user.timezone,
      query.currency ?? 'INR',
    );
  }

  @Put('spend-goal')
  @ApiOperation({
    summary: 'Create or update the authenticated user monthly spend goal',
  })
  async upsertSpendGoal(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpsertSpendGoalDto,
  ) {
    return this.analytics.upsertSpendGoal(user.userId, user.timezone, dto);
  }

  @Delete('spend-goal')
  @ApiOperation({
    summary: 'Remove the authenticated user monthly spend goal',
  })
  async deleteSpendGoal(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: CurrencyQueryDto,
  ) {
    return this.analytics.deleteSpendGoal(
      user.userId,
      query.currency ?? 'INR',
    );
  }
}
