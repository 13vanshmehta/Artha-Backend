-- Smart Settle v2: per-context routed bookings, zero-cash netting, strategies.
-- Additive only; safe to apply before deploying the v2 code.

ALTER TABLE "DebtOptimizationPlan"
  ADD COLUMN "strategy" VARCHAR(20) NOT NULL DEFAULT 'MIN_TRANSFERS',
  ADD COLUMN "nettingAppliedAt" TIMESTAMPTZ(3),
  ADD COLUMN "nettingSettlementIds" UUID[] DEFAULT ARRAY[]::UUID[];

ALTER TABLE "SmartSettlePaymentLink"
  ADD COLUMN "batchId" UUID;

-- Pre-v2 links are single-settlement payments: each is its own batch.
UPDATE "SmartSettlePaymentLink" SET "batchId" = "id" WHERE "batchId" IS NULL;

CREATE INDEX "SmartSettlePaymentLink_batchId_idx" ON "SmartSettlePaymentLink"("batchId");
