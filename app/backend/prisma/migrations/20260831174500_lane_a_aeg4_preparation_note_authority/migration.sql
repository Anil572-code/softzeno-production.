-- SoftZeno Lane-A AEG4-A1
-- Durable preparation-note authority.
-- Additive only: no destructive history rewrite.

BEGIN;

ALTER TABLE "OrderItem"
ADD COLUMN "preparationNote" TEXT;

-- Preserve preparation instructions entered on legacy custom/open items where
-- the old implementation embedded them inside the custom-item audit string.
UPDATE "OrderItem"
SET "preparationNote" = NULLIF(
  BTRIM(
    substring(
      "note"
      from '\| NOTE: (.*) \| CREATED_BY:'
    )
  ),
  ''
)
WHERE "preparationNote" IS NULL
  AND "customName" IS NOT NULL
  AND "note" LIKE '%| NOTE: % | CREATED_BY:%';

COMMIT;
