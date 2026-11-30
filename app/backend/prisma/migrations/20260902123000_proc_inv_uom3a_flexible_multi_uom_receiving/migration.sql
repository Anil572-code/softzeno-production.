BEGIN;

ALTER TABLE "ProcurementGoodsReceiptLine"
  ADD COLUMN "componentType" TEXT NOT NULL DEFAULT 'PURCHASED',
  ADD COLUMN "componentReason" TEXT,
  ADD COLUMN "commercialQuantityEquivalent" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "conversionFactorSnapshot" DECIMAL(24,12),
  ADD COLUMN "stockQuantitySnapshot" DECIMAL(18,6),
  ADD COLUMN "stockUnitIdSnapshot" TEXT,
  ADD COLUMN "stockUnitCostSnapshot" DECIMAL(18,6),
  ADD COLUMN "sourceUnitLabelSnapshot" TEXT,
  ADD COLUMN "stockUnitLabelSnapshot" TEXT;

-- Existing GRN lines were historically one commercial/physical line in the
-- Purchase Order source unit. Preserve that meaning during the additive move.
UPDATE "ProcurementGoodsReceiptLine"
SET "componentType" = 'PURCHASED',
    "commercialQuantityEquivalent" = "receivedQuantity";

-- Do not depend on a generated constraint identifier. PostgreSQL identifiers
-- are limited to 63 bytes and the former Prisma-generated unique name is
-- longer than that. Resolve the exact live UNIQUE constraint by its definition
-- and fail closed if the expected authority is not present.
DO $$
DECLARE
  target_constraint TEXT;
BEGIN
  SELECT c.conname
    INTO target_constraint
  FROM pg_constraint AS c
  WHERE c.conrelid = '"ProcurementGoodsReceiptLine"'::regclass
    AND c.contype = 'u'
    AND pg_get_constraintdef(c.oid) =
      'UNIQUE ("goodsReceiptId", "purchaseOrderLineId")'
  LIMIT 1;

  IF target_constraint IS NULL THEN
    RAISE EXCEPTION
      'UOM3A expected UNIQUE(goodsReceiptId,purchaseOrderLineId) constraint was not found';
  END IF;

  EXECUTE format(
    'ALTER TABLE %I DROP CONSTRAINT %I',
    'ProcurementGoodsReceiptLine',
    target_constraint
  );
END $$;

-- Explicit short physical name avoids PostgreSQL 63-byte truncation ambiguity
-- and is mapped in schema.prisma.
CREATE INDEX "PGRL_goodsReceipt_poLine_idx"
  ON "ProcurementGoodsReceiptLine"("goodsReceiptId", "purchaseOrderLineId");

COMMIT;
