import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CacheService } from './common/cache/cache.service';
import { PrismaService } from './prisma/prisma.service';

@Injectable()
export class AppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  getHello(): string {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>403 — Access Restricted</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #FFFFFF;
      color: #111827;
    }
    main {
      max-width: 440px;
      width: 100%;
    }
    .code {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.04em;
      color: #6B7280;
      margin: 0 0 8px;
    }
    h1 {
      font-size: 22px;
      font-weight: 700;
      margin: 0 0 12px;
      letter-spacing: -0.01em;
    }
    p {
      font-size: 14px;
      line-height: 1.55;
      color: #4B5563;
      margin: 0 0 12px;
    }
    hr {
      border: 0;
      border-top: 1px solid #E5E7EB;
      margin: 20px 0 14px;
    }
    .foot {
      font-size: 12px;
      color: #9CA3AF;
      margin: 0;
    }
  </style>
</head>
<body>
  <main>
    <p class="code">403 &middot; FORBIDDEN</p>
    <h1>Access restricted</h1>
    <p>This service cannot be accessed directly from the public internet or a web browser.</p>
    <p>Only authorized Artha application clients may connect to this API.</p>
    <hr />
    <p class="foot">Artha Backend API</p>
  </main>
</body>
</html>`;
  }

  getHealth(): { status: string; uptimeSeconds: number; timestamp: string } {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  getLiveness(): {
    status: string;
    uptimeSeconds: number;
    memoryUsage?: NodeJS.MemoryUsage;
    timestamp: string;
  } {
    return {
      status: 'alive',
      uptimeSeconds: Math.floor(process.uptime()),
      // Process internals are for local debugging, not for the public internet.
      ...(process.env.NODE_ENV === 'production'
        ? {}
        : { memoryUsage: process.memoryUsage() }),
      timestamp: new Date().toISOString(),
    };
  }

  async getReadiness(): Promise<{
    status: string;
    database: string;
    cache: string;
    timestamp: string;
  }> {
    let dbStatus = 'connected';
    try {
      const isDbOk = await this.prisma.verifyConnectivity();
      if (!isDbOk) {
        dbStatus = 'unhealthy';
      }
    } catch {
      dbStatus = 'disconnected';
    }

    if (dbStatus !== 'connected') {
      throw new ServiceUnavailableException({
        status: 'unready',
        database: dbStatus,
        timestamp: new Date().toISOString(),
      });
    }

    return {
      status: 'ready',
      database: dbStatus,
      cache: this.cache.isRedisConnected() ? 'redis' : 'in-memory-fallback',
      timestamp: new Date().toISOString(),
    };
  }
}
