-- SoftZeno Lane-B RC-3A
-- Multi-Outlet Recipe + Cost Isolation Governance
--
-- This migration introduces explicit Menu Item -> Outlet assignment.
-- It intentionally DOES NOT touch inventory stock balances, movements,
-- batches, reservations, weighted cost, purchase quantities, or consumption.
--
-- Existing active menu items are assigned to every currently ACTIVE outlet
-- only to preserve the pre-RC3A operational menu state during migration.
-- Future assignment changes are explicit through governed Menu setup.

CREATE TABLE "MenuItemOutletAssignment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "isAvailable" BOOLEAN NOT NULL DEFAULT TRUE,
    "showInPOS" BOOLEAN NOT NULL DEFAULT TRUE,
    "priceOverride" DECIMAL(18,2),
    "recordVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MIOA_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MIOA_price_positive_ck"
      CHECK ("priceOverride" IS NULL OR "priceOverride" > 0),
    CONSTRAINT "MIOA_record_version_positive_ck"
      CHECK ("recordVersion" > 0)
);

ALTER TABLE "MenuItemOutletAssignment"
  ADD CONSTRAINT "MIOA_business_fkey"
  FOREIGN KEY ("businessId")
  REFERENCES "Business"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "MenuItemOutletAssignment"
  ADD CONSTRAINT "MIOA_menu_item_fkey"
  FOREIGN KEY ("menuItemId")
  REFERENCES "MenuItem"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

ALTER TABLE "MenuItemOutletAssignment"
  ADD CONSTRAINT "MIOA_outlet_fkey"
  FOREIGN KEY ("outletId")
  REFERENCES "Outlet"("id")
  ON DELETE CASCADE
  ON UPDATE CASCADE;

CREATE UNIQUE INDEX "MIOA_business_item_outlet_key"
  ON "MenuItemOutletAssignment"("businessId","menuItemId","outletId");

CREATE INDEX "MIOA_business_outlet_pos_idx"
  ON "MenuItemOutletAssignment"("businessId","outletId","isAvailable","showInPOS");

CREATE INDEX "MIOA_menu_item_idx"
  ON "MenuItemOutletAssignment"("menuItemId");

CREATE INDEX "MIOA_outlet_idx"
  ON "MenuItemOutletAssignment"("outletId");

INSERT INTO "MenuItemOutletAssignment"
  (
    "id","businessId","menuItemId","outletId",
    "isAvailable","showInPOS","priceOverride","recordVersion",
    "createdAt","updatedAt"
  )
SELECT
  'rc3a_' || md5(mi."id" || ':' || o."id"),
  mi."businessId",
  mi."id",
  o."id",
  mi."isAvailable",
  mi."showInPOS",
  NULL,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "MenuItem" mi
JOIN "Outlet" o
  ON o."businessId" = mi."businessId"
 AND o."status" = 'ACTIVE'
WHERE mi."isDeleted" = FALSE
ON CONFLICT ("businessId","menuItemId","outletId") DO NOTHING;
