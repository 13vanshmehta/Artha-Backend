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
process.env.WHATSAPP_BUSINESS_NUMBER = '919876543219';
process.env.WHATSAPP_PHONE_NUMBER_ID = '123456';
process.env.WHATSAPP_APP_SECRET = 'a'.repeat(32);
process.env.WHATSAPP_VERIFY_TOKEN = 'test-only-verification-token-12345';
process.env.APP_PUBLIC_URL='https://artha.example';
process.env.EMAIL_PROVIDER = 'local-outbox';
process.env.UPSTASH_REDIS_REST_URL='';
process.env.UPSTASH_REDIS_REST_TOKEN='';
process.env.GOOGLE_OAUTH_CLIENT_IDS = 'test-google-client-id';
process.env.APPLE_CLIENT_IDS = 'com.artha.app';
