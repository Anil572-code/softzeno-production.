CREATE TYPE "CustomerSegmentType" AS ENUM ('MANUAL', 'DYNAMIC');
CREATE TYPE "CustomerSegmentStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

CREATE TABLE "CustomerSegment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "CustomerSegmentType" NOT NULL,
    "status" "CustomerSegmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "rules" JSONB,
    "archivedAt" TIMESTAMP(3),
    "archivedByUserId" TEXT,
    "archiveReason" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerSegment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerSegmentMember" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "addedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerSegmentMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerSegmentAuditEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "customerId" TEXT,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerSegmentAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerSegment_businessId_status_type_idx"
ON "CustomerSegment"("businessId", "status", "type");

CREATE INDEX "CustomerSegment_businessId_name_idx"
ON "CustomerSegment"("businessId", "name");

CREATE INDEX "CustomerSegment_createdAt_idx"
ON "CustomerSegment"("createdAt");

CREATE UNIQUE INDEX "CustomerSegmentMember_segmentId_customerId_key"
ON "CustomerSegmentMember"("segmentId", "customerId");

CREATE INDEX "CustomerSegmentMember_businessId_segmentId_idx"
ON "CustomerSegmentMember"("businessId", "segmentId");

CREATE INDEX "CustomerSegmentMember_businessId_customerId_idx"
ON "CustomerSegmentMember"("businessId", "customerId");

CREATE INDEX "CustomerSegmentMember_customerId_idx"
ON "CustomerSegmentMember"("customerId");

CREATE INDEX "CustomerSegmentAuditEvent_businessId_createdAt_idx"
ON "CustomerSegmentAuditEvent"("businessId", "createdAt");

CREATE INDEX "CustomerSegmentAuditEvent_segmentId_createdAt_idx"
ON "CustomerSegmentAuditEvent"("segmentId", "createdAt");

CREATE INDEX "CustomerSegmentAuditEvent_customerId_createdAt_idx"
ON "CustomerSegmentAuditEvent"("customerId", "createdAt");

CREATE INDEX "CustomerSegmentAuditEvent_action_idx"
ON "CustomerSegmentAuditEvent"("action");

ALTER TABLE "CustomerSegment"
ADD CONSTRAINT "CustomerSegment_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentMember"
ADD CONSTRAINT "CustomerSegmentMember_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentMember"
ADD CONSTRAINT "CustomerSegmentMember_segmentId_fkey"
FOREIGN KEY ("segmentId")
REFERENCES "CustomerSegment"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentMember"
ADD CONSTRAINT "CustomerSegmentMember_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentAuditEvent"
ADD CONSTRAINT "CustomerSegmentAuditEvent_businessId_fkey"
FOREIGN KEY ("businessId")
REFERENCES "Business"("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentAuditEvent"
ADD CONSTRAINT "CustomerSegmentAuditEvent_segmentId_fkey"
FOREIGN KEY ("segmentId")
REFERENCES "CustomerSegment"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "CustomerSegmentAuditEvent"
ADD CONSTRAINT "CustomerSegmentAuditEvent_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
