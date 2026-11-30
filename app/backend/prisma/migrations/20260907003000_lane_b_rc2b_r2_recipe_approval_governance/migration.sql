-- SoftZeno Lane-B Recipe & F&B RC-2B-R2
-- Configurable business-scoped Recipe approval governance.

BEGIN;
-- Default is PERMISSION_ONLY so single-user/small-team clients are not forced
-- into segregation-of-duties, while larger clients can opt into independent approval.

CREATE TYPE "RecipeCostingApprovalMode" AS ENUM (
  'PERMISSION_ONLY',
  'INDEPENDENT_APPROVAL'
);

CREATE TABLE "RecipeCostingPolicy" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "approvalMode" "RecipeCostingApprovalMode" NOT NULL DEFAULT 'PERMISSION_ONLY',
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "RecipeCostingPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RecipeCostingPolicy_businessId_key"
  ON "RecipeCostingPolicy"("businessId");

CREATE INDEX "RecipeCostingPolicy_approvalMode_idx"
  ON "RecipeCostingPolicy"("approvalMode");

ALTER TABLE "RecipeCostingPolicy"
  ADD CONSTRAINT "RecipeCostingPolicy_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
