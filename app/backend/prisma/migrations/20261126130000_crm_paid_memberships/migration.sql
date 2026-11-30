BEGIN;
CREATE TABLE "CrmMembershipPlan" (
 "id" TEXT NOT NULL,
 "businessId" TEXT NOT NULL,
 "name" TEXT NOT NULL,
 "nameKey" TEXT NOT NULL,
 "price" DECIMAL(14,2) NOT NULL,
 "durationDays" INTEGER NOT NULL,
 "active" BOOLEAN NOT NULL DEFAULT true,
 "createdByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "retiredAt" TIMESTAMP(3),
 "retiredByUserId" TEXT,
 CONSTRAINT "CrmMembershipPlan_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "crm_membership_plan_terms_check" CHECK (length(btrim("name")) BETWEEN 1 AND 80 AND length(btrim("nameKey")) > 0 AND "price" > 0 AND "durationDays" BETWEEN 1 AND 3660),
 CONSTRAINT "crm_membership_plan_retired_check" CHECK (("active" AND "retiredAt" IS NULL AND "retiredByUserId" IS NULL) OR (NOT "active" AND "retiredAt" IS NOT NULL AND "retiredByUserId" IS NOT NULL))
);
CREATE TABLE "CrmMembershipPeriod" (
 "id" TEXT NOT NULL,
 "businessId" TEXT NOT NULL,
 "customerId" TEXT NOT NULL,
 "originalCustomerId" TEXT NOT NULL,
 "planId" TEXT NOT NULL,
 "planName" TEXT NOT NULL,
 "durationDays" INTEGER NOT NULL,
 "amount" DECIMAL(14,2) NOT NULL,
 "currency" TEXT NOT NULL DEFAULT 'NPR',
 "paymentMethod" TEXT NOT NULL,
 "receiptReference" TEXT NOT NULL,
 "requestId" TEXT NOT NULL,
 "startsAt" TIMESTAMP(3) NOT NULL,
 "endsAt" TIMESTAMP(3) NOT NULL,
 "actorUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "cancelledAt" TIMESTAMP(3),
 "cancelledByUserId" TEXT,
 "cancellationReason" TEXT,
 CONSTRAINT "CrmMembershipPeriod_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "crm_membership_period_terms_check" CHECK ("amount" > 0 AND "currency" = 'NPR' AND "paymentMethod" IN ('CASH','BANK','QR') AND "durationDays" BETWEEN 1 AND 3660 AND "endsAt" - "startsAt" = "durationDays" * INTERVAL '1 day' AND length(btrim("receiptReference")) BETWEEN 1 AND 100 AND "requestId" ~ '^[a-f0-9]{32}$'),
 CONSTRAINT "crm_membership_period_cancel_check" CHECK (("cancelledAt" IS NULL AND "cancelledByUserId" IS NULL AND "cancellationReason" IS NULL) OR ("cancelledAt" IS NOT NULL AND "cancelledByUserId" IS NOT NULL AND "cancellationReason" IS NOT NULL AND length(btrim("cancellationReason")) BETWEEN 1 AND 500))
);
CREATE UNIQUE INDEX "CrmMembershipPlan_businessId_nameKey_key" ON "CrmMembershipPlan"("businessId", "nameKey");
CREATE INDEX "CrmMembershipPlan_businessId_active_idx" ON "CrmMembershipPlan"("businessId", "active");
CREATE UNIQUE INDEX "CrmMembershipPeriod_businessId_requestId_key" ON "CrmMembershipPeriod"("businessId", "requestId");
CREATE UNIQUE INDEX "CrmMembershipPeriod_businessId_receiptReference_key" ON "CrmMembershipPeriod"("businessId", "receiptReference");
CREATE INDEX "CrmMembershipPeriod_businessId_customerId_endsAt_idx" ON "CrmMembershipPeriod"("businessId", "customerId", "endsAt");
CREATE INDEX "CrmMembershipPeriod_planId_idx" ON "CrmMembershipPeriod"("planId");
ALTER TABLE "CrmMembershipPlan" ADD CONSTRAINT "CrmMembershipPlan_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmMembershipPeriod" ADD CONSTRAINT "CrmMembershipPeriod_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmMembershipPeriod" ADD CONSTRAINT "CrmMembershipPeriod_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmMembershipPeriod" ADD CONSTRAINT "CrmMembershipPeriod_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CrmMembershipPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Enforce cross-business consistency without altering existing shared tables.
CREATE FUNCTION crm_membership_period_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Customer" WHERE "id"=NEW."customerId" AND "businessId"=NEW."businessId") OR NOT EXISTS (SELECT 1 FROM "Customer" WHERE "id"=NEW."originalCustomerId" AND "businessId"=NEW."businessId") OR NOT EXISTS (SELECT 1 FROM "CrmMembershipPlan" WHERE "id"=NEW."planId" AND "businessId"=NEW."businessId" AND "name"=NEW."planName" AND "price"=NEW."amount" AND "durationDays"=NEW."durationDays") THEN
  RAISE EXCEPTION 'Membership scope or plan snapshot mismatch' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER crm_membership_period_scope BEFORE INSERT OR UPDATE ON "CrmMembershipPeriod" FOR EACH ROW EXECUTE FUNCTION crm_membership_period_scope_guard();
COMMIT;
