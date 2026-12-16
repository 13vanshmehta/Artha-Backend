import { Redis } from '@upstash/redis';

/**
 * Shared Upstash Redis client (HTTP/REST — safe for Vercel Serverless & Node 22).
 * Uses UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN from the environment.
 * Returns null if those variables are not configured yet so the app can
 * gracefully fall back to in-memory caching.
 */
export function isUpstashRedisConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() &&
      process.env.UPSTASH_REDIS_REST_TOKEN?.trim(),
  );
}

export function createRedisClient(): Redis | null {
  if (!isUpstashRedisConfigured()) {
    return null;
  }
  return Redis.fromEnv();
}

export const redis: Redis | null = createRedisClient();
