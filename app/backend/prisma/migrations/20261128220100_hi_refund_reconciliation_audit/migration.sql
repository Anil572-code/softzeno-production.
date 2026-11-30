-- Separate candidate migration; requires isolated rehearsal before activation.
BEGIN;
ALTER TYPE "PaymentAuditAction" ADD VALUE 'RefundReconciliationRequired';
ALTER TYPE "PaymentAuditAction" ADD VALUE 'RefundFailureConfirmed';
COMMIT;
