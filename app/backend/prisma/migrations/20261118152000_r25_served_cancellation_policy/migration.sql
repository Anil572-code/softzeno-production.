-- R25: additive policy; existing restaurants remain in direct cancellation mode.
ALTER TABLE "PosOrderControlSetting"
ADD COLUMN IF NOT EXISTS "requireApprovalForServedCancellation" BOOLEAN NOT NULL DEFAULT FALSE;
