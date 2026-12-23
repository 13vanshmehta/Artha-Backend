import { createHmac, timingSafeEqual } from 'node:crypto';
import { Controller, ForbiddenException, Get, Headers, HttpCode, Logger, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { ValidatedEnvConfig } from '../config/env.validation';
import { PhoneVerificationService } from './phone-verification.service';

type Notification = {
  object?: string;
  entry?: Array<{ changes?: Array<{
    field?: string;
    value?: {
      messaging_product?: string;
      metadata?: {phone_number_id?: string};
      messages?: Array<{ type?: string; from?: string; text?: {body?: string}; context?: {forwarded?: boolean; frequently_forwarded?: boolean} }>;
    };
  }> }>;
};

function matches(actual: unknown, expected: string): boolean {
  if (typeof actual !== 'string' || !expected) return false;
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  private readonly logger = new Logger(WhatsAppWebhookController.name);

  constructor(
    private readonly config: ConfigService<ValidatedEnvConfig, true>,
    private readonly verification: PhoneVerificationService,
  ) {}

  @Get()
  handshake(@Query() query: Record<string, unknown>, @Res() res: Response) {
    const challenge = query['hub.challenge'];
    if (!this.verification.configured || query['hub.mode'] !== 'subscribe' ||
        !matches(query['hub.verify_token'], this.config.get('WHATSAPP_VERIFY_TOKEN', {infer:true})) ||
        typeof challenge !== 'string' || !/^\d{1,64}$/.test(challenge)) {
      throw new ForbiddenException();
    }
    res.type('text/plain').send(challenge);
  }

  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request & {rawBody?: Buffer}, @Headers('x-hub-signature-256') signature?: string) {
    if (!req.rawBody || !this.verification.configured) {
      this.logger.warn(`Webhook POST rejected (hasRawBody=${Boolean(req.rawBody)}, configured=${this.verification.configured})`);
      throw new ForbiddenException();
    }
    const digest = createHmac('sha256', this.config.get('WHATSAPP_APP_SECRET', {infer:true}))
      .update(req.rawBody).digest('hex');
    if (!matches(signature, 'sha256=' + digest)) {
      this.logger.warn('Webhook POST rejected: invalid x-hub-signature-256');
      throw new ForbiddenException();
    }
    const event = req.body as Notification;
    this.logger.log(`Webhook POST verified (object=${event.object}, entries=${Array.isArray(event.entry) ? event.entry.length : 0})`);
    if (event.object === 'whatsapp_business_account' && Array.isArray(event.entry)) {
      for (const entry of event.entry) {
        if (!Array.isArray(entry?.changes)) continue;
        for (const change of entry.changes) {
          const value = change?.value;
          if (change?.field !== 'messages' || value?.messaging_product !== 'whatsapp' ||
              value.metadata?.phone_number_id !== this.config.get('WHATSAPP_PHONE_NUMBER_ID', {infer:true}) ||
              !Array.isArray(value.messages)) continue;
          for (const message of value.messages) {
            if (message?.type === 'text' && typeof message.from === 'string' &&
                typeof message.text?.body === 'string' && !message.context?.forwarded &&
                !message.context?.frequently_forwarded) {
              await this.verification.receive(message.from, message.text.body);
            }
          }
        }
      }
    }
    return { received: true };
  }
}
