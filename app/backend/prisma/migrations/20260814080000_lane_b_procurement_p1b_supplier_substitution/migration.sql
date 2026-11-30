-- SoftZeno Lane B Wave 1 Procurement P1B
-- Governed supplier substitution / not-supplied evidence.

ALTER TABLE "ProcurementPurchaseOrder"
  ADD COLUMN "replacesPurchaseOrderId" TEXT,
  ADD COLUMN "replacementPurchaseOrderId" TEXT,
  ADD COLUMN "supplierSubstitutionReason" TEXT,
  ADD COLUMN "supplierSubstitutedAt" TIMESTAMP(3),
  ADD COLUMN "supplierSubstitutedByUserId" TEXT;

ALTER TABLE "ProcurementPurchaseOrderLine"
  ADD COLUMN "notSuppliedQuantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "notSuppliedReason" TEXT,
  ADD COLUMN "notSuppliedAt" TIMESTAMP(3),
  ADD COLUMN "notSuppliedByUserId" TEXT;

ALTER TABLE "ProcurementPurchaseOrderLine"
  ADD CONSTRAINT "ProcurementPurchaseOrderLine_notSuppliedQuantity_check"
  CHECK (
    "notSuppliedQuantity" >= 0
    AND "receivedQuantity" + "notSuppliedQuantity" <= "orderedQuantity"
  );

CREATE INDEX "ProcurementPurchaseOrder_replacesPurchaseOrderId_idx"
  ON "ProcurementPurchaseOrder"("replacesPurchaseOrderId");

CREATE INDEX "ProcurementPurchaseOrder_replacementPurchaseOrderId_idx"
  ON "ProcurementPurchaseOrder"("replacementPurchaseOrderId");
