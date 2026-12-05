-- "Other" is no longer a default: people create their own categories, so every
-- entry gets a meaningful one. Archived, not deleted, so any existing
-- transactions and analytics that use it keep working.
UPDATE "Category" SET "isArchived" = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE "isSystem" AND "systemKey" IN ('expense.other', 'income.other');
