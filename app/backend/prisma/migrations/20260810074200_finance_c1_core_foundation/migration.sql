-- Lane C / Finance C1B — canonical Finance Core foundation
-- Generated against current live collector baseline 2026-08-09 20:30:59 +05:45.
-- Finance-only: no Ledger, Payments, CashSession, Billing/Fiscal, or Inventory DDL.
-- Rebased after 20260809203500_lane_b_b1a_inventory_data_authority.

BEGIN;

-- Extend shared module identity without exposing it to tenants; governance remains application-owned.
ALTER TYPE "PlatformModuleKey" ADD VALUE IF NOT EXISTS 'FINANCE_CORE';

CREATE TYPE "FinanceAccountClass" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');
CREATE TYPE "FinanceNormalBalance" AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE "FinanceAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "FinanceDimensionType" AS ENUM ('OUTLET', 'DEPARTMENT', 'COST_CENTER', 'REVENUE_CENTER', 'PROPERTY');
CREATE TYPE "FinanceDimensionStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "FinanceJournalType" AS ENUM ('AUTOMATIC', 'MANUAL', 'OPENING', 'MIGRATION', 'REVERSAL', 'CORRECTION');
CREATE TYPE "FinanceJournalStatus" AS ENUM ('DRAFT', 'APPROVED', 'POSTED', 'REVERSED');
CREATE TYPE "FinanceAccountingPeriodStatus" AS ENUM ('OPEN', 'CLOSING', 'CLOSED');
CREATE TYPE "FinanceAccountingPeriodEventType" AS ENUM ('CREATED', 'CLOSE_STARTED', 'CLOSED', 'REOPENED');
CREATE TYPE "AccountingEventStatus" AS ENUM ('RECEIVED', 'POSTED', 'FAILED', 'REVERSED');
CREATE TYPE "FinanceCashFlowClass" AS ENUM ('OPERATING', 'INVESTING', 'FINANCING', 'NON_CASH');
CREATE TYPE "FinanceOpeningBalanceStatus" AS ENUM ('DRAFT', 'VALIDATED', 'APPROVED', 'POSTED', 'REVERSED');
CREATE TYPE "FinanceMigrationStatus" AS ENUM ('DRAFT', 'VALIDATED', 'APPROVED', 'POSTED', 'REVERSED');

CREATE TABLE "FinanceAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "class" "FinanceAccountClass" NOT NULL,
    "normalBalance" "FinanceNormalBalance" NOT NULL,
    "cashFlowClass" "FinanceCashFlowClass",
    "parentId" TEXT,
    "isPostingAccount" BOOLEAN NOT NULL DEFAULT TRUE,
    "allowManualPosting" BOOLEAN NOT NULL DEFAULT TRUE,
    "status" "FinanceAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdByName" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccountRoleMap" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdByName" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceAccountRoleMap_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceDimension" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "type" "FinanceDimensionType" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceEntityId" TEXT,
    "parentId" TEXT,
    "status" "FinanceDimensionStatus" NOT NULL DEFAULT 'ACTIVE',
    "metadata" JSONB,
    "archivedAt" TIMESTAMP(3),
    "archivedReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceDimension_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccountingPeriod" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "FinanceAccountingPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedByName" TEXT,
    "closeReason" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenedById" TEXT,
    "reopenedByName" TEXT,
    "reopenReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceAccountingPeriod_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccountingPeriodEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "accountingPeriodId" TEXT NOT NULL,
    "type" "FinanceAccountingPeriodEventType" NOT NULL,
    "fromStatus" "FinanceAccountingPeriodStatus",
    "toStatus" "FinanceAccountingPeriodStatus" NOT NULL,
    "actorUserId" TEXT,
    "actorName" TEXT,
    "reason" TEXT,
    "impactSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceAccountingPeriodEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AccountingEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0',
    "eventType" TEXT NOT NULL,
    "sourceModule" TEXT NOT NULL,
    "sourceDocumentType" TEXT NOT NULL,
    "sourceDocumentId" TEXT NOT NULL,
    "sourceDocumentNumber" TEXT,
    "sourceRevision" INTEGER NOT NULL DEFAULT 1,
    "businessDate" TIMESTAMP(3) NOT NULL,
    "postingDate" TIMESTAMP(3) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "outletId" TEXT,
    "propertyRef" TEXT,
    "departmentRef" TEXT,
    "costCenterRef" TEXT,
    "revenueCenterRef" TEXT,
    "counterpartyKind" TEXT,
    "counterpartyEntityId" TEXT,
    "legacyLedgerAccountId" TEXT,
    "counterpartyName" TEXT,
    "counterpartyPanOrVat" TEXT,
    "netAmount" DECIMAL(65,30),
    "taxableAmount" DECIMAL(65,30),
    "nonTaxableAmount" DECIMAL(65,30),
    "inputVatAmount" DECIMAL(65,30),
    "outputVatAmount" DECIMAL(65,30),
    "grossAmount" DECIMAL(65,30) NOT NULL,
    "components" JSONB NOT NULL,
    "metadataSnapshot" JSONB NOT NULL,
    "status" "AccountingEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "reversesEventId" TEXT,
    "correctsEventId" TEXT,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AccountingEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceJournalSequence" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT 'JV',
    "currentNumber" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceJournalSequence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceJournal" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "accountingPeriodId" TEXT NOT NULL,
    "accountingEventId" TEXT,
    "journalNumber" TEXT NOT NULL,
    "sequenceNumber" INTEGER,
    "type" "FinanceJournalType" NOT NULL,
    "status" "FinanceJournalStatus" NOT NULL DEFAULT 'DRAFT',
    "businessDate" TIMESTAMP(3) NOT NULL,
    "postingDate" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NPR',
    "sourceModule" TEXT,
    "sourceDocumentType" TEXT,
    "sourceDocumentId" TEXT,
    "sourceDocumentNumber" TEXT,
    "postingRuleKey" TEXT,
    "postingRuleVersion" INTEGER,
    "description" TEXT NOT NULL,
    "totalDebit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalCredit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "postedByName" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "reversalOfJournalId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceJournal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceJournalLine" (
    "id" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "debitAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "creditAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "counterpartyKind" TEXT,
    "counterpartyId" TEXT,
    "counterpartyName" TEXT,
    "sourceLineRef" TEXT,
    "taxCode" TEXT,
    "taxRate" DECIMAL(65,30),
    "taxAmount" DECIMAL(65,30),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceJournalLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceJournalLineDimension" (
    "id" TEXT NOT NULL,
    "journalLineId" TEXT NOT NULL,
    "dimensionId" TEXT NOT NULL,
    "dimensionType" "FinanceDimensionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceJournalLineDimension_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceOpeningBalanceBatch" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "accountingPeriodId" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "status" "FinanceOpeningBalanceStatus" NOT NULL DEFAULT 'DRAFT',
    "cutoverDate" TIMESTAMP(3) NOT NULL,
    "sourceDescription" TEXT NOT NULL,
    "totalDebit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalCredit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "validationSnapshot" JSONB,
    "validatedAt" TIMESTAMP(3),
    "validatedById" TEXT,
    "validatedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "postedByName" TEXT,
    "postedJournalId" TEXT,
    "reversalReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceOpeningBalanceBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceOpeningBalanceLine" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "debitAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "creditAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "dimensions" JSONB,
    "sourceReference" TEXT,
    "legacyLedgerAccountId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceOpeningBalanceLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceMigrationBatch" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "status" "FinanceMigrationStatus" NOT NULL DEFAULT 'DRAFT',
    "sourceSystem" TEXT NOT NULL,
    "cutoverDate" TIMESTAMP(3) NOT NULL,
    "sourceSnapshotHash" TEXT NOT NULL,
    "sourceRecordCount" INTEGER NOT NULL DEFAULT 0,
    "openingBalanceBatchId" TEXT,
    "reconciliationSnapshot" JSONB,
    "validationErrors" JSONB,
    "differenceAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "validatedAt" TIMESTAMP(3),
    "validatedById" TEXT,
    "validatedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "postedByName" TEXT,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceMigrationBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAuditEvent" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorName" TEXT,
    "reason" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AccountingEvent_reversesEventId_key" ON "AccountingEvent"("reversesEventId");
CREATE UNIQUE INDEX "AccountingEvent_correctsEventId_key" ON "AccountingEvent"("correctsEventId");
CREATE UNIQUE INDEX "FinanceJournal_accountingEventId_key" ON "FinanceJournal"("accountingEventId");
CREATE UNIQUE INDEX "FinanceJournal_reversalOfJournalId_key" ON "FinanceJournal"("reversalOfJournalId");
CREATE UNIQUE INDEX "FinanceOpeningBalanceBatch_postedJournalId_key" ON "FinanceOpeningBalanceBatch"("postedJournalId");
CREATE UNIQUE INDEX "FinanceMigrationBatch_openingBalanceBatchId_key" ON "FinanceMigrationBatch"("openingBalanceBatchId");
CREATE UNIQUE INDEX "FinanceAccount_businessId_code_key" ON "FinanceAccount"("businessId", "code");
CREATE INDEX "FinanceAccount_businessId_idx" ON "FinanceAccount"("businessId");
CREATE INDEX "FinanceAccount_businessId_class_idx" ON "FinanceAccount"("businessId", "class");
CREATE INDEX "FinanceAccount_businessId_status_idx" ON "FinanceAccount"("businessId", "status");
CREATE INDEX "FinanceAccount_parentId_idx" ON "FinanceAccount"("parentId");
CREATE INDEX "FinanceAccount_name_idx" ON "FinanceAccount"("name");
CREATE UNIQUE INDEX "FinanceAccountRoleMap_businessId_roleKey_key" ON "FinanceAccountRoleMap"("businessId", "roleKey");
CREATE INDEX "FinanceAccountRoleMap_businessId_idx" ON "FinanceAccountRoleMap"("businessId");
CREATE INDEX "FinanceAccountRoleMap_accountId_idx" ON "FinanceAccountRoleMap"("accountId");
CREATE INDEX "FinanceAccountRoleMap_isActive_idx" ON "FinanceAccountRoleMap"("isActive");
CREATE UNIQUE INDEX "FinanceDimension_businessId_type_code_key" ON "FinanceDimension"("businessId", "type", "code");
CREATE INDEX "FinanceDimension_businessId_idx" ON "FinanceDimension"("businessId");
CREATE INDEX "FinanceDimension_businessId_type_status_idx" ON "FinanceDimension"("businessId", "type", "status");
CREATE INDEX "FinanceDimension_businessId_type_sourceEntityId_idx" ON "FinanceDimension"("businessId", "type", "sourceEntityId");
CREATE INDEX "FinanceDimension_parentId_idx" ON "FinanceDimension"("parentId");
CREATE UNIQUE INDEX "FinanceAccountingPeriod_businessId_periodKey_key" ON "FinanceAccountingPeriod"("businessId", "periodKey");
CREATE INDEX "FinanceAccountingPeriod_businessId_idx" ON "FinanceAccountingPeriod"("businessId");
CREATE INDEX "FinanceAccountingPeriod_fiscalYearId_idx" ON "FinanceAccountingPeriod"("fiscalYearId");
CREATE INDEX "FinanceAccountingPeriod_businessId_status_idx" ON "FinanceAccountingPeriod"("businessId", "status");
CREATE INDEX "FinanceAccountingPeriod_startsAt_endsAt_idx" ON "FinanceAccountingPeriod"("startsAt", "endsAt");
CREATE INDEX "FinanceAccountingPeriodEvent_businessId_idx" ON "FinanceAccountingPeriodEvent"("businessId");
CREATE INDEX "FinanceAccountingPeriodEvent_accountingPeriodId_createdAt_idx" ON "FinanceAccountingPeriodEvent"("accountingPeriodId", "createdAt");
CREATE INDEX "FinanceAccountingPeriodEvent_type_idx" ON "FinanceAccountingPeriodEvent"("type");
CREATE UNIQUE INDEX "AccountingEvent_businessId_eventId_key" ON "AccountingEvent"("businessId", "eventId");
CREATE UNIQUE INDEX "AccountingEvent_businessId_idempotencyKey_key" ON "AccountingEvent"("businessId", "idempotencyKey");
CREATE INDEX "AccountingEvent_businessId_idx" ON "AccountingEvent"("businessId");
CREATE INDEX "AccountingEvent_businessId_status_idx" ON "AccountingEvent"("businessId", "status");
CREATE INDEX "AccountingEvent_businessId_eventType_idx" ON "AccountingEvent"("businessId", "eventType");
CREATE INDEX "AccountingEvent_source_document_idx" ON "AccountingEvent"("businessId", "sourceModule", "sourceDocumentType", "sourceDocumentId");
CREATE INDEX "AccountingEvent_businessId_postingDate_idx" ON "AccountingEvent"("businessId", "postingDate");
CREATE INDEX "AccountingEvent_outletId_idx" ON "AccountingEvent"("outletId");
CREATE INDEX "AccountingEvent_acceptedAt_idx" ON "AccountingEvent"("acceptedAt");
CREATE UNIQUE INDEX "FinanceJournalSequence_businessId_fiscalYearId_key" ON "FinanceJournalSequence"("businessId", "fiscalYearId");
CREATE INDEX "FinanceJournalSequence_businessId_idx" ON "FinanceJournalSequence"("businessId");
CREATE INDEX "FinanceJournalSequence_fiscalYearId_idx" ON "FinanceJournalSequence"("fiscalYearId");
CREATE UNIQUE INDEX "FinanceJournal_businessId_journalNumber_key" ON "FinanceJournal"("businessId", "journalNumber");
CREATE INDEX "FinanceJournal_businessId_idx" ON "FinanceJournal"("businessId");
CREATE INDEX "FinanceJournal_accountingPeriodId_idx" ON "FinanceJournal"("accountingPeriodId");
CREATE INDEX "FinanceJournal_businessId_status_idx" ON "FinanceJournal"("businessId", "status");
CREATE INDEX "FinanceJournal_businessId_postingDate_idx" ON "FinanceJournal"("businessId", "postingDate");
CREATE INDEX "FinanceJournal_source_document_idx" ON "FinanceJournal"("businessId", "sourceModule", "sourceDocumentType", "sourceDocumentId");
CREATE UNIQUE INDEX "FinanceJournalLine_journalId_lineNumber_key" ON "FinanceJournalLine"("journalId", "lineNumber");
CREATE INDEX "FinanceJournalLine_journalId_idx" ON "FinanceJournalLine"("journalId");
CREATE INDEX "FinanceJournalLine_accountId_idx" ON "FinanceJournalLine"("accountId");
CREATE INDEX "FinanceJournalLine_counterpartyKind_counterpartyId_idx" ON "FinanceJournalLine"("counterpartyKind", "counterpartyId");
CREATE UNIQUE INDEX "FinanceJournalLineDimension_journalLineId_dimensionType_key" ON "FinanceJournalLineDimension"("journalLineId", "dimensionType");
CREATE INDEX "FinanceJournalLineDimension_journalLineId_idx" ON "FinanceJournalLineDimension"("journalLineId");
CREATE INDEX "FinanceJournalLineDimension_dimensionId_idx" ON "FinanceJournalLineDimension"("dimensionId");
CREATE UNIQUE INDEX "FinanceOpeningBalanceBatch_businessId_batchNumber_key" ON "FinanceOpeningBalanceBatch"("businessId", "batchNumber");
CREATE INDEX "FinanceOpeningBalanceBatch_businessId_idx" ON "FinanceOpeningBalanceBatch"("businessId");
CREATE INDEX "FinanceOpeningBalanceBatch_fiscalYearId_idx" ON "FinanceOpeningBalanceBatch"("fiscalYearId");
CREATE INDEX "FinanceOpeningBalanceBatch_accountingPeriodId_idx" ON "FinanceOpeningBalanceBatch"("accountingPeriodId");
CREATE INDEX "FinanceOpeningBalanceBatch_businessId_status_idx" ON "FinanceOpeningBalanceBatch"("businessId", "status");
CREATE INDEX "FinanceOpeningBalanceBatch_cutoverDate_idx" ON "FinanceOpeningBalanceBatch"("cutoverDate");
CREATE UNIQUE INDEX "FinanceOpeningBalanceLine_batchId_lineNumber_key" ON "FinanceOpeningBalanceLine"("batchId", "lineNumber");
CREATE INDEX "FinanceOpeningBalanceLine_batchId_idx" ON "FinanceOpeningBalanceLine"("batchId");
CREATE INDEX "FinanceOpeningBalanceLine_accountId_idx" ON "FinanceOpeningBalanceLine"("accountId");
CREATE INDEX "FinanceOpeningBalanceLine_legacyLedgerAccountId_idx" ON "FinanceOpeningBalanceLine"("legacyLedgerAccountId");
CREATE UNIQUE INDEX "FinanceMigrationBatch_businessId_batchNumber_key" ON "FinanceMigrationBatch"("businessId", "batchNumber");
CREATE INDEX "FinanceMigrationBatch_businessId_idx" ON "FinanceMigrationBatch"("businessId");
CREATE INDEX "FinanceMigrationBatch_businessId_status_idx" ON "FinanceMigrationBatch"("businessId", "status");
CREATE INDEX "FinanceMigrationBatch_cutoverDate_idx" ON "FinanceMigrationBatch"("cutoverDate");
CREATE INDEX "FinanceMigrationBatch_sourceSnapshotHash_idx" ON "FinanceMigrationBatch"("sourceSnapshotHash");
CREATE INDEX "FinanceAuditEvent_businessId_idx" ON "FinanceAuditEvent"("businessId");
CREATE INDEX "FinanceAuditEvent_businessId_entityType_entityId_idx" ON "FinanceAuditEvent"("businessId", "entityType", "entityId");
CREATE INDEX "FinanceAuditEvent_businessId_action_idx" ON "FinanceAuditEvent"("businessId", "action");
CREATE INDEX "FinanceAuditEvent_createdAt_idx" ON "FinanceAuditEvent"("createdAt");

ALTER TABLE "FinanceAccount" ADD CONSTRAINT "FinanceAccount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccount" ADD CONSTRAINT "FinanceAccount_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountRoleMap" ADD CONSTRAINT "FinanceAccountRoleMap_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountRoleMap" ADD CONSTRAINT "FinanceAccountRoleMap_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceDimension" ADD CONSTRAINT "FinanceDimension_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceDimension" ADD CONSTRAINT "FinanceDimension_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "FinanceDimension"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountingPeriod" ADD CONSTRAINT "FinanceAccountingPeriod_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountingPeriod" ADD CONSTRAINT "FinanceAccountingPeriod_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountingPeriodEvent" ADD CONSTRAINT "FinanceAccountingPeriodEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAccountingPeriodEvent" ADD CONSTRAINT "FinanceAccountingPeriodEvent_accountingPeriodId_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountingEvent" ADD CONSTRAINT "AccountingEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountingEvent" ADD CONSTRAINT "AccountingEvent_reversesEventId_fkey" FOREIGN KEY ("reversesEventId") REFERENCES "AccountingEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccountingEvent" ADD CONSTRAINT "AccountingEvent_correctsEventId_fkey" FOREIGN KEY ("correctsEventId") REFERENCES "AccountingEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalSequence" ADD CONSTRAINT "FinanceJournalSequence_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalSequence" ADD CONSTRAINT "FinanceJournalSequence_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_accountingPeriodId_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_accountingEventId_fkey" FOREIGN KEY ("accountingEventId") REFERENCES "AccountingEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_reversalOfJournalId_fkey" FOREIGN KEY ("reversalOfJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalLine" ADD CONSTRAINT "FinanceJournalLine_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalLine" ADD CONSTRAINT "FinanceJournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalLineDimension" ADD CONSTRAINT "FinanceJournalLineDimension_journalLineId_fkey" FOREIGN KEY ("journalLineId") REFERENCES "FinanceJournalLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceJournalLineDimension" ADD CONSTRAINT "FinanceJournalLineDimension_dimensionId_fkey" FOREIGN KEY ("dimensionId") REFERENCES "FinanceDimension"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_accountingPeriodId_fkey" FOREIGN KEY ("accountingPeriodId") REFERENCES "FinanceAccountingPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_postedJournalId_fkey" FOREIGN KEY ("postedJournalId") REFERENCES "FinanceJournal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceLine" ADD CONSTRAINT "FinanceOpeningBalanceLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "FinanceOpeningBalanceBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceOpeningBalanceLine" ADD CONSTRAINT "FinanceOpeningBalanceLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinanceAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceMigrationBatch" ADD CONSTRAINT "FinanceMigrationBatch_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceMigrationBatch" ADD CONSTRAINT "FinanceMigrationBatch_openingBalanceBatchId_fkey" FOREIGN KEY ("openingBalanceBatchId") REFERENCES "FinanceOpeningBalanceBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceAuditEvent" ADD CONSTRAINT "FinanceAuditEvent_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceJournalLine" ADD CONSTRAINT "FinanceJournalLine_debitAmount_nonnegative" CHECK ("debitAmount" >= 0);
ALTER TABLE "FinanceJournalLine" ADD CONSTRAINT "FinanceJournalLine_creditAmount_nonnegative" CHECK ("creditAmount" >= 0);
ALTER TABLE "FinanceJournalLine" ADD CONSTRAINT "FinanceJournalLine_exactly_one_side_positive" CHECK ((("debitAmount" > 0 AND "creditAmount" = 0) OR ("creditAmount" > 0 AND "debitAmount" = 0)));
ALTER TABLE "FinanceOpeningBalanceLine" ADD CONSTRAINT "FinanceOpeningBalanceLine_debitAmount_nonnegative" CHECK ("debitAmount" >= 0);
ALTER TABLE "FinanceOpeningBalanceLine" ADD CONSTRAINT "FinanceOpeningBalanceLine_creditAmount_nonnegative" CHECK ("creditAmount" >= 0);
ALTER TABLE "FinanceOpeningBalanceLine" ADD CONSTRAINT "FinanceOpeningBalanceLine_exactly_one_side_positive" CHECK ((("debitAmount" > 0 AND "creditAmount" = 0) OR ("creditAmount" > 0 AND "debitAmount" = 0)));
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_totalDebit_nonnegative" CHECK ("totalDebit" >= 0);
ALTER TABLE "FinanceJournal" ADD CONSTRAINT "FinanceJournal_totalCredit_nonnegative" CHECK ("totalCredit" >= 0);
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_totalDebit_nonnegative" CHECK ("totalDebit" >= 0);
ALTER TABLE "FinanceOpeningBalanceBatch" ADD CONSTRAINT "FinanceOpeningBalanceBatch_totalCredit_nonnegative" CHECK ("totalCredit" >= 0);

COMMIT;
