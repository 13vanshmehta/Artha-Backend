import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
  ClaimGuestDto,
  CreateGroupInvitationDto,
  CreateGuestMemberDto,
  RedeemInvitationTokenDto,
} from './dto/invitations.dto';
import { InvitationsService } from './invitations.service';

@ApiTags('Group Invitations & Guests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post('groups/:groupId/invitations')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a group invitation (in-app, link, email, or phone)' })
  async createInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: CreateGroupInvitationDto,
  ) {
    return this.invitationsService.createInvitation(
      user.userId,
      user.displayName || 'Artha Member',
      groupId,
      dto,
    );
  }

  @Get('groups/:groupId/invitations')
  @ApiOperation({ summary: 'List invitations for a group' })
  async listGroupInvitations(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.invitationsService.listGroupInvitations(user.userId, groupId);
  }

  @Post('groups/:groupId/invitations/:invitationId/revoke')
  @ApiOperation({ summary: 'Revoke a pending group invitation' })
  async revokeInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Param('invitationId', new ParseUUIDPipe()) invitationId: string,
  ) {
    const invitation = await this.invitationsService.revokeInvitation(
      user.userId,
      groupId,
      invitationId,
    );
    return { invitation };
  }

  @Get('invitations')
  @ApiOperation({ summary: 'List pending group invitations for the authenticated user' })
  async listMyInvitations(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.invitationsService.listMyPendingInvitations(
      user.userId,
      user.email,
    );
  }

  @Post('invitations/:invitationId/accept')
  @ApiOperation({ summary: 'Accept a pending group invitation' })
  async acceptInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('invitationId', new ParseUUIDPipe()) invitationId: string,
  ) {
    return this.invitationsService.acceptInvitationById(
      user.userId,
      invitationId,
    );
  }

  @Post('invitations/:invitationId/decline')
  @ApiOperation({ summary: 'Decline a pending group invitation' })
  async declineInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('invitationId', new ParseUUIDPipe()) invitationId: string,
  ) {
    const invitation = await this.invitationsService.declineInvitation(
      user.userId,
      invitationId,
    );
    return { invitation };
  }

  @Post('invitations/preview')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Preview an invitation link (group, inviter, guest balances to be claimed) without joining',
  })
  async previewToken(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RedeemInvitationTokenDto,
  ) {
    const preview = await this.invitationsService.previewInvitationToken(
      user.userId,
      dto.token,
    );
    return { preview };
  }

  @Post('invitations/redeem')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ summary: 'Redeem an invitation link token to join a group' })
  async redeemToken(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RedeemInvitationTokenDto,
  ) {
    return this.invitationsService.redeemInvitationToken(
      user.userId,
      dto.token,
    );
  }

  @Get('groups/:groupId/join-code')
  @ApiOperation({
    summary:
      'The group\'s short join code (e.g. "K7M2-QX9P"), created on first request. Anyone who types it joins as a member.',
  })
  async getJoinCode(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.invitationsService.getOrCreateJoinCode(user.userId, groupId);
  }

  @Post('groups/:groupId/join-code/rotate')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Revoke the current join code and issue a new one' })
  async rotateJoinCode(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.invitationsService.rotateJoinCode(user.userId, groupId);
  }

  @Post('groups/:groupId/guests')
  @ApiOperation({ summary: 'Add a guest participant (without an account) to a group' })
  async createGuest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: CreateGuestMemberDto,
  ) {
    return this.invitationsService.createGuestMember(
      user.userId,
      groupId,
      dto,
    );
  }

  @Get('groups/:groupId/guests')
  @ApiOperation({ summary: 'List guest participants in a group' })
  async listGuests(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.invitationsService.listGroupGuests(user.userId, groupId);
  }

  @Post('guests/:guestId/claim')
  @ApiOperation({
    summary:
      'Claim a guest identity and reconcile its financial history into the authenticated user',
  })
  async claimGuest(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('guestId', new ParseUUIDPipe()) guestId: string,
    @Body() dto: ClaimGuestDto,
  ) {
    return this.invitationsService.claimGuestIdentity(
      user.userId,
      guestId,
      dto.invitationToken,
    );
  }
}
