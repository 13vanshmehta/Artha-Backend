import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ChatMessageKind } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Standard base64 (no whitespace). */
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Largest sealed message body (text, captions, media keys). ~48 KB of text. */
export const MAX_CIPHERTEXT_CHARS = 65_536;
/** Recipients of one message: every active device of every member. */
export const MAX_RECIPIENT_DEVICES = 600;

export class RegisterChatDeviceDto {
  @ApiProperty({
    description: 'Base64 X25519 public key (32 bytes → 44 chars).',
    example: 'q83vEjRWeJASNFZ4kBI0VniQEjRWeJASNFZ4kBI0Vng=',
  })
  @Matches(/^[A-Za-z0-9+/]{43}=$/, {
    message: 'publicKey must be a base64 32-byte X25519 key.',
  })
  publicKey!: string;

  @ApiProperty({ example: "Vansh's iPhone", maxLength: 60 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(60)
  label!: string;

  @ApiProperty({ enum: ['ios', 'android', 'web'] })
  @IsIn(['ios', 'android', 'web'])
  platform!: 'ios' | 'android' | 'web';
}

export class WrappedKeyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  deviceId!: string;

  @ApiProperty({ description: 'Base64 nacl.box(messageKey) for this device.' })
  @Matches(B64)
  @MaxLength(120)
  wrappedKey!: string;

  @ApiProperty({ description: 'Base64 24-byte nonce used for wrappedKey.' })
  @Matches(/^[A-Za-z0-9+/]{32}$/)
  nonce!: string;
}

export class SendChatMessageDto {
  @ApiProperty({
    description: 'Client-generated id (UUID). Resending the same id returns the original message.',
  })
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  clientMessageId!: string;

  @ApiProperty({ enum: ChatMessageKind })
  @IsEnum(ChatMessageKind)
  kind!: ChatMessageKind;

  @ApiProperty({ description: 'Base64 nacl.secretbox of the JSON message body.' })
  @IsString()
  @Matches(B64)
  @MaxLength(MAX_CIPHERTEXT_CHARS)
  ciphertext!: string;

  @ApiProperty({ description: 'Base64 24-byte nonce for ciphertext.' })
  @Matches(/^[A-Za-z0-9+/]{32}$/)
  nonce!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  replyToId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'A READY upload from POST /chat/media.' })
  @IsOptional()
  @IsUUID()
  mediaId?: string;

  @ApiProperty({
    type: [WrappedKeyDto],
    description:
      'The message key sealed for every active device of every member (including your own other devices). Get the list from GET /chat/conversations/:id/devices. A stale list gets 409 DEVICE_LIST_CHANGED with the current one.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RECIPIENT_DEVICES)
  @ValidateNested({ each: true })
  @Type(() => WrappedKeyDto)
  keys!: WrappedKeyDto[];
}

export class ChatSyncQueryDto {
  @ApiPropertyOptional({
    description: 'The cursor from the previous sync ("0" the first time).',
    default: '0',
  })
  @IsOptional()
  @Matches(/^\d{1,19}$/)
  cursor?: string;

  @ApiPropertyOptional({
    description:
      'Long-poll: wait up to this many ms for something new before answering (0–25000).',
    default: 0,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(25_000)
  waitMs?: number;
}

export class ChatHistoryQueryDto {
  @ApiPropertyOptional({ description: 'Messages with seq below this. Omit for the latest.' })
  @IsOptional()
  @Matches(/^\d{1,19}$/)
  beforeSeq?: string;

  @ApiPropertyOptional({ default: 40, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class MarkReadDto {
  @ApiProperty({ description: 'The highest seq the user has seen.' })
  @Matches(/^\d{1,19}$/)
  seq!: string;
}

export class OpenDirectChatDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;
}

export class UpdateConversationDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'Mute until this instant; null unmutes.',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  mutedUntil?: string | null;
}

export class ReportMessageDto {
  @ApiProperty({ enum: ['SPAM', 'ABUSE', 'FRAUD', 'OTHER'] })
  @IsIn(['SPAM', 'ABUSE', 'FRAUD', 'OTHER'])
  reason!: 'SPAM' | 'ABUSE' | 'FRAUD' | 'OTHER';

  @ApiPropertyOptional({
    maxLength: 4000,
    description:
      'Optional: the decrypted text you are reporting. Messages are end-to-end encrypted, so the server cannot read them otherwise.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  evidence?: string;
}

export class CreateChatMediaDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  conversationId!: string;

  @ApiProperty({ enum: [ChatMessageKind.IMAGE, ChatMessageKind.VIDEO, ChatMessageKind.AUDIO, ChatMessageKind.FILE] })
  @IsIn([ChatMessageKind.IMAGE, ChatMessageKind.VIDEO, ChatMessageKind.AUDIO, ChatMessageKind.FILE])
  kind!: ChatMessageKind;

  @ApiProperty({ description: 'Total size of the encrypted bytes.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiProperty({ description: 'Number of encrypted chunks (see chunkSize in the response).' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  chunkCount!: number;
}

export class UploadChunkDto {
  @ApiProperty({ description: 'Base64 of one encrypted chunk.' })
  @IsString()
  @Matches(B64)
  @MaxLength(1_200_000)
  data!: string;
}
