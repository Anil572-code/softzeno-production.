-- Transactional rollback companion for 20260814160000_lane_b_procurement_p1e_evidence_history
BEGIN;

DROP TABLE IF EXISTS "ProcurementDocumentEvidence";

DELETE FROM "_prisma_migrations"
WHERE "migration_name" = '20260814160000_lane_b_procurement_p1e_evidence_history';

COMMIT;
