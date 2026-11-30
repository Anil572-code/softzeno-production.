-- SoftZeno Lane B W1 Procurement P1E
-- Governed document/photo/reference evidence register.
CREATE TABLE "ProcurementDocumentEvidence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "evidenceKind" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "notes" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt" TIMESTAMP(3),
  "removedByUserId" TEXT,
  "removalReason" TEXT,

  CONSTRAINT "ProcurementDocumentEvidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProcurementDocumentEvidence_businessId_fkey"
    FOREIGN KEY ("businessId")
    REFERENCES "Business"("id")
    ON DELETE CASCADE
    ON UPDATE CASCADE
);

CREATE INDEX "ProcurementDocumentEvidence_businessId_entityType_entityId_createdAt_idx"
  ON "ProcurementDocumentEvidence"("businessId", "entityType", "entityId", "createdAt");

CREATE INDEX "ProcurementDocumentEvidence_businessId_removedAt_createdAt_idx"
  ON "ProcurementDocumentEvidence"("businessId", "removedAt", "createdAt");
