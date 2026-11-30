export type FiscalYearBoundaryRecord = {
  id: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  isActive: boolean;
};

export type FiscalYearBoundaryKeys = {
  startsOn: string;
  endsOn: string;
  endExclusiveOn: string;
};

export type FiscalYearResolution = {
  match: FiscalYearBoundaryRecord | null;
  overlapping: FiscalYearBoundaryRecord[];
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

/**
 * FiscalYear.startsAt and endsAt are treated as calendar-date configuration.
 * The existing Softzeno setup stores endsAt as the inclusive final calendar
 * date, often at 23:59:59.999 UTC. Runtime report boundaries are derived in
 * the selected outlet timezone and always use an exclusive upper bound.
 */
export function utcDateKey(value: Date) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("Invalid fiscal-year date.");
  }
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(
    value.getUTCDate(),
  )}`;
}

export function addDaysToDateKey(value: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid fiscal calendar date.");
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid fiscal calendar date.");
  }
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return utcDateKey(parsed);
}

export function fiscalYearBoundaryKeys(
  fiscalYear: FiscalYearBoundaryRecord,
): FiscalYearBoundaryKeys {
  const startsOn = utcDateKey(fiscalYear.startsAt);
  const endsOn = utcDateKey(fiscalYear.endsAt);
  return {
    startsOn,
    endsOn,
    endExclusiveOn: addDaysToDateKey(endsOn, 1),
  };
}

export function normalizeTimezone(
  value: string | null | undefined,
  fallback = "Asia/Kathmandu",
) {
  const candidate = String(value ?? "").trim() || fallback;
  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: candidate,
    }).format(new Date());
    return candidate;
  } catch {
    return fallback;
  }
}

export function zonedParts(date: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: normalizeTimezone(timezone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

export function zonedDateKey(date: Date, timezone: string) {
  const parts = zonedParts(date, timezone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function timezoneOffsetMinutes(date: Date, timezone: string) {
  const parts = zonedParts(date, timezone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((localAsUtc - date.getTime()) / 60_000);
}

export function localDateKeyToUtc(value: string, timezone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new Error("Invalid local fiscal date.");
  }
  const normalizedTimezone = normalizeTimezone(timezone);
  const localAsUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    0,
    0,
    0,
    0,
  );
  let candidate = new Date(localAsUtc);
  let offset = timezoneOffsetMinutes(candidate, normalizedTimezone);
  candidate = new Date(localAsUtc - offset * 60_000);
  offset = timezoneOffsetMinutes(candidate, normalizedTimezone);
  return new Date(localAsUtc - offset * 60_000);
}

export function fiscalYearUtcRange(
  fiscalYear: FiscalYearBoundaryRecord,
  timezone: string,
) {
  const keys = fiscalYearBoundaryKeys(fiscalYear);
  return {
    ...keys,
    from: localDateKeyToUtc(keys.startsOn, timezone),
    to: localDateKeyToUtc(keys.endExclusiveOn, timezone),
  };
}

export function resolveFiscalYearForDate(
  fiscalYears: FiscalYearBoundaryRecord[],
  localDate: string,
): FiscalYearResolution {
  const matches = fiscalYears
    .filter((fiscalYear) => {
      const keys = fiscalYearBoundaryKeys(fiscalYear);
      return keys.startsOn <= localDate && localDate < keys.endExclusiveOn;
    })
    .sort((first, second) => {
      const firstKey = fiscalYearBoundaryKeys(first).startsOn;
      const secondKey = fiscalYearBoundaryKeys(second).startsOn;
      return secondKey.localeCompare(firstKey);
    });
  return {
    match: matches[0] ?? null,
    overlapping: matches.slice(1),
  };
}

export function resolvePreviousFiscalYear(
  fiscalYears: FiscalYearBoundaryRecord[],
  currentFiscalYear: FiscalYearBoundaryRecord | null,
  localDate: string,
) {
  const upperDate = currentFiscalYear
    ? fiscalYearBoundaryKeys(currentFiscalYear).startsOn
    : localDate;
  return (
    fiscalYears
      .filter((fiscalYear) => {
        const keys = fiscalYearBoundaryKeys(fiscalYear);
        return keys.endExclusiveOn <= upperDate;
      })
      .sort((first, second) => {
        const firstKey = fiscalYearBoundaryKeys(first).endExclusiveOn;
        const secondKey = fiscalYearBoundaryKeys(second).endExclusiveOn;
        return secondKey.localeCompare(firstKey);
      })[0] ?? null
  );
}

export function formatFiscalDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const date = new Date(`${value}T12:00:00.000Z`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function fiscalYearDisplayLabel(
  fiscalYear: FiscalYearBoundaryRecord,
) {
  const keys = fiscalYearBoundaryKeys(fiscalYear);
  return `FY ${fiscalYear.name} \u00b7 ${formatFiscalDateKey(
    keys.startsOn,
  )} \u2013 ${formatFiscalDateKey(keys.endsOn)}`;
}

export const SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION =
  "NEPAL_FISCAL_BOUNDARY_2082_2099_V1" as const;

export const SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE =
  "Asia/Kathmandu" as const;

export type SystemNepalFiscalYearDefinition = {
  name: string;
  startsOn: string;
  endsOn: string;
  nepaliStartsOn: string;
  nepaliEndsOn: string | null;
  nepaliPeriod: string;
};

export type NepalFiscalYearAuthority = {
  source: "SYSTEM_MANAGED";
  authorityVersion: typeof SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION;
  authorityWindowStartsOn: string;
  authorityWindowEndsOn: string;
  name: string;
  timezone: string;
  localDate: string;
  startsOn: string;
  endsOn: string;
  endExclusiveOn: string;
  englishPeriod: string;
  nepaliStartsOn: string | null;
  nepaliEndsOn: string | null;
  nepaliPeriod: string;
  certifiedBoundary: boolean | null;
};

/**
 * Versioned Nepal fiscal-year boundary authority.
 *
 * Runtime fiscal-year switching must never guess a BS calendar boundary.
 * The application therefore uses a validated, versioned boundary horizon and
 * fails closed if that horizon is ever exhausted. The horizon is extended by
 * a normal product release; restaurant/client users never prepare a year.
 *
 * Existing 2083/84 and 2084/85 labels are retained exactly to avoid changing
 * previously certified presentation metadata. Later entries deliberately use
 * "Ashadh final day" rather than asserting an unneeded day number.
 */
export const SYSTEM_NEPAL_FISCAL_CALENDAR: readonly SystemNepalFiscalYearDefinition[] = [
  {
    name: "2082/83",
    startsOn: "2025-07-17",
    endsOn: "2026-07-16",
    nepaliStartsOn: "2082-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2082 Shrawan 1 - 2083 Ashadh final day",
  },
  {
    name: "2083/84",
    startsOn: "2026-07-17",
    endsOn: "2027-07-16",
    nepaliStartsOn: "2083-04-01",
    nepaliEndsOn: "2084-03-31",
    nepaliPeriod: "2083 Shrawan 1 \u2013 2084 Ashadh 31",
  },
  {
    name: "2084/85",
    startsOn: "2027-07-17",
    endsOn: "2028-07-15",
    nepaliStartsOn: "2084-04-01",
    nepaliEndsOn: "2085-03-31",
    nepaliPeriod: "2084 Shrawan 1 \u2013 2085 Ashadh 31",
  },
  {
    name: "2085/86",
    startsOn: "2028-07-16",
    endsOn: "2029-07-16",
    nepaliStartsOn: "2085-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2085 Shrawan 1 - 2086 Ashadh final day",
  },
  {
    name: "2086/87",
    startsOn: "2029-07-17",
    endsOn: "2030-07-16",
    nepaliStartsOn: "2086-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2086 Shrawan 1 - 2087 Ashadh final day",
  },
  {
    name: "2087/88",
    startsOn: "2030-07-17",
    endsOn: "2031-07-16",
    nepaliStartsOn: "2087-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2087 Shrawan 1 - 2088 Ashadh final day",
  },
  {
    name: "2088/89",
    startsOn: "2031-07-17",
    endsOn: "2032-07-15",
    nepaliStartsOn: "2088-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2088 Shrawan 1 - 2089 Ashadh final day",
  },
  {
    name: "2089/90",
    startsOn: "2032-07-16",
    endsOn: "2033-07-16",
    nepaliStartsOn: "2089-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2089 Shrawan 1 - 2090 Ashadh final day",
  },
  {
    name: "2090/91",
    startsOn: "2033-07-17",
    endsOn: "2034-07-16",
    nepaliStartsOn: "2090-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2090 Shrawan 1 - 2091 Ashadh final day",
  },
  {
    name: "2091/92",
    startsOn: "2034-07-17",
    endsOn: "2035-07-16",
    nepaliStartsOn: "2091-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2091 Shrawan 1 - 2092 Ashadh final day",
  },
  {
    name: "2092/93",
    startsOn: "2035-07-17",
    endsOn: "2036-07-15",
    nepaliStartsOn: "2092-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2092 Shrawan 1 - 2093 Ashadh final day",
  },
  {
    name: "2093/94",
    startsOn: "2036-07-16",
    endsOn: "2037-07-16",
    nepaliStartsOn: "2093-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2093 Shrawan 1 - 2094 Ashadh final day",
  },
  {
    name: "2094/95",
    startsOn: "2037-07-17",
    endsOn: "2038-07-16",
    nepaliStartsOn: "2094-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2094 Shrawan 1 - 2095 Ashadh final day",
  },
  {
    name: "2095/96",
    startsOn: "2038-07-17",
    endsOn: "2039-07-16",
    nepaliStartsOn: "2095-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2095 Shrawan 1 - 2096 Ashadh final day",
  },
  {
    name: "2096/97",
    startsOn: "2039-07-17",
    endsOn: "2040-07-15",
    nepaliStartsOn: "2096-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2096 Shrawan 1 - 2097 Ashadh final day",
  },
  {
    name: "2097/98",
    startsOn: "2040-07-16",
    endsOn: "2041-07-16",
    nepaliStartsOn: "2097-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2097 Shrawan 1 - 2098 Ashadh final day",
  },
  {
    name: "2098/99",
    startsOn: "2041-07-17",
    endsOn: "2042-07-16",
    nepaliStartsOn: "2098-04-01",
    nepaliEndsOn: null,
    nepaliPeriod: "2098 Shrawan 1 - 2099 Ashadh final day",
  },
] as const;

export function assertSystemNepalFiscalCalendarIntegrity() {
  const seen = new Set<string>();

  for (
    let index = 0;
    index < SYSTEM_NEPAL_FISCAL_CALENDAR.length;
    index += 1
  ) {
    const definition = SYSTEM_NEPAL_FISCAL_CALENDAR[index];

    if (seen.has(definition.name)) {
      throw new Error(
        `Duplicate Nepal fiscal-authority year ${definition.name}.`,
      );
    }
    seen.add(definition.name);

    if (definition.startsOn > definition.endsOn) {
      throw new Error(
        `Invalid Nepal fiscal-authority boundary for ${definition.name}.`,
      );
    }

    const next = SYSTEM_NEPAL_FISCAL_CALENDAR[index + 1];
    if (
      next &&
      addDaysToDateKey(definition.endsOn, 1) !== next.startsOn
    ) {
      throw new Error(
        `Nepal fiscal-authority boundary gap detected between ${definition.name} and ${next.name}.`,
      );
    }
  }

  return true;
}

function systemFiscalDefinitionIndex(name: string) {
  return SYSTEM_NEPAL_FISCAL_CALENDAR.findIndex(
    (definition) => definition.name === String(name ?? "").trim(),
  );
}

export function systemNepalFiscalCalendarSummary() {
  const first = SYSTEM_NEPAL_FISCAL_CALENDAR[0];
  const last =
    SYSTEM_NEPAL_FISCAL_CALENDAR[
      SYSTEM_NEPAL_FISCAL_CALENDAR.length - 1
    ];
  return {
    authorityVersion: SYSTEM_NEPAL_FISCAL_AUTHORITY_VERSION,
    timezone: SYSTEM_NEPAL_FISCAL_AUTHORITY_TIMEZONE,
    firstFiscalYear: first.name,
    lastFiscalYear: last.name,
    windowStartsOn: first.startsOn,
    windowEndsOn: last.endsOn,
    failClosedOutsideAuthorityWindow: true,
    tenantActionRequired: false,
  };
}

export function getSystemNepalFiscalYearDefinition(name: string) {
  return (
    SYSTEM_NEPAL_FISCAL_CALENDAR.find(
      (definition) =>
        definition.name === String(name ?? "").trim(),
    ) ?? null
  );
}

export function resolveSystemNepalFiscalYearDefinition(
  localDate: string,
) {
  assertSystemNepalFiscalCalendarIntegrity();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    throw new Error("Invalid Nepal fiscal-authority date.");
  }

  const matches = SYSTEM_NEPAL_FISCAL_CALENDAR.filter(
    (definition) =>
      definition.startsOn <= localDate &&
      localDate <= definition.endsOn,
  );

  if (matches.length > 1) {
    throw new Error(
      `Nepal fiscal-authority registry contains an overlap for ${localDate}.`,
    );
  }

  return matches[0] ?? null;
}

export function nextSystemNepalFiscalYearDefinition(
  name: string,
) {
  const index = systemFiscalDefinitionIndex(name);
  if (index < 0) return null;
  return SYSTEM_NEPAL_FISCAL_CALENDAR[index + 1] ?? null;
}

export function describeNepalFiscalYearAuthority(
  fiscalYear: FiscalYearBoundaryRecord,
  timezone: string,
  localDate: string,
): NepalFiscalYearAuthority {
  const keys = fiscalYearBoundaryKeys(fiscalYear);
  const definition =
    getSystemNepalFiscalYearDefinition(fiscalYear.name);
  const certifiedBoundary = definition
    ? definition.startsOn === keys.startsOn &&
      definition.endsOn === keys.endsOn
    : null;
  const yearMatch = /^(\d{4})\/(\d{2})$/.exec(fiscalYear.name);
  const startYear = yearMatch ? Number(yearMatch[1]) : null;
  const endYear = startYear === null ? null : startYear + 1;
  const summary = systemNepalFiscalCalendarSummary();

  return {
    source: "SYSTEM_MANAGED",
    authorityVersion: summary.authorityVersion,
    authorityWindowStartsOn: summary.windowStartsOn,
    authorityWindowEndsOn: summary.windowEndsOn,
    name: fiscalYear.name,
    timezone: normalizeTimezone(timezone),
    localDate,
    startsOn: keys.startsOn,
    endsOn: keys.endsOn,
    endExclusiveOn: keys.endExclusiveOn,
    englishPeriod: `${formatFiscalDateKey(
      keys.startsOn,
    )} - ${formatFiscalDateKey(keys.endsOn)}`,
    nepaliStartsOn: definition?.nepaliStartsOn ?? null,
    nepaliEndsOn: definition?.nepaliEndsOn ?? null,
    nepaliPeriod:
      definition?.nepaliPeriod ??
      (startYear !== null && endYear !== null
        ? `${startYear} Shrawan 1 - ${endYear} Ashadh final day`
        : fiscalYear.name),
    certifiedBoundary,
  };
}

export type CbmsOfficialDocumentDateAuthority = {
  authorityVersion: "NEPAL_BS_FY_2083_84_V1";
  fiscalYear: "2083/84";
  timezone: "Asia/Kathmandu";
  localGregorianDate: string;
  bsYear: number;
  bsMonth: number;
  bsDay: number;
  officialDate: string;
  sourceWindowStartsOn: "2026-07-17";
  sourceWindowEndsOn: "2027-07-16";
};

type CbmsBsMonthAnchor = {
  startsOn: string;
  bsYear: number;
  bsMonth: number;
};

const CBMS_BS_MONTH_ANCHORS_FY_2083_84: readonly CbmsBsMonthAnchor[] = [
  { startsOn: "2026-07-17", bsYear: 2083, bsMonth: 4 },
  { startsOn: "2026-08-17", bsYear: 2083, bsMonth: 5 },
  { startsOn: "2026-09-17", bsYear: 2083, bsMonth: 6 },
  { startsOn: "2026-10-18", bsYear: 2083, bsMonth: 7 },
  { startsOn: "2026-11-17", bsYear: 2083, bsMonth: 8 },
  { startsOn: "2026-12-16", bsYear: 2083, bsMonth: 9 },
  { startsOn: "2027-01-15", bsYear: 2083, bsMonth: 10 },
  { startsOn: "2027-02-13", bsYear: 2083, bsMonth: 11 },
  { startsOn: "2027-03-15", bsYear: 2083, bsMonth: 12 },
  { startsOn: "2027-04-14", bsYear: 2084, bsMonth: 1 },
  { startsOn: "2027-05-15", bsYear: 2084, bsMonth: 2 },
  { startsOn: "2027-06-16", bsYear: 2084, bsMonth: 3 },
  { startsOn: "2027-07-17", bsYear: 2084, bsMonth: 4 },
] as const;

function dateKeyDistance(first: string, second: string) {
  const firstDate = new Date(`${first}T00:00:00.000Z`);
  const secondDate = new Date(`${second}T00:00:00.000Z`);

  if (
    Number.isNaN(firstDate.getTime()) ||
    Number.isNaN(secondDate.getTime())
  ) {
    throw new Error("Invalid CBMS date-authority anchor.");
  }

  return Math.round(
    (secondDate.getTime() - firstDate.getTime()) /
      86_400_000,
  );
}

export function cbmsOfficialDocumentDateAuthoritySummary() {
  return {
    authorityVersion: "NEPAL_BS_FY_2083_84_V1" as const,
    supportedFiscalYears: ["2083/84"] as const,
    timezone: "Asia/Kathmandu" as const,
    sourceWindowStartsOn: "2026-07-17" as const,
    sourceWindowEndsOn: "2027-07-16" as const,
    hardBlockOutsideCertifiedWindow: true,
  };
}

export function resolveCbmsOfficialDocumentDate(input: {
  reference: Date;
  timezone: string;
  fiscalYearName: string;
}): CbmsOfficialDocumentDateAuthority {
  const normalizedTimezone = normalizeTimezone(input.timezone);

  if (normalizedTimezone !== "Asia/Kathmandu") {
    throw new Error(
      "CBMS official document-date authority requires the outlet timezone to be Asia/Kathmandu.",
    );
  }

  if (String(input.fiscalYearName ?? "").trim() !== "2083/84") {
    throw new Error(
      "CBMS official document-date authority is certified only for fiscal year 2083/84. Extend and recertify the date table before transmitting another fiscal year.",
    );
  }

  if (
    !(input.reference instanceof Date) ||
    Number.isNaN(input.reference.getTime())
  ) {
    throw new Error(
      "CBMS official document-date authority requires a valid source timestamp.",
    );
  }

  const localGregorianDate = zonedDateKey(
    input.reference,
    normalizedTimezone,
  );

  if (
    localGregorianDate < "2026-07-17" ||
    localGregorianDate >= "2027-07-17"
  ) {
    throw new Error(
      `CBMS source date ${localGregorianDate} is outside the certified fiscal-year 2083/84 document-date window.`,
    );
  }

  for (
    let index = 0;
    index < CBMS_BS_MONTH_ANCHORS_FY_2083_84.length - 1;
    index += 1
  ) {
    const current =
      CBMS_BS_MONTH_ANCHORS_FY_2083_84[index];
    const next =
      CBMS_BS_MONTH_ANCHORS_FY_2083_84[index + 1];

    if (
      current.startsOn <= localGregorianDate &&
      localGregorianDate < next.startsOn
    ) {
      const monthLength = dateKeyDistance(
        current.startsOn,
        next.startsOn,
      );
      const bsDay =
        dateKeyDistance(
          current.startsOn,
          localGregorianDate,
        ) + 1;

      if (
        bsDay < 1 ||
        bsDay > monthLength
      ) {
        throw new Error(
          "CBMS official document-date conversion failed its month-boundary integrity check.",
        );
      }

      return {
        authorityVersion:
          "NEPAL_BS_FY_2083_84_V1",
        fiscalYear: "2083/84",
        timezone: "Asia/Kathmandu",
        localGregorianDate,
        bsYear: current.bsYear,
        bsMonth: current.bsMonth,
        bsDay,
        officialDate:
          `${current.bsYear}.` +
          `${String(current.bsMonth).padStart(2, "0")}.` +
          `${String(bsDay).padStart(2, "0")}`,
        sourceWindowStartsOn:
          "2026-07-17",
        sourceWindowEndsOn:
          "2027-07-16",
      };
    }
  }

  throw new Error(
    "CBMS official document-date authority could not resolve the source date.",
  );
}
