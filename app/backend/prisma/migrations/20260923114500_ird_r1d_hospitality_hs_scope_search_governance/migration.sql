-- IRD R1D - Hospitality HS Scope & Search Governance
-- Additive only. No existing HS classification, invoice, order, or payment data is rewritten.

ALTER TABLE "HsClassification"
ADD COLUMN "relevanceTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX "HsClassification_relevance_tags_idx"
ON "HsClassification" USING GIN ("relevanceTags");

-- Backfill the same hospitality relevance rule used by the R1D controlled CSV.
-- Relevant chapters: 02-04, 07-12, 15-22, 24, plus edible/restaurant salt lines.
UPDATE "HsClassification"
SET "relevanceTags" = ARRAY['HOSPITALITY']::TEXT[]
WHERE "scope" = 'PLATFORM'
  AND (
    CAST(SUBSTRING(REGEXP_REPLACE("code", '[^0-9]', '', 'g') FROM 1 FOR 2) AS INTEGER)
      IN (2,3,4,7,8,9,10,11,12,15,16,17,18,19,20,21,22,24)
    OR "code" IN ('2501.00.20','2501.00.90')
  );
