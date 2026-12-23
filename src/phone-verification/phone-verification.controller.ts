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
    const heading = verified
      ? 'Number verified'
      : 'Verification incomplete';
    const message = verified
      ? 'Return to Artha to confirm your mobile number.'
      : 'Return to Artha to check your verification or try again.';
    const iconBg = verified ? '#DCFCE7' : '#FEF3C7';
    const iconBgDark = verified ? 'rgba(34,197,94,0.16)' : 'rgba(245,158,11,0.16)';
    const iconColor = verified ? '#16A34A' : '#D97706';
    const iconColorDark = verified ? '#4ADE80' : '#FBBF24';
    const iconSvg = verified
      ? '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
    response
      .set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      })
      .type('html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Artha — ${heading}</title><style>*{box-sizing:border-box;margin:0;padding:0}:root{color-scheme:light dark}body{min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F8FAFC;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}main{width:100%;max-width:360px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:24px;padding:36px 26px 28px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.06)}.icon{width:68px;height:68px;border-radius:999px;background:${iconBg};color:${iconColor};display:flex;align-items:center;justify-content:center;margin:0 auto 20px}h1{font-size:23px;font-weight:700;letter-spacing:-0.4px;margin-bottom:8px;color:#0F172A}p{font-size:14.5px;line-height:1.55;color:#475569;margin-bottom:24px}.note{display:inline-block;padding:9px 18px;border-radius:999px;background:#F1F5F9;color:#334155;font-size:12.5px;font-weight:600}.foot{margin-top:26px;padding-top:16px;border-top:1px solid #F1F5F9;font-size:12px;font-weight:500;color:#94A3B8;letter-spacing:0.2px}@media(prefers-color-scheme:dark){body{background:#09090B;color:#F8FAFC}main{background:#121215;border-color:rgba(255,255,255,0.08);box-shadow:none}.icon{background:${iconBgDark};color:${iconColorDark}}h1{color:#F8FAFC}p{color:#A1A1AA}.note{background:rgba(255,255,255,0.07);color:#E4E4E7}.foot{border-top-color:rgba(255,255,255,0.07);color:#71717A}}</style></head><body><main><div class="icon" aria-hidden="true">${iconSvg}</div><h1>${heading}</h1><p>${message}</p><div class="note">You can close this tab now</div><div class="foot">Artha &middot; Know. Spend. Grow.</div></main></body></html>`,
      );
  }
}
