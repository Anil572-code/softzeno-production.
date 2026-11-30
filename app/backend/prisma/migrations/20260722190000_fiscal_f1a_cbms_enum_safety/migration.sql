-- Fiscal F1A: distinguish official CBMS success from evidence-based manual verification.
ALTER TYPE "CbmsSyncStatus" ADD VALUE IF NOT EXISTS 'MANUALLY_VERIFIED';

-- Immutable audit actions for fiscal lifecycle controls.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CBMS_MANUAL_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CBMS_MANUAL_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CBMS_RETRY_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CBMS_SKIPPED';
