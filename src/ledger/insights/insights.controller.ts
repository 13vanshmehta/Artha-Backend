import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { InsightsEvidenceQueryDto, InsightsQueryDto } from './insights.dto';
import { InsightsService } from './insights.service';

@ApiTags('Insights')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ledger/insights')
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Explainable, reconciled, exact-minor-unit personal spending insights for WEEK, MONTH or YEAR',
  })
  async getInsights(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: InsightsQueryDto,
  ) {
    return this.insights.getInsights(user.userId, user.timezone, query);
  }

  @Get('evidence')
  @ApiOperation({
    summary:
      'Cursor-paginated, authorized evidence entries backing an Insights metric, story, day, account or category',
  })
  async getEvidence(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: InsightsEvidenceQueryDto,
  ) {
    return this.insights.getEvidence(user.userId, user.timezone, query);
  }
}
