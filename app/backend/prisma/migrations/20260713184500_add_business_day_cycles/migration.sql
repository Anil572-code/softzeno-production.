CREATE TYPE "BusinessDayCycleType" AS ENUM ('INITIAL', 'RESUME');
CREATE TYPE "BusinessDayCycleStatus" AS ENUM ('OPEN', 'CLOSED');
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BUSINESS_DAY_RESUMED';

CREATE TABLE "BusinessDayCycle" (
  "id" TEXT NOT NULL,
  "businessDayId" TEXT NOT NULL,
  "sequenceNumber" INTEGER NOT NULL,
  "type" "BusinessDayCycleType" NOT NULL,
  "status" "BusinessDayCycleStatus" NOT NULL DEFAULT 'OPEN',
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "openedById" TEXT,
  "openedByName" TEXT,
  "openingCash" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "previousClosingCash" DECIMAL(65,30),
  "openingDifference" DECIMAL(65,30),
  "openingDifferenceAcknowledgedAt" TIMESTAMP(3),
  "openingDifferenceAcknowledgedById" TEXT,
  "resumeReasonCode" TEXT,
  "resumeReasonText" TEXT,
  "closedAt" TIMESTAMP(3),
  "closedById" TEXT,
  "closedByName" TEXT,
  "expectedClosingCash" DECIMAL(65,30),
  "countedClosingCash" DECIMAL(65,30),
  "closingDifference" DECIMAL(65,30),
  "closingVarianceReason" TEXT,
  "cashSessionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BusinessDayCycle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BusinessDayCycle_businessDayId_sequenceNumber_key" ON "BusinessDayCycle"("businessDayId", "sequenceNumber");
CREATE UNIQUE INDEX "BusinessDayCycle_cashSessionId_key" ON "BusinessDayCycle"("cashSessionId");
CREATE INDEX "BusinessDayCycle_businessDayId_status_idx" ON "BusinessDayCycle"("businessDayId", "status");
CREATE INDEX "BusinessDayCycle_openedAt_idx" ON "BusinessDayCycle"("openedAt");
CREATE INDEX "BusinessDayCycle_closedAt_idx" ON "BusinessDayCycle"("closedAt");
ALTER TABLE "BusinessDayCycle" ADD CONSTRAINT "BusinessDayCycle_businessDayId_fkey" FOREIGN KEY ("businessDayId") REFERENCES "BusinessDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusinessDayCycle" ADD CONSTRAINT "BusinessDayCycle_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "BusinessDayCycle" (
  "id", "businessDayId", "sequenceNumber", "type", "status", "openedAt",
  "openedById", "openedByName", "openingCash", "closedAt", "closedById",
  "closedByName", "expectedClosingCash", "countedClosingCash",
  "closingDifference", "closingVarianceReason", "cashSessionId", "createdAt", "updatedAt"
)
SELECT
  'legacy_' || md5(bd."id"), bd."id", 1, 'INITIAL'::"BusinessDayCycleType",
  CASE WHEN bd."status" = 'CLOSED' THEN 'CLOSED'::"BusinessDayCycleStatus" ELSE 'OPEN'::"BusinessDayCycleStatus" END,
  bd."openedAt", bd."openedById", bd."openedByName", bd."openingCash",
  bd."closedAt", bd."closedById", bd."closedByName", bd."expectedCash",
  bd."countedCash", bd."cashDifference", bd."closeNote",
  (
    SELECT cs."id" FROM "CashSession" cs
    WHERE cs."businessDayId" = bd."id"
    ORDER BY cs."openedAt" ASC, cs."id" ASC
    LIMIT 1
  ),
  bd."createdAt", bd."updatedAt"
FROM "BusinessDay" bd
WHERE NOT EXISTS (
  SELECT 1 FROM "BusinessDayCycle" c WHERE c."businessDayId" = bd."id"
);
