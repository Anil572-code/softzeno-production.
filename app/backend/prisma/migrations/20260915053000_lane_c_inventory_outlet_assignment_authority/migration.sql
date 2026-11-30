-- Lane-C Inventory explicit outlet-assignment authority.
-- Backfill only business/outlet/item tuples proven by real outlet-owned operational evidence.
-- Never fan out every business item to every outlet and never invent a primary store.

WITH operational_evidence AS (
    SELECT DISTINCT b."businessId", l."outletId", b."itemId"
    FROM "InventoryStockBalance" b
    JOIN "InventoryLocation" l
      ON l."id" = b."locationId"
     AND l."businessId" = b."businessId"
    WHERE l."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT b."businessId", l."outletId", b."itemId"
    FROM "InventoryStockBatch" b
    JOIN "InventoryLocation" l
      ON l."id" = b."locationId"
     AND l."businessId" = b."businessId"
    WHERE l."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT m."businessId", l."outletId", m."itemId"
    FROM "InventoryStockMovement" m
    JOIN "InventoryLocation" l
      ON l."id" = m."locationId"
     AND l."businessId" = m."businessId"
    WHERE l."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT r."businessId", l."outletId", r."inventoryItemId" AS "itemId"
    FROM "InventoryStockReservation" r
    JOIN "InventoryLocation" l
      ON l."id" = r."locationId"
     AND l."businessId" = r."businessId"
    WHERE l."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT p."businessId", l."outletId", p."itemId"
    FROM "InventoryReorderPolicy" p
    JOIN "InventoryLocation" l
      ON l."id" = p."locationId"
     AND l."businessId" = p."businessId"
    WHERE l."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT d."businessId", d."outletId", line."itemId"
    FROM "InventoryStockDocument" d
    JOIN "InventoryStockDocumentLine" line
      ON line."documentId" = d."id"
     AND line."businessId" = d."businessId"
    WHERE d."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT c."businessId", c."outletId", line."itemId"
    FROM "InventoryStockCount" c
    JOIN "InventoryStockCountLine" line
      ON line."stockCountId" = c."id"
    WHERE c."outletId" IS NOT NULL

    UNION

    SELECT DISTINCT q."businessId", q."outletId", q."itemId"
    FROM "InventoryQuarantineHold" q

    UNION

    SELECT DISTINCT e."businessId", e."outletId", e."itemId"
    FROM "InventoryBatchExpiryCorrection" e

    UNION

    SELECT DISTINCT r."businessId", a."outletId", r."inventoryItemId" AS "itemId"
    FROM "InventoryRecipeIngredient" r
    JOIN "MenuItemOutletAssignment" a
      ON a."businessId" = r."businessId"
     AND a."menuItemId" = r."menuItemId"
    WHERE r."isActive" = true
      AND a."isAvailable" = true

    UNION

    SELECT DISTINCT t."businessId", t."sourceOutletId" AS "outletId", line."itemId"
    FROM "InventoryInterOutletTransfer" t
    JOIN "InventoryInterOutletTransferLine" line
      ON line."transferId" = t."id"
     AND line."businessId" = t."businessId"

    UNION

    SELECT DISTINCT t."businessId", t."destinationOutletId" AS "outletId", line."itemId"
    FROM "InventoryInterOutletTransfer" t
    JOIN "InventoryInterOutletTransferLine" line
      ON line."transferId" = t."id"
     AND line."businessId" = t."businessId"
), valid_evidence AS (
    SELECT DISTINCT e."businessId", e."outletId", e."itemId"
    FROM operational_evidence e
    JOIN "Business" b ON b."id" = e."businessId"
    JOIN "Outlet" o
      ON o."id" = e."outletId"
     AND o."businessId" = e."businessId"
    JOIN "InventoryItem" i
      ON i."id" = e."itemId"
     AND i."businessId" = e."businessId"
)
INSERT INTO "InventoryItemOutletSetting"
    ("id", "businessId", "outletId", "itemId", "primaryLocationId", "isActive", "createdAt", "updatedAt")
SELECT
    'ioa_' || md5(e."businessId" || ':' || e."outletId" || ':' || e."itemId"),
    e."businessId",
    e."outletId",
    e."itemId",
    NULL,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM valid_evidence e
WHERE NOT EXISTS (
    SELECT 1
    FROM "InventoryItemOutletSetting" s
    WHERE s."businessId" = e."businessId"
      AND s."outletId" = e."outletId"
      AND s."itemId" = e."itemId"
)
ON CONFLICT ("businessId", "outletId", "itemId") DO NOTHING;
