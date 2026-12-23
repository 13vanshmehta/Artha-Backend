ALTER TABLE "PhoneVerificationRequest" ADD COLUMN "ipHash" CHAR(64);
CREATE INDEX "PhoneVerificationRequest_ipHash_createdAt_idx" ON "PhoneVerificationRequest"("ipHash","createdAt");
CREATE UNIQUE INDEX "pending_phone_user" ON "PhoneVerificationRequest"("userId") WHERE status='PENDING';
ALTER TABLE "PaymentRequest" ADD COLUMN "planId" UUID, ADD COLUMN "edgeId" VARCHAR(80), ADD COLUMN "paidReportedAt" TIMESTAMPTZ(3),
ADD CONSTRAINT "valid_scope" CHECK (("planId" IS NULL) = ("edgeId" IS NULL) AND "amountMinor" > 0);
