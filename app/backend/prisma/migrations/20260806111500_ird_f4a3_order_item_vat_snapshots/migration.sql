-- IRD F4A3: additive immutable VAT price-mode snapshot for order items.
-- No existing row is rewritten. Existing orders remain nullable/legacy-compatible.

BEGIN;

ALTER TABLE "OrderItem"
ADD COLUMN "vatIncludedSnapshot" BOOLEAN;

COMMIT;
