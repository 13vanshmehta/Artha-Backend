-- CreateEnum
CREATE TYPE "ConnectionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConnectionRequestPolicy" AS ENUM ('EVERYONE', 'MUTUAL_CONNECTIONS', 'NOBODY');

-- CreateEnum
CREATE TYPE "ConnectionPolicy" AS ENUM ('CONNECTIONS_ONLY', 'ANYONE');

-- CreateEnum
CREATE TYPE "GroupCategory" AS ENUM ('TRIP', 'HOME', 'COUPLE', 'EVENT', 'PROJECT', 'FRIENDS', 'OTHER');

-- CreateEnum
CREATE TYPE "GroupMemberStatus" AS ENUM ('ACTIVE', 'LEFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "InvitationChannel" AS ENUM ('IN_APP', 'LINK', 'EMAIL', 'PHONE');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SharedExpenseContext" AS ENUM ('GROUP', 'DIRECT');

-- CreateEnum
CREATE TYPE "SplitMethod" AS ENUM ('EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES', 'ADJUSTMENT', 'ITEMIZED');

-- CreateEnum
CREATE TYPE "AdditionalChargeAllocation" AS ENUM ('PROPORTIONAL', 'EQUAL', 'EXPLICIT');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('COMPLETED', 'REVERSED');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('EXPENSE_POSTING', 'EXPENSE_REVERSAL', 'EXPENSE_REPLACEMENT', 'SETTLEMENT_POSTING', 'SETTLEMENT_REVERSAL');

-- CreateEnum
CREATE TYPE "ActivityEventType" AS ENUM ('GROUP_CREATED', 'GROUP_UPDATED', 'GROUP_ARCHIVED', 'GROUP_RESTORED', 'GROUP_OWNERSHIP_TRANSFERRED', 'MEMBER_ADDED', 'MEMBER_LEFT', 'MEMBER_REMOVED', 'MEMBER_ROLE_CHANGED', 'INVITATION_SENT', 'INVITATION_ACCEPTED', 'INVITATION_REVOKED', 'GUEST_CLAIMED', 'CONNECTION_REQUESTED', 'CONNECTION_ACCEPTED', 'EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED', 'EXPENSE_RESTORED', 'SETTLEMENT_CREATED', 'SETTLEMENT_REVERSED', 'COMMENT_ADDED', 'PAYMENT_REMINDER_SENT');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('CONNECTION_REQUEST', 'CONNECTION_ACCEPTED', 'GROUP_INVITATION', 'GROUP_MEMBER_ADDED', 'EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED', 'SETTLEMENT_CREATED', 'SETTLEMENT_REVERSED', 'EXPENSE_COMMENT', 'PAYMENT_REMINDER', 'RECURRING_EXPENSE_CREATED');

-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "RecurringStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'INVALID');

-- CreateEnum
CREATE TYPE "PersonalLinkRole" AS ENUM ('OUTFLOW_PAID', 'PERSONAL_SHARE', 'SETTLEMENT_PAID', 'SETTLEMENT_RECEIVED');

-- DropForeignKey
ALTER TABLE "ExpenseGroup" DROP CONSTRAINT "ExpenseGroup_createdById_fkey";

-- DropForeignKey
ALTER TABLE "ExpenseGroupMember" DROP CONSTRAINT "ExpenseGroupMember_userId_fkey";

-- DropIndex
DROP INDEX "ExpenseGroupMember_userId_idx";

-- AlterTable
ALTER TABLE "ExpenseGroup" ADD COLUMN     "allowMemberExpenseEdit" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "allowMemberInvites" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "archivedAt" TIMESTAMPTZ(3),
ADD COLUMN     "category" "GroupCategory" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "deletedAt" TIMESTAMPTZ(3),
ADD COLUMN     "description" VARCHAR(300),
ADD COLUMN     "imageUrl" VARCHAR(500),
ADD COLUMN     "isArchived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "simplifyDebts" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "name" SET DATA TYPE VARCHAR(80),
ALTER COLUMN "currency" SET DATA TYPE CHAR(3),
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3),
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "ExpenseGroupMember" ADD COLUMN     "leftAt" TIMESTAMPTZ(3),
ADD COLUMN     "removedById" UUID,
ADD COLUMN     "status" "GroupMemberStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "bio" VARCHAR(200),
ADD COLUMN     "normalizedUsername" VARCHAR(30),
ADD COLUMN     "username" VARCHAR(30),
ADD COLUMN     "usernameUpdatedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "UserPrivacyPreference" (
    "userId" UUID NOT NULL,
    "discoverableByUsername" BOOLEAN NOT NULL DEFAULT true,
    "discoverableByDisplayName" BOOLEAN NOT NULL DEFAULT true,
    "discoverableByEmail" BOOLEAN NOT NULL DEFAULT false,
    "discoverableByPhone" BOOLEAN NOT NULL DEFAULT false,
    "connectionRequestPolicy" "ConnectionRequestPolicy" NOT NULL DEFAULT 'EVERYONE',
    "allowDirectExpensesFrom" "ConnectionPolicy" NOT NULL DEFAULT 'CONNECTIONS_ONLY',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UserPrivacyPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UserConnection" (
    "id" UUID NOT NULL,
    "userLowId" UUID NOT NULL,
    "userHighId" UUID NOT NULL,
    "requesterId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "status" "ConnectionStatus" NOT NULL DEFAULT 'PENDING',
    "respondedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UserConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserBlock" (
    "id" UUID NOT NULL,
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "reason" VARCHAR(200),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestIdentity" (
    "id" UUID NOT NULL,
    "groupId" UUID,
    "createdById" UUID NOT NULL,
    "displayName" VARCHAR(80) NOT NULL,
    "email" VARCHAR(255),
    "normalizedEmail" VARCHAR(255),
    "phoneNumber" VARCHAR(32),
    "claimedByUserId" UUID,
    "claimedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GuestIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupInvitation" (
    "id" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "inviterId" UUID NOT NULL,
    "inviteeUserId" UUID,
    "guestIdentityId" UUID,
    "inviteeEmail" VARCHAR(255),
    "normalizedInviteeEmail" VARCHAR(255),
    "inviteePhone" VARCHAR(32),
    "channel" "InvitationChannel" NOT NULL DEFAULT 'IN_APP',
    "role" "GroupRole" NOT NULL DEFAULT 'MEMBER',
    "tokenHash" CHAR(64),
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "maxUses" INTEGER NOT NULL DEFAULT 1,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "respondedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GroupInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SharedExpense" (
    "id" UUID NOT NULL,
    "context" "SharedExpenseContext" NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "createdById" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "notes" VARCHAR(1000),
    "totalAmountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expenseDate" TIMESTAMPTZ(3) NOT NULL,
    "categoryKey" VARCHAR(64),
    "splitMethod" "SplitMethod" NOT NULL,
    "additionalChargeAllocation" "AdditionalChargeAllocation" NOT NULL DEFAULT 'PROPORTIONAL',
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "tipMinor" BIGINT NOT NULL DEFAULT 0,
    "serviceChargeMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "recurringExpenseId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SharedExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpensePayer" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "userId" UUID,
    "guestIdentityId" UUID,
    "participantKey" VARCHAR(40) NOT NULL,
    "paidAmountMinor" BIGINT NOT NULL,

    CONSTRAINT "ExpensePayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseSplit" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "userId" UUID,
    "guestIdentityId" UUID,
    "participantKey" VARCHAR(40) NOT NULL,
    "owedAmountMinor" BIGINT NOT NULL,
    "exactAmountMinor" BIGINT,
    "percentageScaled" INTEGER,
    "shares" INTEGER,
    "adjustmentMinor" BIGINT,

    CONSTRAINT "ExpenseSplit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseItem" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "totalPriceMinor" BIGINT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ExpenseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseItemAllocation" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "userId" UUID,
    "guestIdentityId" UUID,
    "participantKey" VARCHAR(40) NOT NULL,
    "shares" INTEGER NOT NULL DEFAULT 1,
    "allocatedMinor" BIGINT NOT NULL,

    CONSTRAINT "ExpenseItemAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseAttachment" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseComment" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" UUID NOT NULL,
    "context" "SharedExpenseContext" NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "payerUserId" UUID,
    "payerGuestId" UUID,
    "payerKey" VARCHAR(40) NOT NULL,
    "recipientUserId" UUID,
    "recipientGuestId" UUID,
    "recipientKey" VARCHAR(40) NOT NULL,
    "createdById" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'OTHER',
    "notes" VARCHAR(500),
    "proofStorageKey" VARCHAR(500),
    "status" "SettlementStatus" NOT NULL DEFAULT 'COMPLETED',
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversalReason" VARCHAR(300),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollaborativeLedgerEntry" (
    "id" UUID NOT NULL,
    "entryType" "LedgerEntryType" NOT NULL,
    "context" "SharedExpenseContext" NOT NULL,
    "contextKey" VARCHAR(90) NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "expenseId" UUID,
    "settlementId" UUID,
    "actorId" UUID NOT NULL,
    "userId" UUID,
    "guestIdentityId" UUID,
    "participantKey" VARCHAR(40) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "deltaMinor" BIGINT NOT NULL,
    "idempotencyKey" VARCHAR(120),
    "auditRef" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CollaborativeLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceProjection" (
    "id" UUID NOT NULL,
    "context" "SharedExpenseContext" NOT NULL,
    "contextKey" VARCHAR(90) NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "userId" UUID,
    "guestIdentityId" UUID,
    "participantKey" VARCHAR(40) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "netBalanceMinor" BIGINT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BalanceProjection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEvent" (
    "id" UUID NOT NULL,
    "eventType" "ActivityEventType" NOT NULL,
    "actorId" UUID NOT NULL,
    "groupId" UUID,
    "expenseId" UUID,
    "settlementId" UUID,
    "targetUserId" UUID,
    "summary" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(140) NOT NULL,
    "body" VARCHAR(400) NOT NULL,
    "deepLink" VARCHAR(255),
    "dedupeKey" VARCHAR(160),
    "metadata" JSONB,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" UUID NOT NULL,
    "inAppEnabled" BOOLEAN NOT NULL DEFAULT true,
    "emailExpenses" BOOLEAN NOT NULL DEFAULT true,
    "emailSettlements" BOOLEAN NOT NULL DEFAULT true,
    "emailInvitations" BOOLEAN NOT NULL DEFAULT true,
    "emailReminders" BOOLEAN NOT NULL DEFAULT true,
    "emailConnections" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" UUID NOT NULL,
    "context" "SharedExpenseContext" NOT NULL,
    "groupId" UUID,
    "directPairKey" VARCHAR(80),
    "createdById" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "totalAmountMinor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "categoryKey" VARCHAR(64),
    "splitMethod" "SplitMethod" NOT NULL,
    "frequency" "RecurrenceFrequency" NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3),
    "nextExecutionAt" TIMESTAMPTZ(3) NOT NULL,
    "lastExecutedAt" TIMESTAMPTZ(3),
    "status" "RecurringStatus" NOT NULL DEFAULT 'ACTIVE',
    "templatePayload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalExpenseLink" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "sharedExpenseId" UUID,
    "settlementId" UUID,
    "linkRole" "PersonalLinkRole" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalExpenseLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "operation" VARCHAR(80) NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseBody" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserConnection_requesterId_status_idx" ON "UserConnection"("requesterId", "status");

-- CreateIndex
CREATE INDEX "UserConnection_recipientId_status_idx" ON "UserConnection"("recipientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "UserConnection_userLowId_userHighId_key" ON "UserConnection"("userLowId", "userHighId");

-- CreateIndex
CREATE INDEX "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");

-- CreateIndex
CREATE UNIQUE INDEX "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");

-- CreateIndex
CREATE INDEX "GuestIdentity_groupId_idx" ON "GuestIdentity"("groupId");

-- CreateIndex
CREATE INDEX "GuestIdentity_normalizedEmail_idx" ON "GuestIdentity"("normalizedEmail");

-- CreateIndex
CREATE INDEX "GuestIdentity_claimedByUserId_idx" ON "GuestIdentity"("claimedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupInvitation_tokenHash_key" ON "GroupInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "GroupInvitation_groupId_status_idx" ON "GroupInvitation"("groupId", "status");

-- CreateIndex
CREATE INDEX "GroupInvitation_inviteeUserId_status_idx" ON "GroupInvitation"("inviteeUserId", "status");

-- CreateIndex
CREATE INDEX "GroupInvitation_normalizedInviteeEmail_status_idx" ON "GroupInvitation"("normalizedInviteeEmail", "status");

-- CreateIndex
CREATE INDEX "GroupInvitation_expiresAt_idx" ON "GroupInvitation"("expiresAt");

-- CreateIndex
CREATE INDEX "SharedExpense_groupId_isDeleted_expenseDate_idx" ON "SharedExpense"("groupId", "isDeleted", "expenseDate" DESC);

-- CreateIndex
CREATE INDEX "SharedExpense_directPairKey_isDeleted_expenseDate_idx" ON "SharedExpense"("directPairKey", "isDeleted", "expenseDate" DESC);

-- CreateIndex
CREATE INDEX "SharedExpense_createdById_expenseDate_idx" ON "SharedExpense"("createdById", "expenseDate" DESC);

-- CreateIndex
CREATE INDEX "ExpensePayer_userId_idx" ON "ExpensePayer"("userId");

-- CreateIndex
CREATE INDEX "ExpensePayer_guestIdentityId_idx" ON "ExpensePayer"("guestIdentityId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpensePayer_expenseId_participantKey_key" ON "ExpensePayer"("expenseId", "participantKey");

-- CreateIndex
CREATE INDEX "ExpenseSplit_userId_idx" ON "ExpenseSplit"("userId");

-- CreateIndex
CREATE INDEX "ExpenseSplit_guestIdentityId_idx" ON "ExpenseSplit"("guestIdentityId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSplit_expenseId_participantKey_key" ON "ExpenseSplit"("expenseId", "participantKey");

-- CreateIndex
CREATE INDEX "ExpenseItem_expenseId_sortOrder_idx" ON "ExpenseItem"("expenseId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseItemAllocation_itemId_participantKey_key" ON "ExpenseItemAllocation"("itemId", "participantKey");

-- CreateIndex
CREATE INDEX "ExpenseAttachment_expenseId_idx" ON "ExpenseAttachment"("expenseId");

-- CreateIndex
CREATE INDEX "ExpenseComment_expenseId_createdAt_idx" ON "ExpenseComment"("expenseId", "createdAt");

-- CreateIndex
CREATE INDEX "Settlement_groupId_settledAt_idx" ON "Settlement"("groupId", "settledAt" DESC);

-- CreateIndex
CREATE INDEX "Settlement_directPairKey_settledAt_idx" ON "Settlement"("directPairKey", "settledAt" DESC);

-- CreateIndex
CREATE INDEX "Settlement_payerUserId_idx" ON "Settlement"("payerUserId");

-- CreateIndex
CREATE INDEX "Settlement_recipientUserId_idx" ON "Settlement"("recipientUserId");

-- CreateIndex
CREATE INDEX "CollaborativeLedgerEntry_contextKey_currency_participantKey_idx" ON "CollaborativeLedgerEntry"("contextKey", "currency", "participantKey");

-- CreateIndex
CREATE INDEX "CollaborativeLedgerEntry_participantKey_currency_idx" ON "CollaborativeLedgerEntry"("participantKey", "currency");

-- CreateIndex
CREATE INDEX "CollaborativeLedgerEntry_expenseId_idx" ON "CollaborativeLedgerEntry"("expenseId");

-- CreateIndex
CREATE INDEX "CollaborativeLedgerEntry_settlementId_idx" ON "CollaborativeLedgerEntry"("settlementId");

-- CreateIndex
CREATE INDEX "BalanceProjection_participantKey_currency_idx" ON "BalanceProjection"("participantKey", "currency");

-- CreateIndex
CREATE INDEX "BalanceProjection_groupId_currency_idx" ON "BalanceProjection"("groupId", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceProjection_contextKey_currency_participantKey_key" ON "BalanceProjection"("contextKey", "currency", "participantKey");

-- CreateIndex
CREATE INDEX "ActivityEvent_groupId_createdAt_idx" ON "ActivityEvent"("groupId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ActivityEvent_actorId_createdAt_idx" ON "ActivityEvent"("actorId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ActivityEvent_targetUserId_createdAt_idx" ON "ActivityEvent"("targetUserId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "RecurringExpense_status_nextExecutionAt_idx" ON "RecurringExpense"("status", "nextExecutionAt");

-- CreateIndex
CREATE INDEX "RecurringExpense_groupId_idx" ON "RecurringExpense"("groupId");

-- CreateIndex
CREATE INDEX "PersonalExpenseLink_sharedExpenseId_idx" ON "PersonalExpenseLink"("sharedExpenseId");

-- CreateIndex
CREATE INDEX "PersonalExpenseLink_settlementId_idx" ON "PersonalExpenseLink"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalExpenseLink_userId_transactionId_key" ON "PersonalExpenseLink"("userId", "transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalExpenseLink_userId_sharedExpenseId_linkRole_key" ON "PersonalExpenseLink"("userId", "sharedExpenseId", "linkRole");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalExpenseLink_userId_settlementId_linkRole_key" ON "PersonalExpenseLink"("userId", "settlementId", "linkRole");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_userId_operation_idempotencyKey_key" ON "IdempotencyRecord"("userId", "operation", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ExpenseGroup_isArchived_deletedAt_idx" ON "ExpenseGroup"("isArchived", "deletedAt");

-- CreateIndex
CREATE INDEX "ExpenseGroupMember_userId_status_idx" ON "ExpenseGroupMember"("userId", "status");

-- CreateIndex
CREATE INDEX "ExpenseGroupMember_groupId_status_idx" ON "ExpenseGroupMember"("groupId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "User_normalizedUsername_key" ON "User"("normalizedUsername");

-- CreateIndex
CREATE INDEX "User_displayName_idx" ON "User"("displayName");

-- CreateIndex
CREATE INDEX "User_phoneNumber_idx" ON "User"("phoneNumber");

-- AddForeignKey
ALTER TABLE "ExpenseGroup" ADD CONSTRAINT "ExpenseGroup_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseGroupMember" ADD CONSTRAINT "ExpenseGroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPrivacyPreference" ADD CONSTRAINT "UserPrivacyPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserConnection" ADD CONSTRAINT "UserConnection_userLowId_fkey" FOREIGN KEY ("userLowId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserConnection" ADD CONSTRAINT "UserConnection_userHighId_fkey" FOREIGN KEY ("userHighId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestIdentity" ADD CONSTRAINT "GuestIdentity_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupInvitation" ADD CONSTRAINT "GroupInvitation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharedExpense" ADD CONSTRAINT "SharedExpense_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpensePayer" ADD CONSTRAINT "ExpensePayer_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SharedExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseSplit" ADD CONSTRAINT "ExpenseSplit_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SharedExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SharedExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseItemAllocation" ADD CONSTRAINT "ExpenseItemAllocation_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ExpenseItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseAttachment" ADD CONSTRAINT "ExpenseAttachment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SharedExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseComment" ADD CONSTRAINT "ExpenseComment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "SharedExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ExpenseGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Release 2 Integrity & Invariant Check Constraints
ALTER TABLE "UserConnection"
  ADD CONSTRAINT "UserConnection_canonical_pair_chk" CHECK ("userLowId" < "userHighId");

ALTER TABLE "UserBlock"
  ADD CONSTRAINT "UserBlock_not_self_chk" CHECK ("blockerId" <> "blockedId");

ALTER TABLE "ExpenseGroup"
  ADD CONSTRAINT "ExpenseGroup_currency_chk" CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "SharedExpense"
  ADD CONSTRAINT "SharedExpense_positive_total_chk" CHECK ("totalAmountMinor" > 0),
  ADD CONSTRAINT "SharedExpense_currency_chk" CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "ExpensePayer"
  ADD CONSTRAINT "ExpensePayer_positive_paid_chk" CHECK ("paidAmountMinor" > 0),
  ADD CONSTRAINT "ExpensePayer_participant_xor_chk" CHECK ((("userId" IS NOT NULL)::int + ("guestIdentityId" IS NOT NULL)::int) = 1);

ALTER TABLE "ExpenseSplit"
  ADD CONSTRAINT "ExpenseSplit_nonneg_owed_chk" CHECK ("owedAmountMinor" >= 0),
  ADD CONSTRAINT "ExpenseSplit_participant_xor_chk" CHECK ((("userId" IS NOT NULL)::int + ("guestIdentityId" IS NOT NULL)::int) = 1);

ALTER TABLE "ExpenseItemAllocation"
  ADD CONSTRAINT "ExpenseItemAllocation_nonneg_chk" CHECK ("allocatedMinor" >= 0),
  ADD CONSTRAINT "ExpenseItemAllocation_participant_xor_chk" CHECK ((("userId" IS NOT NULL)::int + ("guestIdentityId" IS NOT NULL)::int) = 1);

ALTER TABLE "Settlement"
  ADD CONSTRAINT "Settlement_positive_amount_chk" CHECK ("amountMinor" > 0),
  ADD CONSTRAINT "Settlement_distinct_parties_chk" CHECK ("payerKey" <> "recipientKey"),
  ADD CONSTRAINT "Settlement_currency_chk" CHECK ("currency" ~ '^[A-Z]{3}$');
