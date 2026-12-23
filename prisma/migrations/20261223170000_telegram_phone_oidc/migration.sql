-- CreateEnum
CREATE TYPE "TelegramPhoneStatus" AS ENUM ('PENDING', 'PROCESSING', 'VERIFIED', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "PhoneVerificationMethod" ADD VALUE 'TELEGRAM_OIDC';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "telegramSubjectHash" CHAR(64);

-- CreateTable
CREATE TABLE "TelegramPhoneSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "authSessionId" UUID NOT NULL,
    "requestedPhone" TEXT NOT NULL,
    "phoneHash" CHAR(64) NOT NULL,
    "ipHash" CHAR(64) NOT NULL,
    "stateHash" CHAR(64) NOT NULL,
    "nonceHash" CHAR(64) NOT NULL,
    "pkceVerifier" TEXT,
    "status" "TelegramPhoneStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedPhone" TEXT,
    "providerSubject" TEXT,
    "failureReason" VARCHAR(48),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3),
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TelegramPhoneSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramPhoneSession_stateHash_key" ON "TelegramPhoneSession"("stateHash");

-- CreateIndex
CREATE INDEX "TelegramPhoneSession_userId_createdAt_idx" ON "TelegramPhoneSession"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramPhoneSession_authSessionId_idx" ON "TelegramPhoneSession"("authSessionId");

-- CreateIndex
CREATE INDEX "TelegramPhoneSession_phoneHash_createdAt_idx" ON "TelegramPhoneSession"("phoneHash", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramPhoneSession_ipHash_createdAt_idx" ON "TelegramPhoneSession"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramPhoneSession_status_expiresAt_idx" ON "TelegramPhoneSession"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_telegramSubjectHash_key" ON "User"("telegramSubjectHash");

-- AddForeignKey
ALTER TABLE "TelegramPhoneSession" ADD CONSTRAINT "TelegramPhoneSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramPhoneSession" ADD CONSTRAINT "TelegramPhoneSession_authSessionId_fkey" FOREIGN KEY ("authSessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Each user can have at most one live verification across all devices.
CREATE UNIQUE INDEX "TelegramPhoneSession_active_user" ON "TelegramPhoneSession" ("userId")
WHERE status IN ('PENDING','PROCESSING','VERIFIED');
