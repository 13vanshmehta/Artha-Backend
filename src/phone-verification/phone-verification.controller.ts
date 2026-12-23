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
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  PhoneSessionDto,
  RequestPhoneVerificationDto,
  UpdatePhoneDiscoveryDto,
} from './dto/phone-verification.dto';
import { PhoneVerificationService } from './phone-verification.service';

@ApiTags('Phone verification')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class PhoneVerificationController {
  constructor(private readonly service: PhoneVerificationService) {}

  @Get('auth/phone')
  profile(@CurrentUser() actor: AuthenticatedPrincipal) {
    return this.service.profile(actor);
  }

  @Post('auth/phone/telegram/start')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  start(
    @CurrentUser() actor: AuthenticatedPrincipal,
    @Body() input: RequestPhoneVerificationDto,
    @Req() req: Request,
  ) {
    return this.service.start(actor, input.phoneNumber, req.ip ?? 'unknown');
  }

  @Get('auth/phone/telegram/status/:sessionId')
  status(
    @CurrentUser() actor: AuthenticatedPrincipal,
    @Param('sessionId', new ParseUUIDPipe()) id: string,
  ) {
    return this.service.status(actor, id);
  }

  @Post('auth/phone/telegram/confirm')
  confirm(
    @CurrentUser() actor: AuthenticatedPrincipal,
    @Body() input: PhoneSessionDto,
  ) {
    return this.service.confirm(actor, input.sessionId);
  }

  @Post('auth/phone/telegram/cancel')
  cancel(
    @CurrentUser() actor: AuthenticatedPrincipal,
    @Body() input: PhoneSessionDto,
  ) {
    return this.service.cancel(actor, input.sessionId);
  }

  @Delete('auth/phone')
  unlink(@CurrentUser() actor: AuthenticatedPrincipal) {
    return this.service.unlink(actor);
  }

  @Patch('users/me/phone-discovery')
  discovery(
    @CurrentUser() actor: AuthenticatedPrincipal,
    @Body() input: UpdatePhoneDiscoveryDto,
  ) {
    return this.service.discovery(actor.userId, input.discoverableByPhone);
  }
}

@Controller('auth/telegram')
export class TelegramCallbackController {
  constructor(private readonly service: PhoneVerificationService) {}

  @Get('callback')
  async callback(
    @Query() query: Record<string, unknown>,
    @Res() response: Response,
  ) {
    const { state, code, error } = query;
    const verified =
      typeof state === 'string' &&
      (await this.service.callback(
        state,
        typeof code === 'string' ? code : undefined,
        error === undefined
          ? undefined
          : error === 'access_denied'
            ? 'access_denied'
            : 'invalid',
      ));
    const message = verified
      ? 'Return to Artha to confirm your mobile number.'
      : 'Return to Artha to check your verification or try again.';
    response
      .set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      })
      .type('html')
      .send(
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Artha</title><main><h1>Artha</h1><p>${message}</p></main></html>`,
      );
  }
}
