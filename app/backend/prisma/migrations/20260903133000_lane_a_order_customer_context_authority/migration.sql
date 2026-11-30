-- SoftZeno Lane-A POS Order Customer Context Authority v1.0.0
-- Additive order-level identity authority. Open Item remains order-only and
-- does not own customer/company identity. Existing customer data is retained.

BEGIN;

CREATE TYPE "OrderCustomerContextKind" AS ENUM (
  'WALK_IN',
  'MANUAL_GUEST',
  'MANUAL_COMPANY',
  'CRM_CUSTOMER',
  'LEDGER_CUSTOMER',
  'LEDGER_COMPANY'
);

ALTER TABLE "Order"
  ADD COLUMN "customerContextKind" "OrderCustomerContextKind" NOT NULL DEFAULT 'WALK_IN',
  ADD COLUMN "customerLedgerAccountId" TEXT,
  ADD COLUMN "customerPanOrVat" TEXT,
  ADD COLUMN "customerAddress" TEXT;

UPDATE "Order"
SET "customerContextKind" = CASE
  WHEN "customerId" IS NOT NULL THEN 'CRM_CUSTOMER'::"OrderCustomerContextKind"
  WHEN COALESCE(BTRIM("customerName"), '') <> '' OR COALESCE(BTRIM("customerPhone"), '') <> ''
    THEN 'MANUAL_GUEST'::"OrderCustomerContextKind"
  ELSE 'WALK_IN'::"OrderCustomerContextKind"
END;

CREATE INDEX "Order_customerLedgerAccountId_idx"
  ON "Order"("customerLedgerAccountId");

CREATE INDEX "Order_customerContextKind_idx"
  ON "Order"("customerContextKind");

COMMIT;
