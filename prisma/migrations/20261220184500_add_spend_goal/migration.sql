-- CreateTable: per-user monthly spending goal (cap) in exact minor units (paise)
CREATE TABLE "SpendGoal" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "monthlyLimitMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SpendGoal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SpendGoal_monthlyLimitMinor_positive" CHECK ("monthlyLimitMinor" > 0)
);

-- CreateIndex
CREATE INDEX "SpendGoal_userId_idx" ON "SpendGoal"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SpendGoal_userId_currency_key" ON "SpendGoal"("userId", "currency");

-- AddForeignKey
ALTER TABLE "SpendGoal" ADD CONSTRAINT "SpendGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
