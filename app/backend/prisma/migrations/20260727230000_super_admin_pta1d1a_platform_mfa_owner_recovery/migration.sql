DO $$
DECLARE
  active_owner_count INTEGER;
  legacy_super_admin_count INTEGER;
  reserved_pending_invitation_count INTEGER;
BEGIN
  SELECT COUNT(*)
  INTO active_owner_count
  FROM "PlatformStaffMembership"
  WHERE "role" = 'PLATFORM_OWNER' AND "status" = 'ACTIVE';

  SELECT COUNT(*)
  INTO legacy_super_admin_count
  FROM "PlatformStaffMembership"
  WHERE "role" = 'SUPER_ADMIN' AND "status" <> 'ARCHIVED';

  SELECT COUNT(*)
  INTO reserved_pending_invitation_count
  FROM "PlatformStaffInvitation"
  WHERE
    "status" = 'PENDING'
    AND "role" IN ('PLATFORM_OWNER', 'SUPER_ADMIN');

  IF active_owner_count <> 1 THEN
    RAISE EXCEPTION
      'PTA1D.1A requires exactly one active Platform Owner; found %.',
      active_owner_count;
  END IF;

  IF legacy_super_admin_count <> 0 THEN
    RAISE EXCEPTION
      'PTA1D.1A requires zero non-archived legacy Super Admin memberships; found %.',
      legacy_super_admin_count;
  END IF;

  IF reserved_pending_invitation_count <> 0 THEN
    RAISE EXCEPTION
      'PTA1D.1A requires zero pending reserved-authority invitations; found %.',
      reserved_pending_invitation_count;
  END IF;
END $$;

DO $$
BEGIN
  CREATE TYPE "PlatformMfaEnrollmentStatus" AS ENUM ('PENDING', 'ACTIVE', 'DISABLED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "PlatformMfaChallengePurpose" AS ENUM ('ENROLLMENT', 'LOGIN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "PlatformMfaChallengeStatus" AS ENUM ('PENDING', 'VERIFIED', 'CONSUMED', 'EXPIRED', 'REVOKED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_ENROLLMENT_STARTED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_ENABLED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_CHALLENGE_FAILED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_VERIFIED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_RECOVERY_CODE_USED';
ALTER TYPE "PlatformAccessEventAction" ADD VALUE IF NOT EXISTS 'MFA_RECOVERY_CODES_REGENERATED';

ALTER TABLE "PlatformStaffMembership"
  ADD COLUMN IF NOT EXISTS "mfaRequired" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "PlatformMfaEnrollment" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "membershipId" TEXT NOT NULL,
  "status" "PlatformMfaEnrollmentStatus" NOT NULL DEFAULT 'PENDING',
  "encryptedSecret" TEXT NOT NULL,
  "secretIv" TEXT NOT NULL,
  "secretAuthTag" TEXT NOT NULL,
  "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1,
  "activatedAt" TIMESTAMP(3),
  "disabledAt" TIMESTAMP(3),
  "lastVerifiedAt" TIMESTAMP(3),
  "failedAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "firstFailedAttemptAt" TIMESTAMP(3),
  "lockedUntil" TIMESTAMP(3),
  "recoveryCodesGeneratedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformMfaEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PlatformMfaRecoveryCode" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revocationReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformMfaRecoveryCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PlatformMfaChallenge" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "membershipId" TEXT NOT NULL,
  "enrollmentId" TEXT,
  "purpose" "PlatformMfaChallengePurpose" NOT NULL,
  "status" "PlatformMfaChallengeStatus" NOT NULL DEFAULT 'PENDING',
  "failedAttemptCount" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  "userAgent" TEXT,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformMfaChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaEnrollment_reference_key"
  ON "PlatformMfaEnrollment"("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaEnrollment_userId_key"
  ON "PlatformMfaEnrollment"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaEnrollment_membershipId_key"
  ON "PlatformMfaEnrollment"("membershipId");
CREATE INDEX IF NOT EXISTS "PlatformMfaEnrollment_status_idx"
  ON "PlatformMfaEnrollment"("status");
CREATE INDEX IF NOT EXISTS "PlatformMfaEnrollment_lockedUntil_idx"
  ON "PlatformMfaEnrollment"("lockedUntil");
CREATE INDEX IF NOT EXISTS "PlatformMfaEnrollment_lastVerifiedAt_idx"
  ON "PlatformMfaEnrollment"("lastVerifiedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaRecoveryCode_enrollmentId_codeHash_key"
  ON "PlatformMfaRecoveryCode"("enrollmentId", "codeHash");
CREATE INDEX IF NOT EXISTS "PlatformMfaRecoveryCode_enrollmentId_consumedAt_revokedAt_idx"
  ON "PlatformMfaRecoveryCode"("enrollmentId", "consumedAt", "revokedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaChallenge_reference_key"
  ON "PlatformMfaChallenge"("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "PlatformMfaChallenge_tokenHash_key"
  ON "PlatformMfaChallenge"("tokenHash");
CREATE INDEX IF NOT EXISTS "PlatformMfaChallenge_userId_status_expiresAt_idx"
  ON "PlatformMfaChallenge"("userId", "status", "expiresAt");
CREATE INDEX IF NOT EXISTS "PlatformMfaChallenge_membershipId_status_expiresAt_idx"
  ON "PlatformMfaChallenge"("membershipId", "status", "expiresAt");
CREATE INDEX IF NOT EXISTS "PlatformMfaChallenge_enrollmentId_status_idx"
  ON "PlatformMfaChallenge"("enrollmentId", "status");
CREATE INDEX IF NOT EXISTS "PlatformMfaChallenge_purpose_status_expiresAt_idx"
  ON "PlatformMfaChallenge"("purpose", "status", "expiresAt");

DO $$
BEGIN
  ALTER TABLE "PlatformMfaEnrollment"
    ADD CONSTRAINT "PlatformMfaEnrollment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "PlatformMfaEnrollment"
    ADD CONSTRAINT "PlatformMfaEnrollment_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "PlatformStaffMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "PlatformMfaRecoveryCode"
    ADD CONSTRAINT "PlatformMfaRecoveryCode_enrollmentId_fkey"
    FOREIGN KEY ("enrollmentId") REFERENCES "PlatformMfaEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "PlatformMfaChallenge"
    ADD CONSTRAINT "PlatformMfaChallenge_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "PlatformMfaChallenge"
    ADD CONSTRAINT "PlatformMfaChallenge_membershipId_fkey"
    FOREIGN KEY ("membershipId") REFERENCES "PlatformStaffMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "PlatformMfaChallenge"
    ADD CONSTRAINT "PlatformMfaChallenge_enrollmentId_fkey"
    FOREIGN KEY ("enrollmentId") REFERENCES "PlatformMfaEnrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Enforce the initial mandatory-MFA policy for active high-authority roles.
UPDATE "PlatformStaffMembership"
SET
  "mfaRequired" = true,
  "securityVersion" = "securityVersion" + 1,
  "version" = "version" + 1,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE
  "status" = 'ACTIVE'
  AND "role" IN ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'FINANCE_ADMIN')
  AND "mfaRequired" = false;

-- Existing bearer sessions for newly-required accounts must not bypass MFA.
UPDATE "PlatformSession"
SET
  "status" = 'REVOKED',
  "revokedAt" = CURRENT_TIMESTAMP,
  "revocationReason" = 'Mandatory platform MFA policy activated.'
WHERE
  "status" = 'ACTIVE'
  AND "membershipId" IN (
    SELECT "id"
    FROM "PlatformStaffMembership"
    WHERE
      "status" = 'ACTIVE'
      AND "mfaRequired" = true
      AND "role" IN ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'FINANCE_ADMIN')
  );
