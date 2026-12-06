import { BadRequestException } from '@nestjs/common';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_CHANGE_COOLDOWN_DAYS = 14;

const USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'artha',
  'support',
  'help',
  'system',
  'root',
  'api',
  'auth',
  'users',
  'user',
  'me',
  'discover',
  'groups',
  'group',
  'settings',
  'security',
  'official',
  'staff',
  'mod',
  'moderator',
  'billing',
  'payments',
  'settlements',
  'balances',
  'notifications',
  'activity',
  'null',
  'undefined',
  'deleted',
  'anonymous',
  'everyone',
  'all',
]);

export function normalizeAndValidateUsername(raw: string): {
  username: string;
  normalizedUsername: string;
} {
  const trimmed = raw.trim().replace(/^@+/, '');
  const normalized = trimmed.toLowerCase();

  if (
    normalized.length < USERNAME_MIN_LENGTH ||
    normalized.length > USERNAME_MAX_LENGTH
  ) {
    throw new BadRequestException({
      errorCode: 'INVALID_USERNAME',
      message: `Username must be between ${USERNAME_MIN_LENGTH} and ${USERNAME_MAX_LENGTH} characters.`,
      details: { field: 'username' },
    });
  }

  if (!USERNAME_REGEX.test(normalized) || normalized.includes('..')) {
    throw new BadRequestException({
      errorCode: 'INVALID_USERNAME',
      message:
        'Username may contain lowercase letters, numbers, single dots, and underscores, and must start and end with a letter or number.',
      details: { field: 'username' },
    });
  }

  if (RESERVED_USERNAMES.has(normalized)) {
    throw new BadRequestException({
      errorCode: 'USERNAME_RESERVED',
      message: 'This username is reserved and cannot be used.',
      details: { field: 'username' },
    });
  }

  return {
    username: trimmed,
    normalizedUsername: normalized,
  };
}
