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

const CALLBACK_ERRORS: Record<string, { heading: string; message: string }> = {
  PHONE_MISMATCH: {
    heading: "Phone number doesn't match",
    message:
      'Your Telegram account uses a different number. Return to Artha and enter the mobile number linked to your Telegram account.',
  },
  PHONE_NOT_VERIFIED: {
    heading: 'Phone number not shared',
    message:
      'Telegram did not share a verified phone number. Return to Artha, try again, and allow phone access.',
  },
  CANCELLED: {
    heading: 'Verification cancelled',
    message:
      'You cancelled the Telegram authorization. Return to Artha whenever you are ready to try again.',
  },
  CODE_REJECTED: {
    heading: 'Authorization failed',
    message:
      'Telegram rejected this authorization code. Return to Artha and start verification again.',
  },
  INVALID_TOKEN: {
    heading: 'Verification could not be trusted',
    message:
      'Telegram returned an invalid verification response. Return to Artha and try again.',
  },
  PROVIDER_UNAVAILABLE: {
    heading: 'Telegram unavailable',
    message:
      'Could not reach Telegram right now. Return to Artha and try again in a moment.',
  },
  EXPIRED: {
    heading: 'Link expired or already used',
    message:
      'This verification session has expired or was already completed. Return to Artha to start a new one.',
  },
  INVALID_STATE: {
    heading: 'Invalid verification link',
    message:
      'This link is incomplete or invalid. Open Artha and start mobile verification again.',
  },
  NOT_CONFIGURED: {
    heading: 'Verification unavailable',
    message:
      'Telegram verification is currently unavailable. Please try again later.',
  },
};

@Controller('auth/telegram')
export class TelegramCallbackController {
  constructor(private readonly service: PhoneVerificationService) {}

  @Get('callback')
  async callback(
    @Query() query: Record<string, unknown>,
    @Res() response: Response,
  ) {
    const { state, code, error } = query;
    const result =
      typeof state === 'string'
        ? await this.service.callback(
            state,
            typeof code === 'string' ? code : undefined,
            error === undefined
              ? undefined
              : error === 'access_denied'
                ? 'access_denied'
                : 'invalid',
          )
        : { ok: false, reason: 'INVALID_STATE' };
    const verified = result.ok;
    const errorCopy =
      CALLBACK_ERRORS[result.reason || ''] || CALLBACK_ERRORS.EXPIRED;
    const heading = verified ? 'Number verified' : errorCopy.heading;
    const message = verified
      ? 'Return to Artha to finish linking your mobile number.'
      : errorCopy.message;
    const iconBg = verified ? '#DCFCE7' : '#FEF3C7';
    const iconBgDark = verified ? 'rgba(34,197,94,0.16)' : 'rgba(245,158,11,0.16)';
    const iconColor = verified ? '#16A34A' : '#D97706';
    const iconColorDark = verified ? '#4ADE80' : '#FBBF24';
    const iconSvg = verified
      ? '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path class="draw-check" d="M20 6 9 17l-5-5"/></svg>'
      : '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle class="draw-ring" cx="12" cy="12" r="9"/><path class="draw-line" d="M12 8v4"/><path class="draw-dot" d="M12 16h.01"/></svg>';
    const iconStateClass = verified ? 'ok' : 'warn';
    const rippleColor = verified ? '#16A34A' : '#D97706';
    const rippleColorDark = verified ? '#4ADE80' : '#FBBF24';
    response
      .set({
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      })
      .type('html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Artha — ${heading}</title><style>*{box-sizing:border-box;margin:0;padding:0}:root{color-scheme:light dark}body{min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F8FAFC;color:#0F172A;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}main{width:100%;max-width:360px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:24px;padding:36px 26px 28px;text-align:center;box-shadow:0 12px 32px rgba(15,23,42,0.06);animation:cardIn .45s cubic-bezier(.22,1,.36,1) both}.icon-wrap{position:relative;width:72px;height:72px;margin:0 auto 20px;display:flex;align-items:center;justify-content:center}.ripple{position:absolute;inset:0;border-radius:999px;border:2.5px solid ${rippleColor};opacity:0;animation:rippleOut 1.1s cubic-bezier(.22,1,.36,1) .25s 1 both}.icon{position:relative;width:68px;height:68px;border-radius:999px;background:${iconBg};color:${iconColor};display:flex;align-items:center;justify-content:center}.icon.ok{animation:popOk .55s cubic-bezier(.34,1.56,.64,1) .08s both}.icon.warn{animation:popWarn .65s cubic-bezier(.22,1,.36,1) .08s both}.draw-check{stroke-dasharray:26;stroke-dashoffset:26;animation:draw .55s cubic-bezier(.22,1,.36,1) .35s forwards}.draw-ring{stroke-dasharray:57;stroke-dashoffset:57;animation:draw .55s cubic-bezier(.22,1,.36,1) .22s forwards}.draw-line{stroke-dasharray:6;stroke-dashoffset:6;animation:draw .28s ease-out .55s forwards}.draw-dot{opacity:0;animation:fadeIn .2s ease-out .72s forwards}h1{font-size:23px;font-weight:700;letter-spacing:-0.4px;margin-bottom:8px;color:#0F172A;animation:fadeUp .4s ease-out .22s both}p{font-size:14.5px;line-height:1.55;color:#475569;margin-bottom:24px;animation:fadeUp .4s ease-out .3s both}.note{display:inline-block;padding:9px 18px;border-radius:999px;background:#F1F5F9;color:#334155;font-size:12.5px;font-weight:600;animation:fadeUp .4s ease-out .38s both}.foot{margin-top:26px;padding-top:16px;border-top:1px solid #F1F5F9;font-size:12px;font-weight:500;color:#94A3B8;letter-spacing:0.2px;animation:fadeIn .4s ease-out .45s both}@keyframes cardIn{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes popOk{0%{opacity:0;transform:scale(.4)}70%{opacity:1;transform:scale(1.08)}100%{opacity:1;transform:scale(1)}}@keyframes popWarn{0%{opacity:0;transform:scale(.45)}45%{opacity:1;transform:scale(1.06)}62%{transform:translateX(-4px) scale(1)}76%{transform:translateX(4px) scale(1)}88%{transform:translateX(-2px) scale(1)}100%{opacity:1;transform:translateX(0) scale(1)}}@keyframes rippleOut{0%{opacity:.55;transform:scale(.92)}100%{opacity:0;transform:scale(1.55)}}@keyframes draw{to{stroke-dashoffset:0}}@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}@keyframes fadeIn{from{opacity:0}to{opacity:1}}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}.draw-check,.draw-ring,.draw-line{stroke-dashoffset:0!important}.draw-dot{opacity:1!important}.ripple{display:none!important}}@media(prefers-color-scheme:dark){body{background:#09090B;color:#F8FAFC}main{background:#121215;border-color:rgba(255,255,255,0.08);box-shadow:none}.ripple{border-color:${rippleColorDark}}.icon{background:${iconBgDark};color:${iconColorDark}}h1{color:#F8FAFC}p{color:#A1A1AA}.note{background:rgba(255,255,255,0.07);color:#E4E4E7}.foot{border-top-color:rgba(255,255,255,0.07);color:#71717A}}</style></head><body><main><div class="icon-wrap" aria-hidden="true"><span class="ripple"></span><div class="icon ${iconStateClass}">${iconSvg}</div></div><h1>${heading}</h1><p>${message}</p><div class="note">You can close this tab now</div><div class="foot">Artha &middot; Know. Spend. Grow.</div></main></body></html>`,
      );
  }
}
