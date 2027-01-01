-- "Paid for someone" and "money given" entries between friends/group members.
-- Additive only: existing expenses become SPLIT.
CREATE TYPE "SharedExpenseKind" AS ENUM ('SPLIT', 'PAID_FOR', 'MONEY_GIVEN');
ALTER TABLE "SharedExpense" ADD COLUMN "kind" "SharedExpenseKind" NOT NULL DEFAULT 'SPLIT';
ALTER TYPE "PersonalLinkRole" ADD VALUE IF NOT EXISTS 'MONEY_RECEIVED';
