import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { ValidatedEnvConfig } from '../config/env.validation';
import { normalizePhoneE164 } from '../common/phone/phone.utils';

const issuer = 'https://oauth.telegram.org';
const random = () => randomBytes(32).toString('base64url');
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export class TelegramError extends Error {
  constructor(
    readonly reason:
      | 'INVALID_TOKEN'
      | 'PHONE_NOT_VERIFIED'
      | 'PROVIDER_UNAVAILABLE'
      | 'CODE_REJECTED',
  ) {
    super(reason);
  }
}

export async function validateTelegramToken(
  token: string,
  keys: JWTVerifyGetKey,
  audience: string,
  nonceHash: string,
) {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer,
    audience,
    requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
    maxTokenAge: '10 minutes',
  }).catch((error: unknown) => {
    if (
      error instanceof TypeError ||
      (error as { code?: string })?.code === 'ERR_JWKS_TIMEOUT'
    )
      throw new TelegramError('PROVIDER_UNAVAILABLE');
    throw new TelegramError('INVALID_TOKEN');
  });
  if (
    typeof payload.sub !== 'string' ||
    !payload.sub.trim() ||
    payload.sub.length > 255 ||
    typeof payload.nonce !== 'string' ||
    digest(payload.nonce) !== nonceHash ||
    (payload.azp !== undefined && payload.azp !== audience) ||
    (Array.isArray(payload.aud) &&
      payload.aud.length > 1 &&
      payload.azp !== audience)
  )
    throw new TelegramError('INVALID_TOKEN');

  // Telegram's example includes a boolean verification claim. Never infer it from scope alone.
  const raw = payload.phone_number;
  const phone =
    typeof raw === 'string' && /^\+?[1-9]\d{7,14}$/.test(raw)
      ? normalizePhoneE164('+' + raw.replace(/^\+/, ''))
      : null;
  if (!phone || payload.phone_number_verified !== true)
    throw new TelegramError('PHONE_NOT_VERIFIED');
  return { phone, subject: payload.sub };
}

@Injectable()
export class TelegramOidcProvider {
  private readonly keys = createRemoteJWKSet(
    new URL(issuer + '/.well-known/jwks.json'),
    { timeoutDuration: 5000 },
  );

  constructor(
    private readonly config: ConfigService<ValidatedEnvConfig, true>,
  ) {}

  get enabled() {
    const uri = this.config.get('TELEGRAM_REDIRECT_URI', { infer: true });
    try {
      const url = new URL(uri);
      return (
        this.config.get('TELEGRAM_PHONE_VERIFICATION_ENABLED', {
          infer: true,
        }) &&
        /^\d+$/.test(this.config.get('TELEGRAM_CLIENT_ID', { infer: true })) &&
        !!this.config.get('TELEGRAM_CLIENT_SECRET', { infer: true }) &&
        /^[0-9a-f]{64}$/i.test(
          this.config.get('DATA_ENCRYPTION_KEY', { infer: true }),
        ) &&
        url.protocol === 'https:' &&
        uri === url.origin + '/auth/telegram/callback'
      );
    } catch {
      return false;
    }
  }

  private credentials() {
    if (!this.enabled)
      throw new ServiceUnavailableException({
        errorCode: 'TELEGRAM_UNAVAILABLE',
        message: 'Telegram verification is not configured.',
      });
    return {
      client_id: this.config.get('TELEGRAM_CLIENT_ID', { infer: true }),
      redirect_uri: this.config.get('TELEGRAM_REDIRECT_URI', { infer: true }),
    };
  }

  begin() {
    const state = random(),
      nonce = random(),
      pkceVerifier = random();
    const query = new URLSearchParams({
      ...this.credentials(),
      response_type: 'code',
      scope: 'openid phone',
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256')
        .update(pkceVerifier)
        .digest('base64url'),
    });
    return {
      authorizationUrl: issuer + '/auth?' + query.toString(),
      pkceVerifier,
      stateHash: digest(state),
      nonceHash: digest(nonce),
    };
  }

  async exchange(code: string, verifier: string, nonceHash: string) {
    const { client_id, redirect_uri } = this.credentials();
    const secret = this.config.get('TELEGRAM_CLIENT_SECRET', { infer: true });
    const response = await fetch(issuer + '/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization:
          'Basic ' + Buffer.from(client_id + ':' + secret).toString('base64'),
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri,
        code_verifier: verifier,
      }),
    }).catch(() => {
      throw new TelegramError('PROVIDER_UNAVAILABLE');
    });
    if (!response.ok)
      throw new TelegramError(
        response.status === 400 ? 'CODE_REJECTED' : 'PROVIDER_UNAVAILABLE',
      );
    const result = (await response.json().catch(() => null)) as {
      id_token?: unknown;
    } | null;
    if (typeof result?.id_token !== 'string')
      throw new TelegramError('INVALID_TOKEN');
    return validateTelegramToken(
      result.id_token,
      this.keys,
      client_id,
      nonceHash,
    );
  }
}
