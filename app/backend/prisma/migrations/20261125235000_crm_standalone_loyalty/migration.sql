-- Add a distinct ledger source and persist the owner's points selection for idempotent retries.
BEGIN;
ALTER TYPE "LoyaltySourceType" ADD VALUE 'CRM_STANDALONE';
ALTER TABLE "CrmStandaloneActivity" ADD COLUMN "loyaltyRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CrmStandaloneActivity" ADD CONSTRAINT "crm_standalone_loyalty_purchase_check" CHECK (NOT "loyaltyRequested" OR "kind" = 'PURCHASE');
COMMIT;
