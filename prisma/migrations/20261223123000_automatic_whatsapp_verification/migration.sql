ALTER TYPE "PhoneVerificationMethod" ADD VALUE 'WHATSAPP_INBOUND';
-- Retire challenges created for the former manual review flow.
UPDATE "PhoneVerificationRequest" SET status = 'CANCELLED', "updatedAt" = NOW() WHERE status = 'PENDING';
ALTER TABLE "User" DROP COLUMN "isAdmin";
