-- Connected money (group activity mirrored into personal trackers), ledger
-- rules (cashback/reimbursement, one-time opening balance, multi-payment
-- entries), group banner + short invite codes, and end-to-end encrypted chat.
--
-- NOTE: drops ExpenseGroup.description (the field was removed from the product).

-- CreateEnum
CREATE TYPE "ConversationKind" AS ENUM ('GROUP', 'DIRECT');

-- CreateEnum
CREATE TYPE "ChatMessageKind" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'FILE');

-- CreateEnum
CREATE TYPE "ChatEventKind" AS ENUM ('MESSAGE_DELETED', 'READ', 'MEMBERS_CHANGED');

-- CreateEnum
CREATE TYPE "ChatMediaStatus" AS ENUM ('PENDING', 'READY');

-- DropIndex
DROP INDEX "PersonalExpenseLink_userId_settlementId_linkRole_key";

-- AlterTable
ALTER TABLE "ExpenseGroup" DROP COLUMN "description",
ADD COLUMN     "bannerUrl" TEXT;

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "openingBalanceLockedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "entryGroupId" UUID,
ADD COLUMN     "expectedReimbursementMinor" BIGINT;

-- AlterTable
ALTER TABLE "GroupInvitation" ADD COLUMN     "shortCode" VARCHAR(12);

-- AlterTable
ALTER TABLE "Settlement" ADD COLUMN     "cashAmountMinor" BIGINT,
ADD COLUMN     "cashPayerUserId" UUID,
ADD COLUMN     "cashRecipientUserId" UUID;

-- CreateTable
CREATE TABLE "PersonalSyncPreference" (
    "userId" UUID NOT NULL,
    "autoRecord" BOOLEAN NOT NULL DEFAULT true,
    "defaultAccountId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PersonalSyncPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" UUID NOT NULL,
    "kind" "ConversationKind" NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "lastSeq" BIGINT NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationMember" (
    "conversationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "lastReadSeq" BIGINT NOT NULL DEFAULT 0,
    "clearedBeforeSeq" BIGINT NOT NULL DEFAULT 0,
    "mutedUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ConversationMember_pkey" PRIMARY KEY ("conversationId","userId")
);

-- CreateTable
CREATE TABLE "ChatDevice" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "publicKey" VARCHAR(64) NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "platform" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ChatDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "globalSeq" BIGINT NOT NULL,
    "senderId" UUID NOT NULL,
    "senderDeviceId" UUID NOT NULL,
    "clientMessageId" VARCHAR(64) NOT NULL,
    "kind" "ChatMessageKind" NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "nonce" VARCHAR(40) NOT NULL,
    "replyToId" UUID,
    "mediaId" UUID,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessageKey" (
    "messageId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "globalSeq" BIGINT NOT NULL,
    "wrappedKey" VARCHAR(120) NOT NULL,
    "nonce" VARCHAR(40) NOT NULL,

    CONSTRAINT "ChatMessageKey_pkey" PRIMARY KEY ("messageId","deviceId")
);

-- CreateTable
CREATE TABLE "ChatEvent" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "globalSeq" BIGINT NOT NULL,
    "kind" "ChatEventKind" NOT NULL,
    "actorId" UUID NOT NULL,
    "messageId" UUID,
    "seq" BIGINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMedia" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "uploaderId" UUID NOT NULL,
    "kind" "ChatMessageKind" NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "chunkCount" INTEGER NOT NULL,
    "storage" VARCHAR(8) NOT NULL,
    "status" "ChatMediaStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ChatMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMediaChunk" (
    "mediaId" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "ChatMediaChunk_pkey" PRIMARY KEY ("mediaId","index")
);

-- CreateTable
CREATE TABLE "ChatReport" (
    "id" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "evidence" VARCHAR(4000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_groupId_key" ON "Conversation"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_directPairKey_key" ON "Conversation"("directPairKey");

-- CreateIndex
CREATE INDEX "Conversation_lastMessageAt_idx" ON "Conversation"("lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "ConversationMember_userId_idx" ON "ConversationMember"("userId");

-- CreateIndex
CREATE INDEX "ChatDevice_userId_revokedAt_idx" ON "ChatDevice"("userId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatDevice_userId_publicKey_key" ON "ChatDevice"("userId", "publicKey");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_globalSeq_key" ON "ChatMessage"("globalSeq");

-- CreateIndex
CREATE INDEX "ChatMessage_conversationId_globalSeq_idx" ON "ChatMessage"("conversationId", "globalSeq");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_conversationId_seq_key" ON "ChatMessage"("conversationId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_senderId_clientMessageId_key" ON "ChatMessage"("senderId", "clientMessageId");

-- CreateIndex
CREATE INDEX "ChatMessageKey_deviceId_globalSeq_idx" ON "ChatMessageKey"("deviceId", "globalSeq");

-- CreateIndex
CREATE UNIQUE INDEX "ChatEvent_globalSeq_key" ON "ChatEvent"("globalSeq");

-- CreateIndex
CREATE INDEX "ChatEvent_conversationId_globalSeq_idx" ON "ChatEvent"("conversationId", "globalSeq");

-- CreateIndex
CREATE INDEX "ChatMedia_conversationId_idx" ON "ChatMedia"("conversationId");

-- CreateIndex
CREATE INDEX "ChatMedia_status_createdAt_idx" ON "ChatMedia"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ChatReport_createdAt_idx" ON "ChatReport"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatReport_reporterId_messageId_key" ON "ChatReport"("reporterId", "messageId");

-- CreateIndex
CREATE INDEX "Transaction_entryGroupId_idx" ON "Transaction"("entryGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupInvitation_shortCode_key" ON "GroupInvitation"("shortCode");

-- CreateIndex
CREATE INDEX "PersonalExpenseLink_userId_settlementId_linkRole_idx" ON "PersonalExpenseLink"("userId", "settlementId", "linkRole");

-- AddForeignKey
ALTER TABLE "PersonalSyncPreference" ADD CONSTRAINT "PersonalSyncPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationMember" ADD CONSTRAINT "ConversationMember_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatDevice" ADD CONSTRAINT "ChatDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessageKey" ADD CONSTRAINT "ChatMessageKey_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatEvent" ADD CONSTRAINT "ChatEvent_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMediaChunk" ADD CONSTRAINT "ChatMediaChunk_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "ChatMedia"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Constraints Prisma cannot express (keep when editing these models)
-- ---------------------------------------------------------------------------

ALTER TABLE "Transaction" DROP CONSTRAINT "Transaction_type_shape_check";
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_type_shape_check" CHECK (
  CASE "type"
    WHEN 'EXPENSE' THEN "sourceAccountId" IS NOT NULL AND "destinationAccountId" IS NULL
      AND "categoryId" IS NOT NULL AND "adjustmentDirection" IS NULL AND "relatedTransactionId" IS NULL
    WHEN 'INCOME' THEN "destinationAccountId" IS NOT NULL AND "sourceAccountId" IS NULL
      AND "categoryId" IS NOT NULL AND "adjustmentDirection" IS NULL AND "relatedTransactionId" IS NULL
    WHEN 'TRANSFER' THEN "sourceAccountId" IS NOT NULL AND "destinationAccountId" IS NOT NULL
      AND "categoryId" IS NULL AND "adjustmentDirection" IS NULL AND "relatedTransactionId" IS NULL
    WHEN 'REFUND' THEN "destinationAccountId" IS NOT NULL AND "sourceAccountId" IS NULL
      AND "adjustmentDirection" IS NULL
    WHEN 'REIMBURSEMENT' THEN "destinationAccountId" IS NOT NULL AND "sourceAccountId" IS NULL
      AND "adjustmentDirection" IS NULL
    WHEN 'CASHBACK' THEN "destinationAccountId" IS NOT NULL AND "sourceAccountId" IS NULL
      AND "adjustmentDirection" IS NULL
    WHEN 'ADJUSTMENT' THEN "categoryId" IS NULL AND "relatedTransactionId" IS NULL
      AND (
        ("adjustmentDirection" = 'INCREASE' AND "destinationAccountId" IS NOT NULL AND "sourceAccountId" IS NULL)
        OR ("adjustmentDirection" = 'DECREASE' AND "sourceAccountId" IS NOT NULL AND "destinationAccountId" IS NULL)
      )
      AND "note" IS NOT NULL AND length(btrim("note")) > 0
    ELSE false
  END
);

ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_expected_reimbursement_check" CHECK (
  "expectedReimbursementMinor" IS NULL
  OR ("type" = 'EXPENSE' AND "expectedReimbursementMinor" > 0 AND "expectedReimbursementMinor" <= "amountMinor")
);

ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_cash_shape_check" CHECK (
  ("cashAmountMinor" IS NULL AND "cashPayerUserId" IS NULL AND "cashRecipientUserId" IS NULL)
  OR ("cashAmountMinor" > 0 AND ("cashPayerUserId" IS NOT NULL OR "cashRecipientUserId" IS NOT NULL))
);

ALTER TABLE "GroupInvitation" ADD CONSTRAINT "GroupInvitation_shortCode_check" CHECK (
  "shortCode" IS NULL OR "shortCode" ~ '^[A-HJ-NP-Z2-9]{8}$'
);

ALTER TABLE "ChatDevice" ADD CONSTRAINT "ChatDevice_publicKey_check" CHECK (length("publicKey") = 44);
ALTER TABLE "ChatMedia" ADD CONSTRAINT "ChatMedia_size_check" CHECK (
  "sizeBytes" > 0 AND "chunkCount" > 0 AND "storage" IN ('db', 's3')
);

-- One global order for chat messages and events (the device sync cursor).
CREATE SEQUENCE "chat_global_seq" AS BIGINT START 1;

-- Existing accounts that already carry a non-zero opening balance are treated
-- as set. Zero-balance accounts (e.g. the auto-created Cash account) may still
-- have theirs set once.
UPDATE "Account" SET "openingBalanceLockedAt" = CURRENT_TIMESTAMP WHERE "openingBalanceMinor" <> 0;
