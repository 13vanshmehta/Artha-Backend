-- Accounts carry an optional bank / provider name.
ALTER TABLE "Account" ADD COLUMN "institution" VARCHAR(60);
ALTER TABLE "Account" ADD CONSTRAINT "Account_institution_check"
  CHECK ("institution" IS NULL OR length(btrim("institution")) > 0);

-- User-defined payment instruments per account (cards, UPI handles, ...).
CREATE TABLE "PaymentInstrument" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentInstrument_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PaymentInstrument_label_check" CHECK (length(btrim("label")) > 0)
);
CREATE INDEX "PaymentInstrument_userId_accountId_idx" ON "PaymentInstrument"("userId", "accountId");
CREATE UNIQUE INDEX "PaymentInstrument_accountId_active_label_key"
  ON "PaymentInstrument"("accountId", lower("label")) WHERE NOT "isArchived";
ALTER TABLE "PaymentInstrument" ADD CONSTRAINT "PaymentInstrument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentInstrument" ADD CONSTRAINT "PaymentInstrument_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Transaction" ADD COLUMN "paymentInstrumentId" UUID;
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_paymentInstrumentId_fkey" FOREIGN KEY ("paymentInstrumentId") REFERENCES "PaymentInstrument"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
-- An instrument implies a payment method; adjustments never carry either.
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_instrument_shape_check"
  CHECK ("paymentInstrumentId" IS NULL OR ("paymentMethod" IS NOT NULL AND "type" <> 'ADJUSTMENT'));

-- System categories a user has removed from their own pickers.
CREATE TABLE "UserHiddenCategory" (
    "userId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserHiddenCategory_pkey" PRIMARY KEY ("userId","categoryId")
);
ALTER TABLE "UserHiddenCategory" ADD CONSTRAINT "UserHiddenCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserHiddenCategory" ADD CONSTRAINT "UserHiddenCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Broad defaults: 5 expense + 5 income system categories. The narrower ones
-- are archived (not deleted): existing transactions and analytics keep them,
-- but they no longer appear in pickers. Users add their own on top.
UPDATE "Category" SET "isArchived" = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE "isSystem" AND "systemKey" IN (
  'expense.groceries', 'expense.fuel', 'expense.rent', 'expense.health',
  'expense.education', 'expense.entertainment', 'expense.emi_loans',
  'expense.investments', 'expense.gifts', 'income.business'
);
UPDATE "Category"
SET "name" = 'Investments', "icon" = 'TrendingUp', "updatedAt" = CURRENT_TIMESTAMP
WHERE "systemKey" = 'income.interest';
UPDATE "Category" SET "sortOrder" = 40, "updatedAt" = CURRENT_TIMESTAMP
WHERE "systemKey" = 'expense.bills_utilities';
UPDATE "Category" SET "sortOrder" = 30, "updatedAt" = CURRENT_TIMESTAMP
WHERE "systemKey" = 'income.interest';
UPDATE "Category" SET "sortOrder" = 40, "updatedAt" = CURRENT_TIMESTAMP
WHERE "systemKey" = 'income.gift';
UPDATE "Category" SET "sortOrder" = 20, "updatedAt" = CURRENT_TIMESTAMP
WHERE "systemKey" = 'income.freelance';
CREATE INDEX "Transaction_paymentInstrumentId_idx" ON "Transaction"("paymentInstrumentId");
