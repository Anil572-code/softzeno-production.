-- SoftZeno Lane-B P1G UAT-R1D
-- SZ-UAT-007 governed work-schedule weekday authority.
-- Forward-only additive migration. Existing schedules preserve prior behavior by defaulting to all seven days.

ALTER TABLE "WorkforceShiftDefinition"
ADD COLUMN "daysOfWeek" INTEGER[] NOT NULL
DEFAULT ARRAY[1,2,3,4,5,6,7]::INTEGER[];

ALTER TABLE "WorkforceShiftDefinition"
ADD CONSTRAINT "WorkforceShiftDefinition_daysOfWeek_valid"
CHECK (
  cardinality("daysOfWeek") BETWEEN 1 AND 7
  AND "daysOfWeek" <@ ARRAY[1,2,3,4,5,6,7]::INTEGER[]
);
