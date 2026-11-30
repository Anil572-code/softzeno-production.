CREATE TYPE "AssetVerificationSessionStatus" AS ENUM (
  'DRAFT','IN_PROGRESS','SUBMITTED','COMPLETED','CANCELLED'
);
CREATE TYPE "AssetVerificationResult" AS ENUM (
  'UNCHECKED','MATCHED','VARIANCE','NOT_FOUND'
);
CREATE TYPE "AssetIncidentType" AS ENUM (
  'DAMAGE','LOSS','THEFT','MISSING','OTHER'
);
CREATE TYPE "AssetIncidentStatus" AS ENUM (
  'OPEN','UNDER_REVIEW','RESOLVED','CANCELLED'
);

CREATE TABLE "AssetVerificationSession" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "sessionNumber" TEXT NOT NULL,
  "outletId" TEXT,
  "locationId" TEXT,
  "scopeNote" TEXT,
  "status" "AssetVerificationSessionStatus" NOT NULL DEFAULT 'DRAFT',
  "createdById" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3),
  "startedById" TEXT,
  "submittedAt" TIMESTAMP(3),
  "submittedById" TEXT,
  "completedAt" TIMESTAMP(3),
  "completedById" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetVerificationSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetVerificationLine" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "expectedOutletId" TEXT,
  "expectedLocationId" TEXT,
  "expectedCondition" "AssetCondition" NOT NULL,
  "expectedCustodianName" TEXT,
  "result" "AssetVerificationResult" NOT NULL DEFAULT 'UNCHECKED',
  "observedOutletId" TEXT,
  "observedLocationId" TEXT,
  "observedCondition" "AssetCondition",
  "observedCustodianName" TEXT,
  "discrepancyNote" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetVerificationLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetIncident" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "incidentNumber" TEXT NOT NULL,
  "verificationLineId" TEXT,
  "type" "AssetIncidentType" NOT NULL,
  "status" "AssetIncidentStatus" NOT NULL DEFAULT 'OPEN',
  "occurredAt" TIMESTAMP(3),
  "description" TEXT NOT NULL,
  "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reportedById" TEXT NOT NULL,
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "resolutionNote" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "resolvedById" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetIncident_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetVerificationSession_business_number_key"
ON "AssetVerificationSession"("businessId","sessionNumber");
CREATE INDEX "AssetVerificationSession_business_status_idx"
ON "AssetVerificationSession"("businessId","status","createdAt");
CREATE INDEX "AssetVerificationSession_location_idx"
ON "AssetVerificationSession"("locationId");

CREATE UNIQUE INDEX "AssetVerificationLine_session_asset_key"
ON "AssetVerificationLine"("sessionId","assetId");
CREATE INDEX "AssetVerificationLine_asset_result_idx"
ON "AssetVerificationLine"("assetId","result");
CREATE INDEX "AssetVerificationLine_session_result_idx"
ON "AssetVerificationLine"("sessionId","result");

CREATE UNIQUE INDEX "AssetIncident_business_number_key"
ON "AssetIncident"("businessId","incidentNumber");
CREATE INDEX "AssetIncident_business_status_idx"
ON "AssetIncident"("businessId","status","createdAt");
CREATE INDEX "AssetIncident_asset_status_idx"
ON "AssetIncident"("assetId","status");
CREATE INDEX "AssetIncident_verificationLine_idx"
ON "AssetIncident"("verificationLineId");

ALTER TABLE "AssetVerificationSession"
ADD CONSTRAINT "AssetVerificationSession_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssetVerificationSession"
ADD CONSTRAINT "AssetVerificationSession_location_fkey"
FOREIGN KEY ("locationId") REFERENCES "OperationalLocation"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssetVerificationLine"
ADD CONSTRAINT "AssetVerificationLine_session_fkey"
FOREIGN KEY ("sessionId") REFERENCES "AssetVerificationSession"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssetVerificationLine"
ADD CONSTRAINT "AssetVerificationLine_asset_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssetIncident"
ADD CONSTRAINT "AssetIncident_business_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssetIncident"
ADD CONSTRAINT "AssetIncident_asset_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssetIncident"
ADD CONSTRAINT "AssetIncident_verificationLine_fkey"
FOREIGN KEY ("verificationLineId") REFERENCES "AssetVerificationLine"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
