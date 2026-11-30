BEGIN;

-- Phase 1E.3C
-- Cash Drawer owns terminal-session counting and reconciliation evidence.

ALTER TABLE "CashSession"
  ADD COLUMN "terminalNameSnapshot" TEXT,
  ADD COLUMN "terminalCodeSnapshot" TEXT,
  ADD COLUMN "terminalTypeSnapshot" TEXT,
  ADD COLUMN "businessDateSnapshot" TIMESTAMP(3),
  ADD COLUMN "openingDenominations" JSONB,
  ADD COLUMN "closingDenominations" JSONB,
  ADD COLUMN "varianceReason" TEXT,
  ADD COLUMN "varianceAcknowledgedAt" TIMESTAMP(3),
  ADD COLUMN "varianceAcknowledgedById" TEXT,
  ADD COLUMN "varianceAcknowledgedByName" TEXT;

CREATE INDEX "CashSession_businessDayId_terminalId_openedAt_idx"
  ON "CashSession"("businessDayId", "terminalId", "openedAt");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "CashSession"
    WHERE "status" = 'Open'
      AND "terminalId" IS NOT NULL
    GROUP BY "businessId", "outletId", "terminalId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Phase 1E.3C cannot enforce one open drawer per terminal because duplicate open sessions already exist.';
  END IF;
END $$;

CREATE UNIQUE INDEX "CashSession_one_open_per_terminal_idx"
  ON "CashSession"("businessId", "outletId", "terminalId")
  WHERE "status" = 'Open' AND "terminalId" IS NOT NULL;

COMMIT;
