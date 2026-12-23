import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SocialService } from './social.service';

export class MatchPhoneNumbersDto {
  @ApiProperty({ example: ['+919876543210'] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  phoneNumbers!: string[];
}

@ApiTags('Contact Discovery')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(private readonly socialService: SocialService) {}

  @Post('match')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Match normalized phone numbers against verified, active, discoverable Artha users without storing unmatched numbers',
  })
  async match(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: MatchPhoneNumbersDto,
  ) {
    return this.socialService.matchPhoneNumbers(user.userId, dto.phoneNumbers);
  }
}
