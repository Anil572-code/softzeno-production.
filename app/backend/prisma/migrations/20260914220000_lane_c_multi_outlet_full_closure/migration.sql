-- Lane-C multi-outlet full closure
-- Adds per-outlet Inventory item operational routing without duplicating the business-global item master.

CREATE TABLE "InventoryItemOutletSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "primaryLocationId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItemOutletSetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InventoryItemOutletSetting_businessId_outletId_itemId_key"
ON "InventoryItemOutletSetting"("businessId", "outletId", "itemId");

CREATE INDEX "InventoryItemOutletSetting_businessId_outletId_isActive_idx"
ON "InventoryItemOutletSetting"("businessId", "outletId", "isActive");

CREATE INDEX "InventoryItemOutletSetting_businessId_itemId_idx"
ON "InventoryItemOutletSetting"("businessId", "itemId");

CREATE INDEX "InventoryItemOutletSetting_primaryLocationId_idx"
ON "InventoryItemOutletSetting"("primaryLocationId");

ALTER TABLE "InventoryItemOutletSetting"
ADD CONSTRAINT "InventoryItemOutletSetting_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryItemOutletSetting"
ADD CONSTRAINT "InventoryItemOutletSetting_outletId_fkey"
FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryItemOutletSetting"
ADD CONSTRAINT "InventoryItemOutletSetting_itemId_fkey"
FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryItemOutletSetting"
ADD CONSTRAINT "InventoryItemOutletSetting_primaryLocationId_fkey"
FOREIGN KEY ("primaryLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill only where the legacy global primary location already has explicit outlet ownership.
INSERT INTO "InventoryItemOutletSetting"
    ("id", "businessId", "outletId", "itemId", "primaryLocationId", "isActive", "createdAt", "updatedAt")
SELECT
    'io_' || md5(i."id" || ':' || l."outletId"),
    i."businessId",
    l."outletId",
    i."id",
    i."locationId",
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "InventoryItem" i
JOIN "InventoryLocation" l
  ON l."id" = i."locationId"
 AND l."businessId" = i."businessId"
WHERE i."locationId" IS NOT NULL
  AND l."outletId" IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM "InventoryItemOutletSetting" s
      WHERE s."businessId" = i."businessId"
        AND s."outletId" = l."outletId"
        AND s."itemId" = i."id"
  );

-- LANE_C_MO_V101_REPLENISHMENT_POLICY_OUTLET_SCOPE
-- Seed a per-outlet primary-store replenishment policy from the legacy item
-- threshold only when the target outlet/location has no policy yet. After this
-- migration, operational reads use InventoryReorderPolicy and never fall back
-- to InventoryItem.lowStockLimit.
INSERT INTO "InventoryReorderPolicy"
    ("id", "businessId", "itemId", "locationId", "minimumQuantity", "reorderPoint", "isActive", "createdAt", "updatedAt")
SELECT
    'irp_' || md5(s."itemId" || ':' || s."primaryLocationId"),
    s."businessId",
    s."itemId",
    s."primaryLocationId",
    COALESCE(i."lowStockLimit", 0),
    COALESCE(i."lowStockLimit", 0),
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "InventoryItemOutletSetting" s
JOIN "InventoryItem" i
  ON i."id" = s."itemId"
 AND i."businessId" = s."businessId"
WHERE s."primaryLocationId" IS NOT NULL
  AND s."isActive" = true
  AND NOT EXISTS (
      SELECT 1
      FROM "InventoryReorderPolicy" p
      WHERE p."businessId" = s."businessId"
        AND p."itemId" = s."itemId"
        AND p."locationId" = s."primaryLocationId"
  );
