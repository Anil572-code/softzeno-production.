BEGIN;

-- SoftZeno INV-E2C-R2B
-- Additive reusable pack-conversion profiles.
-- Existing item-specific conversion rows remain authoritative and compatible.

CREATE TABLE "InventoryPackConversionProfile" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "fromUnitId" TEXT NOT NULL,
    "toUnitId" TEXT NOT NULL,
    "factor" DECIMAL(65,30) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isTrashed" BOOLEAN NOT NULL DEFAULT false,
    "trashedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryPackConversionProfile_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "InventoryItemUnitConversion"
ADD COLUMN "profileId" TEXT;

CREATE UNIQUE INDEX "InventoryPackConversionProfile_businessId_name_key"
ON "InventoryPackConversionProfile"("businessId", "name");

CREATE INDEX "InventoryPackConversionProfile_businessId_idx"
ON "InventoryPackConversionProfile"("businessId");

CREATE INDEX "InventoryPackConversionProfile_fromUnitId_idx"
ON "InventoryPackConversionProfile"("fromUnitId");

CREATE INDEX "InventoryPackConversionProfile_toUnitId_idx"
ON "InventoryPackConversionProfile"("toUnitId");

CREATE INDEX "InventoryPackConversionProfile_isActive_idx"
ON "InventoryPackConversionProfile"("isActive");

CREATE INDEX "InventoryPackConversionProfile_isTrashed_idx"
ON "InventoryPackConversionProfile"("isTrashed");

CREATE INDEX "InventoryItemUnitConversion_profileId_idx"
ON "InventoryItemUnitConversion"("profileId");

ALTER TABLE "InventoryPackConversionProfile"
ADD CONSTRAINT "InventoryPackConversionProfile_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryPackConversionProfile"
ADD CONSTRAINT "InventoryPackConversionProfile_fromUnitId_fkey"
FOREIGN KEY ("fromUnitId") REFERENCES "InventoryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryPackConversionProfile"
ADD CONSTRAINT "InventoryPackConversionProfile_toUnitId_fkey"
FOREIGN KEY ("toUnitId") REFERENCES "InventoryUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryItemUnitConversion"
ADD CONSTRAINT "InventoryItemUnitConversion_profileId_fkey"
FOREIGN KEY ("profileId") REFERENCES "InventoryPackConversionProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InventoryPackConversionProfile"
ADD CONSTRAINT "InventoryPackConversionProfile_factor_positive_check"
CHECK ("factor" > 0);

ALTER TABLE "InventoryPackConversionProfile"
ADD CONSTRAINT "InventoryPackConversionProfile_units_different_check"
CHECK ("fromUnitId" <> "toUnitId");

CREATE UNIQUE INDEX "InventoryPackConversionProfile_businessId_name_ci_key"
ON "InventoryPackConversionProfile"("businessId", LOWER("name"));

COMMIT;
