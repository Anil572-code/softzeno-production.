-- SoftZeno Lane-B RC-3 — Professional Costing Authority
-- Adds governed last-resort manual cost fallbacks without changing Inventory,
-- Procurement, POS, or Finance historical authorities.

CREATE TABLE "RecipeCostingManualCostOverride" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "outletId" TEXT,
    "unitCost" DECIMAL(18,6) NOT NULL,
    "reason" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "recordVersion" INTEGER NOT NULL DEFAULT 1,
    "effectiveFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecipeCostingManualCostOverride_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RecipeCostingManualCostOverride_unitCost_positive_ck" CHECK ("unitCost" > 0),
    CONSTRAINT "RecipeCostingManualCostOverride_reason_required_ck" CHECK (length(btrim("reason")) > 0),
    CONSTRAINT "RecipeCostingManualCostOverride_recordVersion_positive_ck" CHECK ("recordVersion" >= 1),
    CONSTRAINT "RecipeCostingManualCostOverride_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RecipeCostingManualCostOverride_inventoryItemId_fkey"
      FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "RecipeCostingManualCostOverride_outletId_fkey"
      FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "RecipeCostingManualCostOverride_businessId_inventoryItemId_isActive_idx"
  ON "RecipeCostingManualCostOverride"("businessId", "inventoryItemId", "isActive");

CREATE INDEX "RecipeCostingManualCostOverride_businessId_outletId_isActive_idx"
  ON "RecipeCostingManualCostOverride"("businessId", "outletId", "isActive");

CREATE INDEX "RecipeCostingManualCostOverride_inventoryItemId_idx"
  ON "RecipeCostingManualCostOverride"("inventoryItemId");

CREATE INDEX "RecipeCostingManualCostOverride_outletId_idx"
  ON "RecipeCostingManualCostOverride"("outletId");

-- Exactly one active business-wide manual fallback per item.
CREATE UNIQUE INDEX "RecipeCostingManualCostOverride_active_business_uq"
  ON "RecipeCostingManualCostOverride"("businessId", "inventoryItemId")
  WHERE "isActive" = true AND "outletId" IS NULL;

-- Exactly one active outlet-specific manual fallback per item/outlet.
CREATE UNIQUE INDEX "RecipeCostingManualCostOverride_active_outlet_uq"
  ON "RecipeCostingManualCostOverride"("businessId", "inventoryItemId", "outletId")
  WHERE "isActive" = true AND "outletId" IS NOT NULL;
