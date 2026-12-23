import { ConfigService } from '@nestjs/config';
import { generateKeyPair, SignJWT } from 'jose';
import { ValidatedEnvConfig } from '../config/env.validation';
import {
  digest,
  TelegramOidcProvider,
  validateTelegramToken,
} from './telegram-oidc.provider';

const clientId = '123456',
  nonce = 'test-nonce';
const claims = {
  iss: 'https://oauth.telegram.org',
  aud: clientId,
  sub: 'test-subject',
  nonce,
  phone_number: '919876543210',
  phone_number_verified: true,
};
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair('RS256');
});
afterEach(() => jest.restoreAllMocks());
async function token(changes: Record<string, unknown> = {}) {
  return new SignJWT({
    ...claims,
    exp: Math.floor(Date.now() / 1000) + 180,
    ...changes,
  })
    .setIssuedAt()
    .setProtectedHeader({ alg: 'RS256' })
    .sign(keys.privateKey);
}
const verify = (jwt: string) =>
  validateTelegramToken(
    jwt,
    async () => keys.publicKey,
    clientId,
    digest(nonce),
  );
const config = {
  TELEGRAM_CLIENT_ID: clientId,
  TELEGRAM_CLIENT_SECRET: 'test-secret',
  TELEGRAM_REDIRECT_URI: 'https://artha.example/auth/telegram/callback',
  TELEGRAM_PHONE_VERIFICATION_ENABLED: true,
  DATA_ENCRYPTION_KEY: 'ab'.repeat(32),
};
const provider = (overrides: Record<string, unknown> = {}) =>
  new TelegramOidcProvider(
    new ConfigService<ValidatedEnvConfig, true>({ ...config, ...overrides }),
  );

it('requires explicit provider configuration without blocking unrelated features', () => {
  expect(provider({ TELEGRAM_CLIENT_SECRET: '' }).enabled).toBe(false);
  expect(() =>
    provider({ TELEGRAM_PHONE_VERIFICATION_ENABLED: false }).begin(),
  ).toThrow();
  expect(
    provider({
      TELEGRAM_REDIRECT_URI: 'http://example.org/auth/telegram/callback',
    }).enabled,
  ).toBe(false);
});
it('accepts only a verified phone bound to the signed Telegram identity', async () => {
  await expect(verify(await token())).resolves.toEqual({
    phone: '+919876543210',
    subject: 'test-subject',
  });
});
it.each([
  ['wrong issuer', { iss: 'https://example.org' }],
  ['wrong audience', { aud: 'other' }],
  ['expired token', { exp: 1 }],
  ['wrong nonce', { nonce: 'other' }],
  ['missing nonce', { nonce: undefined }],
  ['missing evidence', { phone_number_verified: undefined }],
  ['unverified phone', { phone_number_verified: false }],
  ['ambiguous evidence', { phone_number_verified: 'true' }],
  ['invalid number', { phone_number: '12' }],
  ['missing subject', { sub: undefined }],
  ['multiple audiences without authorized party', { aud: [clientId, 'other'] }],
] as const)('rejects %s', async (_label, change) => {
  await expect(verify(await token(change))).rejects.toThrow();
});
it('rejects a token signed by a different key', async () => {
  const other = await generateKeyPair('RS256');
  await expect(
    validateTelegramToken(
      await token(),
      async () => other.publicKey,
      clientId,
      digest(nonce),
    ),
  ).rejects.toThrow();
});
it('sends only the intended scopes and fails a rejected PKCE exchange without leaking provider errors', async () => {
  const telegram = provider();
  const { authorizationUrl, pkceVerifier, nonceHash } = telegram.begin();
  const url = new URL(authorizationUrl);
  expect(url.origin + url.pathname).toBe('https://oauth.telegram.org/auth');
  expect(url.searchParams.get('scope')).toBe('openid phone');
  expect(authorizationUrl).not.toContain(pkceVerifier);
  const request = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(new Response('bad verifier', { status: 400 }));
  await expect(
    telegram.exchange('test-code', 'wrong-verifier', nonceHash),
  ).rejects.toThrow('CODE_REJECTED');
  expect(request.mock.calls[0][0]).toBe('https://oauth.telegram.org/token');
  const options = request.mock.calls[0][1]!;
  expect((options.body as URLSearchParams).get('code_verifier')).toBe(
    'wrong-verifier',
  );
  expect((options.headers as Record<string, string>).Authorization).toMatch(
    /^Basic /,
  );
});
it('handles provider network failure', async () => {
  jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('unreachable'));
  await expect(
    provider().exchange('code', 'verifier', 'nonce'),
  ).rejects.toThrow('PROVIDER_UNAVAILABLE');
});
