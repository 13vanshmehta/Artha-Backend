import { createCipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const ENCRYPTED_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

const keyHex = (process.env.DATA_ENCRYPTION_KEY ?? '').trim();
if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
  console.error(
    'ERROR: DATA_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).',
  );
  process.exit(1);
}
const keyBuffer = Buffer.from(keyHex, 'hex');
const isDryRun = process.argv.includes('--dry-run');

function isEncrypted(val) {
  return typeof val === 'string' && val.startsWith(ENCRYPTED_PREFIX);
}

function encrypt(value) {
  if (!value || isEncrypted(value)) return value;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyBuffer, iv);
  const encrypted = Buffer.concat([
    cipher.update(value, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

const WIDEN_STATEMENTS = [
  'ALTER TABLE "User" ALTER COLUMN "bio" TYPE TEXT',
  'ALTER TABLE "User" ALTER COLUMN "upiId" TYPE TEXT',
  'ALTER TABLE "Account" ALTER COLUMN "institution" TYPE TEXT',
  'ALTER TABLE "Transaction" ALTER COLUMN "payee" TYPE TEXT',
  'ALTER TABLE "Transaction" ALTER COLUMN "note" TYPE TEXT',
  'ALTER TABLE "ExpenseGroup" ALTER COLUMN "description" TYPE TEXT',
];

const prisma = new PrismaClient();

async function backfillTable(label, delegate, fields) {
  const select = { id: true };
  for (const f of fields) select[f] = true;

  const rows = await delegate.findMany({ select });
  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const patch = {};
    for (const field of fields) {
      const val = row[field];
      if (typeof val === 'string' && val.length > 0 && !isEncrypted(val)) {
        patch[field] = encrypt(val);
      }
    }
    if (Object.keys(patch).length === 0) {
      skipped += 1;
      continue;
    }
    if (!isDryRun) {
      await delegate.update({
        where: { id: row.id },
        data: patch,
      });
    }
    updated += 1;
  }

  console.log(
    `[${label}] total=${rows.length} ${isDryRun ? 'would_encrypt' : 'encrypted'}=${updated} already_encrypted_or_empty=${skipped}`,
  );
}

async function main() {
  console.log(
    `Starting Artha field-level encryption backfill (mode=${isDryRun ? 'DRY_RUN' : 'APPLY'})...`,
  );

  if (!isDryRun) {
    for (const sql of WIDEN_STATEMENTS) {
      await prisma.$executeRawUnsafe(sql);
    }
    console.log('[schema] Widened sensitive VARCHAR columns to TEXT.');
  }

  await backfillTable('User', prisma.user, ['bio', 'phoneNumber', 'upiId']);
  await backfillTable('Account', prisma.account, ['institution']);
  await backfillTable('Transaction', prisma.transaction, ['payee', 'note']);
  await backfillTable('ExpenseGroup', prisma.expenseGroup, ['description']);
  await backfillTable('AuthSession', prisma.authSession, [
    'ipAddress',
    'userAgent',
  ]);
  await backfillTable('SecurityEvent', prisma.securityEvent, [
    'ipAddress',
    'userAgent',
  ]);

  console.log('Backfill complete.');
}

main()
  .catch((err) => {
    console.error('Backfill failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
