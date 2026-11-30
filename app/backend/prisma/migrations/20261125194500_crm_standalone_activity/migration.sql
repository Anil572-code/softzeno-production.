-- Candidate migration: new CRM records only. Do not deploy before validation and disposable DB rehearsal.
BEGIN;
CREATE TYPE "CrmStandaloneActivityKind" AS ENUM ('VISIT', 'PURCHASE');

CREATE TABLE "CrmStandaloneActivity" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "originalCustomerId" TEXT NOT NULL,
    "outletId" TEXT,
    "kind" "CrmStandaloneActivityKind" NOT NULL,
    "amount" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "sourceReference" TEXT,
    "requestId" TEXT NOT NULL,
    "note" TEXT,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedByUserId" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "CrmStandaloneActivity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CrmStandaloneActivity_businessId_requestId_key" ON "CrmStandaloneActivity"("businessId", "requestId");
CREATE UNIQUE INDEX "CrmStandaloneActivity_businessId_sourceReference_key" ON "CrmStandaloneActivity"("businessId", "sourceReference");
CREATE INDEX "CrmStandaloneActivity_businessId_customerId_createdAt_idx" ON "CrmStandaloneActivity"("businessId", "customerId", "createdAt");
CREATE INDEX "CrmStandaloneActivity_businessId_outletId_createdAt_idx" ON "CrmStandaloneActivity"("businessId", "outletId", "createdAt");
ALTER TABLE "CrmStandaloneActivity" ADD CONSTRAINT "CrmStandaloneActivity_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmStandaloneActivity" ADD CONSTRAINT "CrmStandaloneActivity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmStandaloneActivity" ADD CONSTRAINT "CrmStandaloneActivity_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CrmStandaloneActivity"
    ADD CONSTRAINT "crm_standalone_kind_amount_ref_check" CHECK (
       ("kind" = 'VISIT' AND "amount" IS NULL AND "sourceReference" IS NULL)
       OR ("kind" = 'PURCHASE' AND "amount" IS NOT NULL AND "amount" > 0 AND "sourceReference" IS NOT NULL AND length(btrim("sourceReference")) BETWEEN 1 AND 100)
    ),
    ADD CONSTRAINT "crm_standalone_currency_check" CHECK ("currency" = 'NPR'),
    ADD CONSTRAINT "crm_standalone_request_check" CHECK ("requestId" ~ '^[a-f0-9]{32}$'),
    ADD CONSTRAINT "crm_standalone_note_check" CHECK ("note" IS NULL OR length("note") <= 500),
    ADD CONSTRAINT "crm_standalone_void_check" CHECK (
       ("voidedAt" IS NULL AND "voidedByUserId" IS NULL AND "voidReason" IS NULL)
       OR ("voidedAt" IS NOT NULL AND "voidedByUserId" IS NOT NULL AND "voidReason" IS NOT NULL AND length(btrim("voidReason")) BETWEEN 1 AND 500 AND "voidedAt" >= "createdAt")
    );
COMMIT;
