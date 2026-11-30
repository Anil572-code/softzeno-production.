BEGIN;

ALTER TABLE "UserOutletAccess"
ADD COLUMN "roleBaselinePermissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Backfill the baseline snapshot from the assigned role profile wherever possible.
UPDATE "UserOutletAccess" AS access
SET "roleBaselinePermissions" = role."permissions"
FROM "StaffAccessRole" AS role
WHERE access."staffAccessRoleId" = role."id";

-- Legacy/unlinked assignments fall back to the current effective set. This is conservative:
-- the first future governed rebase will not silently invent permissions that were not stored.
UPDATE "UserOutletAccess"
SET "roleBaselinePermissions" = "permissions"
WHERE cardinality("roleBaselinePermissions") = 0
  AND cardinality("permissions") > 0;

COMMIT;
