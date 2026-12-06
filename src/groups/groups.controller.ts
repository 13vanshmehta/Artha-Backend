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
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AddGroupMemberDto,
  CreateGroupDto,
  ListGroupsQueryDto,
  TransferGroupOwnershipDto,
  UpdateGroupDto,
  UpdateGroupMemberRoleDto,
} from './dto/groups.dto';
import { GroupsService } from './groups.service';

@ApiTags('Collaborative Groups')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Post('groups')
  @ApiOperation({
    summary: 'Create a collaborative expense group with caller as OWNER',
  })
  async createGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateGroupDto,
  ) {
    const group = await this.groupsService.createGroup(user.userId, dto);
    return { group };
  }

  @Get('groups')
  @ApiOperation({
    summary:
      'List collaborative groups where the authenticated user is an active member',
  })
  async listMyGroups(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Query() query: ListGroupsQueryDto,
  ) {
    const groups = await this.groupsService.listMyGroups(
      user.userId,
      query.includeArchived ?? false,
      query.search,
    );
    return { groups };
  }

  @Get('groups/:groupId')
  @ApiOperation({
    summary: 'Get group details and active members (requires group membership)',
  })
  async getGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    const group = await this.groupsService.getGroup(user.userId, groupId);
    return { group };
  }

  @Patch('groups/:groupId')
  @ApiOperation({
    summary: 'Update group metadata or settings (requires ADMIN or OWNER role)',
  })
  async updateGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: UpdateGroupDto,
  ) {
    const group = await this.groupsService.updateGroup(
      user.userId,
      groupId,
      dto,
    );
    return { group };
  }

  @Post('groups/:groupId/members')
  @ApiOperation({
    summary:
      'Add a member to a collaborative group (requires ADMIN or OWNER role)',
  })
  async addGroupMember(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: AddGroupMemberDto,
  ) {
    const member = await this.groupsService.addGroupMember(
      user.userId,
      user.displayName || 'An Artha member',
      groupId,
      dto,
    );
    return { member };
  }

  @Patch('groups/:groupId/members/:userId/role')
  @ApiOperation({
    summary: 'Change a group member role (requires OWNER role)',
  })
  async updateMemberRole(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Param('userId', new ParseUUIDPipe()) targetUserId: string,
    @Body() dto: UpdateGroupMemberRoleDto,
  ) {
    const member = await this.groupsService.updateMemberRole(
      user.userId,
      groupId,
      targetUserId,
      dto,
    );
    return { member };
  }

  @Delete('groups/:groupId/members/:userId')
  @ApiOperation({
    summary: 'Remove a member from a group (requires ADMIN or OWNER role)',
  })
  async removeMember(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Param('userId', new ParseUUIDPipe()) targetUserId: string,
  ) {
    const member = await this.groupsService.removeMember(
      user.userId,
      groupId,
      targetUserId,
    );
    return { member };
  }

  @Post('groups/:groupId/leave')
  @ApiOperation({ summary: 'Leave a group (requires zero outstanding balance)' })
  async leaveGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    const member = await this.groupsService.leaveGroup(user.userId, groupId);
    return { member };
  }

  @Post('groups/:groupId/transfer-ownership')
  @ApiOperation({ summary: 'Transfer group ownership to another active member' })
  async transferOwnership(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
    @Body() dto: TransferGroupOwnershipDto,
  ) {
    const member = await this.groupsService.transferOwnership(
      user.userId,
      groupId,
      dto,
    );
    return { member };
  }

  @Post('groups/:groupId/archive')
  @ApiOperation({ summary: 'Archive a group (OWNER only)' })
  async archiveGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    const group = await this.groupsService.archiveGroup(user.userId, groupId);
    return { group };
  }

  @Post('groups/:groupId/restore')
  @ApiOperation({ summary: 'Restore an archived group (OWNER only)' })
  async restoreGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    const group = await this.groupsService.restoreGroup(user.userId, groupId);
    return { group };
  }

  @Delete('groups/:groupId')
  @ApiOperation({
    summary:
      'Delete an eligible group (OWNER only, requires zero outstanding balances)',
  })
  async deleteGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.groupsService.deleteGroup(user.userId, groupId);
  }
}
