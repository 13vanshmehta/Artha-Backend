import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  RecordPendingDto,
  UpdatePersonalSyncPreferencesDto,
} from './personal-sync.dto';
import { PersonalSyncService } from './personal-sync.service';

@ApiTags('Personal Expense Tracker Integration')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('personal-sync')
export class PersonalSyncController {
  constructor(private readonly sync: PersonalSyncService) {}

  @Get('preferences')
  @ApiOperation({ summary: 'How group and friend money is recorded in my tracker' })
  getPreferences(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.sync.getPreferences(user.userId);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Turn automatic recording on/off, or choose the account it uses' })
  updatePreferences(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpdatePersonalSyncPreferencesDto,
  ) {
    return this.sync.updatePreferences(user.userId, dto);
  }

  @Get('pending')
  @ApiOperation({ summary: 'Group money not yet in my tracker, ready to record with one tap' })
  pending(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.sync.pending(user.userId);
  }

  @Post('pending/record')
  @ApiOperation({ summary: 'Record one pending item in my tracker' })
  record(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RecordPendingDto,
  ) {
    return this.sync.recordPending(user.userId, dto.kind, dto.id, dto.payment ?? {});
  }

  @Post('reconcile')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Re-check my tracker against my groups and fix anything missing or out of date (safe to repeat)',
  })
  reconcile(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.sync.reconcile(user.userId);
  }
}
