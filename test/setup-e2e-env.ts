/**
 * Runs before any e2e test module is imported (jest `setupFiles`).
 *
 * AppModule reads NODE_ENV and loads its .env files at import time, so these
 * values must be in place before `import { AppModule }` executes — setting them
 * inside `beforeAll` is too late. With NODE_ENV=test, ConfigModule does not let
 * .env.local override them, the database resolves to TEST_DATABASE_URL only, and
 * MailService never opens a real SMTP connection.
 */
process.env.NODE_ENV = 'test';
process.env.DATA_ENCRYPTION_KEY ||= 'ab'.repeat(32);
process.env.CLIENT_GATE_KEY = '';
process.env.TELEGRAM_CLIENT_ID = '123456';
process.env.TELEGRAM_CLIENT_SECRET = 'test-only-secret';
process.env.TELEGRAM_PHONE_VERIFICATION_ENABLED = 'true';
process.env.TELEGRAM_REDIRECT_URI =
  'https://artha.example/auth/telegram/callback';
process.env.APP_PUBLIC_URL = 'https://artha.example';
process.env.EMAIL_PROVIDER = 'local-outbox';
process.env.UPSTASH_REDIS_REST_URL = '';
process.env.UPSTASH_REDIS_REST_TOKEN = '';
process.env.GOOGLE_OAUTH_CLIENT_IDS = 'test-google-client-id';
process.env.APPLE_CLIENT_IDS = 'com.artha.app';
