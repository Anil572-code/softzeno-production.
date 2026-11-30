BEGIN;

CREATE TYPE "WorkforceEmployeeStatus" AS ENUM (
  'ONBOARDING',
  'ACTIVE',
  'INACTIVE',
  'TERMINATED'
);

CREATE TYPE "WorkforceEmploymentType" AS ENUM (
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'CASUAL',
  'INTERN'
);

CREATE TYPE "WorkforceSalaryBasis" AS ENUM (
  'MONTHLY',
  'DAILY',
  'HOURLY'
);

CREATE TYPE "WorkforcePaymentMethod" AS ENUM (
  'BANK',
  'CASH',
  'OTHER'
);

CREATE TYPE "WorkforceCompensationRevisionStatus" AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'CANCELLED'
);

CREATE TYPE "WorkforceCompensationComponentType" AS ENUM (
  'EARNING',
  'DEDUCTION'
);

CREATE TYPE "WorkforceCompensationCalculationMode" AS ENUM (
  'FIXED',
  'PERCENTAGE_OF_BASE'
);

CREATE TABLE "WorkforceEmployee" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "employeeNumber" TEXT NOT NULL,
  "linkedUserId" TEXT,
  "primaryOutletId" TEXT,
  "fullName" TEXT NOT NULL,
  "preferredName" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "department" TEXT,
  "designation" TEXT,
  "employmentType" "WorkforceEmploymentType" NOT NULL DEFAULT 'FULL_TIME',
  "status" "WorkforceEmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
  "hireDate" TIMESTAMP(3) NOT NULL,
  "terminationDate" TIMESTAMP(3),
  "terminationReason" TEXT,
  "paymentMethod" "WorkforcePaymentMethod" NOT NULL DEFAULT 'BANK',
  "bankName" TEXT,
  "bankBranch" TEXT,
  "bankAccountName" TEXT,
  "bankAccountNumberMasked" TEXT,
  "statutoryPan" TEXT,
  "ssfNumber" TEXT,
  "citNumber" TEXT,
  "notes" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceEmployee_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkforceEmployee_version_check" CHECK ("version" >= 1),
  CONSTRAINT "WorkforceEmployee_termination_check" CHECK (
    ("status" = 'TERMINATED' AND "terminationDate" IS NOT NULL AND "terminationReason" IS NOT NULL)
    OR
    ("status" <> 'TERMINATED')
  )
);

CREATE TABLE "WorkforceEmployeeSequence" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "nextNumber" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceEmployeeSequence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkforceEmployeeSequence_next_check" CHECK ("nextNumber" >= 1)
);

CREATE TABLE "WorkforceCompensationRevision" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "revisionNo" INTEGER NOT NULL,
  "status" "WorkforceCompensationRevisionStatus" NOT NULL DEFAULT 'DRAFT',
  "salaryBasis" "WorkforceSalaryBasis" NOT NULL,
  "baseSalary" DECIMAL(18,4) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NPR',
  "effectiveFrom" TIMESTAMP(3) NOT NULL,
  "note" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "submittedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "approvedByUserId" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectedByUserId" TEXT,
  "decisionReason" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledByUserId" TEXT,
  "makerCheckerOverride" BOOLEAN NOT NULL DEFAULT FALSE,
  "makerCheckerOverrideReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceCompensationRevision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkforceCompensationRevision_numbers_check" CHECK (
    "revisionNo" >= 1 AND "version" >= 1 AND "baseSalary" >= 0
  ),
  CONSTRAINT "WorkforceCompensationRevision_approval_check" CHECK (
    "status" <> 'APPROVED'
    OR (
      "approvedAt" IS NOT NULL
      AND "approvedByUserId" IS NOT NULL
      AND (
        "approvedByUserId" <> "createdByUserId"
        OR (
          "makerCheckerOverride" = TRUE
          AND "makerCheckerOverrideReason" IS NOT NULL
          AND length(btrim("makerCheckerOverrideReason")) >= 5
        )
      )
    )
  )
);

CREATE TABLE "WorkforceCompensationComponent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "componentType" "WorkforceCompensationComponentType" NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "calculationMode" "WorkforceCompensationCalculationMode" NOT NULL DEFAULT 'FIXED',
  "amount" DECIMAL(18,4),
  "percentage" DECIMAL(9,4),
  "taxable" BOOLEAN NOT NULL DEFAULT TRUE,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceCompensationComponent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkforceCompensationComponent_value_check" CHECK (
    (
      "calculationMode" = 'FIXED'
      AND "amount" IS NOT NULL
      AND "amount" >= 0
      AND "percentage" IS NULL
    )
    OR
    (
      "calculationMode" = 'PERCENTAGE_OF_BASE'
      AND "percentage" IS NOT NULL
      AND "percentage" >= 0
      AND "percentage" <= 100
      AND "amount" IS NULL
    )
  )
);

CREATE TABLE "WorkforceEmploymentEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "actorUserId" TEXT,
  "reason" TEXT,
  "previousState" JSONB,
  "nextState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceEmploymentEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkforceAuditEvent" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "reason" TEXT,
  "previousState" JSONB,
  "nextState" JSONB,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WorkforceAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkforceEmployee_businessId_employeeNumber_key"
  ON "WorkforceEmployee"("businessId", "employeeNumber");
CREATE UNIQUE INDEX "WorkforceEmployee_linkedUserId_key"
  ON "WorkforceEmployee"("linkedUserId");
CREATE INDEX "WorkforceEmployee_businessId_idx"
  ON "WorkforceEmployee"("businessId");
CREATE INDEX "WorkforceEmployee_businessId_status_idx"
  ON "WorkforceEmployee"("businessId", "status");
CREATE INDEX "WorkforceEmployee_businessId_primaryOutletId_idx"
  ON "WorkforceEmployee"("businessId", "primaryOutletId");
CREATE INDEX "WorkforceEmployee_businessId_department_idx"
  ON "WorkforceEmployee"("businessId", "department");
CREATE INDEX "WorkforceEmployee_businessId_designation_idx"
  ON "WorkforceEmployee"("businessId", "designation");

CREATE UNIQUE INDEX "WorkforceEmployeeSequence_businessId_key"
  ON "WorkforceEmployeeSequence"("businessId");

CREATE UNIQUE INDEX "WorkforceCompensationRevision_businessId_employeeId_revisionNo_key"
  ON "WorkforceCompensationRevision"("businessId", "employeeId", "revisionNo");
CREATE UNIQUE INDEX "WorkforceCompensationRevision_one_effective_approved_idx"
  ON "WorkforceCompensationRevision"("businessId", "employeeId", "effectiveFrom")
  WHERE "status" = 'APPROVED';
CREATE INDEX "WorkforceCompensationRevision_businessId_employeeId_idx"
  ON "WorkforceCompensationRevision"("businessId", "employeeId");
CREATE INDEX "WorkforceCompensationRevision_businessId_status_idx"
  ON "WorkforceCompensationRevision"("businessId", "status");
CREATE INDEX "WorkforceCompensationRevision_businessId_effectiveFrom_idx"
  ON "WorkforceCompensationRevision"("businessId", "effectiveFrom");

CREATE UNIQUE INDEX "WorkforceCompensationComponent_revisionId_code_key"
  ON "WorkforceCompensationComponent"("revisionId", "code");
CREATE INDEX "WorkforceCompensationComponent_businessId_revisionId_idx"
  ON "WorkforceCompensationComponent"("businessId", "revisionId");
CREATE INDEX "WorkforceCompensationComponent_businessId_componentType_idx"
  ON "WorkforceCompensationComponent"("businessId", "componentType");

CREATE INDEX "WorkforceEmploymentEvent_businessId_employeeId_createdAt_idx"
  ON "WorkforceEmploymentEvent"("businessId", "employeeId", "createdAt");
CREATE INDEX "WorkforceEmploymentEvent_businessId_action_createdAt_idx"
  ON "WorkforceEmploymentEvent"("businessId", "action", "createdAt");

CREATE INDEX "WorkforceAuditEvent_businessId_entityType_entityId_createdAt_idx"
  ON "WorkforceAuditEvent"("businessId", "entityType", "entityId", "createdAt");
CREATE INDEX "WorkforceAuditEvent_businessId_action_createdAt_idx"
  ON "WorkforceAuditEvent"("businessId", "action", "createdAt");

ALTER TABLE "WorkforceEmployee"
  ADD CONSTRAINT "WorkforceEmployee_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmployee"
  ADD CONSTRAINT "WorkforceEmployee_linkedUserId_fkey"
  FOREIGN KEY ("linkedUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmployee"
  ADD CONSTRAINT "WorkforceEmployee_primaryOutletId_fkey"
  FOREIGN KEY ("primaryOutletId") REFERENCES "Outlet"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmployee"
  ADD CONSTRAINT "WorkforceEmployee_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmployeeSequence"
  ADD CONSTRAINT "WorkforceEmployeeSequence_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceCompensationRevision"
  ADD CONSTRAINT "WorkforceCompensationRevision_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceCompensationRevision"
  ADD CONSTRAINT "WorkforceCompensationRevision_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceCompensationRevision"
  ADD CONSTRAINT "WorkforceCompensationRevision_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceCompensationComponent"
  ADD CONSTRAINT "WorkforceCompensationComponent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceCompensationComponent"
  ADD CONSTRAINT "WorkforceCompensationComponent_revisionId_fkey"
  FOREIGN KEY ("revisionId") REFERENCES "WorkforceCompensationRevision"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmploymentEvent"
  ADD CONSTRAINT "WorkforceEmploymentEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceEmploymentEvent"
  ADD CONSTRAINT "WorkforceEmploymentEvent_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "WorkforceEmployee"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkforceAuditEvent"
  ADD CONSTRAINT "WorkforceAuditEvent_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
