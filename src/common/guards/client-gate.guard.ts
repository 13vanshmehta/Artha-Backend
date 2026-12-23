import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

const ALLOWED_CLIENT_IDS = new Set(['artha-app', 'artha-mobile', 'artha-web']);

const PUBLIC_PATHS = new Set([
  '/',
  '/api/v1/health',
  '/api/v1/health/live',
  '/api/v1/health/ready',
  '/health',
  '/health/live',
  '/health/ready',
]);

function safeEqual(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Restricts API access to authorized Artha consumers.
 *
 * - Always allows OPTIONS preflight, the restricted root page (/), health
 *   probes, and the state-protected Telegram callback and shared public landing pages.
 * - When `CLIENT_GATE_KEY` is configured in the environment, requires both
 *   `x-artha-client` (known client id) and matching `x-artha-app-key` using
 *   constant-time comparison.
 * - When `CLIENT_GATE_KEY` is unset (e.g. local dev/tests), requires nothing
 *   extra so local tooling keeps working smoothly.
 */
@Injectable()
export class ClientGateGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req) return true;

    if (req.method === 'OPTIONS') return true;

    const path = (req.originalUrl || req.url || '').split('?')[0];
    if (
      PUBLIC_PATHS.has(path) ||
      (req.method === 'GET' &&
        (path === '/auth/telegram/callback' ||
          /^\/(?:invite|group\/invite|pay)\/[\w-]{32}$/.test(path)))
    ) {
      return true;
    }

    const expectedKey = process.env.CLIENT_GATE_KEY?.trim();
    if (!expectedKey) {
      return true;
    }

    const clientId = String(req.headers['x-artha-client'] || '')
      .trim()
      .toLowerCase();
    const providedKey = String(req.headers['x-artha-app-key'] || '').trim();

    if (
      !ALLOWED_CLIENT_IDS.has(clientId) ||
      !providedKey ||
      !safeEqual(providedKey, expectedKey)
    ) {
      throw new ForbiddenException(
        'Access restricted to authorized Artha clients.',
      );
    }

    return true;
  }
}
