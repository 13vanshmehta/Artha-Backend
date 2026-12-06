-- CreateEnum
CREATE TYPE "SmartSettleScopeType" AS ENUM ('GROUP', 'FRIEND_DIRECT', 'SELECTED_GROUPS', 'CROSS_GROUP');

-- CreateEnum
CREATE TYPE "SmartSettlePlanStatus" AS ENUM ('PREVIEW', 'PENDING_AUTHORIZATION', 'READY', 'IN_PROGRESS', 'PARTIALLY_COMPLETED', 'COMPLETED', 'EXPIRED', 'INVALIDATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SmartSettleEdgeStatus" AS ENUM ('PROPOSED', 'AUTHORIZED', 'REPORTED', 'CONFIRMED', 'REVERSED');

-- CreateEnum
CREATE TYPE "SmartSettleApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "DebtOptimizationPlan" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "SmartSettlePlanStatus" NOT NULL DEFAULT 'PENDING_AUTHORIZATION',
    "scopeType" "SmartSettleScopeType" NOT NULL,
    "scopeLabel" VARCHAR(120) NOT NULL,
    "groupIds" UUID[],
    "friendUserId" UUID,
    "currency" CHAR(3) NOT NULL,
    "algorithmVersion" VARCHAR(32) NOT NULL DEFAULT 'artha-opt-v1',
    "sourceRevisionHash" CHAR(64) NOT NULL,
    "snapshotHash" CHAR(64) NOT NULL,
    "createdById" UUID NOT NULL,
    "invalidationReason" VARCHAR(300),
    "expiresAt" TIMESTAMPTZ(3),
    "snapshotPayload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DebtOptimizationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OptimizedPaymentInstruction" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "edgeId" VARCHAR(80) NOT NULL,
    "fromParticipantKey" VARCHAR(40) NOT NULL,
    "fromUserId" UUID,
    "fromGuestId" UUID,
    "fromDisplayName" VARCHAR(80) NOT NULL,
    "toParticipantKey" VARCHAR(40) NOT NULL,
    "toUserId" UUID,
    "toGuestId" UUID,
    "toDisplayName" VARCHAR(80) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "remainingAmountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "SmartSettleEdgeStatus" NOT NULL DEFAULT 'PROPOSED',
    "explanationPayload" JSONB NOT NULL,
    "supportingObligationIds" TEXT[],

    CONSTRAINT "OptimizedPaymentInstruction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObligationAllocation" (
    "id" UUID NOT NULL,
    "instructionId" UUID NOT NULL,
    "obligationId" VARCHAR(120) NOT NULL,
    "contextKey" VARCHAR(90) NOT NULL,
    "fromParticipantKey" VARCHAR(40) NOT NULL,
    "toParticipantKey" VARCHAR(40) NOT NULL,
    "originalObligationMinor" BIGINT NOT NULL,
    "allocatedMinor" BIGINT NOT NULL,
    "remainingAfterMinor" BIGINT NOT NULL,

    CONSTRAINT "ObligationAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SettlementPlanApproval" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "displayName" VARCHAR(80) NOT NULL,
    "status" "SmartSettleApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "comment" VARCHAR(300),
    "respondedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SettlementPlanApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmartSettlePaymentLink" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "instructionId" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "confirmedAt" TIMESTAMPTZ(3),
    "confirmedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmartSettlePaymentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OptimizationAuditEvent" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "actorDisplayName" VARCHAR(80) NOT NULL,
    "details" VARCHAR(500) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OptimizationAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DebtOptimizationPlan_createdById_createdAt_idx" ON "DebtOptimizationPlan"("createdById", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "DebtOptimizationPlan_status_idx" ON "DebtOptimizationPlan"("status");

-- CreateIndex
CREATE INDEX "OptimizedPaymentInstruction_planId_idx" ON "OptimizedPaymentInstruction"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "OptimizedPaymentInstruction_planId_edgeId_key" ON "OptimizedPaymentInstruction"("planId", "edgeId");

-- CreateIndex
CREATE INDEX "ObligationAllocation_instructionId_idx" ON "ObligationAllocation"("instructionId");

-- CreateIndex
CREATE INDEX "ObligationAllocation_obligationId_idx" ON "ObligationAllocation"("obligationId");

-- CreateIndex
CREATE UNIQUE INDEX "SettlementPlanApproval_planId_userId_key" ON "SettlementPlanApproval"("planId", "userId");

-- CreateIndex
CREATE INDEX "SmartSettlePaymentLink_planId_idx" ON "SmartSettlePaymentLink"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "SmartSettlePaymentLink_settlementId_key" ON "SmartSettlePaymentLink"("settlementId");

-- CreateIndex
CREATE INDEX "OptimizationAuditEvent_planId_createdAt_idx" ON "OptimizationAuditEvent"("planId", "createdAt" ASC);

-- AddForeignKey
ALTER TABLE "OptimizedPaymentInstruction" ADD CONSTRAINT "OptimizedPaymentInstruction_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DebtOptimizationPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationAllocation" ADD CONSTRAINT "ObligationAllocation_instructionId_fkey" FOREIGN KEY ("instructionId") REFERENCES "OptimizedPaymentInstruction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementPlanApproval" ADD CONSTRAINT "SettlementPlanApproval_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DebtOptimizationPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmartSettlePaymentLink" ADD CONSTRAINT "SmartSettlePaymentLink_instructionId_fkey" FOREIGN KEY ("instructionId") REFERENCES "OptimizedPaymentInstruction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OptimizationAuditEvent" ADD CONSTRAINT "OptimizationAuditEvent_planId_fkey" FOREIGN KEY ("planId") REFERENCES "DebtOptimizationPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Smart Settle Integrity Check Constraints
ALTER TABLE "OptimizedPaymentInstruction"
  ADD CONSTRAINT "OptimizedPaymentInstruction_amount_chk" CHECK ("amountMinor" > 0),
  ADD CONSTRAINT "OptimizedPaymentInstruction_remaining_chk" CHECK ("remainingAmountMinor" >= 0 AND "remainingAmountMinor" <= "amountMinor");

ALTER TABLE "ObligationAllocation"
  ADD CONSTRAINT "ObligationAllocation_allocated_chk" CHECK ("allocatedMinor" > 0 AND "remainingAfterMinor" >= 0);

ALTER TABLE "SmartSettlePaymentLink"
  ADD CONSTRAINT "SmartSettlePaymentLink_amount_chk" CHECK ("amountMinor" > 0);
