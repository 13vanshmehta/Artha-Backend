-- Encrypted-at-rest columns (see src/common/crypto/field-encryption.ts) store
-- "enc:v1:" + base64(iv|tag|ciphertext), which is much longer than the plain
-- value. The schema already declares them TEXT but no migration widened them,
-- so long payees/notes/institutions/UPI ids failed with "value too long".
-- VARCHAR(n) -> TEXT is a catalog-only change in PostgreSQL (no table rewrite).
-- Input lengths stay enforced by the API DTOs.
ALTER TABLE "Account" ALTER COLUMN "institution" SET DATA TYPE TEXT;
ALTER TABLE "ExpenseGroup" ALTER COLUMN "imageUrl" SET DATA TYPE TEXT;
ALTER TABLE "Transaction" ALTER COLUMN "payee" SET DATA TYPE TEXT,
  ALTER COLUMN "note" SET DATA TYPE TEXT;
ALTER TABLE "User" ALTER COLUMN "bio" SET DATA TYPE TEXT,
  ALTER COLUMN "upiId" SET DATA TYPE TEXT;
