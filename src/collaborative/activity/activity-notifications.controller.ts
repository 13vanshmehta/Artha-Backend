import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ActivityNotificationsService } from './activity-notifications.service';

export class PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unreadOnly?: boolean;
}

export class UpdateNotificationPreferencesDto {
  @IsOptional() @IsBoolean() inAppEnabled?: boolean;
  @IsOptional() @IsBoolean() emailExpenses?: boolean;
  @IsOptional() @IsBoolean() emailSettlements?: boolean;
  @IsOptional() @IsBoolean() emailInvitations?: boolean;
  @IsOptional() @IsBoolean() emailReminders?: boolean;
  @IsOptional() @IsBoolean() emailConnections?: boolean;
}

export class SendReminderDto {
  @ApiProperty()
  @IsUUID()
  targetUserId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ default: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currency?: string;
}

@ApiTags('Activity & Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ActivityNotificationsController {
  constructor(private readonly service: ActivityNotificationsService) {}

  @Get('activity')
  @ApiOperation({ summary: 'List collaborative activity feed for current user' })
  async listMyActivity(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.listMyActivity(user.userId, query.cursor, query.limit);
  }

  @Get('groups/:groupId/activity')
  @ApiOperation({ summary: 'List activity feed for a group' })
  async listGroupActivity(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.listGroupActivity(
      user.userId,
      groupId,
      query.cursor,
      query.limit,
    );
  }

  @Get('notifications')
  @ApiOperation({ summary: 'List in-app notifications' })
  async listNotifications(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.listNotifications(
      user.userId,
      query.unreadOnly ?? false,
      query.cursor,
      query.limit,
    );
  }

  @Post('notifications/:notificationId/read')
  @ApiOperation({ summary: 'Mark a notification as read' })
  async markRead(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('notificationId', new ParseUUIDPipe()) notificationId: string,
  ) {
    const notification = await this.service.markNotificationRead(
      user.userId,
      notificationId,
    );
    return { notification };
  }

  @Post('notifications/read-all')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  async markAllRead(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.service.markAllNotificationsRead(user.userId);
  }

  @Get('notifications/preferences')
  @ApiOperation({ summary: 'Get notification preferences' })
  async getPreferences(@CurrentUser() user: AuthenticatedPrincipal) {
    const preferences = await this.service.getNotificationPreferences(
      user.userId,
    );
    return { preferences };
  }

  @Patch('notifications/preferences')
  @ApiOperation({ summary: 'Update notification preferences' })
  async updatePreferences(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    const preferences = await this.service.updateNotificationPreferences(
      user.userId,
      dto,
    );
    return { preferences };
  }

  @Post('reminders')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send a rate-limited payment reminder to a debtor' })
  async sendReminder(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: SendReminderDto,
  ) {
    return this.service.sendPaymentReminder({
      senderId: user.userId,
      senderName: user.displayName || 'An Artha member',
      targetUserId: dto.targetUserId,
      groupId: dto.groupId,
      currency: dto.currency ?? 'INR',
    });
  }
}
