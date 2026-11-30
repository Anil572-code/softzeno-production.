-- SoftZeno Lane-B RC-MO-2 R2B
-- Legacy global Recipe lifecycle index retirement.
--
-- Read-only diagnostic evidence from 2026-09-23 proved that two pre-R2B
-- global indexes still enforce one APPROVED effective/scheduled Recipe version
-- across the entire Business Recipe identity:
--   RCVersion_one_current_per_recipe_uidx
--   RCVersion_one_scheduled_per_recipe_uidx
--
-- R2B requires Business authority and independent per-outlet authority to coexist.
-- Canonical BUSINESS and OUTLET scoped lifecycle indexes already exist and remain
-- authoritative. This migration removes only the two exact obsolete indexes that
-- were observed in the live database and fails closed if the scoped authority is
-- not present.

BEGIN;

-- Prove all canonical R2B scoped lifecycle indexes exist before removing legacy guards.
DO $$
DECLARE
  missing_count integer;
BEGIN
  SELECT COUNT(*)::int
  INTO missing_count
  FROM (VALUES
    ('RCVersion_business_one_working_idx'),
    ('RCVersion_outlet_one_working_idx'),
    ('RCVersion_business_one_effective_idx'),
    ('RCVersion_outlet_one_effective_idx'),
    ('RCVersion_business_one_scheduled_idx'),
    ('RCVersion_outlet_one_scheduled_idx')
  ) AS required(indexname)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_indexes p
    WHERE p.schemaname = current_schema()
      AND p.tablename = 'RecipeCostingVersion'
      AND p.indexname = required.indexname
  );

  IF missing_count <> 0 THEN
    RAISE EXCEPTION 'R2B approval-index closure refused: % canonical scoped lifecycle index(es) are missing', missing_count;
  END IF;
END
$$;

-- Retire only the exact legacy indexes proven by the live diagnostic.
DROP INDEX IF EXISTS "RCVersion_one_current_per_recipe_uidx";
DROP INDEX IF EXISTS "RCVersion_one_scheduled_per_recipe_uidx";

-- Fail closed if either exact obsolete index remains.
DO $$
DECLARE
  remaining_count integer;
BEGIN
  SELECT COUNT(*)::int
  INTO remaining_count
  FROM pg_indexes
  WHERE schemaname = current_schema()
    AND tablename = 'RecipeCostingVersion'
    AND indexname IN (
      'RCVersion_one_current_per_recipe_uidx',
      'RCVersion_one_scheduled_per_recipe_uidx'
    );

  IF remaining_count <> 0 THEN
    RAISE EXCEPTION 'R2B approval-index closure failed: % exact legacy global lifecycle index(es) remain', remaining_count;
  END IF;
END
$$;

COMMIT;
