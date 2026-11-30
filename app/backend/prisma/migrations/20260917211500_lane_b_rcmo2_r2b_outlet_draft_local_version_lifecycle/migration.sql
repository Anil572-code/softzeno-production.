-- SoftZeno Lane-B RC-MO-2 R2B FINAL - Recovery Phase A
-- Commit enum/type authority in its own migration before any later migration consumes MATERIALIZED.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RecipeCostingVersionScope') THEN
    CREATE TYPE "RecipeCostingVersionScope" AS ENUM ('BUSINESS', 'OUTLET');
  END IF;
END $$;

ALTER TYPE "RecipeCostingExchangeStatus" ADD VALUE IF NOT EXISTS 'MATERIALIZED';
