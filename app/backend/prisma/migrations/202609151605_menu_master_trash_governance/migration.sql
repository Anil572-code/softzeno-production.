-- SoftZeno Lane-A MENU-FINAL-6
-- Safe shared-master Trash governance. Additive only; no destructive migration.
-- PostgreSQL DDL is wrapped explicitly so a failed deploy leaves no partial schema.

BEGIN;

ALTER TABLE "ProductionDepartment"
  ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "deletedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "deleteReason" TEXT;

ALTER TABLE "MenuCategory"
  ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "deletedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "deleteReason" TEXT;

ALTER TABLE "MenuType"
  ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "deletedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "deleteReason" TEXT;

ALTER TABLE "MenuItem"
  ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "deletedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "deleteReason" TEXT;

CREATE INDEX IF NOT EXISTS "ProductionDepartment_businessId_isDeleted_idx"
  ON "ProductionDepartment"("businessId", "isDeleted");
CREATE INDEX IF NOT EXISTS "MenuCategory_businessId_isDeleted_idx"
  ON "MenuCategory"("businessId", "isDeleted");
CREATE INDEX IF NOT EXISTS "MenuType_businessId_isDeleted_idx"
  ON "MenuType"("businessId", "isDeleted");
CREATE INDEX IF NOT EXISTS "MenuItem_businessId_isDeleted_idx"
  ON "MenuItem"("businessId", "isDeleted");

COMMIT;
