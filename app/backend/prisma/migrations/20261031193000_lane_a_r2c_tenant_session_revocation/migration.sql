-- Lane-A LA-R2c: additive persistent business-user JWT sessions.
-- Requires a coordinated maintenance window and separately approved migration.
CREATE TABLE "TenantSession" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "jwtId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "TenantSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TenantSession_sessionId_key" ON "TenantSession"("sessionId");
CREATE UNIQUE INDEX "TenantSession_jwtId_key" ON "TenantSession"("jwtId");
CREATE INDEX "TenantSession_userId_businessId_revokedAt_idx" ON "TenantSession"("userId", "businessId", "revokedAt");
CREATE INDEX "TenantSession_expiresAt_idx" ON "TenantSession"("expiresAt");
ALTER TABLE "TenantSession"
  ADD CONSTRAINT "TenantSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
