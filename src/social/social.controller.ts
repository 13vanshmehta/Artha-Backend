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
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  BlockUserDto,
  CheckUsernameDto,
  DiscoverUsersQueryDto,
  ListConnectionsQueryDto,
  MatchContactsDto,
  SendConnectionRequestDto,
  UpdatePrivacyPreferencesDto,
  UpdateUsernameDto,
} from './dto/social.dto';
import { SocialService } from './social.service';

@ApiTags('Social Identity & Connections')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  @Get('users/username/availability')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Check if a username is valid and available' })
  async checkUsername(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: CheckUsernameDto,
  ) {
    return this.socialService.checkUsernameAvailability(
      query.username,
      user.userId,
    );
  }

  @Patch('users/me/username')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Assign or update your unique username' })
  async updateUsername(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpdateUsernameDto,
  ) {
    return this.socialService.updateUsername(user.userId, dto.username);
  }

  @Get('users/me/privacy')
  @ApiOperation({ summary: 'Get social discovery and connection privacy settings' })
  async getPrivacy(@CurrentUser() user: AuthenticatedPrincipal) {
    const [preferences, profile] = await Promise.all([
      this.socialService.getPrivacyPreferences(user.userId),
      this.socialService.getPublicProfile(user.userId, user.userId),
    ]);
    return { preferences, profile };
  }

  @Patch('users/me/privacy')
  @ApiOperation({ summary: 'Update social discovery and connection privacy settings' })
  async updatePrivacy(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpdatePrivacyPreferencesDto,
  ) {
    const preferences = await this.socialService.updatePrivacyPreferences(
      user.userId,
      dto,
    );
    return { preferences };
  }

  @Get('users/discover')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Discover users by username, display name, or privacy-opted email/phone',
  })
  async discoverUsers(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: DiscoverUsersQueryDto,
  ) {
    return this.socialService.discoverUsers(user.userId, query);
  }

  @Post('users/match-contacts')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Batch-match device contacts against discoverable Artha users',
  })
  async matchContacts(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: MatchContactsDto,
  ) {
    return this.socialService.matchContacts(user.userId, dto);
  }

  @Get('users/:identifier/profile')
  @ApiOperation({ summary: 'Lookup a user public profile by UUID or @username' })
  async getPublicProfile(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('identifier') identifier: string,
  ) {
    const profile = await this.socialService.getPublicProfile(
      user.userId,
      identifier,
    );
    return { profile };
  }

  @Get('connections')
  @ApiOperation({ summary: 'List accepted mutual connections' })
  async listConnections(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListConnectionsQueryDto,
  ) {
    return this.socialService.listConnections(user.userId, query);
  }

  @Get('connections/requests/incoming')
  @ApiOperation({ summary: 'List incoming pending connection requests' })
  async listIncomingRequests(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListConnectionsQueryDto,
  ) {
    return this.socialService.listIncomingRequests(user.userId, query);
  }

  @Get('connections/requests/outgoing')
  @ApiOperation({ summary: 'List outgoing pending connection requests' })
  async listOutgoingRequests(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListConnectionsQueryDto,
  ) {
    return this.socialService.listOutgoingRequests(user.userId, query);
  }

  @Post('connections/requests')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send a mutual connection request' })
  async sendRequest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: SendConnectionRequestDto,
  ) {
    return this.socialService.sendConnectionRequest(
      user.userId,
      dto.recipientId,
      dto.source ?? 'MANUAL',
    );
  }

  @Post('connections/requests/:connectionId/accept')
  @ApiOperation({ summary: 'Accept an incoming connection request' })
  async acceptRequest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    const connection = await this.socialService.acceptConnectionRequest(
      user.userId,
      connectionId,
    );
    return { connection };
  }

  @Post('connections/requests/:connectionId/decline')
  @ApiOperation({ summary: 'Decline an incoming connection request' })
  async declineRequest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    const connection = await this.socialService.declineConnectionRequest(
      user.userId,
      connectionId,
    );
    return { connection };
  }

  @Post('connections/requests/:connectionId/cancel')
  @ApiOperation({ summary: 'Cancel an outgoing connection request' })
  async cancelRequest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('connectionId', new ParseUUIDPipe()) connectionId: string,
  ) {
    const connection = await this.socialService.cancelConnectionRequest(
      user.userId,
      connectionId,
    );
    return { connection };
  }

  @Delete('connections/:userId')
  @ApiOperation({ summary: 'Remove an accepted mutual connection' })
  async removeConnection(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('userId', new ParseUUIDPipe()) targetUserId: string,
  ) {
    return this.socialService.removeConnection(user.userId, targetUserId);
  }

  @Get('blocks')
  @ApiOperation({ summary: 'List blocked users' })
  async listBlocked(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.socialService.listBlockedUsers(user.userId);
  }

  @Post('blocks')
  @ApiOperation({ summary: 'Block a user' })
  async blockUser(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: BlockUserDto,
  ) {
    const block = await this.socialService.blockUser(
      user.userId,
      dto.userId,
      dto.reason,
    );
    return { block };
  }

  @Delete('blocks/:userId')
  @ApiOperation({ summary: 'Unblock a user' })
  async unblockUser(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('userId', new ParseUUIDPipe()) targetUserId: string,
  ) {
    return this.socialService.unblockUser(user.userId, targetUserId);
  }
}
