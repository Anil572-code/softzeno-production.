BEGIN;

CREATE TYPE "IrdTaxPeriodStatus" AS ENUM ('OPEN', 'CLOSED', 'FILED');

CREATE TYPE "IrdTaxPeriodEventAction" AS ENUM (
  'CREATED',
  'CLOSED',
  'REOPENED',
  'FILED'
);

CREATE TABLE "IrdTaxPeriod" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "fiscalYearId" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "startsOn" VARCHAR(10) NOT NULL,
  "endsOn" VARCHAR(10) NOT NULL,
  "status" "IrdTaxPeriodStatus" NOT NULL DEFAULT 'OPEN',
  "amendmentVersion" INTEGER NOT NULL DEFAULT 0,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "openedByUserId" TEXT,
  "closedAt" TIMESTAMP(3),
  "closedByUserId" TEXT,
  "closeReason" TEXT,
  "reopenedAt" TIMESTAMP(3),
  "reopenedByUserId" TEXT,
  "reopenReason" TEXT,
  "filedAt" TIMESTAMP(3),
  "filedByUserId" TEXT,
  "filingReference" TEXT,
  "filingEvidenceNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "IrdTaxPeriod_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IrdTaxPeriodEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "taxPeriodId" TEXT NOT NULL,
  "action" "IrdTaxPeriodEventAction" NOT NULL,
  "actorUserId" TEXT,
  "actorEmail" TEXT,
  "actorRole" TEXT,
  "reason" TEXT,
  "reference" TEXT,
  "statusBefore" "IrdTaxPeriodStatus",
  "statusAfter" "IrdTaxPeriodStatus" NOT NULL,
  "amendmentVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "IrdTaxPeriodEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IrdTaxPeriod_businessId_periodKey_key"
  ON "IrdTaxPeriod"("businessId", "periodKey");

CREATE INDEX "IrdTaxPeriod_businessId_status_idx"
  ON "IrdTaxPeriod"("businessId", "status");

CREATE INDEX "IrdTaxPeriod_fiscalYearId_startsOn_endsOn_idx"
  ON "IrdTaxPeriod"("fiscalYearId", "startsOn", "endsOn");

CREATE INDEX "IrdTaxPeriodEvent_businessId_createdAt_idx"
  ON "IrdTaxPeriodEvent"("businessId", "createdAt");

CREATE INDEX "IrdTaxPeriodEvent_taxPeriodId_createdAt_idx"
  ON "IrdTaxPeriodEvent"("taxPeriodId", "createdAt");

ALTER TABLE "IrdTaxPeriod"
  ADD CONSTRAINT "IrdTaxPeriod_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "IrdTaxPeriod"
  ADD CONSTRAINT "IrdTaxPeriod_fiscalYearId_fkey"
  FOREIGN KEY ("fiscalYearId")
  REFERENCES "FiscalYear"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "IrdTaxPeriodEvent"
  ADD CONSTRAINT "IrdTaxPeriodEvent_businessId_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "IrdTaxPeriodEvent"
  ADD CONSTRAINT "IrdTaxPeriodEvent_taxPeriodId_fkey"
  FOREIGN KEY ("taxPeriodId")
  REFERENCES "IrdTaxPeriod"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

COMMIT;