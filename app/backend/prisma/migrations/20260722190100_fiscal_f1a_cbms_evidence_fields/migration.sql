-- Fiscal F1A: preserve manual-verification evidence and lifecycle provenance
-- without overwriting official CBMS request/response payloads.
ALTER TABLE "CbmsSyncLog"
  ADD COLUMN IF NOT EXISTS "manualVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "manualVerifiedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "manualVerifiedByEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationReference" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationEvidenceSource" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationEvidenceNote" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLifecycleAction" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLifecycleReason" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLifecycleAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastLifecycleByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLifecycleByEmail" TEXT;

CREATE INDEX IF NOT EXISTS "CbmsSyncLog_manualVerifiedAt_idx"
  ON "CbmsSyncLog"("manualVerifiedAt");

CREATE INDEX IF NOT EXISTS "CbmsSyncLog_lastLifecycleAt_idx"
  ON "CbmsSyncLog"("lastLifecycleAt");

-- Existing records that were manually promoted to SUCCESS by the previous UI
-- are conservatively reclassified so they are never confused with an actual
-- successful CBMS API response.
UPDATE "CbmsSyncLog"
SET
  "status" = 'MANUALLY_VERIFIED',
  "manualVerifiedAt" = COALESCE(
    CASE
      WHEN "responsePayload" #>> '{lifecycle,syncedAt}' ~ '^\d{4}-\d{2}-\d{2}T'
        THEN ("responsePayload" #>> '{lifecycle,syncedAt}')::timestamptz
      ELSE NULL
    END,
    CASE
      WHEN "responsePayload" #>> '{lifecycle,actedAt}' ~ '^\d{4}-\d{2}-\d{2}T'
        THEN ("responsePayload" #>> '{lifecycle,actedAt}')::timestamptz
      ELSE NULL
    END,
    "updatedAt"
  ),
  "manualVerifiedByUserId" = NULLIF(
    "responsePayload" #>> '{lifecycle,actedByUserId}',
    ''
  ),
  "manualVerifiedByEmail" = NULLIF(
    "responsePayload" #>> '{lifecycle,actedByEmail}',
    ''
  ),
  "verificationReference" = COALESCE(
    NULLIF("responsePayload" #>> '{lifecycle,verificationReference}', ''),
    'LEGACY-MANUAL-CONFIRMATION'
  ),
  "verificationEvidenceSource" = COALESCE(
    NULLIF("responsePayload" #>> '{lifecycle,evidenceSource}', ''),
    'LEGACY_UI'
  ),
  "verificationEvidenceNote" = NULLIF(
    "responsePayload" #>> '{lifecycle,reason}',
    ''
  ),
  "lastLifecycleAction" = 'MANUAL_VERIFY',
  "lastLifecycleReason" = NULLIF(
    "responsePayload" #>> '{lifecycle,reason}',
    ''
  ),
  "lastLifecycleAt" = COALESCE(
    CASE
      WHEN "responsePayload" #>> '{lifecycle,actedAt}' ~ '^\d{4}-\d{2}-\d{2}T'
        THEN ("responsePayload" #>> '{lifecycle,actedAt}')::timestamptz
      ELSE NULL
    END,
    "updatedAt"
  ),
  "lastLifecycleByUserId" = NULLIF(
    "responsePayload" #>> '{lifecycle,actedByUserId}',
    ''
  ),
  "lastLifecycleByEmail" = NULLIF(
    "responsePayload" #>> '{lifecycle,actedByEmail}',
    ''
  ),
  "syncedAt" = NULL
WHERE
  "status" = 'SUCCESS'
  AND "responsePayload" #>> '{lifecycle,action}' = 'MARK_SUCCESS';
