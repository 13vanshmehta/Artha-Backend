-- CreateEnum
CREATE TYPE "PhoneVerificationMethod" AS ENUM ('WHATSAPP_MANUAL');

-- CreateEnum
CREATE TYPE "PhoneVerificationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentRequestStatus" AS ENUM ('ACTIVE', 'SETTLED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('WHATSAPP', 'SHARE', 'COPY');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('CREATED', 'WHATSAPP_OPENED', 'USER_CONFIRMED_SENT', 'CANCELLED', 'FAILED');

-- AlterTable
ALTER TABLE "User"
  ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "phoneNumberHash" CHAR(64),
  ADD COLUMN "phoneVerificationMethod" "PhoneVerificationMethod",
  ADD COLUMN "phoneVerifiedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "PhoneVerificationRequest" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "phoneNumberHash" CHAR(64) NOT NULL,
    "challengeHash" CHAR(64) NOT NULL,
    "status" "PhoneVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "resendAvailableAt" TIMESTAMPTZ(3) NOT NULL,
    "approvedAt" TIMESTAMPTZ(3),
    "rejectedAt" TIMESTAMPTZ(3),
    "reviewedById" UUID,
    "rejectionReason" VARCHAR(300),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PhoneVerificationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FriendInvitation" (
    "id" UUID NOT NULL,
    "inviterId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "inviteePhoneHash" CHAR(64),
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedById" UUID,
    "respondedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FriendInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRequest" (
    "id" UUID NOT NULL,
    "creditorId" UUID NOT NULL,
    "debtorId" UUID NOT NULL,
    "groupId" UUID,
    "expenseId" UUID,
    "settlementId" UUID,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "amountMinor" BIGINT NOT NULL,
    "originalAmountMinor" BIGINT,
    "adjustmentMinor" BIGINT,
    "tokenHash" CHAR(64) NOT NULL,
    "status" "PaymentRequestStatus" NOT NULL DEFAULT 'ACTIVE',
    "contextLabel" VARCHAR(140),
    "smartSettleNote" VARCHAR(400),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "settledAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReminder" (
    "id" UUID NOT NULL,
    "paymentRequestId" UUID NOT NULL,
    "initiatedById" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "channel" "ReminderChannel" NOT NULL DEFAULT 'WHATSAPP',
    "tone" VARCHAR(20),
    "amountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" "ReminderStatus" NOT NULL DEFAULT 'CREATED',
    "initiatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedByUserAt" TIMESTAMPTZ(3),

    CONSTRAINT "PaymentReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneVerificationRequest_challengeHash_key" ON "PhoneVerificationRequest"("challengeHash");
CREATE INDEX "PhoneVerificationRequest_userId_status_idx" ON "PhoneVerificationRequest"("userId", "status");
CREATE INDEX "PhoneVerificationRequest_phoneNumberHash_status_idx" ON "PhoneVerificationRequest"("phoneNumberHash", "status");
CREATE INDEX "PhoneVerificationRequest_status_expiresAt_idx" ON "PhoneVerificationRequest"("status", "expiresAt");
CREATE INDEX "PhoneVerificationRequest_userId_createdAt_idx" ON "PhoneVerificationRequest"("userId", "createdAt" DESC);

CREATE UNIQUE INDEX "FriendInvitation_tokenHash_key" ON "FriendInvitation"("tokenHash");
CREATE INDEX "FriendInvitation_inviterId_status_idx" ON "FriendInvitation"("inviterId", "status");
CREATE INDEX "FriendInvitation_expiresAt_idx" ON "FriendInvitation"("expiresAt");

CREATE UNIQUE INDEX "PaymentRequest_tokenHash_key" ON "PaymentRequest"("tokenHash");
CREATE INDEX "PaymentRequest_creditorId_status_createdAt_idx" ON "PaymentRequest"("creditorId", "status", "createdAt" DESC);
CREATE INDEX "PaymentRequest_debtorId_status_createdAt_idx" ON "PaymentRequest"("debtorId", "status", "createdAt" DESC);
CREATE INDEX "PaymentRequest_groupId_status_idx" ON "PaymentRequest"("groupId", "status");
CREATE INDEX "PaymentRequest_expiresAt_idx" ON "PaymentRequest"("expiresAt");

CREATE INDEX "PaymentReminder_paymentRequestId_initiatedAt_idx" ON "PaymentReminder"("paymentRequestId", "initiatedAt" DESC);
CREATE INDEX "PaymentReminder_initiatedById_recipientId_status_confirmedB_idx" ON "PaymentReminder"("initiatedById", "recipientId", "status", "confirmedByUserAt" DESC);

CREATE UNIQUE INDEX "User_phoneNumberHash_key" ON "User"("phoneNumberHash");

-- AddForeignKey
ALTER TABLE "PhoneVerificationRequest" ADD CONSTRAINT "PhoneVerificationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PhoneVerificationRequest" ADD CONSTRAINT "PhoneVerificationRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FriendInvitation" ADD CONSTRAINT "FriendInvitation_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FriendInvitation" ADD CONSTRAINT "FriendInvitation_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_creditorId_fkey" FOREIGN KEY ("creditorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_debtorId_fkey" FOREIGN KEY ("debtorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_paymentRequestId_fkey" FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
