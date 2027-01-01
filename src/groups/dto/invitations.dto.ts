import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GroupRole, InvitationChannel } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateGroupInvitationDto {
  @ApiPropertyOptional({ description: 'Registered user UUID to invite' })
  @IsOptional()
  @IsUUID()
  inviteeUserId?: string;

  @ApiPropertyOptional({ description: 'Guest identity UUID to bind to this invite' })
  @IsOptional()
  @IsUUID()
  guestIdentityId?: string;

  @ApiPropertyOptional({ example: 'friend@example.com' })
  @IsOptional()
  @IsEmail()
  inviteeEmail?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  inviteePhone?: string;

  @ApiPropertyOptional({ enum: InvitationChannel, default: InvitationChannel.IN_APP })
  @IsOptional()
  @IsEnum(InvitationChannel)
  channel?: InvitationChannel;

  @ApiPropertyOptional({ enum: GroupRole, default: GroupRole.MEMBER })
  @IsOptional()
  @IsEnum(GroupRole)
  role?: GroupRole;

  @ApiPropertyOptional({ default: 7, minimum: 1, maximum: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  expiresInDays?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(25)
  maxUses?: number;
}

export class RedeemInvitationTokenDto {
  @ApiProperty({
    description:
      'The token from an invite link, or a group join code like "K7M2-QX9P" (case, spaces and dashes are ignored).',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  token!: string;
}

export class CreateGuestMemberDto {
  @ApiProperty({ example: 'Rohan (Guest)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  displayName!: string;

  @ApiProperty({
    example: 'rohan@example.com',
    description:
      'Required. When this person later joins Artha with this email (or verified phone), they take over the guest\'s place and balances automatically.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Enter the guest\'s email address.' })
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: '+919876543210', description: 'Required. Mobile number, ideally with country code.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Enter the guest\'s mobile number.' })
  @IsString()
  @Matches(/^\+?[0-9][0-9\s-]{6,20}$/, {
    message: 'Enter a valid mobile number.',
  })
  @MaxLength(32)
  phoneNumber!: string;
}

export class ClaimGuestDto {
  @ApiPropertyOptional({
    description: 'Optional invitation token bound to this guest identity',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  invitationToken?: string;
}
