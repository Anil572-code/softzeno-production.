-- HK1-P1. Additive store bindings only; existing Inventory documents and balances are untouched.
-- No stock adjustments, test records, or hotel store mappings are created by this migration.
BEGIN;
CREATE TABLE "AccommodationHousekeepingInventoryStore" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "inventoryLocationId" TEXT NOT NULL,
    "role" VARCHAR(32) NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AccommodationHousekeepingInventoryStore_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AccHKStore_role_check" CHECK ("role" IN ('SUPPLIES', 'CLEAN_LINEN', 'USED_LINEN', 'LAUNDRY', 'FLOOR_STOCK'))
);
CREATE UNIQUE INDEX "AccommodationHousekeepingInventoryStore_inventoryLocationId_key" ON "AccommodationHousekeepingInventoryStore"("inventoryLocationId");
CREATE UNIQUE INDEX "AccHKStore_business_property_role_key" ON "AccommodationHousekeepingInventoryStore"("businessId", "propertyId", "role");
CREATE INDEX "AccHKStore_business_property_idx" ON "AccommodationHousekeepingInventoryStore"("businessId", "propertyId");
CREATE INDEX "AccHKStore_business_outlet_idx" ON "AccommodationHousekeepingInventoryStore"("businessId", "outletId");
ALTER TABLE "AccommodationHousekeepingInventoryStore" ADD CONSTRAINT "AccHKStore_property_fkey" FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationHousekeepingInventoryStore" ADD CONSTRAINT "AccHKStore_location_fkey" FOREIGN KEY ("inventoryLocationId") REFERENCES "InventoryLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
