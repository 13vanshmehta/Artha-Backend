import { Injectable, Logger } from '@nestjs/common';
import { redis } from '../lib/redis';

const KEY = (userId: string) => `chat:u:${userId}`;
const TTL_SECONDS = 7 * 24 * 60 * 60;

/** Raises each key to ARGV[1] if it is lower (or missing). Never lowers it. */
const RAISE_SCRIPT = `
for _, k in ipairs(KEYS) do
  local v = tonumber(redis.call('GET', k) or '0')
  if v < tonumber(ARGV[1]) then
    redis.call('SET', k, ARGV[1], 'EX', tonumber(ARGV[2]))
  end
end
return 1`;

/**
 * A per-user "latest chat activity" marker in Redis, so a sync with nothing
 * new is answered without touching Postgres, and long-polls can wait on a
 * cheap key instead of the database.
 *
 * Redis is only a hint. A missing key (eviction, restart, no Redis in dev)
 * means "unknown", never "nothing new": the caller then asks the database.
 */
@Injectable()
export class ChatSignal {
  private readonly logger = new Logger(ChatSignal.name);

  get enabled(): boolean {
    return redis !== null;
  }

  async raise(userIds: string[], globalSeq: bigint): Promise<void> {
    if (!redis || userIds.length === 0) return;
    try {
      await redis.eval(
        RAISE_SCRIPT,
        [...new Set(userIds)].map(KEY),
        [globalSeq.toString(), String(TTL_SECONDS)],
      );
    } catch (err) {
      this.logger.warn(`chat signal raise failed: ${(err as Error).message}`);
    }
  }

  /** The latest activity seen for the user, or null when unknown. */
  async latest(userId: string): Promise<bigint | null> {
    if (!redis) return null;
    try {
      const v = await redis.get<string | number>(KEY(userId));
      if (v === null || v === undefined) return null;
      return BigInt(v);
    } catch {
      return null;
    }
  }

  /** Seeds an unknown key after a database answer (never lowers an existing one). */
  async seed(userId: string, globalSeq: bigint): Promise<void> {
    if (!redis) return;
    try {
      await redis.set(KEY(userId), globalSeq.toString(), {
        nx: true,
        ex: TTL_SECONDS,
      });
    } catch {
      // a hint only
    }
  }
}
