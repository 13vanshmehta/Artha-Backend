-- New ledger movement types. Kept in their own migration: PostgreSQL cannot
-- use a new enum value in the same transaction that adds it, and the next
-- migration's CHECK constraint refers to these.
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'CASHBACK';
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'REIMBURSEMENT';
