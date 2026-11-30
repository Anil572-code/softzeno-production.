BEGIN;
ALTER TABLE "CrmMembershipPlan" ADD COLUMN "includedUses" INTEGER;
ALTER TABLE "CrmMembershipPeriod" ADD COLUMN "includedUses" INTEGER;
ALTER TABLE "CrmMembershipPlan" ADD CONSTRAINT "crm_membership_plan_uses_check" CHECK ("includedUses" IS NULL OR "includedUses" BETWEEN 1 AND 10000);
ALTER TABLE "CrmMembershipPeriod" ADD CONSTRAINT "crm_membership_period_uses_check" CHECK ("includedUses" IS NULL OR "includedUses" BETWEEN 1 AND 10000);
CREATE TABLE "CrmMembershipUsage" (
 "id" TEXT NOT NULL,
 "periodId" TEXT NOT NULL,
 "requestId" TEXT NOT NULL,
 "actorUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "voidedAt" TIMESTAMP(3),
 "voidedByUserId" TEXT,
 "voidReason" TEXT,
 CONSTRAINT "CrmMembershipUsage_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "CrmMembershipUsage_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "CrmMembershipPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "crm_membership_usage_request_check" CHECK ("requestId" ~ '^[a-f0-9]{32}$' AND length(btrim("actorUserId")) > 0),
 CONSTRAINT "crm_membership_usage_void_check" CHECK (("voidedAt" IS NULL AND "voidedByUserId" IS NULL AND "voidReason" IS NULL) OR ("voidedAt" IS NOT NULL AND "voidedAt" >= "createdAt" AND "voidedByUserId" IS NOT NULL AND length(btrim("voidedByUserId")) > 0 AND "voidReason" IS NOT NULL AND length(btrim("voidReason")) BETWEEN 1 AND 500))
);
CREATE UNIQUE INDEX "CrmMembershipUsage_periodId_requestId_key" ON "CrmMembershipUsage"("periodId", "requestId");
CREATE INDEX "CrmMembershipUsage_periodId_voidedAt_createdAt_idx" ON "CrmMembershipUsage"("periodId", "voidedAt", "createdAt");
COMMIT;
