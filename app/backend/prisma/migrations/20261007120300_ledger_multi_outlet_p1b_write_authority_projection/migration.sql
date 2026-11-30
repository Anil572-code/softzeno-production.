BEGIN;

CREATE TABLE "LedgerAccountOutletState" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "currentBalance" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "LedgerAccountOutletState_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LedgerAccountOutletState_businessId_outletId_accountId_key"
  ON "LedgerAccountOutletState"("businessId", "outletId", "accountId");

CREATE INDEX "LedgerAccountOutletState_businessId_idx"
  ON "LedgerAccountOutletState"("businessId");

CREATE INDEX "LedgerAccountOutletState_outletId_idx"
  ON "LedgerAccountOutletState"("outletId");

CREATE INDEX "LedgerAccountOutletState_accountId_idx"
  ON "LedgerAccountOutletState"("accountId");

CREATE INDEX "LedgerAccountOutletState_businessId_outletId_idx"
  ON "LedgerAccountOutletState"("businessId", "outletId");

ALTER TABLE "LedgerAccountOutletState"
  ADD CONSTRAINT "LedgerAccountOutletState_accountId_fkey"
  FOREIGN KEY ("accountId")
  REFERENCES "LedgerAccount"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "LedgerAccountOutletState"
  ADD CONSTRAINT "LedgerAccountOutletState_outletId_fkey"
  FOREIGN KEY ("outletId")
  REFERENCES "Outlet"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

-- P1A already established deterministic outlet attribution on historical LedgerEntry rows.
-- P1B projects only those attributed rows. Legacy-unscoped rows remain untouched.
INSERT INTO "LedgerAccountOutletState" (
  "id",
  "businessId",
  "outletId",
  "accountId",
  "currentBalance",
  "version",
  "createdAt",
  "updatedAt"
)
SELECT
  'loas_' || md5(
    e."businessId" || ':' || e."outletId" || ':' || e."accountId"
  ),
  e."businessId",
  e."outletId",
  e."accountId",
  SUM(e."debitAmount" - e."creditAmount"),
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "LedgerEntry" e
WHERE e."outletId" IS NOT NULL
GROUP BY e."businessId", e."outletId", e."accountId";

COMMIT;
