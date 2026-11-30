-- E5-P1B-R4 dormant collaboration foundation. Additive only.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE "TablesCollaborationDraft" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "areaId" TEXT NOT NULL UNIQUE REFERENCES "FloorArea"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sourceLayoutId" TEXT NOT NULL,
  "sourceVersion" INTEGER NOT NULL CHECK ("sourceVersion" >= 1),
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  "items" JSONB NOT NULL CHECK (jsonb_typeof("items") = 'array'),
  "leaseActorId" TEXT,
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMPTZ(3),
  CHECK (("leaseActorId" IS NULL AND "leaseToken" IS NULL AND "leaseExpiresAt" IS NULL) OR ("leaseActorId" IS NOT NULL AND "leaseToken" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL)),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TablesCollaborationDraft_scope_idx" ON "TablesCollaborationDraft" ("businessId", "outletId", "areaId");
CREATE TABLE "TablesCollaborationOperation" (
  "draftId" TEXT NOT NULL REFERENCES "TablesCollaborationDraft"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("draftId", "actorId", "operationId"),
  UNIQUE ("draftId", "revision")
);

COMMIT;
