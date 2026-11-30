BEGIN;

ALTER TABLE "WorkforceAttendanceDevice"
  ADD COLUMN "gatewaySecretHash" TEXT,
  ADD COLUMN "gatewaySecretRotatedAt" TIMESTAMP(3),
  ADD COLUMN "gatewayLastAuthenticatedAt" TIMESTAMP(3),
  ADD COLUMN "gatewayAgentVersion" TEXT,
  ADD COLUMN "gatewayMachineName" TEXT;

COMMIT;
