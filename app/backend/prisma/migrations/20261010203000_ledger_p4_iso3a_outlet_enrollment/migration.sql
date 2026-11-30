-- SoftZeno RMS Lane-C P4-ISO3A
-- Additive authority foundation only. Does NOT activate account filtering.
-- The only account-related DML creates evidence-backed enrollment rows.
-- No LedgerAccount, LedgerEntry, LedgerAccountOutletState, or source financial rows are updated.
BEGIN;

CREATE TABLE "LedgerAccountOutletEnrollment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "source" TEXT NOT NULL,
    "evidenceCount" INTEGER NOT NULL DEFAULT 0,
    "creditLimit" DECIMAL(18,2),
    "creditDays" INTEGER,
    "linkedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerAccountOutletEnrollment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LedgerAccountOutletEnrollment_status_check" CHECK ("status" IN ('ACTIVE','SUSPENDED')),
    CONSTRAINT "LedgerAccountOutletEnrollment_source_check" CHECK ("source" IN ('ENTRY_BACKED','MANUAL','PROCUREMENT','OPENED_IN_OUTLET')),
    CONSTRAINT "LedgerAccountOutletEnrollment_creditLimit_check" CHECK ("creditLimit" IS NULL OR "creditLimit" >= 0),
    CONSTRAINT "LedgerAccountOutletEnrollment_creditDays_check" CHECK ("creditDays" IS NULL OR "creditDays" BETWEEN 0 AND 3650),
    CONSTRAINT "LedgerAccountOutletEnrollment_evidenceCount_check" CHECK ("evidenceCount" >= 0)
);
CREATE UNIQUE INDEX "LedgerAccountOutletEnrollment_businessId_outletId_accountId_key"
 ON "LedgerAccountOutletEnrollment"("businessId", "outletId", "accountId");
CREATE INDEX "LedgerAccountOutletEnrollment_businessId_outletId_status_idx"
 ON "LedgerAccountOutletEnrollment"("businessId", "outletId", "status");
CREATE INDEX "LedgerAccountOutletEnrollment_businessId_accountId_idx"
 ON "LedgerAccountOutletEnrollment"("businessId", "accountId");
ALTER TABLE "LedgerAccountOutletEnrollment"
 ADD CONSTRAINT "LedgerAccountOutletEnrollment_accountId_fkey"
 FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LedgerAccountOutletEnrollment"
 ADD CONSTRAINT "LedgerAccountOutletEnrollment_outletId_fkey"
 FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Business boundary must be enforced even if data is inserted through SQL.
CREATE FUNCTION "softzeno_ledger_enrollment_business_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM "LedgerAccount" a
   JOIN "Outlet" o ON o."id" = NEW."outletId"
   WHERE a."id" = NEW."accountId"
     AND a."businessId" = NEW."businessId"
     AND o."businessId" = NEW."businessId"
 ) THEN
   RAISE EXCEPTION 'LEDGER_ENROLLMENT_BUSINESS_BOUNDARY_VIOLATION'
      USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER "LedgerEnrollmentBusinessGuard"
 BEFORE INSERT OR UPDATE OF "businessId", "outletId", "accountId"
 ON "LedgerAccountOutletEnrollment"
 FOR EACH ROW EXECUTE FUNCTION "softzeno_ledger_enrollment_business_guard"();

-- Fail closed on any existing attributed entry whose account/outlet businesses disagree.
DO $$ BEGIN
 IF EXISTS (
   SELECT 1 FROM "LedgerEntry" e
   LEFT JOIN "LedgerAccount" a ON a."id" = e."accountId"
   LEFT JOIN "Outlet" o ON o."id" = e."outletId"
   WHERE e."outletId" IS NOT NULL AND
     (a."id" IS NULL OR o."id" IS NULL OR
      a."businessId" <> e."businessId" OR o."businessId" <> e."businessId")
 ) THEN
   RAISE EXCEPTION 'LEDGER_P4_ISO3A_ENTRY_BUSINESS_INTEGRITY_FAILED';
 END IF;
END $$;

-- Only attributed, non-voided entry evidence. Legacy NULL outlet history is untouched.
-- Accounts with only zero-balance projection rows or unproven identity remain unassigned.
INSERT INTO "LedgerAccountOutletEnrollment"
 ("id", "businessId", "outletId", "accountId", "status", "source", "evidenceCount", "createdAt", "updatedAt")
SELECT
  'enr_' || md5(e."businessId" || ':' || e."outletId" || ':' || e."accountId"),
  e."businessId", e."outletId", e."accountId", 'ACTIVE', 'ENTRY_BACKED',
  COUNT(*)::integer, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "LedgerEntry" e
INNER JOIN "LedgerAccount" a ON a."id" = e."accountId" AND a."businessId" = e."businessId"
INNER JOIN "Outlet" o ON o."id" = e."outletId" AND o."businessId" = e."businessId"
WHERE e."outletId" IS NOT NULL AND e."isVoided" = false
GROUP BY e."businessId", e."outletId", e."accountId";
COMMIT;
