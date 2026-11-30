-- IRD F4A1: additive explicit tax-classification persistence foundation.
-- This migration intentionally performs no historical backfill and changes no existing tax calculations.

BEGIN;

-- CreateEnum
CREATE TYPE "TaxTreatment" AS ENUM (
    'TAXABLE',
    'NON_TAXABLE',
    'EXEMPT',
    'ZERO_RATED'
);

-- CreateEnum
CREATE TYPE "TaxClassificationSource" AS ENUM (
    'MANUAL',
    'IMPORT',
    'MIGRATION',
    'SYSTEM'
);

-- AlterTable: current MenuItem classification remains nullable until governed assignment is implemented.
ALTER TABLE "MenuItem"
ADD COLUMN "taxTreatment" "TaxTreatment",
ADD COLUMN "taxRate" DECIMAL(65,30),
ADD COLUMN "taxClassificationCode" TEXT,
ADD COLUMN "taxClassificationReason" TEXT,
ADD COLUMN "taxClassificationSource" "TaxClassificationSource",
ADD COLUMN "taxClassificationVersion" INTEGER,
ADD COLUMN "taxClassificationEffectiveFrom" TIMESTAMP(3),
ADD COLUMN "taxClassificationUpdatedAt" TIMESTAMP(3),
ADD COLUMN "taxClassificationUpdatedByUserId" TEXT;

-- AlterTable: immutable order-time snapshot foundation.
ALTER TABLE "OrderItem"
ADD COLUMN "taxTreatmentSnapshot" "TaxTreatment",
ADD COLUMN "taxRateSnapshot" DECIMAL(65,30),
ADD COLUMN "taxClassificationCodeSnapshot" TEXT,
ADD COLUMN "taxClassificationSourceSnapshot" "TaxClassificationSource",
ADD COLUMN "taxClassificationVersionSnapshot" INTEGER,
ADD COLUMN "taxClassificationEffectiveFromSnapshot" TIMESTAMP(3),
ADD COLUMN "taxClassificationCapturedAt" TIMESTAMP(3);

-- AlterTable: immutable final-invoice snapshot foundation.
ALTER TABLE "TaxInvoiceItem"
ADD COLUMN "taxTreatmentSnapshot" "TaxTreatment",
ADD COLUMN "taxRateSnapshot" DECIMAL(65,30),
ADD COLUMN "taxClassificationCodeSnapshot" TEXT,
ADD COLUMN "taxClassificationSourceSnapshot" "TaxClassificationSource",
ADD COLUMN "taxClassificationVersionSnapshot" INTEGER,
ADD COLUMN "taxClassificationEffectiveFromSnapshot" TIMESTAMP(3),
ADD COLUMN "taxClassificationCapturedAt" TIMESTAMP(3);

-- AlterTable: immutable correction snapshot foundations.
ALTER TABLE "CreditNoteItem"
ADD COLUMN "taxTreatmentSnapshot" "TaxTreatment",
ADD COLUMN "taxRateSnapshot" DECIMAL(65,30),
ADD COLUMN "taxClassificationCodeSnapshot" TEXT,
ADD COLUMN "taxClassificationSourceSnapshot" "TaxClassificationSource",
ADD COLUMN "taxClassificationVersionSnapshot" INTEGER,
ADD COLUMN "taxClassificationEffectiveFromSnapshot" TIMESTAMP(3),
ADD COLUMN "taxClassificationCapturedAt" TIMESTAMP(3);

ALTER TABLE "SalesReturnItem"
ADD COLUMN "taxTreatmentSnapshot" "TaxTreatment",
ADD COLUMN "taxRateSnapshot" DECIMAL(65,30),
ADD COLUMN "taxClassificationCodeSnapshot" TEXT,
ADD COLUMN "taxClassificationSourceSnapshot" "TaxClassificationSource",
ADD COLUMN "taxClassificationVersionSnapshot" INTEGER,
ADD COLUMN "taxClassificationEffectiveFromSnapshot" TIMESTAMP(3),
ADD COLUMN "taxClassificationCapturedAt" TIMESTAMP(3);

-- CreateTable: append-only effective-dated classification history.
CREATE TABLE "MenuItemTaxClassificationHistory" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "treatment" "TaxTreatment" NOT NULL,
    "taxRate" DECIMAL(65,30),
    "classificationCode" TEXT,
    "reason" TEXT NOT NULL,
    "source" "TaxClassificationSource" NOT NULL DEFAULT 'MANUAL',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdByEmail" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuItemTaxClassificationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: tenant-safe relation target and classification lookups.
CREATE UNIQUE INDEX "MenuItem_businessId_id_key"
ON "MenuItem"("businessId", "id");

CREATE INDEX "MenuItem_businessId_taxTreatment_idx"
ON "MenuItem"("businessId", "taxTreatment");

CREATE UNIQUE INDEX "MITaxClassHistory_tenant_item_version_key"
ON "MenuItemTaxClassificationHistory"("businessId", "menuItemId", "version");

CREATE INDEX "MITaxClassHistory_business_idx"
ON "MenuItemTaxClassificationHistory"("businessId");

CREATE INDEX "MITaxClassHistory_business_treatment_idx"
ON "MenuItemTaxClassificationHistory"("businessId", "treatment");

CREATE INDEX "MITaxClassHistory_item_effective_from_idx"
ON "MenuItemTaxClassificationHistory"("menuItemId", "effectiveFrom");

CREATE INDEX "MITaxClassHistory_item_effective_to_idx"
ON "MenuItemTaxClassificationHistory"("menuItemId", "effectiveTo");

CREATE INDEX "OrderItem_taxTreatmentSnapshot_idx"
ON "OrderItem"("taxTreatmentSnapshot");

CREATE INDEX "TaxInvoiceItem_taxTreatmentSnapshot_idx"
ON "TaxInvoiceItem"("taxTreatmentSnapshot");

CREATE INDEX "CreditNoteItem_taxTreatmentSnapshot_idx"
ON "CreditNoteItem"("taxTreatmentSnapshot");

CREATE INDEX "SalesReturnItem_taxTreatmentSnapshot_idx"
ON "SalesReturnItem"("taxTreatmentSnapshot");

-- AddForeignKey: the composite relation prevents cross-business history linkage.
ALTER TABLE "MenuItemTaxClassificationHistory"
ADD CONSTRAINT "MITaxClassHistory_tenant_item_fkey"
FOREIGN KEY ("businessId", "menuItemId")
REFERENCES "MenuItem"("businessId", "id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

-- AddCheckConstraint: generic domain integrity only; legal treatment rules remain a later governed service concern.
ALTER TABLE "MenuItem"
ADD CONSTRAINT "MenuItem_taxRate_range_check"
CHECK ("taxRate" IS NULL OR ("taxRate" >= 0 AND "taxRate" <= 1)),
ADD CONSTRAINT "MenuItem_taxClassificationVersion_positive_check"
CHECK ("taxClassificationVersion" IS NULL OR "taxClassificationVersion" > 0);

ALTER TABLE "MenuItemTaxClassificationHistory"
ADD CONSTRAINT "MenuItemTaxClassificationHistory_taxRate_range_check"
CHECK ("taxRate" IS NULL OR ("taxRate" >= 0 AND "taxRate" <= 1)),
ADD CONSTRAINT "MenuItemTaxClassificationHistory_version_positive_check"
CHECK ("version" > 0),
ADD CONSTRAINT "MenuItemTaxClassificationHistory_effective_window_check"
CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");

ALTER TABLE "OrderItem"
ADD CONSTRAINT "OrderItem_taxRateSnapshot_range_check"
CHECK ("taxRateSnapshot" IS NULL OR ("taxRateSnapshot" >= 0 AND "taxRateSnapshot" <= 1)),
ADD CONSTRAINT "OrderItem_taxClassificationVersionSnapshot_positive_check"
CHECK ("taxClassificationVersionSnapshot" IS NULL OR "taxClassificationVersionSnapshot" > 0);

ALTER TABLE "TaxInvoiceItem"
ADD CONSTRAINT "TaxInvoiceItem_taxRateSnapshot_range_check"
CHECK ("taxRateSnapshot" IS NULL OR ("taxRateSnapshot" >= 0 AND "taxRateSnapshot" <= 1)),
ADD CONSTRAINT "TaxInvoiceItem_taxClassificationVersionSnapshot_positive_check"
CHECK ("taxClassificationVersionSnapshot" IS NULL OR "taxClassificationVersionSnapshot" > 0);

ALTER TABLE "CreditNoteItem"
ADD CONSTRAINT "CreditNoteItem_taxRateSnapshot_range_check"
CHECK ("taxRateSnapshot" IS NULL OR ("taxRateSnapshot" >= 0 AND "taxRateSnapshot" <= 1)),
ADD CONSTRAINT "CreditNoteItem_taxClassificationVersionSnapshot_positive_check"
CHECK ("taxClassificationVersionSnapshot" IS NULL OR "taxClassificationVersionSnapshot" > 0);

ALTER TABLE "SalesReturnItem"
ADD CONSTRAINT "SalesReturnItem_taxRateSnapshot_range_check"
CHECK ("taxRateSnapshot" IS NULL OR ("taxRateSnapshot" >= 0 AND "taxRateSnapshot" <= 1)),
ADD CONSTRAINT "SalesReturnItem_taxClassificationVersionSnapshot_positive_check"
CHECK ("taxClassificationVersionSnapshot" IS NULL OR "taxClassificationVersionSnapshot" > 0);

COMMIT;
