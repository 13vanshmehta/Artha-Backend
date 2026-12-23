import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsUUID,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RequestPhoneVerificationDto {
  @ApiProperty({ example: '+919876543210' })
  @IsString()
  @MinLength(6)
  @MaxLength(24)
  phoneNumber!: string;
}

export class PhoneSessionDto {
  @IsUUID()
  sessionId!: string;
}

export class UpdatePhoneDiscoveryDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  discoverableByPhone!: boolean;
}
