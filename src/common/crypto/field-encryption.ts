import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/**
 * Sensitive string fields encrypted at rest inside PostgreSQL using AES-256-GCM
 * with a fresh random 12-byte IV per write.
 *
 * Fields excluded intentionally so SQL unique constraints, login lookups, and
 * cross-user search continue working without schema redesign:
 *   - User.email / normalizedEmail / normalizedUsername / displayName
 *   - Numeric/enum ledger columns (amountMinor, type, currency, occurredAt)
 *     so SQL SUM / GROUP BY analytics continue working.
 */
export const ENCRYPTED_MODEL_FIELDS: Record<string, ReadonlySet<string>> = {
  User: new Set(['bio', 'phoneNumber', 'upiId']),
  PhoneVerificationRequest: new Set(['phoneNumber']),
  TelegramPhoneSession: new Set(['requestedPhone', 'verifiedPhone', 'pkceVerifier', 'providerSubject']),
  Account: new Set(['institution']),
  Transaction: new Set(['payee', 'note']),
  ExpenseGroup: new Set(['description']),
  AuthSession: new Set(['ipAddress', 'userAgent']),
  SecurityEvent: new Set(['ipAddress', 'userAgent']),
};

/** Flat union of all encrypted field names for recursive decryption of includes. */
const ALL_ENCRYPTED_FIELD_NAMES = new Set<string>(
  Object.values(ENCRYPTED_MODEL_FIELDS).flatMap((set) => [...set]),
);

let cachedKeyHex = '';
let cachedKeyBuffer: Buffer | null = null;

export function resolveEncryptionKey(explicitKeyHex?: string): Buffer | null {
  const rawHex = (explicitKeyHex ?? process.env.DATA_ENCRYPTION_KEY ?? '').trim();
  if (!rawHex) return null;
  if (rawHex === cachedKeyHex && cachedKeyBuffer) {
    return cachedKeyBuffer;
  }
  if (!/^[0-9a-fA-F]{64}$/.test(rawHex)) {
    throw new Error(
      'Invalid DATA_ENCRYPTION_KEY: expected a 64-character hex string (32 bytes for AES-256-GCM).',
    );
  }
  cachedKeyHex = rawHex;
  cachedKeyBuffer = Buffer.from(rawHex, 'hex');
  return cachedKeyBuffer;
}

export function isEncryptedValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
}

/**
 * Encrypts a plaintext string to `enc:v1:<iv>:<tag>:<ciphertext>` (base64url).
 * Idempotent: already-encrypted values and non-strings are returned unchanged.
 * If no DATA_ENCRYPTION_KEY is configured (e.g. local unit tests without env),
 * returns the value untouched rather than crashing.
 */
export function encryptFieldValue(
  value: string,
  explicitKeyHex?: string,
): string {
  if (!value || isEncryptedValue(value)) return value;
  const key = resolveEncryptionKey(explicitKeyHex);
  if (!key) return value;

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Safely decrypts an `enc:v1:...` value.
 * Plaintext/legacy values are returned untouched (zero crash during rollout).
 */
export function decryptFieldValue(
  value: string,
  explicitKeyHex?: string,
): string {
  if (!value || !isEncryptedValue(value)) return value;
  const key = resolveEncryptionKey(explicitKeyHex);
  if (!key) return value;

  const payload = value.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) return value;

  const [ivB64, tagB64, ciphertextB64] = parts;
  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(ciphertextB64, 'base64url');

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    // Do not crash reads if a single row cannot be decrypted
    return value;
  }
}

/**
 * Encrypts configured fields on a Prisma write `data` object (or array of rows
 * for createMany). Leaves Prisma update operators (`{ set: '...' }`) handled.
 */
export function encryptModelData(
  model: string | undefined,
  data: unknown,
): unknown {
  if (!model || !data || typeof data !== 'object') return data;
  const fields = ENCRYPTED_MODEL_FIELDS[model];
  if (!fields) return data;

  if (Array.isArray(data)) {
    return data.map((item) => encryptModelData(model, item));
  }

  const record = data as Record<string, unknown>;
  const cloned: Record<string, unknown> = { ...record };

  for (const field of fields) {
    if (!(field in cloned)) continue;
    const val = cloned[field];
    if (typeof val === 'string') {
      cloned[field] = encryptFieldValue(val);
    } else if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      typeof (val as Record<string, unknown>).set === 'string'
    ) {
      cloned[field] = {
        ...(val as Record<string, unknown>),
        set: encryptFieldValue((val as Record<string, unknown>).set as string),
      };
    }
  }

  return cloned;
}

/**
 * Recursively decrypts any `enc:v1:...` string found in an encrypted field
 * inside a Prisma query result (including nested `include` / `select` relations).
 */
export function decryptResultDeep<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date || Buffer.isBuffer(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      value[i] = decryptResultDeep(value[i]);
    }
    return value;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const fieldVal = record[key];
    if (
      typeof fieldVal === 'string' &&
      ALL_ENCRYPTED_FIELD_NAMES.has(key) &&
      fieldVal.startsWith(ENCRYPTED_PREFIX)
    ) {
      record[key] = decryptFieldValue(fieldVal);
    } else if (fieldVal && typeof fieldVal === 'object') {
      record[key] = decryptResultDeep(fieldVal);
    }
  }
  return value;
}
