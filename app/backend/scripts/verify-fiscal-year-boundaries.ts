import {
  fiscalYearDisplayLabel,
  fiscalYearUtcRange,
  resolveFiscalYearForDate,
} from "../src/common/utils/fiscal-year.util";

function assert(condition: unknown, message: string) {
  if (!condition) {
    throw new Error(`Fiscal-year boundary verification failed: ${message}`);
  }
}

const previous = {
  id: "fy-2082-83",
  name: "2082/83",
  startsAt: new Date("2025-07-17T00:00:00.000Z"),
  endsAt: new Date("2026-07-16T23:59:59.999Z"),
  isActive: false,
};
const current = {
  id: "fy-2083-84",
  name: "2083/84",
  startsAt: new Date("2026-07-17T00:00:00.000Z"),
  endsAt: new Date("2027-07-16T23:59:59.999Z"),
  isActive: true,
};

assert(
  resolveFiscalYearForDate([previous, current], "2026-07-16").match?.id ===
    previous.id,
  "the final calendar date of 2082/83 must resolve to 2082/83",
);
assert(
  resolveFiscalYearForDate([previous, current], "2026-07-17").match?.id ===
    current.id,
  "the first calendar date of 2083/84 must resolve to 2083/84",
);
assert(
  resolveFiscalYearForDate([previous], "2026-07-17").match === null,
  "an expired fiscal year must not be reused as the current fiscal year",
);
assert(
  resolveFiscalYearForDate(
    [
      current,
      {
        ...current,
        id: "overlap",
        name: "overlap",
      },
    ],
    "2026-07-17",
  ).overlapping.length === 1,
  "overlapping fiscal years must be detected",
);

const kathmanduRange = fiscalYearUtcRange(current, "Asia/Kathmandu");
assert(
  kathmanduRange.from.toISOString() === "2026-07-16T18:15:00.000Z",
  "Kathmandu fiscal-year start must resolve to local midnight",
);
assert(
  kathmanduRange.to.toISOString() === "2027-07-16T18:15:00.000Z",
  "Kathmandu exclusive end must resolve to midnight after the inclusive final date",
);
assert(
  fiscalYearDisplayLabel(current) ===
    "FY 2083/84 · Jul 17, 2026 – Jul 16, 2027",
  "fiscal-year display must be date-only and must not expose UTC offset time",
);

console.log("Fiscal-year boundary verification passed.");
