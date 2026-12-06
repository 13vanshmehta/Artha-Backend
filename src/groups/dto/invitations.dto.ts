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
  @ApiProperty({ description: 'Cryptographic invitation token from link' })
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

  @ApiPropertyOptional({ example: 'rohan@example.com' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? undefined
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === ''
      ? undefined
      : typeof value === 'string'
        ? value.trim()
        : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phoneNumber?: string;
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
