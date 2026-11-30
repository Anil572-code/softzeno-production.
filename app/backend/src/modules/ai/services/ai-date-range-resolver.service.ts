import { Injectable } from "@nestjs/common";
import type {
  AiCanonicalDateRange,
  AiContextProvenance,
  AiTemporalSelection,
} from "./ai-canonical-plan.types";

export type AiDateRangeResolverInput = Readonly<{
  expression: string;
  requestTimestamp: string;
  timezone?: string | null;
  cutoffTime?: string | null;
  provenance?: AiContextProvenance;
}>;

type DateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const MONTHS: Readonly<Record<string, number>> = Object.freeze({
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
});

@Injectable()
export class AiDateRangeResolverService {
  resolve(input: AiDateRangeResolverInput): AiCanonicalDateRange | null {
    const expression = this.normalize(input.expression);
    if (!expression) return null;

    const requestTime = new Date(input.requestTimestamp);
    if (Number.isNaN(requestTime.getTime())) {
      throw new Error("requestTimestamp must be a valid ISO timestamp");
    }

    const timezone = this.validTimezone(input.timezone || "Asia/Kathmandu");
    const provenance = input.provenance || "EXPLICIT_CURRENT_TURN";
    const cutoffTime = input.cutoffTime || null;
    const requestParts = this.partsAt(requestTime, timezone);

    if (/\b(previous business day|prior business day)\b/.test(expression)) {
      return this.range({
        from: null,
        to: null,
        label: "previous business day",
        kind: "BUSINESS_DAY_REFERENCE",
        timezone,
        cutoffTime,
        resolutionStatus: "REQUIRES_BUSINESS_DAY_EVIDENCE",
        semanticRequirement:
          "Resolve the immediately preceding business day from outlet-scoped business-day evidence.",
        temporalSelection: null,
        provenance,
      });
    }

    const selection = this.temporalSelection(expression);
    if (selection) {
      return this.range({
        from: null,
        to: null,
        label: selection === "EARLIEST" ? "earliest" : "latest",
        kind: "ALL_TIME",
        timezone,
        cutoffTime,
        resolutionStatus: "RESOLVED",
        semanticRequirement: null,
        temporalSelection: selection,
        provenance,
      });
    }

    if (
      /\b(all time|lifetime|overall|entire history|from (?:the )?(?:start|beginning))\b/.test(
        expression,
      )
    ) {
      return this.range({
        from: null,
        to: null,
        label: "all time",
        kind: "ALL_TIME",
        timezone,
        cutoffTime,
        resolutionStatus: "RESOLVED",
        semanticRequirement: null,
        temporalSelection: null,
        provenance,
      });
    }

    if (/\b(same time yesterday)\b/.test(expression)) {
      const previousLocalDate = this.shiftLocalDate(requestParts, -1);
      const start = this.localToUtc(
        {
          ...previousLocalDate,
          hour: 0,
          minute: 0,
          second: 0,
        },
        timezone,
      );
      const end = this.localToUtc(
        {
          ...previousLocalDate,
          hour: requestParts.hour,
          minute: requestParts.minute,
          second: requestParts.second,
        },
        timezone,
      );
      return this.range({
        from: start.toISOString(),
        to: end.toISOString(),
        label: "same time yesterday",
        kind: "ELAPSED_PRIOR_DAY",
        timezone,
        cutoffTime,
        resolutionStatus: "RESOLVED",
        semanticRequirement:
          "Elapsed local calendar day through the request's local clock time",
        temporalSelection: null,
        provenance,
      });
    }

    if (
      /\b(till now|until now|up to now|so far|today so far)\b/.test(expression)
    ) {
      return this.calendarDay(
        requestParts,
        timezone,
        cutoffTime,
        provenance,
        "today/till now",
        requestTime,
      );
    }

    if (/\byesterday\b/.test(expression)) {
      return this.calendarDay(
        this.shiftLocalDate(requestParts, -1),
        timezone,
        cutoffTime,
        provenance,
        "yesterday",
      );
    }

    if (/\btoday\b/.test(expression)) {
      return this.calendarDay(
        requestParts,
        timezone,
        cutoffTime,
        provenance,
        "today",
      );
    }

    if (/\b(this week|current week)\b/.test(expression)) {
      return this.calendarWeek(
        requestParts,
        0,
        timezone,
        cutoffTime,
        provenance,
        "this week",
      );
    }

    if (/\b(last week|previous week)\b/.test(expression)) {
      return this.calendarWeek(
        requestParts,
        -7,
        timezone,
        cutoffTime,
        provenance,
        "last week",
      );
    }

    if (/\b(this month|current month)\b/.test(expression)) {
      return this.calendarMonth(requestParts, timezone, cutoffTime, provenance);
    }

    const explicit = this.explicitCalendarDate(expression, requestParts.year);
    if (explicit) {
      return this.calendarDay(
        explicit,
        timezone,
        cutoffTime,
        provenance,
        explicit.label,
      );
    }

    return this.range({
      from: null,
      to: null,
      label: expression,
      kind: "POINT_IN_TIME",
      timezone,
      cutoffTime,
      resolutionStatus: "UNRECOGNIZED",
      semanticRequirement: "The date expression requires clarification.",
      temporalSelection: null,
      provenance,
    });
  }

  private calendarDay(
    parts: Pick<DateParts, "year" | "month" | "day">,
    timezone: string,
    cutoffTime: string | null,
    provenance: AiContextProvenance,
    label: string,
    elapsedEnd?: Date,
  ) {
    const start = this.localToUtc(
      { ...parts, hour: 0, minute: 0, second: 0 },
      timezone,
    );
    const nextDate = this.shiftLocalDate(
      { ...parts, hour: 0, minute: 0, second: 0 },
      1,
    );
    const end =
      elapsedEnd ||
      new Date(
        this.localToUtc(
          { ...nextDate, hour: 0, minute: 0, second: 0 },
          timezone,
        ).getTime() - 1,
      );
    return this.range({
      from: start.toISOString(),
      to: end.toISOString(),
      label,
      kind: elapsedEnd ? "ELAPSED_CALENDAR_DAY" : "CALENDAR_DAY",
      timezone,
      cutoffTime,
      resolutionStatus: "RESOLVED",
      semanticRequirement: null,
      temporalSelection: null,
      provenance,
    });
  }

  private calendarWeek(
    parts: DateParts,
    dayOffset: number,
    timezone: string,
    cutoffTime: string | null,
    provenance: AiContextProvenance,
    label: string,
  ) {
    const localNoon = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day + dayOffset, 12),
    );
    const isoDay = localNoon.getUTCDay() || 7;
    const monday = new Date(
      Date.UTC(
        localNoon.getUTCFullYear(),
        localNoon.getUTCMonth(),
        localNoon.getUTCDate() - isoDay + 1,
        12,
      ),
    );
    const nextMonday = new Date(monday.getTime() + 7 * 86_400_000);
    const start = this.localToUtc(
      {
        year: monday.getUTCFullYear(),
        month: monday.getUTCMonth() + 1,
        day: monday.getUTCDate(),
        hour: 0,
        minute: 0,
        second: 0,
      },
      timezone,
    );
    const end = new Date(
      this.localToUtc(
        {
          year: nextMonday.getUTCFullYear(),
          month: nextMonday.getUTCMonth() + 1,
          day: nextMonday.getUTCDate(),
          hour: 0,
          minute: 0,
          second: 0,
        },
        timezone,
      ).getTime() - 1,
    );
    return this.range({
      from: start.toISOString(),
      to: end.toISOString(),
      label,
      kind: "CALENDAR_WEEK",
      timezone,
      cutoffTime,
      resolutionStatus: "RESOLVED",
      semanticRequirement: null,
      temporalSelection: null,
      provenance,
    });
  }

  private calendarMonth(
    parts: DateParts,
    timezone: string,
    cutoffTime: string | null,
    provenance: AiContextProvenance,
  ) {
    const start = this.localToUtc(
      {
        year: parts.year,
        month: parts.month,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0,
      },
      timezone,
    );
    const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
    const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
    const end = new Date(
      this.localToUtc(
        {
          year: nextYear,
          month: nextMonth,
          day: 1,
          hour: 0,
          minute: 0,
          second: 0,
        },
        timezone,
      ).getTime() - 1,
    );
    return this.range({
      from: start.toISOString(),
      to: end.toISOString(),
      label: "this month",
      kind: "CALENDAR_MONTH",
      timezone,
      cutoffTime,
      resolutionStatus: "RESOLVED",
      semanticRequirement: null,
      temporalSelection: null,
      provenance,
    });
  }

  private explicitCalendarDate(expression: string, fallbackYear: number) {
    const iso = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(expression);
    if (iso) {
      const year = Number(iso[1]);
      const month = Number(iso[2]);
      const day = Number(iso[3]);
      if (this.validDate(year, month, day))
        return {
          year,
          month,
          day,
          label: `${year}-${this.pad(month)}-${this.pad(day)}`,
        };
    }

    const dayFirst =
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(20\d{2}))?\b/.exec(
        expression,
      );
    if (dayFirst) {
      const day = Number(dayFirst[1]);
      const month = MONTHS[dayFirst[2]];
      const year = Number(dayFirst[3] || fallbackYear);
      if (this.validDate(year, month, day))
        return { year, month, day, label: `${day} ${dayFirst[2]} ${year}` };
    }

    const monthFirst =
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(20\d{2}))?\b/.exec(
        expression,
      );
    if (monthFirst) {
      const month = MONTHS[monthFirst[1]];
      const day = Number(monthFirst[2]);
      const year = Number(monthFirst[3] || fallbackYear);
      if (this.validDate(year, month, day))
        return { year, month, day, label: `${monthFirst[1]} ${day} ${year}` };
    }
    return null;
  }

  private temporalSelection(expression: string): AiTemporalSelection {
    if (/\b(first|earliest|oldest)\b/.test(expression)) return "EARLIEST";
    if (/\b(latest|most recent|last one)\b/.test(expression)) return "LATEST";
    return null;
  }

  private partsAt(date: Date, timezone: string): DateParts {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const values = Object.fromEntries(
      formatter
        .formatToParts(date)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value]),
    );
    return {
      year: Number(values.year),
      month: Number(values.month),
      day: Number(values.day),
      hour: Number(values.hour),
      minute: Number(values.minute),
      second: Number(values.second),
    };
  }

  private localToUtc(parts: DateParts, timezone: string) {
    const desired = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    let candidate = desired;
    for (let index = 0; index < 4; index += 1) {
      const actual = this.partsAt(new Date(candidate), timezone);
      const represented = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute,
        actual.second,
      );
      const adjustment = desired - represented;
      candidate += adjustment;
      if (adjustment === 0) break;
    }
    return new Date(candidate);
  }

  private shiftLocalDate(parts: DateParts, days: number): DateParts {
    const date = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day + days, 12),
    );
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: parts.hour,
      minute: parts.minute,
      second: parts.second,
    };
  }

  private validDate(year: number, month: number, day: number) {
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() + 1 === month &&
      date.getUTCDate() === day
    );
  }

  private validTimezone(value: string) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value }).format(new Date(0));
      return value;
    } catch {
      return "Asia/Kathmandu";
    }
  }

  private normalize(value: string) {
    return String(value || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9\s'/-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private pad(value: number) {
    return String(value).padStart(2, "0");
  }

  private range(value: AiCanonicalDateRange): AiCanonicalDateRange {
    return Object.freeze({ ...value });
  }
}
