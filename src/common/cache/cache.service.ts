import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnvConfig } from '../../config/env.validation';

interface CacheEntry<T> {
  value: T;
  expiresAt: number | null;
}

@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly memoryStore = new Map<string, CacheEntry<unknown>>();
  private cleanupInterval: NodeJS.Timeout | null = null;
  private isRedisActive = false;
  private redisRestUrl = '';
  private redisRestToken = '';

  constructor(
    private readonly configService: ConfigService<ValidatedEnvConfig, true>,
  ) {}

  onModuleInit(): void {
    // Start periodic background eviction for L1 memory store
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.memoryStore.entries()) {
        if (entry.expiresAt !== null && entry.expiresAt <= now) {
          this.memoryStore.delete(key);
        }
      }
    }, 60_000);

    const restUrl = this.configService.get('UPSTASH_REDIS_REST_URL', {
      infer: true,
    });
    const restToken = this.configService.get('UPSTASH_REDIS_REST_TOKEN', {
      infer: true,
    });

    if (restUrl && restToken) {
      this.redisRestUrl = restUrl.replace(/\/+$/, '');
      this.redisRestToken = restToken;
      this.isRedisActive = true;
    }

    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    this.logger.log(
      `CacheService initialized (Tier: ${this.isRedisActive ? 'Distributed Redis (Upstash REST) + L1 In-Memory' : 'Resilient In-Memory Fallback'}, Env: ${nodeEnv})`,
    );
  }

  onModuleDestroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.memoryStore.clear();
  }

  private async redisCommand(
    command: Array<string | number>,
  ): Promise<{ result?: unknown } | null> {
    if (!this.isRedisActive) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1_500);
    try {
      const res = await fetch(this.redisRestUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.redisRestToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as { result?: unknown };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.memoryStore.get(key);
    if (entry) {
      if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
        this.memoryStore.delete(key);
      } else {
        return entry.value as T;
      }
    }

    if (this.isRedisActive) {
      const payload = await this.redisCommand(['GET', key]);
      if (typeof payload?.result === 'string') {
        try {
          const parsed = JSON.parse(payload.result) as T;
          // Warm L1 cache briefly (30s) to avoid repeated network hops in the same container
          this.memoryStore.set(key, {
            value: parsed,
            expiresAt: Date.now() + 30_000,
          });
          return parsed;
        } catch {
          return null;
        }
      }
    }

    return null;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const expiresAt =
      ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    this.memoryStore.set(key, { value, expiresAt });

    if (this.isRedisActive) {
      const serialized = JSON.stringify(value);
      const command: Array<string | number> =
        ttlSeconds && ttlSeconds > 0
          ? ['SET', key, serialized, 'EX', Math.ceil(ttlSeconds)]
          : ['SET', key, serialized];
      await this.redisCommand(command);
    }
  }

  async del(key: string): Promise<void> {
    this.memoryStore.delete(key);
    if (this.isRedisActive) {
      await this.redisCommand(['DEL', key]);
    }
  }

  async has(key: string): Promise<boolean> {
    const val = await this.get(key);
    return val !== null;
  }

  /** Drops every entry (used to isolate tests). */
  async clear(): Promise<void> {
    this.memoryStore.clear();
  }

  isRedisConnected(): boolean {
    return this.isRedisActive;
  }
}
