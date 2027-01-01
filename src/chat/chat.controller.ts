import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ChatMediaService } from './chat-media.service';
import {
  ChatHistoryQueryDto,
  ChatSyncQueryDto,
  CreateChatMediaDto,
  MarkReadDto,
  OpenDirectChatDto,
  RegisterChatDeviceDto,
  ReportMessageDto,
  SendChatMessageDto,
  UpdateConversationDto,
  UploadChunkDto,
} from './chat.dto';
import { ChatService } from './chat.service';

const DEVICE_HEADER = 'x-chat-device';

@ApiTags('Chat (end-to-end encrypted)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly media: ChatMediaService,
  ) {}

  // ---------------------------------------------------------------- devices

  @Post('devices')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Register this device's public key (idempotent per key)" })
  registerDevice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RegisterChatDeviceDto,
  ) {
    return this.chat.registerDevice(user.userId, dto);
  }

  @Get('devices')
  @ApiOperation({ summary: 'My devices that can read chats' })
  listDevices(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.chat.listDevices(user.userId);
  }

  @Delete('devices/:deviceId')
  @ApiOperation({ summary: 'Sign a device out of chat (it gets no new messages)' })
  revokeDevice(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
  ) {
    return this.chat.revokeDevice(user.userId, deviceId);
  }

  // ---------------------------------------------------------------- conversations

  @Get('conversations')
  @ApiOperation({ summary: 'My chats (groups and friends) with unread counts' })
  list(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.chat.listConversations(user.userId);
  }

  @Post('direct')
  @ApiOperation({ summary: 'Open the chat with a friend' })
  openDirect(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: OpenDirectChatDto,
  ) {
    return this.chat.openDirect(user.userId, dto.userId);
  }

  @Post('groups/:groupId')
  @ApiOperation({ summary: "Open a group's chat" })
  openGroup(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('groupId', new ParseUUIDPipe()) groupId: string,
  ) {
    return this.chat.openGroup(user.userId, groupId);
  }

  @Get('conversations/:id/devices')
  @ApiOperation({ summary: 'Public keys to seal a new message for' })
  devices(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.chat.recipientDevices(user.userId, id);
  }

  @Patch('conversations/:id')
  @ApiOperation({ summary: 'Mute or unmute a chat' })
  update(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateConversationDto,
  ) {
    return this.chat.updateConversation(user.userId, id, dto);
  }

  @Post('conversations/:id/clear')
  @ApiOperation({ summary: 'Clear the chat for me only' })
  clear(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.chat.clearConversation(user.userId, id);
  }

  // ---------------------------------------------------------------- messages

  @Post('conversations/:id/messages')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiHeader({ name: DEVICE_HEADER, required: true })
  @ApiOperation({ summary: 'Send an encrypted message (idempotent on clientMessageId)' })
  send(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(DEVICE_HEADER) deviceId: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SendChatMessageDto,
  ) {
    return this.chat.send(user.userId, deviceId, id, dto);
  }

  @Get('conversations/:id/messages')
  @ApiHeader({ name: DEVICE_HEADER, required: true })
  @ApiOperation({ summary: 'Older messages, newest first' })
  history(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(DEVICE_HEADER) deviceId: string | undefined,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() q: ChatHistoryQueryDto,
  ) {
    return this.chat.history(user.userId, deviceId, id, q);
  }

  @Get('sync')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiHeader({ name: DEVICE_HEADER, required: true })
  @ApiOperation({
    summary:
      'New messages and events for this device since cursor. Pass waitMs to long-poll (answers as soon as something arrives).',
  })
  sync(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Headers(DEVICE_HEADER) deviceId: string | undefined,
    @Query() q: ChatSyncQueryDto,
  ) {
    return this.chat.sync(user.userId, deviceId, q);
  }

  @Post('conversations/:id/typing')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Signal that the caller started/stopped typing (ephemeral TTL)' })
  setTyping(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { isTyping?: boolean } | undefined,
  ) {
    return this.chat.setTyping(user.userId, id, body?.isTyping !== false);
  }

  @Get('conversations/:id/typing')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Long-poll other participants currently typing in this conversation' })
  getTyping(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('since') since?: string,
    @Query('waitMs') waitMs?: string,
  ) {
    return this.chat.getTyping(
      user.userId,
      id,
      since !== undefined ? Number(since) : undefined,
      waitMs !== undefined ? Number(waitMs) : undefined,
    );
  }

  @Post('conversations/:id/read')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Mark messages up to seq as read (shows blue ticks to others)' })
  read(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MarkReadDto,
  ) {
    return this.chat.markRead(user.userId, id, dto.seq);
  }

  @Delete('messages/:messageId')
  @ApiOperation({ summary: 'Delete my message for everyone (within 48 hours)' })
  deleteMessage(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
  ) {
    return this.chat.deleteMessage(user.userId, messageId);
  }

  @Post('messages/:messageId/report')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Report a message' })
  report(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('messageId', new ParseUUIDPipe()) messageId: string,
    @Body() dto: ReportMessageDto,
  ) {
    return this.chat.report(user.userId, messageId, dto);
  }

  // ---------------------------------------------------------------- media

  @Post('media')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start an encrypted attachment upload' })
  createMedia(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateChatMediaDto,
  ) {
    return this.media.create(user.userId, dto);
  }

  @Put('media/:mediaId/chunks/:index')
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @ApiOperation({ summary: 'Upload one encrypted chunk (database storage)' })
  putChunk(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Param('index', ParseIntPipe) index: number,
    @Body() dto: UploadChunkDto,
  ) {
    return this.media.putChunk(user.userId, mediaId, index, dto.data);
  }

  @Post('media/:mediaId/complete')
  @ApiOperation({ summary: 'Finish an upload (after every chunk is sent)' })
  complete(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
  ) {
    return this.media.complete(user.userId, mediaId);
  }

  @Get('media/:mediaId')
  @ApiOperation({ summary: 'How to download an attachment' })
  describeMedia(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
  ) {
    return this.media.describe(user.userId, mediaId);
  }

  @Get('media/:mediaId/chunks/:index')
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @ApiOperation({ summary: 'Download one encrypted chunk (database storage)' })
  getChunk(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Param('index', ParseIntPipe) index: number,
  ) {
    return this.media.getChunk(user.userId, mediaId, index);
  }
}
