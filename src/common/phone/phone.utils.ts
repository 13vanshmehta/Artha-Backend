import { createHmac } from 'node:crypto';
import {
  type CountryCode,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';

const DEFAULT_COUNTRY: CountryCode = 'IN';

function getPhoneHashSecret(): string {
  return (
    process.env.DATA_ENCRYPTION_KEY?.trim() ||
    process.env.JWT_SIGNING_SECRET?.trim() ||
    'artha-phone-hash-dev-fallback-key'
  );
}

/**
 * Normalizes a raw phone number into strict E.164 format (e.g. "+919876543210")
 * using libphonenumber-js with India (+91) as the default region.
 * Returns null if the input is missing or not a valid phone number.
 */
export function normalizePhoneE164(
  raw?: string | null,
  defaultCountry: CountryCode = DEFAULT_COUNTRY,
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const parsed = parsePhoneNumberFromString(trimmed, {defaultCountry,extract:false});
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

/** Returns true if the input resolves to a valid E.164 phone number. */
export function isValidPhoneNumber(
  raw?: string | null,
  defaultCountry: CountryCode = DEFAULT_COUNTRY,
): boolean {
  return normalizePhoneE164(raw, defaultCountry) !== null;
}

/**
 * Computes a deterministic keyed HMAC-SHA256 hex digest of a normalized E.164
 * phone number so PostgreSQL can enforce uniqueness and O(1) lookups alongside
 * AES-256-GCM encrypted `phoneNumber` columns.
 */
export function hashPhoneNumber(
  rawOrE164: string,
  defaultCountry: CountryCode = DEFAULT_COUNTRY,
): string | null {
  const e164 = normalizePhoneE164(rawOrE164, defaultCountry);
  if (!e164) return null;
  return createHmac('sha256', getPhoneHashSecret())
    .update(`artha:phone:v1:${e164}`)
    .digest('hex');
}

/**
 * Computes a deterministic keyed HMAC-SHA256 hex digest of a verification
 * challenge code (normalized uppercase/trimmed).
 */
export function hashChallengeCode(rawChallenge: string): string {
  const normalized = rawChallenge.trim().toUpperCase();
  return createHmac('sha256', getPhoneHashSecret())
    .update(`artha:phone-challenge:v1:${normalized}`)
    .digest('hex');
}

/**
 * Masks an E.164 phone number for UI display (e.g. "+91 98XXXXXX10").
 */
export function maskPhoneNumber(raw?: string | null): string {
  if (!raw) return '';
  const e164 = normalizePhoneE164(raw);
  if (!e164) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length <= 4) return '••••';
    return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
  }
  const parsed = parsePhoneNumberFromString(e164);
  if (parsed) {
    const cc = `+${parsed.countryCallingCode}`;
    const national = parsed.nationalNumber;
    if (national.length <= 4) return `${cc} ${'X'.repeat(national.length)}`;
    const head = national.slice(0, 2);
    const tail = national.slice(-2);
    return `${cc} ${head}${'X'.repeat(national.length - 4)}${tail}`;
  }
  return `${e164.slice(0, 3)}XXXX${e164.slice(-2)}`;
}

/**
 * Expands a raw phone number into common normalized variants (digits-only,
 * with/without leading '+', 10-digit local, +91/91/0 prefixes) so matching
 * works across formatting differences.
 */
export function expandPhoneVariants(raw: string): string[] {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  const variants = new Set<string>();
  const e164 = normalizePhoneE164(trimmed);
  if (e164) variants.add(e164);
  if (trimmed) variants.add(trimmed);
  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`);
    if (e164?.startsWith('+91') && digits.length >= 10) {
      const last10 = digits.slice(-10);
      variants.add(last10);
      variants.add(`+91${last10}`);
      variants.add(`91${last10}`);
      variants.add(`0${last10}`);
    }
  }
  return Array.from(variants);
}

/**
 * Checks whether two raw phone numbers represent the same number under
 * strict E.164 normalization.
 */
export function phonesMatch(a?: string | null, b?: string | null): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  const e164A = normalizePhoneE164(a);
  const e164B = normalizePhoneE164(b);
  if (e164A && e164B) {
    return e164A === e164B;
  }
  return false;
}
