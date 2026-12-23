import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  RequestPhoneVerificationDto,
  UpdatePhoneDiscoveryDto,
} from './dto/phone-verification.dto';
import { PhoneVerificationService } from './phone-verification.service';

@ApiTags('Phone Verification (WhatsApp)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class PhoneVerificationController {
  constructor(private readonly service: PhoneVerificationService) {}

  @Get('phone-verification/status')
  @ApiOperation({ summary: 'Get current user phone verification state' })
  async getStatus(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.service.getStatus(user.userId);
  }

  @Post('phone-verification/request')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create a WhatsApp mobile verification challenge' })
  async requestVerification(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RequestPhoneVerificationDto,
    @Req() req: Request,
  ) {
    return this.service.createOrReplaceRequest(user.userId, dto.phoneNumber, {
      sessionId: user.sessionId,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('phone-verification/resend')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Generate a replacement WhatsApp verification challenge',
  })
  async resendVerification(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.service.resendRequest(user.userId, undefined, {
      sessionId: user.sessionId,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('phone-verification/cancel')
  @ApiOperation({ summary: 'Cancel the active pending verification request' })
  async cancelVerification(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Req() req: Request,
  ) {
    return this.service.cancelRequest(user.userId, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('phone-verification/change')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Initiate verification for changing verified phone number',
  })
  async changeNumber(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: RequestPhoneVerificationDto,
    @Req() req: Request,
  ) {
    return this.service.createOrReplaceRequest(user.userId, dto.phoneNumber, {
      sessionId: user.sessionId,
      isChange: true,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch('users/me/phone-discovery')
  @ApiOperation({ summary: 'Update contact discovery opt-in preference' })
  async updateDiscovery(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: UpdatePhoneDiscoveryDto,
  ) {
    return this.service.updateDiscoveryPreference(
      user.userId,
      dto.discoverableByPhone,
    );
  }

}
