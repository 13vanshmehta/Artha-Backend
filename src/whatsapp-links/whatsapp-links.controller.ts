import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import {
  type AuthenticatedPrincipal,
  CurrentUser,
} from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ValidatedEnvConfig } from '../config/env.validation';
import { PaymentRequestsService } from '../payment-requests/payment-requests.service';
import { FriendInvitationsService } from './friend-invitations.service';

export class CreateFriendInvitationDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  inviteePhone?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLandingPage(params: {
  title: string;
  subtitle: string;
  code: string;
  deepLink: string;
  statusLabel?: string;
  androidUrl?: string;
  iosUrl?: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safeSubtitle = escapeHtml(params.subtitle);
  const safeCode = escapeHtml(params.code);
  const safeDeepLink = escapeHtml(params.deepLink);
  const safeStatus = params.statusLabel ? escapeHtml(params.statusLabel) : '';
  const installButtons = [
    params.androidUrl
      ? `<a class="btn secondary" href="${escapeHtml(params.androidUrl)}">Get for Android</a>`
      : '',
    params.iosUrl
      ? `<a class="btn secondary" href="${escapeHtml(params.iosUrl)}">Get for iOS</a>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} — Artha</title>
  <style>
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0D0D0F;color:#F8FAFC;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box}
    .card{width:100%;max-width:420px;background:#18181B;border:1px solid #27272A;border-radius:20px;padding:28px;text-align:center}
    .brand{font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#FF9D43;margin-bottom:14px}
    h1{font-size:22px;margin:0 0 8px}
    p{font-size:14px;line-height:1.5;color:#A1A1AA;margin:0 0 18px}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#27272A;color:#E4E4E7;margin-bottom:14px}
    .code{background:#0D0D0F;border:1px dashed #3F3F46;border-radius:12px;padding:12px;font-family:monospace;font-size:13px;word-break:break-all;color:#F4F4F5;margin-bottom:14px}
    .btn{display:block;width:100%;box-sizing:border-box;text-decoration:none;border:0;border-radius:12px;padding:13px 16px;font-size:15px;font-weight:700;cursor:pointer;margin-top:10px}
    .primary{background:#FF9D43;color:#0D0D0F}
    .secondary{background:#27272A;color:#F8FAFC}
    .note{font-size:12px;color:#71717A;margin-top:16px}
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Artha — Know. Spend. Grow.</div>
    ${safeStatus ? `<div class="badge">${safeStatus}</div>` : ''}
    <h1>${safeTitle}</h1>
    <p>${safeSubtitle}</p>
    <div class="code" id="inviteCode">${safeCode}</div>
    <a class="btn primary" href="${safeDeepLink}">Open in Artha</a>
    <button class="btn secondary" onclick="navigator.clipboard?.writeText(document.getElementById('inviteCode').textContent).then(()=>this.textContent='Copied!')">Copy Code</button>
    ${installButtons}
    <div class="note">For your privacy, no personal financial details are shown on this page.</div>
  </div>
</body>
</html>`;
}

@ApiTags('Friend Invitations & Public Landing Pages')
@Controller()
export class WhatsAppLinksController {
  constructor(
    private readonly friendInvites: FriendInvitationsService,
    private readonly paymentRequests: PaymentRequestsService,
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
  ) {}

  @Post('invitations/friend')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Create a single-use friend invitation link for WhatsApp',
  })
  async createFriendInvitation(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateFriendInvitationDto,
  ) {
    return this.friendInvites.createFriendInvitation(
      user.userId,
      dto?.inviteePhone,
    );
  }

  @Get('invitations/sent')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary:
      'List friend and group invitations created by the authenticated user',
  })
  async listSent(@CurrentUser() user: AuthenticatedPrincipal) {
    return this.friendInvites.listSent(user.userId);
  }

  @Get('invitations/:token/preview')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: 'Read-only invitation preview (never consumes the token)',
  })
  async previewToken(@Param('token') token: string) {
    return { preview: await this.friendInvites.previewByToken(token) };
  }

  @Post('invitations/friend/:token/accept')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Accept a friend invitation token' })
  async acceptToken(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('token') token: string,
  ) {
    return this.friendInvites.acceptFriendByToken(user.userId, token);
  }

  @Post('invitations/:id/revoke')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Revoke a pending friend invitation' })
  async revoke(
    @CurrentUser() user: AuthenticatedPrincipal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.friendInvites.revokeFriendInvitation(user.userId, id);
  }

  // ---------------------------------------------------------------------------
  // Lightweight public HTML landing pages (never mutate tokens or leak data!)
  // ---------------------------------------------------------------------------

  @Get('invite/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async friendInviteLanding(@Param('token') token: string) {
    let title = 'Friend Invitation';
    let subtitle =
      'Open this invitation in the Artha app to connect and split expenses easily.';
    let statusLabel = 'INVITE';
    try {
      const p = await this.friendInvites.previewByToken(token);
      if (p.type === 'FRIEND' && p.inviterName) {
        title = `${p.inviterName} invited you`;
        statusLabel = p.valid ? 'PENDING INVITE' : p.status;
      }
    } catch {
      statusLabel = 'INVALID OR EXPIRED';
    }
    return renderLandingPage({
      title,
      subtitle,
      code: token,
      deepLink: `artha://friend/${encodeURIComponent(token)}`,
      statusLabel,
      androidUrl: this.configService.get('ANDROID_INSTALL_URL', {
        infer: true,
      }),
      iosUrl: this.configService.get('IOS_INSTALL_URL', { infer: true }),
    });
  }

  @Get('group/invite/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async groupInviteLanding(@Param('token') token: string) {
    let title = 'Group Invitation';
    let subtitle =
      'Open this link in Artha to review the group and choose whether to join.';
    let statusLabel = 'GROUP INVITE';
    try {
      const p = await this.friendInvites.previewByToken(token);
      if (p.type === 'GROUP' && p.groupName) {
        title = `Join ${p.groupName}`;
        subtitle = `${p.memberCount} member(s) · Open in Artha to accept.`;
        statusLabel = p.valid ? 'PENDING INVITE' : p.status;
      }
    } catch {
      statusLabel = 'INVALID OR EXPIRED';
    }
    return renderLandingPage({
      title,
      subtitle,
      code: token,
      deepLink: `artha://invite/${encodeURIComponent(token)}`,
      statusLabel,
      androidUrl: this.configService.get('ANDROID_INSTALL_URL', {
        infer: true,
      }),
      iosUrl: this.configService.get('IOS_INSTALL_URL', { infer: true }),
    });
  }

  @Get('pay/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async paymentRequestLanding(@Param('token') token: string) {
    const meta = await this.paymentRequests.getPublicLandingMetadata(token);
    return renderLandingPage({
      title: meta.valid ? 'Payment Request' : 'Payment Link Unavailable',
      subtitle: meta.valid
        ? 'Sign in inside the Artha app to review the breakdown and pay safely via UPI.'
        : 'This payment request is settled, expired, cancelled, or invalid.',
      code: token,
      deepLink: `artha://pay/${encodeURIComponent(token)}`,
      statusLabel: meta.status,
      androidUrl: this.configService.get('ANDROID_INSTALL_URL', {
        infer: true,
      }),
      iosUrl: this.configService.get('IOS_INSTALL_URL', { infer: true }),
    });
  }
}
