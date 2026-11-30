import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomUUID } from "crypto";
import { fiscalReportPdf, PDF_ROW_LIMIT } from "./ird-pdf.util";
import { fiscalReportXlsx } from "./ird-xlsx.util";
import { ANNEX5_FIELDS, ANNEX5_LIMIT, ANNEX5_NOTES, annex5Row, annex5Html, fiscalReportXml, fiscalCsvText } from "./ird-standard-view.util";
import {
  AuditAction,
  CbmsSyncStatus,
  PaymentStatus,
  Prisma,
  TaxInvoiceStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  buildPaginationMeta as createPaginationMeta,
  parsePagination,
} from "../../../common/utils/pagination.util";
import {
  fiscalYearBoundaryKeys,
  fiscalYearDisplayLabel,
  fiscalYearUtcRange,
  formatFiscalDateKey,
  resolveFiscalYearForDate,
  resolvePreviousFiscalYear,
  zonedDateKey,
} from "../../../common/utils/fiscal-year.util";
import { StaffPermissionService } from "../../staff/services/staff-permission.service";
import {
  IrdCbmsBulkActionDto,
  IrdCbmsLifecycleDto,
  IrdCbmsManualVerificationDto,
  IrdEvidenceReportGenerateDto,
  IrdEvidenceReportHistoryQueryDto,
  IrdEvidenceReportScope,
  IrdCorrectionKind,
  IrdQueryDto,
  IrdRangeMode,
  IrdApprovalDecisionDto,
  IrdApprovalSubmissionDto,
  IrdTaxPeriodCreateDto,
  IrdTaxPeriodFileDto,
  IrdTaxPeriodLifecycleDto,
} from "../dto/ird-query.dto";
type AuthUser = {
  userId: string;
  email: string;
  role: string;
  businessId?: string | null;
};

type ResolvedIrdRange = {
  mode: IrdRangeMode;
  label: string;
  from: Date;
  to: Date;
  timezone: string;
  display: {
    fromDate: string;
    toDate: string;
    label: string;
  };
  configuration: {
    localDate: string;
    warnings: string[];
  };
  outlet: {
    id: string;
    name: string;
    code: string;
  } | null;
  fiscalYear: {
    id: string;
    name: string;
    startsAt: Date;
    endsAt: Date;
    isActive: boolean;
    startsOn: string;
    endsOn: string;
  } | null;
};
@Injectable()
export class IrdService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissionService:
      StaffPermissionService,
  ) {}
  private requireBusinessId(user: AuthUser) {
    if (!user.businessId) {
      throw new BadRequestException("IRD data requires a business account.");
    }
    return user.businessId;
  }
  private money(value: Prisma.Decimal | number | string | null | undefined) {
    if (value === null || value === undefined) return 0;
    return Number(value);
  }
  private validTimezone(value: string | null | undefined) {
    const fallback = "Asia/Kathmandu";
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

  private zonedParts(date: Date, timezone: string) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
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

  private timezoneOffsetMinutes(date: Date, timezone: string) {
    const parts = this.zonedParts(date, timezone);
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

  private localDateTimeToUtc(
    parts: {
      year: number;
      month: number;
      day: number;
      hour?: number;
      minute?: number;
      second?: number;
    },
    timezone: string,
  ) {
    const localAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour ?? 0,
      parts.minute ?? 0,
      parts.second ?? 0,
      0,
    );
    let candidate = new Date(localAsUtc);
    let offset = this.timezoneOffsetMinutes(candidate, timezone);
    candidate = new Date(localAsUtc - offset * 60_000);
    offset = this.timezoneOffsetMinutes(candidate, timezone);
    return new Date(localAsUtc - offset * 60_000);
  }

  private localDayBoundary(reference: Date, timezone: string, dayOffset = 0) {
    const parts = this.zonedParts(reference, timezone);
    return this.localDateTimeToUtc(
      {
        year: parts.year,
        month: parts.month,
        day: parts.day + dayOffset,
      },
      timezone,
    );
  }

  private parseLocalDateBoundary(
    value: string,
    timezone: string,
    endExclusive = false,
  ) {
    const clean = String(value ?? "").trim();
    const localDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
    if (localDateMatch) {
      const boundary = this.localDateTimeToUtc(
        {
          year: Number(localDateMatch[1]),
          month: Number(localDateMatch[2]),
          day: Number(localDateMatch[3]) + (endExclusive ? 1 : 0),
        },
        timezone,
      );
      if (Number.isNaN(boundary.getTime())) {
        throw new BadRequestException("Invalid custom fiscal date.");
      }
      return boundary;
    }
    const parsed = new Date(clean);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException("Invalid custom fiscal date.");
    }
    return endExclusive
      ? new Date(parsed.getTime() + 1)
      : parsed;
  }

  private formatRangeLabel(
    from: Date,
    to: Date,
    timezone: string,
  ) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    const inclusiveTo = new Date(Math.max(from.getTime(), to.getTime() - 1));
    return `${formatter.format(from)} – ${formatter.format(inclusiveTo)}`;
  }

  private async resolveDateRange(
    businessId: string,
    query: IrdQueryDto,
    selectedOutletId?: string | null,
  ): Promise<ResolvedIrdRange> {
    const outlet = selectedOutletId
      ? await this.prisma.outlet.findFirst({
          where: {
            id: selectedOutletId,
            businessId,
          },
          select: {
            id: true,
            name: true,
            code: true,
            timezone: true,
          },
        })
      : await this.prisma.outlet.findFirst({
          where: {
            businessId,
            status: "ACTIVE",
          },
          orderBy: [
            { isDefault: "desc" },
            { sortOrder: "asc" },
            { createdAt: "asc" },
          ],
          select: {
            id: true,
            name: true,
            code: true,
            timezone: true,
          },
        });

    if (selectedOutletId && !outlet) {
      throw new BadRequestException(
        "The selected outlet is not available for this business.",
      );
    }

    const timezone = this.validTimezone(outlet?.timezone);
    const mode = (query.range || "currentFiscalYear") as IrdRangeMode;
    const now = new Date();
    const localDate = zonedDateKey(now, timezone);
    const fiscalYears = await this.prisma.fiscalYear.findMany({
      where: {
        businessId,
      },
      orderBy: {
        startsAt: "asc",
      },
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true,
        isActive: true,
      },
    });
    const currentResolution = resolveFiscalYearForDate(
      fiscalYears,
      localDate,
    );
    if (currentResolution.overlapping.length > 0) {
      throw new BadRequestException({
        code: "FISCAL_YEAR_OVERLAP",
        message:
          `Multiple fiscal years contain ${localDate}. Correct the overlapping fiscal-year configuration before using fiscal reports.`,
        localDate,
        timezone,
        fiscalYearIds: [
          currentResolution.match?.id,
          ...currentResolution.overlapping.map((item) => item.id),
        ].filter(Boolean),
      });
    }

    const currentFiscalYear = currentResolution.match;
    const warnings: string[] = [];

    /*
     * `isActive` means a fiscal year is enabled for protected use; it
     * does not mean that the record is the current date-selected year.
     * A prepared future year may therefore be active alongside the
     * current year. Date containment remains the sole current-year
     * authority, while true boundary overlap is rejected above.
     */
    if (currentFiscalYear && !currentFiscalYear.isActive) {
      warnings.push(
        `Fiscal Year ${currentFiscalYear.name} contains the current outlet date but is inactive. Activate it before issuing new fiscal invoices.`,
      );
    }

    let selectedFiscalYear = currentFiscalYear;
    let from: Date;
    let to: Date;
    let label: string;
    let displayFromDate: string;
    let displayToDate: string;
    let displayLabel: string;

    if (mode === "currentFiscalYear") {
      if (!currentFiscalYear) {
        const latestFiscalYear =
          fiscalYears
            .slice()
            .sort(
              (first, second) =>
                second.startsAt.getTime() - first.startsAt.getTime(),
            )[0] ?? null;
        throw new BadRequestException({
          code: "CURRENT_FISCAL_YEAR_NOT_CONFIGURED",
          message:
            `No fiscal year contains ${localDate} for ${timezone}. Configure the current fiscal year and its invoice sequence before issuing or reporting fiscal invoices.`,
          localDate,
          timezone,
          latestConfiguredFiscalYear: latestFiscalYear
            ? {
                id: latestFiscalYear.id,
                name: latestFiscalYear.name,
                ...fiscalYearBoundaryKeys(latestFiscalYear),
                isActive: latestFiscalYear.isActive,
              }
            : null,
        });
      }
      const fiscalRange = fiscalYearUtcRange(
        currentFiscalYear,
        timezone,
      );
      from = fiscalRange.from;
      to = fiscalRange.to;
      label = `Fiscal Year ${currentFiscalYear.name}`;
      displayFromDate = fiscalRange.startsOn;
      displayToDate = fiscalRange.endsOn;
      displayLabel = fiscalYearDisplayLabel(currentFiscalYear);
    } else if (mode === "previousFiscalYear") {
      const previousFiscalYear = resolvePreviousFiscalYear(
        fiscalYears,
        currentFiscalYear,
        localDate,
      );
      if (!previousFiscalYear) {
        throw new BadRequestException(
          "No previous fiscal year is configured.",
        );
      }
      selectedFiscalYear = previousFiscalYear;
      const fiscalRange = fiscalYearUtcRange(
        previousFiscalYear,
        timezone,
      );
      from = fiscalRange.from;
      to = fiscalRange.to;
      label = `Fiscal Year ${previousFiscalYear.name}`;
      displayFromDate = fiscalRange.startsOn;
      displayToDate = fiscalRange.endsOn;
      displayLabel = fiscalYearDisplayLabel(previousFiscalYear);
    } else if (mode === "all") {
      selectedFiscalYear = null;
      from = new Date(0);
      to = new Date("2100-01-01T00:00:00.000Z");
      label = "All Dates";
      displayFromDate = "1970-01-01";
      displayToDate = "2099-12-31";
      displayLabel = "All configured fiscal records";
    } else if (mode === "custom") {
      selectedFiscalYear = null;
      if (!query.from || !query.to) {
        throw new BadRequestException(
          "Custom fiscal range requires both from and to dates.",
        );
      }
      from = this.parseLocalDateBoundary(query.from, timezone, false);
      to = this.parseLocalDateBoundary(query.to, timezone, true);
      if (from.getTime() >= to.getTime()) {
        throw new BadRequestException(
          "Custom fiscal range from must be before or equal to to.",
        );
      }
      label = this.formatRangeLabel(from, to, timezone);
      displayFromDate = zonedDateKey(from, timezone);
      displayToDate = zonedDateKey(
        new Date(to.getTime() - 1),
        timezone,
      );
      displayLabel = `${formatFiscalDateKey(
        displayFromDate,
      )} – ${formatFiscalDateKey(displayToDate)}`;
    } else {
      selectedFiscalYear = null;
      const startToday = this.localDayBoundary(now, timezone);
      if (mode === "today") {
        from = startToday;
        to = this.localDayBoundary(now, timezone, 1);
        label = "Today";
      } else if (mode === "thisWeek") {
        const localParts = this.zonedParts(now, timezone);
        const localNoon = new Date(
          Date.UTC(localParts.year, localParts.month - 1, localParts.day, 12),
        );
        const localDay = localNoon.getUTCDay();
        const diffToMonday = localDay === 0 ? -6 : 1 - localDay;
        from = this.localDayBoundary(now, timezone, diffToMonday);
        to = this.localDayBoundary(now, timezone, diffToMonday + 7);
        label = "This Week";
      } else if (mode === "30days") {
        from = this.localDayBoundary(now, timezone, -29);
        to = this.localDayBoundary(now, timezone, 1);
        label = "Last 30 Days";
      } else {
        const localParts = this.zonedParts(now, timezone);
        from = this.localDateTimeToUtc(
          {
            year: localParts.year,
            month: localParts.month,
            day: 1,
          },
          timezone,
        );
        to = this.localDateTimeToUtc(
          {
            year:
              localParts.month === 12
                ? localParts.year + 1
                : localParts.year,
            month:
              localParts.month === 12
                ? 1
                : localParts.month + 1,
            day: 1,
          },
          timezone,
        );
        label = "This Month";
      }
      displayFromDate = zonedDateKey(from, timezone);
      displayToDate = zonedDateKey(
        new Date(to.getTime() - 1),
        timezone,
      );
      displayLabel = `${formatFiscalDateKey(
        displayFromDate,
      )} – ${formatFiscalDateKey(displayToDate)}`;
    }

    const serializedFiscalYear = selectedFiscalYear
      ? {
          ...selectedFiscalYear,
          startsOn: fiscalYearBoundaryKeys(selectedFiscalYear).startsOn,
          endsOn: fiscalYearBoundaryKeys(selectedFiscalYear).endsOn,
        }
      : null;

    return {
      mode,
      label,
      from,
      to,
      timezone,
      display: {
        fromDate: displayFromDate,
        toDate: displayToDate,
        label: displayLabel,
      },
      configuration: {
        localDate,
        warnings,
      },
      outlet: outlet
        ? {
            id: outlet.id,
            name: outlet.name,
            code: outlet.code,
          }
        : null,
      fiscalYear: serializedFiscalYear,
    };
  }

  private getPagination(query: IrdQueryDto) {
    return parsePagination(query, {
      defaultPageSize: 50,
      maxPageSize: 250,
    });
  }
  private buildPaginationMeta(
    page: number,
    pageSize: number,
    total: number,
    itemCount: number,
  ) {
    return createPaginationMeta(
      { page, pageSize, total, itemCount },
      { emptyTotalPages: 1, clampPageToTotal: false },
    );
  }
  private invoiceOutletScope(
    range: ResolvedIrdRange,
  ): Prisma.TaxInvoiceWhereInput {
    if (!range.outlet) return {};
    return {
      businessDay: {
        is: {
          outletId: range.outlet.id,
        },
      },
    };
  }

  private correctionOutletScope(
    range: ResolvedIrdRange,
  ) {
    if (!range.outlet) return {};
    return {
      businessDay: {
        is: {
          outletId: range.outlet.id,
        },
      },
    };
  }

  private invoiceWhere(
    businessId: string,
    query: IrdQueryDto,
    range: ResolvedIrdRange,
  ): Prisma.TaxInvoiceWhereInput {
    const { from, to } = range;
    const search = query.search?.trim();
    const where: Prisma.TaxInvoiceWhereInput = {
      businessId,
      ...this.invoiceOutletScope(range),
      finalizedAt: {
        gte: from,
        lt: to,
      },
    };
    if (query.status && query.status !== "all") {
      where.status = query.status as any;
    }
    if (search) {
      where.OR = [
        { invoiceCode: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: search, mode: "insensitive" } },
        { customerPanOrVat: { contains: search, mode: "insensitive" } },
        { order: { orderNumber: Number.isFinite(Number(search)) ? Number(search) : undefined } },
      ].filter(Boolean) as Prisma.TaxInvoiceWhereInput[];
    }
    return where;
  }
  private emptyCorrectionMoneyTotals() {
    return {
      count: 0,
      taxableAmount: '0.00',
      nonTaxableAmount: '0.00',
      vatAmount: '0.00',
      grandTotal: '0.00',
    };
  }
  private async getIrdCorrectionSummary(
    businessId: string,
    range: ResolvedIrdRange,
  ) {
    const { from, to } = range;
    const [creditNotes, salesReturns] = await Promise.all([
      this.prisma.creditNote.aggregate({
        where: {
          businessId,
          ...this.correctionOutletScope(range),
          status: "ISSUED",
          issuedAt: {
            gte: from,
            lt: to,
          },
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.salesReturn.aggregate({
        where: {
          businessId,
          ...this.correctionOutletScope(range),
          status: "ISSUED",
          issuedAt: {
            gte: from,
            lt: to,
          },
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          grandTotal: true,
        },
      }),
    ]);

    const creditNoteTotals = {
      count: creditNotes._count._all,
      taxableAmount: this.money(creditNotes._sum.taxableAmount),
      nonTaxableAmount: this.money(creditNotes._sum.nonTaxableAmount),
      vatAmount: this.money(creditNotes._sum.vatAmount),
      grandTotal: this.money(creditNotes._sum.grandTotal),
    };
    const salesReturnTotals = {
      count: salesReturns._count._all,
      taxableAmount: this.money(salesReturns._sum.taxableAmount),
      nonTaxableAmount: this.money(salesReturns._sum.nonTaxableAmount),
      vatAmount: this.money(salesReturns._sum.vatAmount),
      grandTotal: this.money(salesReturns._sum.grandTotal),
    };
    const rawTotals = {
      taxableAmount:
        creditNoteTotals.taxableAmount + salesReturnTotals.taxableAmount,
      nonTaxableAmount:
        creditNoteTotals.nonTaxableAmount +
        salesReturnTotals.nonTaxableAmount,
      vatAmount: creditNoteTotals.vatAmount + salesReturnTotals.vatAmount,
      grandTotal: creditNoteTotals.grandTotal + salesReturnTotals.grandTotal,
    };

    return {
      creditNotes: creditNoteTotals,
      salesReturns: salesReturnTotals,
      totalCorrections: {
        count: creditNoteTotals.count + salesReturnTotals.count,
        taxableAmount: this.money(rawTotals.taxableAmount),
        nonTaxableAmount: this.money(rawTotals.nonTaxableAmount),
        vatAmount: this.money(rawTotals.vatAmount),
        grandTotal: this.money(rawTotals.grandTotal),
      },
      raw: rawTotals,
    };
  }

  private async getIrdCorrectionsByInvoice(
    businessId: string,
    invoiceIds: string[],
    db: Prisma.TransactionClient = this.prisma,
  ) {
    if (!invoiceIds.length) {
      return new Map<string, any>();
    }
    const [creditNoteGroups, salesReturnGroups] = await Promise.all([
      db.creditNote.groupBy({
        by: ['taxInvoiceId'],
        where: {
          businessId,
          taxInvoiceId: {
            in: invoiceIds,
          },
          status: 'ISSUED',
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          grandTotal: true,
        },
      }),
      db.salesReturn.groupBy({
        by: ['taxInvoiceId'],
        where: {
          businessId,
          taxInvoiceId: {
            in: invoiceIds,
          },
          status: 'ISSUED',
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          grandTotal: true,
        },
      }),
    ]);
    const map = new Map<string, any>();
    for (const invoiceId of invoiceIds) {
      map.set(invoiceId, {
        creditNotes: this.emptyCorrectionMoneyTotals(),
        salesReturns: this.emptyCorrectionMoneyTotals(),
        totalCorrections: this.emptyCorrectionMoneyTotals(),
      });
    }
    for (const row of creditNoteGroups) {
      const current = map.get(row.taxInvoiceId) ?? {};
      current.creditNotes = {
        count: row._count._all,
        taxableAmount: this.money(row._sum.taxableAmount),
        nonTaxableAmount: this.money(row._sum.nonTaxableAmount),
        vatAmount: this.money(row._sum.vatAmount),
        grandTotal: this.money(row._sum.grandTotal),
      };
      map.set(row.taxInvoiceId, current);
    }
    for (const row of salesReturnGroups) {
      const current = map.get(row.taxInvoiceId) ?? {};
      current.salesReturns = {
        count: row._count._all,
        taxableAmount: this.money(row._sum.taxableAmount),
        nonTaxableAmount: this.money(row._sum.nonTaxableAmount),
        vatAmount: this.money(row._sum.vatAmount),
        grandTotal: this.money(row._sum.grandTotal),
      };
      map.set(row.taxInvoiceId, current);
    }
    for (const [invoiceId, current] of map.entries()) {
      const credit = current.creditNotes ?? this.emptyCorrectionMoneyTotals();
      const returns = current.salesReturns ?? this.emptyCorrectionMoneyTotals();
      current.totalCorrections = {
        count: Number(credit.count ?? 0) + Number(returns.count ?? 0),
        taxableAmount: this.money(
          this.money(credit.taxableAmount) + this.money(returns.taxableAmount),
        ),
        nonTaxableAmount: this.money(
          this.money(credit.nonTaxableAmount) +
            this.money(returns.nonTaxableAmount),
        ),
        vatAmount: this.money(
          this.money(credit.vatAmount) + this.money(returns.vatAmount),
        ),
        grandTotal: this.money(
          this.money(credit.grandTotal) + this.money(returns.grandTotal),
        ),
      };
      map.set(invoiceId, current);
    }
    return map;
  }
  private applyIrdInvoiceCorrections(invoice: any, corrections: any) {
    const correctionTotals =
      corrections?.totalCorrections ?? this.emptyCorrectionMoneyTotals();
    const invoiceTaxableAmount = new Prisma.Decimal(invoice.taxableAmount ?? 0);
    const invoiceNonTaxableAmount = new Prisma.Decimal(invoice.nonTaxableAmount ?? 0);
    const invoiceVatAmount = new Prisma.Decimal(invoice.vatAmount ?? 0);
    const invoiceGrandTotal = new Prisma.Decimal(invoice.grandTotal ?? 0);
    const correctionTaxableAmount = new Prisma.Decimal(
      correctionTotals.taxableAmount ?? 0,
    );
    const correctionNonTaxableAmount = new Prisma.Decimal(
      correctionTotals.nonTaxableAmount ?? 0,
    );
    const correctionVatAmount = new Prisma.Decimal(correctionTotals.vatAmount ?? 0);
    const correctionGrandTotal = new Prisma.Decimal(
      correctionTotals.grandTotal ?? 0,
    );
    const netTaxableAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      invoiceTaxableAmount.minus(correctionTaxableAmount),
    ).toDecimalPlaces(2);
    const netNonTaxableAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      invoiceNonTaxableAmount.minus(correctionNonTaxableAmount),
    ).toDecimalPlaces(2);
    const netVatAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      invoiceVatAmount.minus(correctionVatAmount),
    ).toDecimalPlaces(2);
    const netGrandTotal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      invoiceGrandTotal.minus(correctionGrandTotal),
    ).toDecimalPlaces(2);
    return {
      corrections: corrections ?? {
        creditNotes: this.emptyCorrectionMoneyTotals(),
        salesReturns: this.emptyCorrectionMoneyTotals(),
        totalCorrections: this.emptyCorrectionMoneyTotals(),
      },
      netTotals: {
        taxableAmount: netTaxableAmount.toFixed(2),
        nonTaxableAmount: netNonTaxableAmount.toFixed(2),
        vatAmount: netVatAmount.toFixed(2),
        grandTotal: netGrandTotal.toFixed(2),
      },
    };
  }
  private cbmsPayload(log: any) {
    const payload = log?.requestPayload;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      return payload as Record<string, any>;
    }
    return {};
  }
  private cbmsLogDocumentType(log: any) {
    const payload = this.cbmsPayload(log);
    return payload.documentType ?? payload.type ?? 'TAX_INVOICE';
  }
  private cbmsLogDocumentReference(log: any) {
    const payload = this.cbmsPayload(log);
    return (
      payload.creditNoteCode ??
      payload.salesReturnCode ??
      payload.invoiceCode ??
      payload.documentNumber ??
      null
    );
  }
  // data-softzeno-ird-audit-payload-security
  private cbmsLogDocumentAmount(log: any) {
    const payload = this.cbmsPayload(log);
    return this.money(
      payload.grandTotal ??
        payload.totalAmount ??
        payload.amount ??
        log?.taxInvoice?.grandTotal ??
        0,
    );
  }
  private normalizeAuditRecordType(
    value: string,
  ): "cbms" | "invoice" {
    const normalized = String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/_/g, "-");
    if (
      normalized === "cbms" ||
      normalized === "cbms-log" ||
      normalized === "cbms-sync-log"
    ) {
      return "cbms";
    }
    if (
      normalized === "invoice" ||
      normalized === "tax-invoice"
    ) {
      return "invoice";
    }
    throw new BadRequestException(
      "Unsupported IRD audit record type.",
    );
  }
  private isSensitiveAuditKey(key: string) {
    return /(?:password|passcode|secret|token|authorization|cookie|session|api[-_]?key|private[-_]?key|client[-_]?secret|access[-_]?token|refresh[-_]?token)/i.test(
      key,
    );
  }
  private sanitizeAuditPayload(
    value: unknown,
    depth = 0,
  ): unknown {
    if (depth > 14) {
      return "[MAX_DEPTH_REACHED]";
    }
    if (
      value === null ||
      value === undefined ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return value;
    }
    if (typeof value === "bigint") {
      return value.toString();
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (Prisma.Decimal.isDecimal(value)) {
      return value.toString();
    }
    if (Array.isArray(value)) {
      return value.map((item) =>
        this.sanitizeAuditPayload(
          item,
          depth + 1,
        ),
      );
    }
    if (typeof value === "object") {
      const result: Record<string, unknown> = {};
      for (
        const [key, child] of Object.entries(
          value as Record<string, unknown>,
        )
      ) {
        result[key] =
          this.isSensitiveAuditKey(key)
            ? "[REDACTED]"
            : this.sanitizeAuditPayload(
                child,
                depth + 1,
              );
      }
      return result;
    }
    return String(value);
  }
  async capabilities(
    user: AuthUser,
    selectedOutletId?: string | null,
  ) {
    const businessId =
      this.requireBusinessId(user);
    const [
      canManageCbms,
      canExport,
      canViewAuditPayload,
    ] = await Promise.all([
      this.staffPermissionService.can(
        user,
        "ird.cbms.manage",
        businessId,
        selectedOutletId,
      ),
      this.staffPermissionService.can(
        user,
        "ird.export",
        businessId,
        selectedOutletId,
      ),
      this.staffPermissionService.can(
        user,
        "ird.auditPayload.view",
        businessId,
        selectedOutletId,
      ),
    ]);
    const role = String(user.role ?? "").toUpperCase();
    const canExportBusinessWide =
      canExport && ["OWNER", "SUPER_ADMIN"].includes(role);
    return {
      canView: true,
      canManageCbms,
      canExport,
      canExportBusinessWide,
      canExportLegacyUnassigned: canExportBusinessWide,
      canViewAuditPayload,
    };
  }


  private assertApprovalManager(user: AuthUser) {
    const role = String(user.role ?? "").toUpperCase();
    if (!["OWNER", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException(
        "IRD approval-state changes require an OWNER or SUPER_ADMIN account.",
      );
    }
  }

  private async currentApprovalRecord(businessId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        businessId: string;
        status: string;
        submissionVersion: number;
        applicationReference: string | null;
        submittedAt: Date | null;
        softwareVersion: string | null;
        submissionEvidenceReference: string | null;
        submissionEvidenceNote: string | null;
        decisionReference: string | null;
        decidedAt: Date | null;
        approvedAt: Date | null;
        expiresAt: Date | null;
        decisionEvidenceReference: string | null;
        decisionEvidenceNote: string | null;
        lastReason: string | null;
        updatedByUserId: string | null;
        createdAt: Date;
        updatedAt: Date;
      }>
    >(Prisma.sql`
      SELECT
        a."id",
        a."businessId",
        a."status"::text AS "status",
        a."submissionVersion",
        a."applicationReference",
        a."submittedAt",
        a."softwareVersion",
        a."submissionEvidenceReference",
        a."submissionEvidenceNote",
        a."decisionReference",
        a."decidedAt",
        a."approvedAt",
        a."expiresAt",
        a."decisionEvidenceReference",
        a."decisionEvidenceNote",
        a."lastReason",
        a."updatedByUserId",
        a."createdAt",
        a."updatedAt"
      FROM "IrdSoftwareApproval" a
      WHERE a."businessId" = ${businessId}
      LIMIT 1
    `);

    return rows[0] ?? null;
  }

  private effectiveApprovalStatus(
    approval: {
      status: string;
      expiresAt: Date | null;
    } | null,
  ) {
    if (!approval) {
      return "NOT_SUBMITTED";
    }
    if (
      approval.status === "APPROVED" &&
      approval.expiresAt &&
      approval.expiresAt.getTime() <= Date.now()
    ) {
      return "EXPIRED";
    }
    return approval.status;
  }

  async approvalState(user: AuthUser) {
    const businessId = this.requireBusinessId(user);
    const approval = await this.currentApprovalRecord(businessId);

    if (!approval) {
      return {
        status: "NOT_SUBMITTED",
        effectiveStatus: "NOT_SUBMITTED",
        systemIssuedApproval: false,
        externalEvidenceRequired: true,
        canManage: ["OWNER", "SUPER_ADMIN"].includes(
          String(user.role ?? "").toUpperCase(),
        ),
        current: null,
        events: [],
      };
    }

    const events = await this.prisma.$queryRaw<
      Array<{
        id: string;
        statusBefore: string | null;
        statusAfter: string;
        submissionVersion: number;
        actorUserId: string | null;
        actorEmail: string | null;
        actorRole: string | null;
        reason: string;
        applicationReference: string | null;
        softwareVersion: string | null;
        externalReference: string | null;
        evidenceReference: string | null;
        evidenceNote: string | null;
        effectiveAt: Date | null;
        createdAt: Date;
      }>
    >(Prisma.sql`
      SELECT
        e."id",
        e."statusBefore"::text AS "statusBefore",
        e."statusAfter"::text AS "statusAfter",
        e."submissionVersion",
        e."actorUserId",
        e."actorEmail",
        e."actorRole",
        e."reason",
        e."applicationReference",
        e."softwareVersion",
        e."externalReference",
        e."evidenceReference",
        e."evidenceNote",
        e."effectiveAt",
        e."createdAt"
      FROM "IrdSoftwareApprovalEvent" e
      WHERE e."approvalId" = ${approval.id}
      ORDER BY e."createdAt" DESC
      LIMIT 100
    `);

    return {
      status: approval.status,
      effectiveStatus: this.effectiveApprovalStatus(approval),
      systemIssuedApproval: false,
      externalEvidenceRequired: true,
      canManage: ["OWNER", "SUPER_ADMIN"].includes(
        String(user.role ?? "").toUpperCase(),
      ),
      current: approval,
      events,
    };
  }

  async recordApprovalSubmission(
    user: AuthUser,
    dto: IrdApprovalSubmissionDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertApprovalManager(user);
    const current = await this.currentApprovalRecord(businessId);
    const effectiveStatus = this.effectiveApprovalStatus(current);

    if (effectiveStatus === "APPROVED") {
      throw new BadRequestException(
        "An active external IRD approval is already recorded. Do not overwrite it with a new submission.",
      );
    }

    const approvalId = current?.id ?? randomUUID();
    const submissionVersion = (current?.submissionVersion ?? 0) + 1;
    const eventId = randomUUID();
    const submittedAt = new Date(dto.submittedAt);

    if (Number.isNaN(submittedAt.getTime())) {
      throw new BadRequestException("A valid submission timestamp is required.");
    }

    return this.prisma.$transaction(async (tx) => {
      const rows = current
        ? await tx.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
            UPDATE "IrdSoftwareApproval"
            SET
              "status" = 'SUBMITTED'::"IrdSoftwareApprovalStatus",
              "submissionVersion" = ${submissionVersion},
              "applicationReference" = ${dto.applicationReference.trim()},
              "submittedAt" = ${submittedAt},
              "softwareVersion" = ${dto.softwareVersion.trim()},
              "submissionEvidenceReference" = ${dto.evidenceReference.trim()},
              "submissionEvidenceNote" = ${dto.evidenceNote?.trim() || null},
              "decisionReference" = NULL,
              "decidedAt" = NULL,
              "approvedAt" = NULL,
              "expiresAt" = NULL,
              "decisionEvidenceReference" = NULL,
              "decisionEvidenceNote" = NULL,
              "lastReason" = ${dto.reason.trim()},
              "updatedByUserId" = ${user.userId},
              "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = ${approvalId}
              AND "businessId" = ${businessId}
            RETURNING *
          `)
        : await tx.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
            INSERT INTO "IrdSoftwareApproval" (
              "id",
              "businessId",
              "status",
              "submissionVersion",
              "applicationReference",
              "submittedAt",
              "softwareVersion",
              "submissionEvidenceReference",
              "submissionEvidenceNote",
              "lastReason",
              "updatedByUserId",
              "createdAt",
              "updatedAt"
            )
            VALUES (
              ${approvalId},
              ${businessId},
              'SUBMITTED'::"IrdSoftwareApprovalStatus",
              ${submissionVersion},
              ${dto.applicationReference.trim()},
              ${submittedAt},
              ${dto.softwareVersion.trim()},
              ${dto.evidenceReference.trim()},
              ${dto.evidenceNote?.trim() || null},
              ${dto.reason.trim()},
              ${user.userId},
              CURRENT_TIMESTAMP,
              CURRENT_TIMESTAMP
            )
            RETURNING *
          `);

      if (rows.length !== 1) {
        throw new BadRequestException(
          "IRD approval submission state could not be recorded.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdSoftwareApprovalEvent" (
          "id",
          "businessId",
          "approvalId",
          "statusBefore",
          "statusAfter",
          "submissionVersion",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "reason",
          "applicationReference",
          "softwareVersion",
          "externalReference",
          "evidenceReference",
          "evidenceNote",
          "effectiveAt",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${approvalId},
          ${current ? current.status : null}::"IrdSoftwareApprovalStatus",
          'SUBMITTED'::"IrdSoftwareApprovalStatus",
          ${submissionVersion},
          ${user.userId},
          ${user.email},
          ${user.role},
          ${dto.reason.trim()},
          ${dto.applicationReference.trim()},
          ${dto.softwareVersion.trim()},
          ${dto.applicationReference.trim()},
          ${dto.evidenceReference.trim()},
          ${dto.evidenceNote?.trim() || null},
          ${submittedAt},
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  async recordApprovalDecision(
    user: AuthUser,
    dto: IrdApprovalDecisionDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertApprovalManager(user);
    const current = await this.currentApprovalRecord(businessId);

    if (!current || current.status !== "SUBMITTED") {
      throw new BadRequestException(
        "An IRD submission must be recorded before an external decision can be recorded.",
      );
    }

    if (dto.confirmText !== "CONFIRM_EXTERNAL_IRD_DECISION") {
      throw new BadRequestException(
        "External IRD decision confirmation is required.",
      );
    }

    const decidedAt = new Date(dto.decidedAt);
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    if (Number.isNaN(decidedAt.getTime())) {
      throw new BadRequestException("A valid IRD decision timestamp is required.");
    }

    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      throw new BadRequestException("A valid approval expiry timestamp is required.");
    }

    if (dto.status === "REJECTED" && expiresAt) {
      throw new BadRequestException(
        "A rejected IRD decision cannot have an approval expiry date.",
      );
    }

    const eventId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        UPDATE "IrdSoftwareApproval"
        SET
          "status" = ${dto.status}::"IrdSoftwareApprovalStatus",
          "decisionReference" = ${dto.decisionReference.trim()},
          "decidedAt" = ${decidedAt},
          "approvedAt" = ${dto.status === "APPROVED" ? decidedAt : null},
          "expiresAt" = ${expiresAt},
          "decisionEvidenceReference" = ${dto.evidenceReference.trim()},
          "decisionEvidenceNote" = ${dto.evidenceNote?.trim() || null},
          "lastReason" = ${dto.reason.trim()},
          "updatedByUserId" = ${user.userId},
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${current.id}
          AND "businessId" = ${businessId}
          AND "status" = 'SUBMITTED'::"IrdSoftwareApprovalStatus"
        RETURNING *
      `);

      if (rows.length !== 1) {
        throw new BadRequestException(
          "IRD approval state changed before the external decision could be recorded.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdSoftwareApprovalEvent" (
          "id",
          "businessId",
          "approvalId",
          "statusBefore",
          "statusAfter",
          "submissionVersion",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "reason",
          "applicationReference",
          "softwareVersion",
          "externalReference",
          "evidenceReference",
          "evidenceNote",
          "effectiveAt",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${current.id},
          'SUBMITTED'::"IrdSoftwareApprovalStatus",
          ${dto.status}::"IrdSoftwareApprovalStatus",
          ${current.submissionVersion},
          ${user.userId},
          ${user.email},
          ${user.role},
          ${dto.reason.trim()},
          ${current.applicationReference},
          ${current.softwareVersion},
          ${dto.decisionReference.trim()},
          ${dto.evidenceReference.trim()},
          ${dto.evidenceNote?.trim() || null},
          ${decidedAt},
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  private assertTaxPeriodManager(user: AuthUser) {
    const role = String(user.role ?? "").toUpperCase();
    if (!["OWNER", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException(
        "Tax-period lifecycle changes require an OWNER or SUPER_ADMIN account.",
      );
    }
  }

  async taxPeriods(user: AuthUser) {
    const businessId = this.requireBusinessId(user);
    const periods = await this.prisma.$queryRaw<
      Array<{
        id: string;
        businessId: string;
        fiscalYearId: string;
        periodKey: string;
        startsOn: string;
        endsOn: string;
        status: string;
        amendmentVersion: number;
        openedAt: Date;
        openedByUserId: string | null;
        closedAt: Date | null;
        closedByUserId: string | null;
        closeReason: string | null;
        reopenedAt: Date | null;
        reopenedByUserId: string | null;
        reopenReason: string | null;
        filedAt: Date | null;
        filedByUserId: string | null;
        filingReference: string | null;
        filingEvidenceNote: string | null;
        createdAt: Date;
        updatedAt: Date;
        fiscalYearName: string;
      }>
    >(Prisma.sql`
      SELECT
        p."id",
        p."businessId",
        p."fiscalYearId",
        p."periodKey",
        p."startsOn",
        p."endsOn",
        p."status"::text AS "status",
        p."amendmentVersion",
        p."openedAt",
        p."openedByUserId",
        p."closedAt",
        p."closedByUserId",
        p."closeReason",
        p."reopenedAt",
        p."reopenedByUserId",
        p."reopenReason",
        p."filedAt",
        p."filedByUserId",
        p."filingReference",
        p."filingEvidenceNote",
        p."createdAt",
        p."updatedAt",
        fy."name" AS "fiscalYearName"
      FROM "IrdTaxPeriod" p
      INNER JOIN "FiscalYear" fy
        ON fy."id" = p."fiscalYearId"
      WHERE p."businessId" = ${businessId}
      ORDER BY p."startsOn" DESC, p."createdAt" DESC
      LIMIT 100
    `);

    const events = await this.prisma.$queryRaw<
      Array<{
        id: string;
        taxPeriodId: string;
        action: string;
        actorUserId: string | null;
        actorEmail: string | null;
        actorRole: string | null;
        reason: string | null;
        reference: string | null;
        statusBefore: string | null;
        statusAfter: string;
        amendmentVersion: number;
        createdAt: Date;
      }>
    >(Prisma.sql`
      SELECT
        e."id",
        e."taxPeriodId",
        e."action"::text AS "action",
        e."actorUserId",
        e."actorEmail",
        e."actorRole",
        e."reason",
        e."reference",
        e."statusBefore"::text AS "statusBefore",
        e."statusAfter"::text AS "statusAfter",
        e."amendmentVersion",
        e."createdAt"
      FROM "IrdTaxPeriodEvent" e
      WHERE e."businessId" = ${businessId}
      ORDER BY e."createdAt" DESC
      LIMIT 500
    `);

    const eventsByPeriod = new Map<string, typeof events>();
    for (const event of events) {
      const bucket = eventsByPeriod.get(event.taxPeriodId) ?? [];
      bucket.push(event);
      eventsByPeriod.set(event.taxPeriodId, bucket);
    }

    return {
      periods: periods.map((period) => ({
        ...period,
        events: eventsByPeriod.get(period.id) ?? [],
      })),
      management: {
        canManage: ["OWNER", "SUPER_ADMIN"].includes(
          String(user.role ?? "").toUpperCase(),
        ),
        rule:
          "Once any period exists for a fiscal year, final tax invoices require exactly one matching OPEN period.",
      },
    };
  }

  async createTaxPeriod(
    user: AuthUser,
    dto: IrdTaxPeriodCreateDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertTaxPeriodManager(user);

    if (dto.startsOn > dto.endsOn) {
      throw new BadRequestException(
        "Tax-period start date must not be after its end date.",
      );
    }

    const fiscalYears = await this.prisma.fiscalYear.findMany({
      where: {
        businessId,
      },
      orderBy: {
        startsAt: "asc",
      },
    });

    const containingYears = fiscalYears.filter((fiscalYear) => {
      const boundaries = fiscalYearBoundaryKeys(fiscalYear);
      return (
        boundaries.startsOn <= dto.startsOn &&
        boundaries.endsOn >= dto.endsOn
      );
    });

    if (containingYears.length !== 1) {
      throw new BadRequestException({
        code: "IRD_TAX_PERIOD_FISCAL_YEAR_REQUIRED",
        message:
          "The tax period must fall completely inside exactly one configured fiscal year.",
        startsOn: dto.startsOn,
        endsOn: dto.endsOn,
        matchingFiscalYearIds: containingYears.map((item) => item.id),
      });
    }

    const fiscalYear = containingYears[0];
    const overlaps = await this.prisma.$queryRaw<
      Array<{
        id: string;
        periodKey: string;
        startsOn: string;
        endsOn: string;
        status: string;
      }>
    >(Prisma.sql`
      SELECT
        p."id",
        p."periodKey",
        p."startsOn",
        p."endsOn",
        p."status"::text AS "status"
      FROM "IrdTaxPeriod" p
      WHERE p."businessId" = ${businessId}
        AND p."fiscalYearId" = ${fiscalYear.id}
        AND p."startsOn" <= ${dto.endsOn}
        AND p."endsOn" >= ${dto.startsOn}
      LIMIT 1
    `);

    if (overlaps.length > 0) {
      throw new BadRequestException({
        code: "IRD_TAX_PERIOD_OVERLAP",
        message:
          "The requested tax period overlaps an existing tax period.",
        existingPeriod: overlaps[0],
      });
    }

    const periodKey =
      `${fiscalYear.name}:${dto.startsOn}:${dto.endsOn}`;
    const periodId = randomUUID();
    const eventId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          businessId: string;
          fiscalYearId: string;
          periodKey: string;
          startsOn: string;
          endsOn: string;
          status: string;
          amendmentVersion: number;
          openedAt: Date;
          openedByUserId: string | null;
          createdAt: Date;
          updatedAt: Date;
        }>
      >(Prisma.sql`
        INSERT INTO "IrdTaxPeriod" (
          "id",
          "businessId",
          "fiscalYearId",
          "periodKey",
          "startsOn",
          "endsOn",
          "status",
          "amendmentVersion",
          "openedAt",
          "openedByUserId",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          ${periodId},
          ${businessId},
          ${fiscalYear.id},
          ${periodKey},
          ${dto.startsOn},
          ${dto.endsOn},
          'OPEN'::"IrdTaxPeriodStatus",
          0,
          CURRENT_TIMESTAMP,
          ${user.userId},
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
        RETURNING
          "id",
          "businessId",
          "fiscalYearId",
          "periodKey",
          "startsOn",
          "endsOn",
          "status"::text AS "status",
          "amendmentVersion",
          "openedAt",
          "openedByUserId",
          "createdAt",
          "updatedAt"
      `);

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdTaxPeriodEvent" (
          "id",
          "businessId",
          "taxPeriodId",
          "action",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "statusAfter",
          "amendmentVersion",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${periodId},
          'CREATED'::"IrdTaxPeriodEventAction",
          ${user.userId},
          ${user.email},
          ${user.role},
          'OPEN'::"IrdTaxPeriodStatus",
          0,
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  private async findTaxPeriodForLifecycle(
    businessId: string,
    periodId: string,
  ) {
    const periods = await this.prisma.$queryRaw<
      Array<{
        id: string;
        businessId: string;
        fiscalYearId: string;
        periodKey: string;
        startsOn: string;
        endsOn: string;
        status: string;
        amendmentVersion: number;
      }>
    >(Prisma.sql`
      SELECT
        p."id",
        p."businessId",
        p."fiscalYearId",
        p."periodKey",
        p."startsOn",
        p."endsOn",
        p."status"::text AS "status",
        p."amendmentVersion"
      FROM "IrdTaxPeriod" p
      WHERE p."id" = ${periodId}
        AND p."businessId" = ${businessId}
      LIMIT 1
    `);

    if (periods.length === 0) {
      throw new NotFoundException("IRD tax period was not found.");
    }

    return periods[0];
  }

  async closeTaxPeriod(
    user: AuthUser,
    periodId: string,
    dto: IrdTaxPeriodLifecycleDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertTaxPeriodManager(user);
    const current = await this.findTaxPeriodForLifecycle(
      businessId,
      periodId,
    );

    if (current.status !== "OPEN") {
      throw new BadRequestException(
        "Only an OPEN tax period can be closed.",
      );
    }

    const eventId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<Record<string, unknown>>>(
        Prisma.sql`
          UPDATE "IrdTaxPeriod"
          SET
            "status" = 'CLOSED'::"IrdTaxPeriodStatus",
            "closedAt" = CURRENT_TIMESTAMP,
            "closedByUserId" = ${user.userId},
            "closeReason" = ${dto.reason.trim()},
            "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${current.id}
            AND "businessId" = ${businessId}
            AND "status" = 'OPEN'::"IrdTaxPeriodStatus"
          RETURNING *
        `,
      );

      if (rows.length !== 1) {
        throw new BadRequestException(
          "Tax period state changed before it could be closed.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdTaxPeriodEvent" (
          "id",
          "businessId",
          "taxPeriodId",
          "action",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "reason",
          "statusBefore",
          "statusAfter",
          "amendmentVersion",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${current.id},
          'CLOSED'::"IrdTaxPeriodEventAction",
          ${user.userId},
          ${user.email},
          ${user.role},
          ${dto.reason.trim()},
          'OPEN'::"IrdTaxPeriodStatus",
          'CLOSED'::"IrdTaxPeriodStatus",
          ${current.amendmentVersion},
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  async reopenTaxPeriod(
    user: AuthUser,
    periodId: string,
    dto: IrdTaxPeriodLifecycleDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertTaxPeriodManager(user);
    const current = await this.findTaxPeriodForLifecycle(
      businessId,
      periodId,
    );

    if (!["CLOSED", "FILED"].includes(current.status)) {
      throw new BadRequestException(
        "Only a CLOSED or FILED tax period can be reopened.",
      );
    }

    const nextAmendmentVersion = current.amendmentVersion + 1;
    const eventId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<Record<string, unknown>>>(
        Prisma.sql`
          UPDATE "IrdTaxPeriod"
          SET
            "status" = 'OPEN'::"IrdTaxPeriodStatus",
            "amendmentVersion" = ${nextAmendmentVersion},
            "reopenedAt" = CURRENT_TIMESTAMP,
            "reopenedByUserId" = ${user.userId},
            "reopenReason" = ${dto.reason.trim()},
            "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${current.id}
            AND "businessId" = ${businessId}
          RETURNING *
        `,
      );

      if (rows.length !== 1) {
        throw new BadRequestException(
          "Tax period state changed before it could be reopened.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdTaxPeriodEvent" (
          "id",
          "businessId",
          "taxPeriodId",
          "action",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "reason",
          "statusBefore",
          "statusAfter",
          "amendmentVersion",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${current.id},
          'REOPENED'::"IrdTaxPeriodEventAction",
          ${user.userId},
          ${user.email},
          ${user.role},
          ${dto.reason.trim()},
          ${current.status}::"IrdTaxPeriodStatus",
          'OPEN'::"IrdTaxPeriodStatus",
          ${nextAmendmentVersion},
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  async fileTaxPeriod(
    user: AuthUser,
    periodId: string,
    dto: IrdTaxPeriodFileDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertTaxPeriodManager(user);
    const current = await this.findTaxPeriodForLifecycle(
      businessId,
      periodId,
    );

    if (current.status !== "CLOSED") {
      throw new BadRequestException(
        "Only a CLOSED tax period can be marked FILED.",
      );
    }

    const eventId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<Record<string, unknown>>>(
        Prisma.sql`
          UPDATE "IrdTaxPeriod"
          SET
            "status" = 'FILED'::"IrdTaxPeriodStatus",
            "filedAt" = CURRENT_TIMESTAMP,
            "filedByUserId" = ${user.userId},
            "filingReference" = ${dto.reference.trim()},
            "filingEvidenceNote" = ${dto.evidenceNote?.trim() || null},
            "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${current.id}
            AND "businessId" = ${businessId}
            AND "status" = 'CLOSED'::"IrdTaxPeriodStatus"
          RETURNING *
        `,
      );

      if (rows.length !== 1) {
        throw new BadRequestException(
          "Tax period state changed before it could be filed.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "IrdTaxPeriodEvent" (
          "id",
          "businessId",
          "taxPeriodId",
          "action",
          "actorUserId",
          "actorEmail",
          "actorRole",
          "reason",
          "reference",
          "statusBefore",
          "statusAfter",
          "amendmentVersion",
          "createdAt"
        )
        VALUES (
          ${eventId},
          ${businessId},
          ${current.id},
          'FILED'::"IrdTaxPeriodEventAction",
          ${user.userId},
          ${user.email},
          ${user.role},
          ${dto.reason.trim()},
          ${dto.reference.trim()},
          'CLOSED'::"IrdTaxPeriodStatus",
          'FILED'::"IrdTaxPeriodStatus",
          ${current.amendmentVersion},
          CURRENT_TIMESTAMP
        )
      `);

      return rows[0];
    });
  }

  async auditPayload(
    user: AuthUser,
    recordType: string,
    recordId: string,
    selectedOutletId?: string | null,
  ) {
    const businessId =
      this.requireBusinessId(user);
    const normalizedType =
      this.normalizeAuditRecordType(
        recordType,
      );
    const cleanRecordId =
      String(recordId ?? "").trim();
    if (!cleanRecordId) {
      throw new BadRequestException(
        "IRD audit record ID is required.",
      );
    }
    let entityType: string;
    let record: unknown;
    if (normalizedType === "cbms") {
      entityType = "CbmsSyncLog";
      record =
        await this.prisma.cbmsSyncLog.findFirst({
          where: {
            id: cleanRecordId,
            businessId,
            ...(selectedOutletId
              ? {
                  taxInvoice: {
                    businessDay: {
                      is: { outletId: selectedOutletId },
                    },
                  },
                }
              : {}),
          },
          include: {
            taxInvoice: true,
          },
        });
    } else {
      entityType = "TaxInvoice";
      record =
        await this.prisma.taxInvoice.findFirst({
          where: {
            id: cleanRecordId,
            businessId,
            ...(selectedOutletId
              ? {
                  businessDay: {
                    is: { outletId: selectedOutletId },
                  },
                }
              : {}),
          },
        });
    }
    if (!record) {
      throw new NotFoundException(
        "IRD audit record was not found for this business.",
      );
    }
    const accessedAt =
      new Date().toISOString();
    const payload =
      this.sanitizeAuditPayload(record);
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId: user.userId || null,
        action:
          AuditAction.IRD_AUDIT_PAYLOAD_VIEWED,
        entityType,
        entityId: cleanRecordId,
        description:
          `Viewed sanitized IRD audit payload for ${entityType}.`,
        metadata: {
          recordType: normalizedType,
          accessedAt,
        },
      },
    });
    return {
      recordType: normalizedType,
      recordId: cleanRecordId,
      accessedAt,
      payload,
    };
  }
  private async buildCertificationReadiness(
    businessId: string,
    controlStatus: "READY" | "ATTENTION" | "BLOCKED",
    taxProfile: {
      cbmsEnabled?: boolean | null;
    } | null,
    cbms: {
      pending: number;
      success: number;
      manuallyVerified: number;
      failed: number;
      skipped: number;
      total: number;
    },
  ) {
    const [
      fiscalYears,
      evidenceReceiptCount,
      approval,
      taxPeriodSummary,
    ] = await Promise.all([
      this.prisma.fiscalYear.findMany({
        where: {
          businessId,
        },
        orderBy: {
          startsAt: "asc",
        },
        select: {
          id: true,
          name: true,
          startsAt: true,
          endsAt: true,
          isActive: true,
          invoiceSequences: {
            orderBy: [
              {
                isActive: "desc",
              },
              {
                updatedAt: "desc",
              },
            ],
            select: {
              id: true,
              prefix: true,
              currentNumber: true,
              isActive: true,
              updatedAt: true,
            },
          },
          taxInvoices: {
            orderBy: {
              invoiceNumber: "asc",
            },
            select: {
              id: true,
              invoiceNumber: true,
              invoiceCode: true,
              status: true,
              voidedAt: true,
              voidReason: true,
            },
          },
        },
      }),
      this.prisma.auditLog.count({
        where: {
          businessId,
          entityType: "IrdFiscalReportExport",
        },
      }),
      this.currentApprovalRecord(businessId),
      this.prisma.$queryRaw<
        Array<{
          periodCount: bigint;
          eventCount: bigint;
        }>
      >(Prisma.sql`
        SELECT
          (
            SELECT COUNT(*)
            FROM "IrdTaxPeriod" p
            WHERE p."businessId" = ${businessId}
          ) AS "periodCount",
          (
            SELECT COUNT(*)
            FROM "IrdTaxPeriodEvent" e
            WHERE e."businessId" = ${businessId}
          ) AS "eventCount"
      `),
    ]);

    const invoiceIntegrity = fiscalYears.map(
      (fiscalYear) => {
        const sequence =
          fiscalYear.invoiceSequences.find(
            (item) => item.isActive,
          ) ??
          fiscalYear.invoiceSequences[0] ??
          null;
        const allocatedNumbers =
          fiscalYear.taxInvoices
            .map((invoice) => invoice.invoiceNumber)
            .filter((value) =>
              Number.isInteger(value),
            )
            .sort((first, second) => first - second);
        const uniqueNumbers = [
          ...new Set(allocatedNumbers),
        ];
        const duplicateNumbers = [
          ...new Set(
            allocatedNumbers.filter(
              (number, index) =>
                allocatedNumbers.indexOf(number) !==
                index,
            ),
          ),
        ];
        const maximumAllocatedNumber =
          uniqueNumbers.length > 0
            ? uniqueNumbers[
                uniqueNumbers.length - 1
              ]
            : 0;
        const expectedMaximum =
          sequence?.currentNumber ??
          maximumAllocatedNumber;
        const allocatedNumberSet = new Set(
          uniqueNumbers,
        );
        const missingNumbers: number[] = [];

        for (
          let number = 1;
          number <= expectedMaximum;
          number += 1
        ) {
          if (!allocatedNumberSet.has(number)) {
            missingNumbers.push(number);
          }
        }

        const voidedNumbers =
          fiscalYear.taxInvoices
            .filter(
              (invoice) =>
                invoice.status ===
                TaxInvoiceStatus.VOIDED,
            )
            .map((invoice) => ({
              invoiceId: invoice.id,
              invoiceNumber:
                invoice.invoiceNumber,
              invoiceCode: invoice.invoiceCode,
              voidedAt: invoice.voidedAt,
              reason:
                String(
                  invoice.voidReason ?? "",
                ).trim() || null,
              disposition:
                "ALLOCATED_AND_VOIDED",
            }));
        const finalizedCount =
          fiscalYear.taxInvoices.filter(
            (invoice) =>
              invoice.status ===
              TaxInvoiceStatus.FINALIZED,
          ).length;
        const voidedCount =
          fiscalYear.taxInvoices.filter(
            (invoice) =>
              invoice.status ===
              TaxInvoiceStatus.VOIDED,
          ).length;
        const sequenceAligned =
          Boolean(sequence) &&
          maximumAllocatedNumber ===
            sequence?.currentNumber;
        const status =
          sequence &&
          sequenceAligned &&
          missingNumbers.length === 0 &&
          duplicateNumbers.length === 0
            ? "READY"
            : "ATTENTION";

        return {
          fiscalYearId: fiscalYear.id,
          fiscalYear: fiscalYear.name,
          startsAt: fiscalYear.startsAt,
          endsAt: fiscalYear.endsAt,
          isActive: fiscalYear.isActive,
          status,
          sequence: sequence
            ? {
                id: sequence.id,
                prefix: sequence.prefix,
                currentNumber:
                  sequence.currentNumber,
                isActive: sequence.isActive,
                updatedAt: sequence.updatedAt,
              }
            : null,
          allocatedCount:
            fiscalYear.taxInvoices.length,
          finalizedCount,
          voidedCount,
          maximumAllocatedNumber,
          missingNumbers,
          duplicateNumbers,
          sequenceAligned,
          voidedNumbers,
        };
      },
    );

    const invoiceIntegrityReady =
      invoiceIntegrity.every(
        (item) => item.status === "READY",
      );
    const fiscalBillingReady =
      controlStatus !== "BLOCKED";
    const cbmsAttentionCount =
      cbms.pending + cbms.failed;
    const operationalWorkspaceReady =
      fiscalBillingReady &&
      invoiceIntegrityReady &&
      cbmsAttentionCount === 0;

    const effectiveApprovalStatus =
      this.effectiveApprovalStatus(approval);
    const activeApprovalRecorded =
      effectiveApprovalStatus === "APPROVED" &&
      Boolean(approval?.decisionReference) &&
      Boolean(approval?.approvedAt) &&
      Boolean(approval?.decisionEvidenceReference);

    const blockers: Array<{
      code: string;
      title: string;
      status: string;
      detail: string;
      pageArea: string;
    }> = [
      {
        code: "OFFICIAL_CBMS_TRANSPORT",
        title: "Official CBMS transport",
        status: "AUTHORISED_INTEGRATION_REQUIRED",
        detail:
          "Local CBMS evidence is prepared, but official submission transport, credentials, idempotency, attempt history, and official response identities still require the authorised IRD integration.",
        pageArea: "CBMS",
      },
    ];

    if (!activeApprovalRecorded) {
      blockers.push({
        code: "IRD_SOFTWARE_APPROVAL",
        title: "Formal IRD software approval",
        status: effectiveApprovalStatus,
        detail:
          "The system can record real external submission and decision evidence, but it cannot issue or manufacture IRD approval itself.",
        pageArea: "Compliance",
      });
    }

    const taxPeriodCounts = taxPeriodSummary[0] ?? {
      periodCount: BigInt(0),
      eventCount: BigInt(0),
    };

    const engineeringReady =
      fiscalBillingReady &&
      invoiceIntegrityReady;

    return {
      pageVersion:
        "IRD_CERTIFICATION_WORKSPACE_V2",
      workspaceStatus:
        operationalWorkspaceReady
          ? "OPERATIONALLY_READY"
          : "ATTENTION",
      certificationStatus:
        !engineeringReady
          ? "NOT_READY"
          : activeApprovalRecorded
            ? "EXTERNAL_APPROVAL_RECORDED_CBMS_DEPENDENCY_REMAINS"
            : "ENGINEERING_READY_AWAITING_EXTERNAL_APPROVAL",
      officialApprovalClaimAllowed:
        activeApprovalRecorded,
      officialCertificationClaimAllowed:
        false,
      allowedWording:
        activeApprovalRecorded
          ? "External IRD software approval recorded with evidence"
          : "IRD electronic-billing certification-ready workspace",
      prohibitedWording:
        "IRD Certified",
      formalApproval: {
        status: approval?.status ?? "NOT_SUBMITTED",
        effectiveStatus:
          effectiveApprovalStatus,
        systemIssuedApproval: false,
        applicationReference:
          approval?.applicationReference ?? null,
        submittedAt:
          approval?.submittedAt ?? null,
        softwareVersion:
          approval?.softwareVersion ?? null,
        approvalReference:
          approval?.decisionReference ?? null,
        approvedAt:
          approval?.approvedAt ?? null,
        expiresAt:
          approval?.expiresAt ?? null,
        evidenceReference:
          approval?.decisionEvidenceReference ??
          approval?.submissionEvidenceReference ??
          null,
      },
      fiscalBilling: {
        status: fiscalBillingReady
          ? "READY"
          : "BLOCKED",
        controlStatus,
        invoiceIntegrityReady,
      },
      itemTaxClassification: {
        status: "READY",
        explicitMenuClassification: true,
        immutableOrderClassification: true,
        immutableInvoiceLineClassification: true,
        immutableCorrectionClassification: true,
        immutableLineVatRate: true,
        localCbmsTaxSnapshotPayload: true,
      },
      cbmsTransport: {
        status: taxProfile?.cbmsEnabled
          ? "LOCAL_EVIDENCE_READY_OFFICIAL_TRANSPORT_UNAVAILABLE"
          : "NOT_CONFIGURED",
        connectionEnabled:
          taxProfile?.cbmsEnabled === true,
        officialTransportAvailable: false,
        attentionCount: cbmsAttentionCount,
        officialSuccessCount: cbms.success,
        manualVerificationCount:
          cbms.manuallyVerified,
        skippedCount: cbms.skipped,
      },
      evidence: {
        status: "READY",
        persistence:
          "AUDIT_LOG_RECEIPTS",
        generatedReceiptCount:
          evidenceReceiptCount,
        immutablePrintableSnapshots: true,
      },
      taxPeriodControl: {
        status: "READY",
        persistentCloseState: true,
        amendmentTracking: true,
        configuredPeriodCount:
          Number(taxPeriodCounts.periodCount),
        lifecycleEventCount:
          Number(taxPeriodCounts.eventCount),
      },
      invoiceIntegrity: {
        status: invoiceIntegrityReady
          ? "READY"
          : "ATTENTION",
        scope: "BUSINESS_WIDE",
        fiscalYears: invoiceIntegrity,
      },
      blockers,
    };
  }

  async overview(
    user: AuthUser,
    query: IrdQueryDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    const range = await this.resolveDateRange(
      businessId,
      query,
      selectedOutletId,
    );
    const businessWideInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      businessId,
      finalizedAt: {
        gte: range.from,
        lt: range.to,
      },
    };
    const allInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      ...businessWideInvoiceWhere,
      ...this.invoiceOutletScope(range),
    };
    const legacyUnassignedInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      ...businessWideInvoiceWhere,
      businessDayId: null,
    };
    const finalizedInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      ...allInvoiceWhere,
      status: "FINALIZED",
    };
    const voidedInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      ...allInvoiceWhere,
      status: "VOIDED",
    };

    const [
      business,
      taxProfile,
      activeSequence,
      invoiceStatusCounts,
      finalizedTotals,
      voidedTotals,
      cbmsCounts,
      latestInvoices,
      correctionSummary,
      businessWideStatusCounts,
      businessWideFinalizedTotals,
      businessWideVoidedTotals,
      legacyUnassignedStatusCounts,
      legacyUnassignedFinalizedTotals,
      legacyUnassignedVoidedTotals,
      voidedEvidenceCandidates,
    ] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          address: true,
          phone: true,
        },
      }),
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
      }),
      this.prisma.invoiceSequence.findFirst({
        where: {
          businessId,
          ...(range.fiscalYear
            ? { fiscalYearId: range.fiscalYear.id }
            : { isActive: true }),
          ...(range.mode === "currentFiscalYear"
            ? { isActive: true }
            : {}),
        },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.taxInvoice.groupBy({
        by: ["status"],
        where: allInvoiceWhere,
        _count: {
          _all: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: finalizedInvoiceWhere,
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: voidedInvoiceWhere,
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.cbmsSyncLog.groupBy({
        by: ["status"],
        where: {
          businessId,
          taxInvoice: {
            is: {
              finalizedAt: {
                gte: range.from,
                lt: range.to,
              },
              ...(range.outlet
                ? {
                    businessDay: {
                      is: { outletId: range.outlet.id },
                    },
                  }
                : {}),
            },
          },
        },
        _count: {
          _all: true,
        },
      }),
      this.prisma.taxInvoice.findMany({
        where: allInvoiceWhere,
        orderBy: { finalizedAt: "desc" },
        take: 10,
        include: {
          fiscalYear: true,
          businessDay: {
            include: {
              outlet: {
                select: { id: true, name: true, code: true },
              },
            },
          },
          cbmsSyncLogs: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
          printLogs: {
            orderBy: { printedAt: "desc" },
            take: 3,
          },
        },
      }),
      this.getIrdCorrectionSummary(businessId, range),
      this.prisma.taxInvoice.groupBy({
        by: ["status"],
        where: businessWideInvoiceWhere,
        _count: {
          _all: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: {
          ...businessWideInvoiceWhere,
          status: "FINALIZED",
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: {
          ...businessWideInvoiceWhere,
          status: "VOIDED",
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.groupBy({
        by: ["status"],
        where: legacyUnassignedInvoiceWhere,
        _count: {
          _all: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: {
          ...legacyUnassignedInvoiceWhere,
          status: "FINALIZED",
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.aggregate({
        where: {
          ...legacyUnassignedInvoiceWhere,
          status: "VOIDED",
        },
        _count: {
          _all: true,
        },
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.findMany({
        where: {
          ...businessWideInvoiceWhere,
          status: "VOIDED",
        },
        orderBy: { voidedAt: "desc" },
        select: {
          id: true,
          businessDayId: true,
          invoiceCode: true,
          grandTotal: true,
          voidedAt: true,
          voidReason: true,
          businessDay: {
            select: {
              outletId: true,
            },
          },
          _count: {
            select: {
              printLogs: true,
              printableDocuments: true,
            },
          },
          cbmsSyncLogs: {
            where: {
              status: {
                in: [
                  CbmsSyncStatus.SUCCESS,
                  CbmsSyncStatus.MANUALLY_VERIFIED,
                ],
              },
            },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
            },
          },
        },
      }),
    ]);

    const voidedCandidateIds = voidedEvidenceCandidates.map(
      (invoice) => invoice.id,
    );
    let voidedPaymentCounts: Array<{
      taxInvoiceId: string | null;
      _count: { _all: number };
    }> = [];
    let voidedCreditNoteCounts: Array<{
      taxInvoiceId: string;
      _count: { _all: number };
    }> = [];
    let voidedSalesReturnCounts: Array<{
      taxInvoiceId: string;
      _count: { _all: number };
    }> = [];

    if (voidedCandidateIds.length > 0) {
      [
        voidedPaymentCounts,
        voidedCreditNoteCounts,
        voidedSalesReturnCounts,
      ] = await Promise.all([
        this.prisma.paymentReceipt.groupBy({
          by: ["taxInvoiceId"],
          where: {
            businessId,
            taxInvoiceId: { in: voidedCandidateIds },
            status: {
              in: [
                PaymentStatus.Completed,
                PaymentStatus.Settled,
                PaymentStatus.PartiallySettled,
                PaymentStatus.Refunded,
              ],
            },
          },
          _count: { _all: true },
        }),
        this.prisma.creditNote.groupBy({
          by: ["taxInvoiceId"],
          where: {
            businessId,
            taxInvoiceId: { in: voidedCandidateIds },
            status: "ISSUED",
          },
          _count: { _all: true },
        }),
        this.prisma.salesReturn.groupBy({
          by: ["taxInvoiceId"],
          where: {
            businessId,
            taxInvoiceId: { in: voidedCandidateIds },
            status: "ISSUED",
          },
          _count: { _all: true },
        }),
      ]);
    }

    const statusCountMap = Object.fromEntries(
      invoiceStatusCounts.map((row) => [row.status, row._count._all]),
    ) as Record<string, number>;
    const finalizedCount = statusCountMap.FINALIZED ?? 0;
    const voidedCount = statusCountMap.VOIDED ?? 0;
    const grossGrandTotal = this.money(finalizedTotals._sum.grandTotal);
    const totals = {
      invoiceCount: finalizedCount + voidedCount,
      finalizedCount,
      voidedCount,
      taxableSales: this.money(finalizedTotals._sum.taxableAmount),
      nonTaxableSales: this.money(finalizedTotals._sum.nonTaxableAmount),
      vatTotal: this.money(finalizedTotals._sum.vatAmount),
      discountTotal: this.money(finalizedTotals._sum.discountAmount),
      grandTotal: grossGrandTotal,
      averageTicket:
        finalizedCount > 0
          ? Number((grossGrandTotal / finalizedCount).toFixed(2))
          : 0,
      voidedTaxableAmount: this.money(voidedTotals._sum.taxableAmount),
      voidedNonTaxableAmount: this.money(
        voidedTotals._sum.nonTaxableAmount,
      ),
      voidedVatAmount: this.money(voidedTotals._sum.vatAmount),
      voidedDiscountAmount: this.money(voidedTotals._sum.discountAmount),
      voidedGrandTotal: this.money(voidedTotals._sum.grandTotal),
    };

    const summarizeInvoiceScope = (
      statusRows: Array<{
        status: string;
        _count: { _all: number };
      }>,
      finalizedAggregate: {
        _count: { _all: number };
        _sum: {
          taxableAmount: Prisma.Decimal | null;
          nonTaxableAmount: Prisma.Decimal | null;
          vatAmount: Prisma.Decimal | null;
          discountAmount: Prisma.Decimal | null;
          grandTotal: Prisma.Decimal | null;
        };
      },
      voidedAggregate: {
        _count: { _all: number };
        _sum: {
          taxableAmount: Prisma.Decimal | null;
          nonTaxableAmount: Prisma.Decimal | null;
          vatAmount: Prisma.Decimal | null;
          discountAmount: Prisma.Decimal | null;
          grandTotal: Prisma.Decimal | null;
        };
      },
    ) => {
      const countMap = Object.fromEntries(
        statusRows.map((row) => [row.status, row._count._all]),
      ) as Record<string, number>;
      const finalized = countMap.FINALIZED ?? finalizedAggregate._count._all;
      const voided = countMap.VOIDED ?? voidedAggregate._count._all;
      const finalizedGrandTotal = this.money(
        finalizedAggregate._sum.grandTotal,
      );
      return {
        invoiceCount: finalized + voided,
        finalizedCount: finalized,
        voidedCount: voided,
        taxableSales: this.money(
          finalizedAggregate._sum.taxableAmount,
        ),
        nonTaxableSales: this.money(
          finalizedAggregate._sum.nonTaxableAmount,
        ),
        vatTotal: this.money(finalizedAggregate._sum.vatAmount),
        discountTotal: this.money(
          finalizedAggregate._sum.discountAmount,
        ),
        grandTotal: finalizedGrandTotal,
        averageTicket:
          finalized > 0
            ? Number((finalizedGrandTotal / finalized).toFixed(2))
            : 0,
        voidedTaxableAmount: this.money(
          voidedAggregate._sum.taxableAmount,
        ),
        voidedNonTaxableAmount: this.money(
          voidedAggregate._sum.nonTaxableAmount,
        ),
        voidedVatAmount: this.money(voidedAggregate._sum.vatAmount),
        voidedDiscountAmount: this.money(
          voidedAggregate._sum.discountAmount,
        ),
        voidedGrandTotal: this.money(
          voidedAggregate._sum.grandTotal,
        ),
      };
    };

    const businessWideTotals = summarizeInvoiceScope(
      businessWideStatusCounts,
      businessWideFinalizedTotals,
      businessWideVoidedTotals,
    );
    const legacyUnassignedTotals = summarizeInvoiceScope(
      legacyUnassignedStatusCounts,
      legacyUnassignedFinalizedTotals,
      legacyUnassignedVoidedTotals,
    );
    const paymentCountByInvoiceId = new Map(
      voidedPaymentCounts.map((row) => [
        row.taxInvoiceId,
        row._count._all,
      ]),
    );
    const creditNoteCountByInvoiceId = new Map(
      voidedCreditNoteCounts.map((row) => [
        row.taxInvoiceId,
        row._count._all,
      ]),
    );
    const salesReturnCountByInvoiceId = new Map(
      voidedSalesReturnCounts.map((row) => [
        row.taxInvoiceId,
        row._count._all,
      ]),
    );
    const unsafeDirectVoids = voidedEvidenceCandidates.filter(
      (invoice) => {
        const evidenceCount =
          invoice._count.printLogs +
          invoice._count.printableDocuments +
          invoice.cbmsSyncLogs.length +
          (paymentCountByInvoiceId.get(invoice.id) ?? 0);
        const correctionCount =
          (creditNoteCountByInvoiceId.get(invoice.id) ?? 0) +
          (salesReturnCountByInvoiceId.get(invoice.id) ?? 0);
        return evidenceCount > 0 && correctionCount === 0;
      },
    );

    const netTaxableSales = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(totals.taxableSales).minus(
        correctionSummary.raw.taxableAmount,
      ),
    ).toDecimalPlaces(2);
    const netNonTaxableSales = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(totals.nonTaxableSales).minus(
        correctionSummary.raw.nonTaxableAmount,
      ),
    ).toDecimalPlaces(2);
    const netVatTotal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(totals.vatTotal).minus(
        correctionSummary.raw.vatAmount,
      ),
    ).toDecimalPlaces(2);
    const netGrandTotal = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(totals.grandTotal).minus(
        correctionSummary.raw.grandTotal,
      ),
    ).toDecimalPlaces(2);
    const netTotals = {
      taxableSales: netTaxableSales.toFixed(2),
      nonTaxableSales: netNonTaxableSales.toFixed(2),
      vatTotal: netVatTotal.toFixed(2),
      grandTotal: netGrandTotal.toFixed(2),
    };

    const cbms = {
      pending: 0,
      success: 0,
      manuallyVerified: 0,
      failed: 0,
      skipped: 0,
      total: 0,
    };
    for (const row of cbmsCounts) {
      const count = row._count._all;
      cbms.total += count;
      if (row.status === CbmsSyncStatus.PENDING) cbms.pending = count;
      if (row.status === CbmsSyncStatus.SUCCESS) cbms.success = count;
      if (row.status === CbmsSyncStatus.MANUALLY_VERIFIED) {
        cbms.manuallyVerified = count;
      }
      if (row.status === CbmsSyncStatus.FAILED) cbms.failed = count;
      if (row.status === CbmsSyncStatus.SKIPPED) cbms.skipped = count;
    }

    const rangeConfigurationWarnings = Array.isArray(
      range.configuration?.warnings,
    )
      ? range.configuration.warnings
      : [];
    const taxProfileWarnings: string[] = [];
    if (!taxProfile) {
      taxProfileWarnings.push(
        "Business / IRD Profile is not configured.",
      );
    } else {
      const requiredProfileValues = [
        taxProfile.legalName,
        taxProfile.panVatNo,
        taxProfile.registeredAddress,
        taxProfile.district,
        taxProfile.municipality,
        taxProfile.phone,
        taxProfile.branchCode,
      ];
      if (
        requiredProfileValues.some(
          (value) => !String(value ?? "").trim(),
        )
      ) {
        taxProfileWarnings.push(
          "Business / IRD Profile is incomplete.",
        );
      }
    }
    const configurationWarnings = [
      ...rangeConfigurationWarnings,
      ...taxProfileWarnings,
    ];
    const attentionCount =
      configurationWarnings.length + cbms.pending + cbms.failed;
    const currentScopeRequiresConfiguration =
      range.mode === "currentFiscalYear";
    const controlStatus =
      configurationWarnings.length > 0 ||
      (currentScopeRequiresConfiguration && !range.fiscalYear) ||
      (currentScopeRequiresConfiguration && !activeSequence)
        ? "BLOCKED"
        : attentionCount > 0 || range.mode === "all"
          ? "ATTENTION"
          : "READY";

    const fiscalBusiness = business
      ? {
          ...business,
          name:
            String(taxProfile?.legalName ?? "").trim() ||
            business.legalName ||
            business.name,
          legalName:
            String(taxProfile?.legalName ?? "").trim() ||
            business.legalName,
          panOrVat:
            String(taxProfile?.panVatNo ?? "").trim() ||
            business.panOrVat,
          address:
            String(taxProfile?.registeredAddress ?? "").trim() ||
            business.address,
          phone:
            String(taxProfile?.phone ?? "").trim() ||
            business.phone,
        }
      : null;
    const serializedTaxProfile = taxProfile
      ? {
          id: taxProfile.id,
          isConfigured: taxProfileWarnings.length === 0,
          legalName: taxProfile.legalName,
          // Compatibility alias only; the product no longer exposes a separate trade name.
          tradeName: taxProfile.legalName,
          panVatNo: taxProfile.panVatNo,
          vatRegistered: taxProfile.vatRegistered,
          registeredAddress: taxProfile.registeredAddress,
          branchCode: taxProfile.branchCode,
          fiscalYear:
            range.fiscalYear?.name ??
            taxProfile.fiscalYear,
          fiscalYearSource: "SYSTEM_MANAGED",
          fiscalYearStartsOn:
            range.fiscalYear
              ? fiscalYearBoundaryKeys(range.fiscalYear).startsOn
              : null,
          fiscalYearEndsOn:
            range.fiscalYear
              ? fiscalYearBoundaryKeys(range.fiscalYear).endsOn
              : null,
          invoicePrefix: taxProfile.invoicePrefix,
          defaultVatRate: taxProfile.defaultVatRate.toString(),
          cbmsEnabled: taxProfile.cbmsEnabled,
          updatedAt: taxProfile.updatedAt,
        }
      : {
          id: null,
          isConfigured: false,
          legalName: "",
          tradeName: "",
          panVatNo: "",
          vatRegistered: true,
          registeredAddress: "",
          branchCode: "",
          fiscalYear:
            range.fiscalYear?.name ?? "",
          fiscalYearSource: "SYSTEM_MANAGED",
          fiscalYearStartsOn:
            range.fiscalYear
              ? fiscalYearBoundaryKeys(range.fiscalYear).startsOn
              : null,
          fiscalYearEndsOn:
            range.fiscalYear
              ? fiscalYearBoundaryKeys(range.fiscalYear).endsOn
              : null,
          invoicePrefix: "",
          defaultVatRate: "13",
          cbmsEnabled: false,
          updatedAt: null,
        };

    const certificationReadiness =
      await this.buildCertificationReadiness(
        businessId,
        controlStatus,
        taxProfile,
        cbms,
      );

    return {
      generatedAt: new Date().toISOString(),
      range: {
        mode: range.mode,
        label: range.label,
        from: range.from,
        to: range.to,
        timezone: range.timezone,
        display: range.display,
        configuration: {
          ...range.configuration,
          warnings: configurationWarnings,
        },
        outlet: range.outlet,
        fiscalYear: range.fiscalYear,
        endExclusive: true,
      },
      business: fiscalBusiness,
      taxProfile: serializedTaxProfile,
      fiscal: {
        rangeFiscalYear: range.fiscalYear,
        activeSequence,
      },
      control: {
        status: controlStatus,
        attentionCount,
        sequence: activeSequence
          ? {
              id: activeSequence.id,
              prefix: activeSequence.prefix,
              currentNumber: activeSequence.currentNumber,
              isActive: activeSequence.isActive,
              updatedAt: activeSequence.updatedAt,
            }
          : null,
      },
      totals,
      cbms,
      corrections: correctionSummary,
      netTotals,
      scopeTruth: {
        selectedOutlet: {
          outlet: range.outlet,
          ...totals,
        },
        businessWide: businessWideTotals,
        legacyUnassigned: {
          ...legacyUnassignedTotals,
          attributionStatus: "NO_BUSINESS_DAY_OR_OUTLET",
          excludedFromSelectedOutletScope:
            Boolean(range.outlet) &&
            legacyUnassignedTotals.invoiceCount > 0,
        },
        difference: {
          invoiceCount: Math.max(
            0,
            businessWideTotals.invoiceCount - totals.invoiceCount,
          ),
          finalizedCount: Math.max(
            0,
            businessWideTotals.finalizedCount - totals.finalizedCount,
          ),
          voidedCount: Math.max(
            0,
            businessWideTotals.voidedCount - totals.voidedCount,
          ),
          grandTotal: Number(
            Math.max(
              0,
              businessWideTotals.grandTotal - totals.grandTotal,
            ).toFixed(2),
          ),
        },
        context: {
          mode: range.mode,
          isHistoricalAllDates: range.mode === "all",
          fiscalYearResolved: Boolean(range.fiscalYear),
          currentFiscalYearEmpty:
            range.mode === "currentFiscalYear" &&
            businessWideTotals.invoiceCount === 0,
          registerScope: range.outlet
            ? "SELECTED_OUTLET_ATTRIBUTED_RECORDS"
            : "BUSINESS_WIDE_RECORDS",
          explanation:
            range.outlet && legacyUnassignedTotals.invoiceCount > 0
              ? `This selected-outlet register contains ${totals.invoiceCount} invoice records attributed to ${range.outlet.name} (${range.outlet.code}). Business-wide ${business?.name ?? "the current business"} contains ${businessWideTotals.invoiceCount} invoice records in this period; ${legacyUnassignedTotals.invoiceCount} legacy records have no BusinessDay or outlet attribution and remain excluded from the selected-outlet register.`
              : range.mode === "currentFiscalYear" &&
                  businessWideTotals.invoiceCount === 0
                ? `Fiscal Year ${range.fiscalYear?.name ?? "current"} is configured and has no fiscal invoice activity in this period.`
                : "Selected register totals and business-wide fiscal totals are aligned for this period.",
        },
      },
      historicalExceptions: {
        unsafeDirectVoidCount: unsafeDirectVoids.length,
        unsafeDirectVoids: unsafeDirectVoids.slice(0, 10).map((invoice) => ({
          id: invoice.id,
          invoiceCode: invoice.invoiceCode,
          grandTotal: this.money(invoice.grandTotal),
          voidedAt: invoice.voidedAt,
          voidReason: invoice.voidReason,
          paymentCount: paymentCountByInvoiceId.get(invoice.id) ?? 0,
          printEvidenceCount:
            invoice._count.printLogs +
            invoice._count.printableDocuments,
          verifiedCbmsEvidenceCount: invoice.cbmsSyncLogs.length,
          attributedOutletId: invoice.businessDay?.outletId ?? null,
          outsideSelectedOutletScope:
            Boolean(range.outlet) &&
            invoice.businessDay?.outletId !== range.outlet?.id,
        })),
      },
      latestInvoices: latestInvoices.map((invoice) =>
        this.mapInvoice(invoice),
      ),
      certificationReadiness,
      certificationNote:
        "Fiscal operation readiness, official software approval, and CBMS connectivity are separate states. This workspace does not claim formal IRD approval.",
      integrity: {
        aggregateSource: "DATABASE",
        pageDerivedFallbackUsed: false,
        officialSuccessStatus: CbmsSyncStatus.SUCCESS,
        manualVerificationStatus: CbmsSyncStatus.MANUALLY_VERIFIED,
      },
    };
  }

  private isBusinessWideReportRole(user: AuthUser) {
    return ["OWNER", "SUPER_ADMIN"].includes(
      String(user.role ?? "").toUpperCase(),
    );
  }

  private async assertEvidenceReportPermission(
    user: AuthUser,
    businessId: string,
    scope: IrdEvidenceReportScope,
    selectedOutletId?: string | null,
  ) {
    await this.staffPermissionService.require(
      user,
      "ird.export",
      businessId,
      selectedOutletId,
    );
    if (
      scope !== "SELECTED_OUTLET" &&
      !this.isBusinessWideReportRole(user)
    ) {
      throw new ForbiddenException(
        "Business-wide and legacy-unassigned fiscal evidence requires an OWNER or SUPER_ADMIN account.",
      );
    }
  }

  private reportInvoiceScope(
    scope: IrdEvidenceReportScope,
    range: ResolvedIrdRange,
  ): Prisma.TaxInvoiceWhereInput {
    if (scope === "LEGACY_UNASSIGNED") {
      return { businessDayId: null };
    }
    if (scope === "SELECTED_OUTLET") {
      if (!range.outlet) {
        throw new BadRequestException(
          "A selected outlet is required for an outlet-scoped fiscal report.",
        );
      }
      return {
        businessDay: {
          is: { outletId: range.outlet.id },
        },
      };
    }
    return {};
  }

  private reportCorrectionScope(
    scope: IrdEvidenceReportScope,
    range: ResolvedIrdRange,
  ) {
    if (scope === "LEGACY_UNASSIGNED") {
      return { businessDayId: null };
    }
    if (scope === "SELECTED_OUTLET") {
      if (!range.outlet) {
        throw new BadRequestException(
          "A selected outlet is required for an outlet-scoped fiscal report.",
        );
      }
      return {
        businessDay: {
          is: { outletId: range.outlet.id },
        },
      };
    }
    return {};
  }

  private evidenceDocumentStatus(
    dto: IrdEvidenceReportGenerateDto,
  ): TaxInvoiceStatus | null {
    const explicitStatus = String(
      dto.documentStatus ?? "",
    )
      .trim()
      .toUpperCase();
    const backwardCompatibleStatus =
      dto.register === "TAX_INVOICES" ||
      dto.register === "FULL_FISCAL_EVIDENCE"
        ? String(dto.status ?? "")
            .trim()
            .toUpperCase()
        : "";
    const candidate =
      explicitStatus || backwardCompatibleStatus || "ALL";
    if (candidate === "FINALIZED") {
      return TaxInvoiceStatus.FINALIZED;
    }
    if (candidate === "VOIDED") {
      return TaxInvoiceStatus.VOIDED;
    }
    return null;
  }

  private evidenceCbmsStatus(
    dto: IrdEvidenceReportGenerateDto,
  ): CbmsSyncStatus | null {
    const explicitStatus = String(dto.cbmsStatus ?? "")
      .trim()
      .toUpperCase();
    const backwardCompatibleStatus =
      dto.register === "CBMS_QUEUE"
        ? String(dto.status ?? "")
            .trim()
            .toUpperCase()
        : "";
    const candidate =
      explicitStatus || backwardCompatibleStatus || "ALL";
    if (
      Object.values(CbmsSyncStatus).includes(
        candidate as CbmsSyncStatus,
      )
    ) {
      return candidate as CbmsSyncStatus;
    }
    return null;
  }

  private evidenceDocumentStatusLabel(
    dto: IrdEvidenceReportGenerateDto,
  ) {
    const status = this.evidenceDocumentStatus(dto);
    return status === TaxInvoiceStatus.FINALIZED
      ? "Finalized only"
      : status === TaxInvoiceStatus.VOIDED
        ? "Voided only"
        : "All fiscal documents";
  }

  private evidenceCbmsStatusLabel(
    dto: IrdEvidenceReportGenerateDto,
  ) {
    const status = this.evidenceCbmsStatus(dto);
    return status
      ? status
          .toLowerCase()
          .split("_")
          .map((part) =>
            part ? part[0].toUpperCase() + part.slice(1) : part,
          )
          .join(" ")
      : "All CBMS states";
  }

  private evidenceInvoiceWhere(
    businessId: string,
    dto: IrdEvidenceReportGenerateDto,
    range: ResolvedIrdRange,
    forceAllStatuses = false,
  ): Prisma.TaxInvoiceWhereInput {
    const search = String(dto.search ?? "").trim();
    const where: Prisma.TaxInvoiceWhereInput = {
      businessId,
      ...this.reportInvoiceScope(dto.scope, range),
      finalizedAt: {
        gte: range.from,
        lt: range.to,
      },
    };
    const documentStatus = this.evidenceDocumentStatus(dto);
    if (!forceAllStatuses && documentStatus) {
      where.status = documentStatus;
    }
    if (search) {
      const numericSearch = Number(search);
      where.OR = [
        { invoiceCode: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPanOrVat: { contains: search, mode: "insensitive" } },
        ...(Number.isFinite(numericSearch)
          ? [{ invoiceNumber: Math.trunc(numericSearch) }]
          : []),
      ];
    }
    return where;
  }

  private evidenceCorrectionSearch(
    search: string,
    codeField: "creditNoteCode" | "salesReturnCode",
  ): Record<string, any> {
    if (!search) return {};
    return {
      OR: [
        { [codeField]: { contains: search, mode: "insensitive" } },
        { sourceInvoiceCode: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPanOrVat: { contains: search, mode: "insensitive" } },
        { reason: { contains: search, mode: "insensitive" } },
      ],
    };
  }

  private latestCbmsEvidence(logs: any[] | null | undefined) {
    const latest = Array.isArray(logs) ? logs[0] : null;
    return {
      cbmsLogCount: Array.isArray(logs) ? logs.length : 0,
      latestCbmsStatus: latest?.status ?? "MISSING",
      officialCbmsSuccess: latest?.status === CbmsSyncStatus.SUCCESS,
      manuallyVerified:
        latest?.status === CbmsSyncStatus.MANUALLY_VERIFIED,
      cbmsRetryCount: Number(latest?.retryCount ?? 0),
      cbmsSyncedAt: latest?.syncedAt ?? null,
      cbmsManualVerifiedAt: latest?.manualVerifiedAt ?? null,
      cbmsVerificationReference: latest?.verificationReference ?? null,
      cbmsVerificationEvidenceSource:
        latest?.verificationEvidenceSource ?? null,
      cbmsRequestSha256: this.payloadSha256(latest?.requestPayload),
      cbmsResponseSha256: this.payloadSha256(latest?.responsePayload),
    };
  }

  private roundReportMoney(
    value: Prisma.Decimal | number | string | null | undefined,
  ) {
    return Number(this.money(value).toFixed(2));
  }

  private sumReportMoney(records: Array<Record<string, unknown>>, key: string) {
    return Number(
      records
        .reduce((sum, record) => sum + this.money(record[key] as any), 0)
        .toFixed(2),
    );
  }

  private async annex5EvidenceDataset(businessId: string, dto: IrdEvidenceReportGenerateDto, range: ResolvedIrdRange) {
    if ((dto.documentStatus && dto.documentStatus !== "ALL") || (dto.cbmsStatus && dto.cbmsStatus !== "ALL") || dto.status || dto.kind) {
      throw new BadRequestException("Annex 5 includes all invoice and sync statuses. Select a date/outlet or search instead.");
    }
    return this.prisma.$transaction(async (tx) => {
      const invoices = await tx.taxInvoice.findMany({
        where: this.evidenceInvoiceWhere(businessId, dto, range, true),
        orderBy: [{ fiscalYear: { startsAt: "asc" } }, { invoiceNumber: "asc" }, { id: "asc" }],
        take: ANNEX5_LIMIT + 1,
        select: {
          id: true, invoiceCode: true, fiscalYear: { select: { name: true } }, finalizedAt: true,
          businessDay: { select: { timezone: true } }, customerName: true, customerPanOrVat: true,
          subtotal: true, discountAmount: true, taxableAmount: true, vatAmount: true, grandTotal: true,
          status: true, paymentMode: true, createdByUserId: true, createdByUser: { select: { name: true } },
          printLogs: { where: { businessId }, orderBy: { printNumber: "desc" }, take: 1,
            select: { printNumber: true, printedAt: true, printedByUserId: true, printedByUser: { select: { name: true } } } },
          cbmsSyncLogs: { where: { businessId, officialDocumentType: "BILL", status: "SUCCESS" },
            select: { status: true, officialDocumentType: true, officialResponseCode: true,
              attempts: { where: { businessId, documentType: "BILL", outcome: "ACCEPTED" },
                select: { outcome: true, documentType: true, officialResponseCode: true } } } },
        },
      });
      if (invoices.length > ANNEX5_LIMIT) throw new BadRequestException("Annex 5 preview exceeds 10000 invoices. Select a smaller period; no rows were silently omitted.");
      const linked = await this.getIrdCorrectionsByInvoice(businessId, invoices.map(i => i.id), tx);
      const records = invoices.map(annex5Row);
      const corrections = invoices.flatMap(invoice => {
        const c = linked.get(invoice.id);
        return c?.totalCorrections?.count ? [{ invoiceCode: invoice.invoiceCode, creditNoteCount: c.creditNotes.count, salesReturnCount: c.salesReturns.count, correctionGross: c.totalCorrections.grandTotal }] : [];
      });
      return { records, summary: { recordCount: records.length, status: "PREVIEW_NOT_CERTIFIED", fields: [...ANNEX5_FIELDS], notes: [...ANNEX5_NOTES], missingBillDateCount: records.filter(r => r.Bill_Date === null).length, officialBillSyncCount: records.filter(r => r["Sync with IRD"] === true).length, corrections } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30000 });
  }

  private async taxInvoiceEvidenceDataset(
    businessId: string,
    dto: IrdEvidenceReportGenerateDto,
    range: ResolvedIrdRange,
    forceAllStatuses = false,
  ) {
    const invoices = await this.prisma.taxInvoice.findMany({
      where: this.evidenceInvoiceWhere(
        businessId,
        dto,
        range,
        forceAllStatuses,
      ),
      orderBy: [
        { finalizedAt: "asc" },
        { invoiceNumber: "asc" },
      ],
      include: {
        fiscalYear: {
          select: {
            id: true,
            name: true,
            startsAt: true,
            endsAt: true,
            isActive: true,
          },
        },
        businessDay: {
          include: {
            outlet: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
          },
        },
        createdByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            orderItemId: true,
            itemName: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            vatIncluded: true,
            taxableAmount: true,
            nonTaxableAmount: true,
            vatAmount: true,
          },
        },
        cbmsSyncLogs: {
          orderBy: { createdAt: "desc" },
        },
        printableDocuments: {
          orderBy: [
            { printNumber: "asc" },
            { printedAt: "asc" },
          ],
          select: {
            id: true,
            documentType: true,
            documentNumber: true,
            printNumber: true,
            status: true,
            contentHash: true,
            sourceHash: true,
            printedAt: true,
          },
        },
        printLogs: {
          orderBy: { printNumber: "asc" },
          select: {
            id: true,
            printNumber: true,
            printedByUserId: true,
            printedAt: true,
            note: true,
          },
        },
      },
    });
    const records = invoices.map((invoice) => {
      const cbms = this.latestCbmsEvidence(invoice.cbmsSyncLogs);
      const itemSnapshot = invoice.items.map((item) => ({
        id: item.id,
        orderItemId: item.orderItemId,
        itemName: item.itemName,
        quantity: item.quantity,
        unitPrice: this.roundReportMoney(item.unitPrice),
        totalPrice: this.roundReportMoney(item.totalPrice),
        vatIncluded: item.vatIncluded,
        taxableAmount: this.roundReportMoney(item.taxableAmount),
        nonTaxableAmount: this.roundReportMoney(item.nonTaxableAmount),
        vatAmount: this.roundReportMoney(item.vatAmount),
      }));
      const finalDocuments = invoice.printableDocuments.filter(
        (document) =>
          document.documentType === "FINAL_TAX_INVOICE" ||
          document.documentType === "FINAL_TAX_INVOICE_COPY",
      );
      return {
        recordType: "TAX_INVOICE",
        recordId: invoice.id,
        documentReference: invoice.invoiceCode,
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        fiscalYear: invoice.fiscalYear.name,
        fiscalYearId: invoice.fiscalYearId,
        businessDayId: invoice.businessDayId,
        businessDate: invoice.businessDay?.businessDate ?? null,
        outletId: invoice.businessDay?.outlet?.id ?? null,
        outletName: invoice.businessDay?.outlet?.name ?? null,
        outletCode: invoice.businessDay?.outlet?.code ?? null,
        orderId: invoice.orderId,
        orderNumber: invoice.order?.orderNumber ?? null,
        orderStatus: invoice.order?.status ?? null,
        customerName: invoice.customerName ?? "Walk-in Customer",
        customerPanOrVat: invoice.customerPanOrVat ?? null,
        taxableAmount: this.roundReportMoney(invoice.taxableAmount),
        nonTaxableAmount: this.roundReportMoney(invoice.nonTaxableAmount),
        vatRate: this.roundReportMoney(invoice.vatRate),
        vatAmount: this.roundReportMoney(invoice.vatAmount),
        discountAmount: this.roundReportMoney(invoice.discountAmount),
        grandTotal: this.roundReportMoney(invoice.grandTotal),
        finalizedAt: invoice.finalizedAt,
        voidedAt: invoice.voidedAt,
        voidReason: invoice.voidReason,
        createdByUserId: invoice.createdByUserId,
        createdByName: invoice.createdByUser?.name ?? null,
        createdByEmail: invoice.createdByUser?.email ?? null,
        itemCount: itemSnapshot.length,
        itemsSha256: this.payloadSha256(itemSnapshot),
        printLogCount: invoice.printLogs.length,
        printableEvidenceCount: finalDocuments.length,
        originalPrintableEvidenceCount: finalDocuments.filter(
          (document) =>
            document.documentType === "FINAL_TAX_INVOICE" &&
            document.printNumber === 1,
        ).length,
        printableContentHashes: finalDocuments.map(
          (document) => document.contentHash,
        ),
        ...cbms,
      };
    });
    const finalized = records.filter((record) => record.status === "FINALIZED");
    const voided = records.filter((record) => record.status === "VOIDED");
    return {
      records,
      summary: {
        recordCount: records.length,
        finalizedCount: finalized.length,
        voidedCount: voided.length,
        finalizedTaxableAmount: this.sumReportMoney(finalized, "taxableAmount"),
        finalizedNonTaxableAmount: this.sumReportMoney(
          finalized,
          "nonTaxableAmount",
        ),
        finalizedVatAmount: this.sumReportMoney(finalized, "vatAmount"),
        finalizedGross: this.sumReportMoney(finalized, "grandTotal"),
        voidedGross: this.sumReportMoney(voided, "grandTotal"),
        officialCbmsSuccessCount: records.filter(
          (record) => record.officialCbmsSuccess,
        ).length,
        manuallyVerifiedCount: records.filter(
          (record) => record.manuallyVerified,
        ).length,
        pendingCbmsCount: records.filter(
          (record) => record.latestCbmsStatus === CbmsSyncStatus.PENDING,
        ).length,
        failedCbmsCount: records.filter(
          (record) => record.latestCbmsStatus === CbmsSyncStatus.FAILED,
        ).length,
        missingCbmsCount: records.filter(
          (record) => record.latestCbmsStatus === "MISSING",
        ).length,
      },
    };
  }

  private async cbmsEvidenceDataset(
    businessId: string,
    dto: IrdEvidenceReportGenerateDto,
    range: ResolvedIrdRange,
  ) {
    const search = String(dto.search ?? "").trim();
    const taxInvoiceScope: Prisma.TaxInvoiceWhereInput = {
      finalizedAt: {
        gte: range.from,
        lt: range.to,
      },
      ...this.reportInvoiceScope(dto.scope, range),
    };
    const documentStatus = this.evidenceDocumentStatus(dto);
    if (documentStatus) {
      taxInvoiceScope.status = documentStatus;
    }
    const where: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      taxInvoice: { is: taxInvoiceScope },
    };
    const cbmsStatus = this.evidenceCbmsStatus(dto);
    if (cbmsStatus) {
      where.status = cbmsStatus;
    }
    if (search) {
      where.OR = [
        { lastError: { contains: search, mode: "insensitive" } },
        {
          verificationReference: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          taxInvoice: {
            invoiceCode: { contains: search, mode: "insensitive" },
          },
        },
        {
          taxInvoice: {
            customerName: { contains: search, mode: "insensitive" },
          },
        },
      ];
    }
    const logs = await this.prisma.cbmsSyncLog.findMany({
      where,
      orderBy: [
        { createdAt: "asc" },
        { id: "asc" },
      ],
      include: {
        taxInvoice: {
          include: {
            fiscalYear: {
              select: { id: true, name: true },
            },
            businessDay: {
              include: {
                outlet: {
                  select: { id: true, name: true, code: true },
                },
              },
            },
          },
        },
      },
    });
    const records = logs.map((log) => ({
      recordType: "CBMS_SYNC_LOG",
      recordId: log.id,
      documentReference: log.taxInvoice.invoiceCode,
      taxInvoiceId: log.taxInvoiceId,
      invoiceStatus: log.taxInvoice.status,
      customerName: log.taxInvoice.customerName ?? "Walk-in Customer",
      customerPanOrVat: log.taxInvoice.customerPanOrVat ?? null,
      fiscalYear: log.taxInvoice.fiscalYear.name,
      businessDayId: log.taxInvoice.businessDayId,
      businessDate: log.taxInvoice.businessDay?.businessDate ?? null,
      outletId: log.taxInvoice.businessDay?.outlet?.id ?? null,
      outletName: log.taxInvoice.businessDay?.outlet?.name ?? null,
      outletCode: log.taxInvoice.businessDay?.outlet?.code ?? null,
      documentAmount: this.roundReportMoney(log.taxInvoice.grandTotal),
      vatAmount: this.roundReportMoney(log.taxInvoice.vatAmount),
      status: log.status,
      officialSyncEvidence:
        log.status ===
        CbmsSyncStatus.SUCCESS,
      manualVerificationEvidence:
        log.status ===
        CbmsSyncStatus.MANUALLY_VERIFIED,
      officialAcceptanceProven:
        log.status ===
          CbmsSyncStatus.SUCCESS &&
        Boolean(
          log.syncedAt ||
            log.responsePayload,
        ),
      externalFilingStatus:
        log.status ===
        CbmsSyncStatus.SUCCESS
          ? "OFFICIAL_SUCCESS_RECORDED"
          : log.status ===
              CbmsSyncStatus.MANUALLY_VERIFIED
            ? "MANUALLY_VERIFIED"
            : "UNVERIFIED",
      requestPayloadSha256:
        this.payloadSha256(
          log.requestPayload,
        ),
      responsePayloadSha256:
        this.payloadSha256(
          log.responsePayload,
        ),
      retryCount: log.retryCount,
      lastError: log.lastError,
      syncedAt: log.syncedAt,
      manualVerifiedAt: log.manualVerifiedAt,
      manualVerifiedByUserId: log.manualVerifiedByUserId,
      manualVerifiedByEmail: log.manualVerifiedByEmail,
      verificationReference: log.verificationReference,
      verificationEvidenceSource: log.verificationEvidenceSource,
      verificationEvidenceNote: log.verificationEvidenceNote,
      lastLifecycleAction: log.lastLifecycleAction,
      lastLifecycleReason: log.lastLifecycleReason,
      lastLifecycleAt: log.lastLifecycleAt,
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
    }));
    const statusCount = (status: CbmsSyncStatus) =>
      records.filter((record) => record.status === status).length;
    return {
      records,
      summary: {
        recordCount: records.length,
        pendingCount: statusCount(CbmsSyncStatus.PENDING),
        officialSuccessCount: statusCount(CbmsSyncStatus.SUCCESS),
        manuallyVerifiedCount: statusCount(
          CbmsSyncStatus.MANUALLY_VERIFIED,
        ),
        failedCount: statusCount(CbmsSyncStatus.FAILED),
        skippedCount: statusCount(CbmsSyncStatus.SKIPPED),
        totalDocumentAmount: this.sumReportMoney(records, "documentAmount"),
      },
    };
  }

  private async voidsAndCorrectionsEvidenceDataset(
    businessId: string,
    dto: IrdEvidenceReportGenerateDto,
    range: ResolvedIrdRange,
  ) {
    const search = String(dto.search ?? "").trim();
    const voidedInvoiceWhere: Prisma.TaxInvoiceWhereInput = {
      businessId,
      status: "VOIDED",
      ...this.reportInvoiceScope(dto.scope, range),
      finalizedAt: { gte: range.from, lt: range.to },
      ...(search
        ? {
            OR: [
              { invoiceCode: { contains: search, mode: "insensitive" } },
              { customerName: { contains: search, mode: "insensitive" } },
              { voidReason: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const correctionScope = this.reportCorrectionScope(dto.scope, range);
    const [voidedInvoices, creditNotes, salesReturns] = await Promise.all([
      this.prisma.taxInvoice.findMany({
        where: voidedInvoiceWhere,
        orderBy: [{ voidedAt: "asc" }, { invoiceNumber: "asc" }],
        include: {
          fiscalYear: { select: { id: true, name: true } },
          businessDay: {
            include: {
              outlet: { select: { id: true, name: true, code: true } },
            },
          },
          cbmsSyncLogs: { orderBy: { createdAt: "desc" } },
          _count: {
            select: {
              printLogs: true,
              printableDocuments: true,
            },
          },
        },
      }),
      this.prisma.creditNote.findMany({
        where: {
          businessId,
          ...correctionScope,
          issuedAt: { gte: range.from, lt: range.to },
          ...this.evidenceCorrectionSearch(search, "creditNoteCode"),
        },
        orderBy: [{ issuedAt: "asc" }, { creditNoteNumber: "asc" }],
        include: {
          businessDay: {
            include: {
              outlet: { select: { id: true, name: true, code: true } },
            },
          },
        },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          ...correctionScope,
          issuedAt: { gte: range.from, lt: range.to },
          ...this.evidenceCorrectionSearch(search, "salesReturnCode"),
        },
        orderBy: [{ issuedAt: "asc" }, { salesReturnNumber: "asc" }],
        include: {
          businessDay: {
            include: {
              outlet: { select: { id: true, name: true, code: true } },
            },
          },
        },
      }),
    ]);
    const voidRecords = voidedInvoices.map((invoice) => ({
      recordType: "VOIDED_TAX_INVOICE",
      recordId: invoice.id,
      documentReference: invoice.invoiceCode,
      sourceInvoiceReference: invoice.invoiceCode,
      status: invoice.status,
      fiscalYear: invoice.fiscalYear.name,
      businessDayId: invoice.businessDayId,
      outletId: invoice.businessDay?.outlet?.id ?? null,
      outletName: invoice.businessDay?.outlet?.name ?? null,
      outletCode: invoice.businessDay?.outlet?.code ?? null,
      customerName: invoice.customerName ?? "Walk-in Customer",
      customerPanOrVat: invoice.customerPanOrVat ?? null,
      taxableAmount: this.roundReportMoney(invoice.taxableAmount),
      nonTaxableAmount: this.roundReportMoney(invoice.nonTaxableAmount),
      vatAmount: this.roundReportMoney(invoice.vatAmount),
      grandTotal: this.roundReportMoney(invoice.grandTotal),
      reason: invoice.voidReason,
      eventAt: invoice.voidedAt ?? invoice.finalizedAt,
      paymentOrCorrectionReviewRequired:
        invoice._count.printLogs > 0 ||
        invoice._count.printableDocuments > 0 ||
        invoice.cbmsSyncLogs.some((log) =>
          this.isProtectedCbmsStatus(log.status),
        ),
      printEvidenceCount:
        invoice._count.printLogs + invoice._count.printableDocuments,
      verifiedCbmsEvidenceCount: invoice.cbmsSyncLogs.filter((log) =>
        this.isProtectedCbmsStatus(log.status),
      ).length,
    }));
    const creditRecords = creditNotes.map((note) => ({
      recordType: "CREDIT_NOTE",
      recordId: note.id,
      documentReference: note.creditNoteCode,
      sourceInvoiceReference: note.sourceInvoiceCode,
      sourceTaxInvoiceId: note.taxInvoiceId,
      status: note.status,
      fiscalYearId: note.fiscalYearId,
      businessDayId: note.businessDayId,
      outletId: note.businessDay?.outlet?.id ?? null,
      outletName: note.businessDay?.outlet?.name ?? null,
      outletCode: note.businessDay?.outlet?.code ?? null,
      customerName: note.customerName ?? "Walk-in Customer",
      customerPanOrVat: note.customerPanOrVat ?? null,
      taxableAmount: this.roundReportMoney(note.taxableAmount),
      nonTaxableAmount: this.roundReportMoney(note.nonTaxableAmount),
      vatAmount: this.roundReportMoney(note.vatAmount),
      grandTotal: this.roundReportMoney(note.grandTotal),
      refundAmount: this.roundReportMoney(note.refundAmount),
      creditAdjustmentAmount: this.roundReportMoney(
        note.creditAdjustmentAmount,
      ),
      reason: note.reason,
      issuedByName: note.issuedByName,
      eventAt: note.issuedAt,
      voidedAt: note.voidedAt,
      voidReason: note.voidReason,
    }));
    const returnRecords = salesReturns.map((record) => ({
      recordType: "SALES_RETURN",
      recordId: record.id,
      documentReference: record.salesReturnCode,
      sourceInvoiceReference: record.sourceInvoiceCode,
      sourceTaxInvoiceId: record.taxInvoiceId,
      creditNoteId: record.creditNoteId,
      status: record.status,
      fiscalYearId: record.fiscalYearId,
      businessDayId: record.businessDayId,
      outletId: record.businessDay?.outlet?.id ?? null,
      outletName: record.businessDay?.outlet?.name ?? null,
      outletCode: record.businessDay?.outlet?.code ?? null,
      customerName: record.customerName ?? "Walk-in Customer",
      customerPanOrVat: record.customerPanOrVat ?? null,
      taxableAmount: this.roundReportMoney(record.taxableAmount),
      nonTaxableAmount: this.roundReportMoney(record.nonTaxableAmount),
      vatAmount: this.roundReportMoney(record.vatAmount),
      grandTotal: this.roundReportMoney(record.grandTotal),
      refundAmount: this.roundReportMoney(record.refundAmount),
      creditAdjustmentAmount: this.roundReportMoney(
        record.creditAdjustmentAmount,
      ),
      inventoryReturned: record.inventoryReturned,
      inventoryReturnedAt: record.inventoryReturnedAt,
      reason: record.reason,
      issuedByName: record.issuedByName,
      eventAt: record.issuedAt,
      voidedAt: record.voidedAt,
      voidReason: record.voidReason,
    }));
    const records = [...voidRecords, ...creditRecords, ...returnRecords].sort(
      (first, second) =>
        new Date(first.eventAt ?? 0).getTime() -
        new Date(second.eventAt ?? 0).getTime(),
    );
    return {
      records,
      summary: {
        recordCount: records.length,
        voidedInvoiceCount: voidRecords.length,
        creditNoteCount: creditRecords.length,
        salesReturnCount: returnRecords.length,
        voidedInvoiceGross: this.sumReportMoney(voidRecords, "grandTotal"),
        creditNoteGross: this.sumReportMoney(creditRecords, "grandTotal"),
        salesReturnGross: this.sumReportMoney(returnRecords, "grandTotal"),
        correctionGross: Number(
          (
            this.sumReportMoney(creditRecords, "grandTotal") +
            this.sumReportMoney(returnRecords, "grandTotal")
          ).toFixed(2),
        ),
      },
    };
  }

  private reportCsvCell(value: unknown) {
    const normalized =
      value === null || value === undefined
        ? ""
        : value instanceof Date
          ? value.toISOString()
          : typeof value === "object"
            ? JSON.stringify(this.canonicalAuditValue(value))
            : String(value);
    const safe = typeof value === "string" ? fiscalCsvText(normalized) : normalized;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  private reportRowsToCsv(
    receiptMetadata: Record<string, unknown>,
    records: Array<Record<string, unknown>>,
  ) {
    const isAnnex5 = receiptMetadata.register === "ANNEX5_STANDARD_VIEW";
    const rows = records.length || isAnnex5
      ? records
      : [
          {
            recordType: "NO_MATCHING_RECORDS",
            documentReference: null,
            status: null,
          },
        ];
    const metadataKeys = [
      "receiptId",
      "generatedAt",
      "reportVersion",
      "businessName",
      "businessLegalName",
      "businessPanOrVat",
      "outletLabel",
      "outletName",
      "outletCode",
      "reportScope",
      "register",
      "documentStatus",
      "documentStatusLabel",
      "cbmsStatus",
      "cbmsStatusLabel",
      "correctionStatusLabel",
      "rangeMode",
      "rangeLabel",
      "rangeBoundaryPolicy",
      "rangeFrom",
      "rangeTo",
      "timezone",
      "actorName",
      "actorEmail",
      "actorRole",
      "datasetSha256",
    ];
    if (isAnnex5) metadataKeys.push("reportQualification");
    const recordKeys = isAnnex5 ? [...ANNEX5_FIELDS] : Array.from(
      new Set(rows.flatMap((row) => Object.keys(row))),
    ).filter((key) => !metadataKeys.includes(key));
    const headers = [...metadataKeys, ...recordKeys];
    const lines = [headers.map((header) => this.reportCsvCell(header)).join(",")];
    for (const row of rows) {
      const merged = { ...receiptMetadata, ...row };
      lines.push(
        headers
          .map((header) => this.reportCsvCell(merged[header]))
          .join(","),
      );
    }
    return `\uFEFF${lines.join("\r\n")}\r\n`;
  }

  private reportHtmlEscape(value: unknown) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  private reportDisplayValue(value: unknown) {
    if (value === null || value === undefined || value === "") return "—";
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "object") {
      return JSON.stringify(this.canonicalAuditValue(value));
    }
    return String(value);
  }

  private reportHumanizeToken(value: unknown) {
    const normalized = String(value ?? "")
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!normalized) return "—";
    return normalized
      .toLowerCase()
      .split(" ")
      .map((part) =>
        part ? part[0].toUpperCase() + part.slice(1) : part,
      )
      .join(" ");
  }

  private reportMoneyDisplay(value: unknown) {
    const amount = Number(value ?? 0);
    if (!Number.isFinite(amount)) return "Rs. 0.00";
    return `Rs. ${new Intl.NumberFormat("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount)}`;
  }

  private reportNumberDisplay(value: unknown) {
    const number = Number(value ?? 0);
    if (!Number.isFinite(number)) return "0";
    return new Intl.NumberFormat("en-IN", {
      maximumFractionDigits: 0,
    }).format(number);
  }

  private reportLocalDateTime(
    value: unknown,
    timezone: string,
  ) {
    if (!value) return "—";
    const date = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(date);
  }

  private reportHtmlMultiline(value: unknown) {
    return this.reportHtmlEscape(value).replace(/\n/g, "<br/>");
  }

  private reportHtml(
    metadata: Record<string, unknown>,
    summary: Record<string, unknown>,
    records: Array<Record<string, unknown>>,
  ) {
    type ReportColumn = {
      label: string;
      value: (record: Record<string, unknown>) => string;
    };

    const register = String(metadata.register ?? "");
    const timezone = String(metadata.timezone ?? "Asia/Kathmandu");
    const summaryValue = (
      source: Record<string, any>,
      key: string,
    ) => source?.[key] ?? 0;
    const summaryRecord = summary as Record<string, any>;
    const invoiceSummary =
      register === "FULL_FISCAL_EVIDENCE"
        ? (summaryRecord.taxInvoices ?? {})
        : summaryRecord;
    const cbmsSummary =
      register === "FULL_FISCAL_EVIDENCE"
        ? (summaryRecord.cbms ?? {})
        : summaryRecord;
    const correctionSummary =
      register === "FULL_FISCAL_EVIDENCE"
        ? (summaryRecord.voidsAndCorrections ?? {})
        : summaryRecord;

    const summaryFacts: Array<{
      label: string;
      value: string;
      tone?: "positive" | "attention" | "danger";
    }> = [];
    if (register === "TAX_INVOICES") {
      summaryFacts.push(
        {
          label: "Total fiscal documents",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "recordCount"),
          ),
        },
        {
          label: "Finalized",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "finalizedCount"),
          ),
          tone: "positive",
        },
        {
          label: "Voided",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "voidedCount"),
          ),
          tone: "danger",
        },
        {
          label: "Finalized taxable",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "finalizedTaxableAmount"),
          ),
        },
        {
          label: "Finalized VAT",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "finalizedVatAmount"),
          ),
        },
        {
          label: "Finalized gross",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "finalizedGross"),
          ),
          tone: "positive",
        },
        {
          label: "Voided gross",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "voidedGross"),
          ),
          tone: "danger",
        },
        {
          label: "Official CBMS success",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "officialCbmsSuccessCount"),
          ),
        },
        {
          label: "Manual evidence",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "manuallyVerifiedCount"),
          ),
        },
        {
          label: "CBMS pending",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "pendingCbmsCount"),
          ),
          tone: "attention",
        },
        {
          label: "CBMS failed",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "failedCbmsCount"),
          ),
          tone: "danger",
        },
        {
          label: "CBMS missing",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "missingCbmsCount"),
          ),
          tone: "attention",
        },
      );
    } else if (register === "CBMS_QUEUE") {
      summaryFacts.push(
        {
          label: "CBMS evidence records",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "recordCount"),
          ),
        },
        {
          label: "Pending",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "pendingCount"),
          ),
          tone: "attention",
        },
        {
          label: "Official success",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "officialSuccessCount"),
          ),
          tone: "positive",
        },
        {
          label: "Manually verified",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "manuallyVerifiedCount"),
          ),
        },
        {
          label: "Failed",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "failedCount"),
          ),
          tone: "danger",
        },
        {
          label: "Skipped",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "skippedCount"),
          ),
        },
        {
          label: "Document amount",
          value: this.reportMoneyDisplay(
            summaryValue(cbmsSummary, "totalDocumentAmount"),
          ),
        },
      );
    } else if (register === "VOIDS_CORRECTIONS") {
      summaryFacts.push(
        {
          label: "Evidence records",
          value: this.reportNumberDisplay(
            summaryValue(correctionSummary, "recordCount"),
          ),
        },
        {
          label: "Voided invoices",
          value: this.reportNumberDisplay(
            summaryValue(correctionSummary, "voidedInvoiceCount"),
          ),
          tone: "danger",
        },
        {
          label: "Credit notes",
          value: this.reportNumberDisplay(
            summaryValue(correctionSummary, "creditNoteCount"),
          ),
        },
        {
          label: "Sales returns",
          value: this.reportNumberDisplay(
            summaryValue(correctionSummary, "salesReturnCount"),
          ),
        },
        {
          label: "Voided invoice gross",
          value: this.reportMoneyDisplay(
            summaryValue(correctionSummary, "voidedInvoiceGross"),
          ),
          tone: "danger",
        },
        {
          label: "Correction gross",
          value: this.reportMoneyDisplay(
            summaryValue(correctionSummary, "correctionGross"),
          ),
        },
      );
    } else {
      summaryFacts.push(
        {
          label: "Total evidence rows",
          value: this.reportNumberDisplay(
            summaryValue(summaryRecord, "recordCount"),
          ),
        },
        {
          label: "Tax invoices",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "recordCount"),
          ),
        },
        {
          label: "Finalized",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "finalizedCount"),
          ),
          tone: "positive",
        },
        {
          label: "Voided",
          value: this.reportNumberDisplay(
            summaryValue(invoiceSummary, "voidedCount"),
          ),
          tone: "danger",
        },
        {
          label: "Finalized gross",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "finalizedGross"),
          ),
          tone: "positive",
        },
        {
          label: "Voided gross",
          value: this.reportMoneyDisplay(
            summaryValue(invoiceSummary, "voidedGross"),
          ),
          tone: "danger",
        },
        {
          label: "CBMS evidence rows",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "recordCount"),
          ),
        },
        {
          label: "CBMS pending",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "pendingCount"),
          ),
          tone: "attention",
        },
        {
          label: "Manual evidence",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "manuallyVerifiedCount"),
          ),
        },
        {
          label: "Official CBMS",
          value: this.reportNumberDisplay(
            summaryValue(cbmsSummary, "officialSuccessCount"),
          ),
        },
        {
          label: "Correction records",
          value: this.reportNumberDisplay(
            summaryValue(correctionSummary, "recordCount"),
          ),
        },
        {
          label: "Correction gross",
          value: this.reportMoneyDisplay(
            summaryValue(correctionSummary, "correctionGross"),
          ),
        },
      );
    }

    const taxInvoiceColumns: ReportColumn[] = [
      {
        label: "Document",
        value: (record) => String(record.documentReference ?? "—"),
      },
      {
        label: "Fiscal status",
        value: (record) => this.reportHumanizeToken(record.status),
      },
      {
        label: "Customer",
        value: (record) => {
          const pan = String(record.customerPanOrVat ?? "").trim();
          return `${String(record.customerName ?? "Walk-in Customer")}${
            pan ? `\nPAN/VAT ${pan}` : ""
          }`;
        },
      },
      {
        label: "Taxable",
        value: (record) =>
          this.reportMoneyDisplay(record.taxableAmount),
      },
      {
        label: "VAT",
        value: (record) => this.reportMoneyDisplay(record.vatAmount),
      },
      {
        label: "Gross",
        value: (record) => this.reportMoneyDisplay(record.grandTotal),
      },
      {
        label: "CBMS evidence",
        value: (record) =>
          this.reportHumanizeToken(record.latestCbmsStatus),
      },
      {
        label: "Outlet",
        value: (record) =>
          String(record.outletCode ?? "Legacy unassigned"),
      },
      {
        label: "Fiscal year",
        value: (record) => String(record.fiscalYear ?? "—"),
      },
      {
        label: "Fiscal event",
        value: (record) => {
          const finalized = this.reportLocalDateTime(
            record.finalizedAt,
            timezone,
          );
          if (String(record.status ?? "") === "VOIDED") {
            return `Voided ${this.reportLocalDateTime(
              record.voidedAt,
              timezone,
            )}\nFinalized ${finalized}`;
          }
          return finalized;
        },
      },
    ];

    const cbmsColumns: ReportColumn[] = [
      {
        label: "Document",
        value: (record) => String(record.documentReference ?? "—"),
      },
      {
        label: "Invoice status",
        value: (record) =>
          this.reportHumanizeToken(record.invoiceStatus),
      },
      {
        label: "CBMS state",
        value: (record) => this.reportHumanizeToken(record.status),
      },
      {
        label: "Document amount",
        value: (record) =>
          this.reportMoneyDisplay(record.documentAmount),
      },
      {
        label: "Outlet",
        value: (record) =>
          String(record.outletCode ?? "Legacy unassigned"),
      },
      {
        label: "Retry",
        value: (record) => this.reportNumberDisplay(record.retryCount),
      },
      {
        label: "Evidence time",
        value: (record) =>
          this.reportLocalDateTime(
            record.syncedAt ??
              record.manualVerifiedAt ??
              record.createdAt,
            timezone,
          ),
      },
      {
        label: "Reference",
        value: (record) =>
          String(record.verificationReference ?? "—"),
      },
      {
        label: "Exception",
        value: (record) => String(record.lastError ?? "—"),
      },
    ];

    const correctionColumns: ReportColumn[] = [
      {
        label: "Evidence type",
        value: (record) => this.reportHumanizeToken(record.recordType),
      },
      {
        label: "Document",
        value: (record) => String(record.documentReference ?? "—"),
      },
      {
        label: "Source invoice",
        value: (record) =>
          String(record.sourceInvoiceReference ?? "—"),
      },
      {
        label: "Status",
        value: (record) => this.reportHumanizeToken(record.status),
      },
      {
        label: "Customer",
        value: (record) =>
          String(record.customerName ?? "Walk-in Customer"),
      },
      {
        label: "Taxable",
        value: (record) =>
          this.reportMoneyDisplay(record.taxableAmount),
      },
      {
        label: "VAT",
        value: (record) => this.reportMoneyDisplay(record.vatAmount),
      },
      {
        label: "Gross",
        value: (record) => this.reportMoneyDisplay(record.grandTotal),
      },
      {
        label: "Event",
        value: (record) =>
          this.reportLocalDateTime(record.eventAt, timezone),
      },
      {
        label: "Reason",
        value: (record) => String(record.reason ?? "—"),
      },
      {
        label: "Outlet",
        value: (record) =>
          String(record.outletCode ?? "Legacy unassigned"),
      },
    ];

    const renderTable = (
      title: string,
      tableRecords: Array<Record<string, unknown>>,
      columns: ReportColumn[],
    ) => {
      const rows = tableRecords.length
        ? tableRecords
        : [{ recordType: "NO_MATCHING_RECORDS" }];
      const bodyRows = rows
        .map((record) => {
          if (record.recordType === "NO_MATCHING_RECORDS") {
            return `<tr><td colspan="${columns.length}" class="empty-cell">No matching records for the confirmed report scope.</td></tr>`;
          }
          return `<tr>${columns
            .map(
              (column) =>
                `<td>${this.reportHtmlMultiline(
                  column.value(record),
                )}</td>`,
            )
            .join("")}</tr>`;
        })
        .join("");
      return `<section class="report-section"><div class="section-heading"><h2>${this.reportHtmlEscape(
        title,
      )}</h2><span>${this.reportNumberDisplay(
        tableRecords.length,
      )} records</span></div><table><thead><tr>${columns
        .map(
          (column) =>
            `<th>${this.reportHtmlEscape(column.label)}</th>`,
        )
        .join("")}</tr></thead><tbody>${bodyRows}</tbody></table></section>`;
    };

    let reportTables = "";
    if (register === "FULL_FISCAL_EVIDENCE") {
      reportTables = [
        renderTable(
          "Tax invoice register",
          records.filter(
            (record) => record.recordType === "TAX_INVOICE",
          ),
          taxInvoiceColumns,
        ),
        renderTable(
          "CBMS lifecycle evidence",
          records.filter(
            (record) => record.recordType === "CBMS_SYNC_LOG",
          ),
          cbmsColumns,
        ),
        renderTable(
          "Voids and correction evidence",
          records.filter((record) =>
            [
              "VOIDED_TAX_INVOICE",
              "CREDIT_NOTE",
              "SALES_RETURN",
            ].includes(String(record.recordType ?? "")),
          ),
          correctionColumns,
        ),
      ].join("");
    } else if (register === "CBMS_QUEUE") {
      reportTables = renderTable(
        "CBMS lifecycle evidence",
        records,
        cbmsColumns,
      );
    } else if (register === "VOIDS_CORRECTIONS") {
      reportTables = renderTable(
        "Voids and correction evidence",
        records,
        correctionColumns,
      );
    } else {
      reportTables = renderTable(
        "Tax invoice register",
        records,
        taxInvoiceColumns,
      );
    }

    const hashRecords = records.filter((record) =>
      [
        record.itemsSha256,
        record.cbmsRequestSha256,
        record.cbmsResponseSha256,
        record.requestPayloadSha256,
        record.responsePayloadSha256,
        ...(Array.isArray(record.printableContentHashes)
          ? record.printableContentHashes
          : []),
      ].some((value) => Boolean(value)),
    );
    const hashAppendix = hashRecords.length
      ? `<section class="report-section appendix"><div class="section-heading"><h2>Verification hash appendix</h2><span>${this.reportNumberDisplay(
          hashRecords.length,
        )} evidence rows</span></div><table><thead><tr><th>Document</th><th>Evidence type</th><th>Item / snapshot SHA-256</th><th>CBMS request SHA-256</th><th>CBMS response SHA-256</th><th>Printable evidence hashes</th></tr></thead><tbody>${hashRecords
          .map(
            (record) =>
              `<tr><td>${this.reportHtmlEscape(
                record.documentReference ?? "—",
              )}</td><td>${this.reportHtmlEscape(
                this.reportHumanizeToken(record.recordType),
              )}</td><td class="hash">${this.reportHtmlEscape(
                record.itemsSha256 ?? "—",
              )}</td><td class="hash">${this.reportHtmlEscape(
                record.cbmsRequestSha256 ??
                  record.requestPayloadSha256 ??
                  "—",
              )}</td><td class="hash">${this.reportHtmlEscape(
                record.cbmsResponseSha256 ??
                  record.responsePayloadSha256 ??
                  "—",
              )}</td><td class="hash">${this.reportHtmlMultiline(
                Array.isArray(record.printableContentHashes)
                  ? record.printableContentHashes.join("\n")
                  : "—",
              )}</td></tr>`,
          )
          .join("")}</tbody></table></section>`
      : "";

    const summaryHtml = summaryFacts
      .map(
        (fact) =>
          `<div class="summary-card ${fact.tone ?? ""}"><span>${this.reportHtmlEscape(
            fact.label,
          )}</span><strong>${this.reportHtmlEscape(
            fact.value,
          )}</strong></div>`,
      )
      .join("");
    const reportTitle =
      register === "TAX_INVOICES"
        ? "Tax Invoice Evidence Register"
        : register === "CBMS_QUEUE"
          ? "CBMS Lifecycle Evidence Report"
          : register === "VOIDS_CORRECTIONS"
            ? "Voids and Corrections Evidence Report"
            : "Full Fiscal Evidence Report";
    const generatedLocal = this.reportLocalDateTime(
      metadata.generatedAt,
      timezone,
    );
    const receiptId = String(metadata.receiptId ?? "—");
    const businessTitle = String(
      metadata.businessLegalName ?? metadata.businessName ?? "SoftZeno",
    );

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="light only" />
<title>${this.reportHtmlEscape(reportTitle)}</title>
<style>
@page{size:A4 landscape;margin:12mm 10mm 16mm;@bottom-left{content:"SoftZeno fiscal evidence · Receipt ${this.reportHtmlEscape(
      receiptId,
    )}";font:7pt Arial;color:#64748b}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:7pt Arial;color:#64748b}}
*{box-sizing:border-box}html,body{background:#fff!important;color:#172033!important}body{font-family:Inter,Arial,sans-serif;margin:0;font-size:8.5pt;line-height:1.35;-webkit-print-color-adjust:exact;print-color-adjust:exact}.report-header{border:1px solid #cbd5e1;border-top:4px solid #6d28d9;border-radius:8px;padding:12px 14px;margin-bottom:10px}.header-grid{display:grid;grid-template-columns:1.2fr 1fr;gap:18px}.brand h1{font-size:15pt;line-height:1.15;margin:0;color:#0f172a}.brand p,.report-title p{margin:3px 0 0;color:#64748b}.report-title{text-align:right}.report-title h2{font-size:14pt;line-height:1.15;margin:0;color:#4c1d95}.scope-line{margin-top:9px;padding-top:8px;border-top:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:7px}.scope-chip{display:inline-flex;border:1px solid #cbd5e1;border-radius:999px;padding:3px 8px;background:#f8fafc;color:#334155;font-weight:700;font-size:7.5pt}.control-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;margin-bottom:10px}.control-item{padding:7px 9px;border-right:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;min-height:44px}.control-item:nth-child(4n){border-right:0}.control-item span,.summary-card span{display:block;color:#64748b;font-size:6.8pt;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.control-item strong{display:block;margin-top:3px;font-size:8.3pt;color:#172033;word-break:break-word}.hash-control{grid-column:span 2}.hash-value{font-family:Consolas,monospace;font-size:6.5pt!important;word-break:break-all}.integrity-note{grid-column:1/-1;padding:7px 9px;background:#f0fdf4;color:#166534;font-weight:700;border-top:1px solid #bbf7d0}.summary-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;margin-bottom:12px}.summary-card{padding:7px 9px;border-right:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;min-height:46px}.summary-card:nth-child(6n){border-right:0}.summary-card strong{display:block;margin-top:4px;font-size:9pt;color:#172033}.summary-card.positive strong{color:#047857}.summary-card.attention strong{color:#b45309}.summary-card.danger strong{color:#be123c}.report-section{margin:0 0 12px;break-before:auto}.section-heading{display:flex;justify-content:space-between;align-items:end;gap:10px;margin:0 0 5px}.section-heading h2{margin:0;font-size:10.5pt;color:#172033}.section-heading span{color:#64748b;font-size:7.5pt;font-weight:700}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.2pt}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}th,td{border:1px solid #cbd5e1;padding:4px 5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eef2ff;color:#312e81;text-transform:uppercase;letter-spacing:.04em;font-size:6.6pt}tbody tr:nth-child(even){background:#f8fafc}.empty-cell{text-align:center;padding:18px;color:#64748b}.appendix{break-before:page}.appendix table{font-size:6.2pt}.appendix th{font-size:5.9pt}.hash{font-family:Consolas,monospace;word-break:break-all;color:#334155}.report-note{border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;padding:8px 10px;margin-top:10px;font-size:7.5pt}.print-footer{margin-top:10px;padding-top:7px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;gap:10px;color:#64748b;font-size:7pt}@media screen{body{padding:14px;max-width:1600px;margin:0 auto}.report-header{box-shadow:0 12px 35px rgba(15,23,42,.08)}}@media print{body{padding:0}.report-header,.control-grid,.summary-grid,.report-section{break-inside:auto}.print-footer{display:none}}
</style>
</head>
<body>
<header class="report-header">
  <div class="header-grid">
    <div class="brand">
      <h1>${this.reportHtmlEscape(businessTitle)}</h1>
      <p>${this.reportHtmlEscape(metadata.businessName)} · PAN/VAT ${this.reportHtmlEscape(
        metadata.businessPanOrVat ?? "Not configured",
      )}</p>
      <p>${this.reportHtmlEscape(
        metadata.businessAddress ?? "Address not configured",
      )}${metadata.businessPhone ? ` · ${this.reportHtmlEscape(metadata.businessPhone)}` : ""}</p>
    </div>
    <div class="report-title">
      <h2>${this.reportHtmlEscape(reportTitle)}</h2>
      <p>${this.reportHtmlEscape(metadata.outletLabel)} · ${this.reportHtmlEscape(
        metadata.rangeLabel,
      )}</p>
      <p>Generated ${this.reportHtmlEscape(generatedLocal)} · ${this.reportHtmlEscape(
        timezone,
      )}</p>
    </div>
  </div>
  <div class="scope-line">
    <span class="scope-chip">${this.reportHtmlEscape(
      this.reportHumanizeToken(metadata.reportScope),
    )}</span>
    <span class="scope-chip">${this.reportHtmlEscape(
      metadata.documentStatusLabel,
    )}</span>
    <span class="scope-chip">${this.reportHtmlEscape(
      metadata.cbmsStatusLabel,
    )}</span>
    ${register === "FULL_FISCAL_EVIDENCE" || register === "VOIDS_CORRECTIONS" ? `<span class="scope-chip">${this.reportHtmlEscape(metadata.correctionStatusLabel)}</span>` : ""}
    <span class="scope-chip">Actor ${this.reportHtmlEscape(
      metadata.actorName ?? metadata.actorEmail ?? "Unknown",
    )} · ${this.reportHtmlEscape(metadata.actorRole)}</span>
  </div>
</header>
<section class="control-grid">
  <div class="control-item"><span>Receipt ID</span><strong>${this.reportHtmlEscape(
    receiptId,
  )}</strong></div>
  <div class="control-item"><span>Report version</span><strong>${this.reportHtmlEscape(
    metadata.reportVersion,
  )}</strong></div>
  <div class="control-item"><span>Fiscal period</span><strong>${this.reportHtmlEscape(
    metadata.rangeLabel,
  )}</strong></div>
  <div class="control-item"><span>Fiscal year</span><strong>${this.reportHtmlEscape(
    metadata.fiscalYear ?? "Multiple / historical",
  )}</strong></div>
  <div class="control-item hash-control"><span>Dataset SHA-256</span><strong class="hash-value">${this.reportHtmlEscape(
    metadata.datasetSha256,
  )}</strong></div>
  <div class="control-item hash-control"><span>Verified output SHA-256</span><strong class="hash-value" data-softzeno-output-sha>__SOFTZENO_OUTPUT_SHA256__</strong></div>
  <div class="integrity-note">The output SHA-256 above is injected only after the browser verifies the exact backend output against the audited receipt.</div>
</section>
<section class="summary-grid">${summaryHtml}</section>
${reportTables}
${hashAppendix}
<div class="report-note">All Dates is an unrestricted historical scope. Artificial boundary dates are intentionally omitted. Official CBMS success and manual verification remain separate evidence states. Legacy-unassigned records are not silently attributed to an outlet.</div>
<footer class="print-footer"><span>${this.reportHtmlEscape(
      metadata.businessName,
    )} · Backend-generated complete filtered dataset</span><span>Receipt ${this.reportHtmlEscape(
      receiptId,
    )}</span></footer>
</body>
</html>`;
  }


  private reportFilenameToken(value: unknown) {
    return String(value ?? "report")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "report";
  }

  async generateEvidenceReport(
    user: AuthUser,
    dto: IrdEvidenceReportGenerateDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertEvidenceReportPermission(
      user,
      businessId,
      dto.scope,
      selectedOutletId,
    );
    const range = await this.resolveDateRange(
      businessId,
      dto,
      selectedOutletId,
    );
    const [business, taxProfile, actor] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          address: true,
          phone: true,
        },
      }),
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
      }),
      this.prisma.user.findUnique({
        where: { id: user.userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      }),
    ]);
    if (!business) {
      throw new NotFoundException("Business was not found for fiscal reporting.");
    }
    const fiscalBusiness = {
      ...business,
      name:
        String(taxProfile?.legalName ?? "").trim() ||
        business.legalName ||
        business.name,
      legalName:
        String(taxProfile?.legalName ?? "").trim() ||
        business.legalName,
      panOrVat:
        String(taxProfile?.panVatNo ?? "").trim() ||
        business.panOrVat,
      address:
        String(taxProfile?.registeredAddress ?? "").trim() ||
        business.address,
      phone:
        String(taxProfile?.phone ?? "").trim() ||
        business.phone,
    };

    let dataset: {
      records: Array<Record<string, unknown>>;
      summary: Record<string, unknown>;
    };
    if (dto.register === "ANNEX5_STANDARD_VIEW") {
      dataset = await this.annex5EvidenceDataset(businessId, dto, range);
    } else if (dto.register === "TAX_INVOICES") {
      dataset = await this.taxInvoiceEvidenceDataset(
        businessId,
        dto,
        range,
      );
    } else if (dto.register === "CBMS_QUEUE") {
      dataset = await this.cbmsEvidenceDataset(
        businessId,
        dto,
        range,
      );
    } else if (dto.register === "VOIDS_CORRECTIONS") {
      dataset = await this.voidsAndCorrectionsEvidenceDataset(
        businessId,
        dto,
        range,
      );
    } else {
      const [invoices, cbms, corrections] = await Promise.all([
        this.taxInvoiceEvidenceDataset(
          businessId,
          dto,
          range,
        ),
        this.cbmsEvidenceDataset(businessId, dto, range),
        this.voidsAndCorrectionsEvidenceDataset(
          businessId,
          dto,
          range,
        ),
      ]);
      dataset = {
        records: [
          ...invoices.records,
          ...cbms.records,
          ...corrections.records,
        ],
        summary: {
          recordCount:
            invoices.records.length +
            cbms.records.length +
            corrections.records.length,
          taxInvoices: invoices.summary,
          cbms: cbms.summary,
          voidsAndCorrections: corrections.summary,
        },
      };
    }

    const receiptId = randomUUID();
    const generatedAt = new Date();
    const staleAfter = new Date(generatedAt.getTime() + 15 * 60_000);
    const unrestrictedHistoricalScope = range.mode === "all";
    const reportRangeFrom = unrestrictedHistoricalScope
      ? null
      : range.from.toISOString();
    const reportRangeTo = unrestrictedHistoricalScope
      ? null
      : range.to.toISOString();
    const documentStatus = this.evidenceDocumentStatus(dto);
    const cbmsStatus = this.evidenceCbmsStatus(dto);
    const documentStatusLabel =
      this.evidenceDocumentStatusLabel(dto);
    const cbmsStatusLabel = this.evidenceCbmsStatusLabel(dto);
    const datasetSha256 =
      this.payloadSha256({
        register: dto.register,
        scope: dto.scope,
        range: {
          mode: range.mode,
          from: reportRangeFrom,
          to: reportRangeTo,
          timezone: range.timezone,
          unrestrictedHistoricalScope,
        },
        filters: {
          search: String(dto.search ?? "").trim() || null,
          documentStatus: documentStatus ?? "ALL",
          cbmsStatus: cbmsStatus ?? "ALL",
        },
        summary: dataset.summary,
        records: dataset.records,
      }) ?? "";
    const outletForReceipt =
      dto.scope === "SELECTED_OUTLET" ? range.outlet : null;
    const metadata: Record<string, unknown> = {
      receiptId,
      generatedAt: generatedAt.toISOString(),
      reportVersion: "P5-REPORTING-P3-v1.0.0",
      reportQualification: dto.register === "ANNEX5_STANDARD_VIEW" ? "PREVIEW_NOT_CERTIFIED; blank values are unverified; original invoice totals; use PDF/XLSX/XML/JSON for correction linkage and notes" : null,
      register: dto.register,
      reportScope: dto.scope,
      businessId: fiscalBusiness.id,
      businessName: fiscalBusiness.name,
      businessLegalName: fiscalBusiness.legalName,
      businessPanOrVat: fiscalBusiness.panOrVat,
      outletId: outletForReceipt?.id ?? null,
      outletName: outletForReceipt?.name ?? null,
      outletCode: outletForReceipt?.code ?? null,
      outletLabel:
        dto.scope === "SELECTED_OUTLET"
          ? `${range.outlet?.name ?? "Selected outlet"} (${range.outlet?.code ?? "-"})`
          : dto.scope === "LEGACY_UNASSIGNED"
            ? "Legacy unassigned records"
            : "Business-wide",
      rangeMode: range.mode,
      rangeLabel: unrestrictedHistoricalScope
        ? "All configured fiscal records (unrestricted historical scope)"
        : range.display.label,
      rangeFrom: reportRangeFrom,
      rangeTo: reportRangeTo,
      rangeBoundaryPolicy: unrestrictedHistoricalScope
        ? "UNRESTRICTED_HISTORICAL_SCOPE"
        : "HALF_OPEN_UTC_RANGE",
      timezone: range.timezone,
      fiscalYear: range.fiscalYear?.name ?? null,
      search: String(dto.search ?? "").trim() || null,
      status: null,
      documentStatus: documentStatus ?? "ALL",
      documentStatusLabel,
      cbmsStatus: cbmsStatus ?? "ALL",
      cbmsStatusLabel,
      correctionStatusLabel: "All void and correction evidence",
      businessAddress: fiscalBusiness.address,
      businessPhone: fiscalBusiness.phone,
      businessBranchCode: taxProfile?.branchCode ?? null,
      invoicePrefix: taxProfile?.invoicePrefix ?? null,
      vatRegistered: taxProfile?.vatRegistered ?? null,
      defaultVatRate:
        taxProfile?.defaultVatRate?.toString() ?? null,
      cbmsEnabled: taxProfile?.cbmsEnabled ?? false,
      actorUserId: actor?.id ?? user.userId,
      actorName: actor?.name ?? null,
      actorEmail: actor?.email ?? user.email,
      actorRole: actor?.role ?? user.role,
      datasetSha256,
    };
    const extension =
      dto.format === "CSV"
        ? "csv"
        : dto.format === "PRINT"
          ? "html"
          : dto.format === "PDF" ? "pdf" : dto.format === "XLSX" ? "xlsx" : dto.format === "XML" ? "xml" : "json";
    const filename = [
      "softzeno-fiscal",
      this.reportFilenameToken(dto.register),
      this.reportFilenameToken(dto.scope),
      this.reportFilenameToken(range.mode),
      this.reportFilenameToken(
        dto.register === "CBMS_QUEUE"
          ? cbmsStatus ?? "all"
          : documentStatus ?? "all",
      ),
      generatedAt.toISOString().slice(0, 10),
      receiptId.slice(0, 8),
    ].join("-") + `.${extension}`;
    let content: string;
    let contentType: string;
    let binary: Buffer | undefined;
    if (dto.format === "CSV") {
      content = this.reportRowsToCsv(metadata, dataset.records);
      contentType = "text/csv;charset=utf-8";
    } else if (dto.format === "PDF") {
      if (dataset.records.length > PDF_ROW_LIMIT) throw new BadRequestException("PDF row limit exceeded. Narrow the report range or use Excel/XML.");
      const html = dto.register === "ANNEX5_STANDARD_VIEW" ? annex5Html(metadata, dataset.summary, dataset.records) : this.reportHtml(metadata, dataset.summary, dataset.records);
      try {
        binary = await fiscalReportPdf(html);
      } catch (error) {
        if (error instanceof Error && /^PDF_[A-Z_]+$/.test(error.message)) throw new BadRequestException(`PDF export rejected (${error.message}). Contact the administrator or use Excel/XML.`);
        throw error;
      }
      content = binary.toString("base64");
      contentType = "application/pdf";
    } else if (dto.format === "XLSX") {
      try {
        binary = fiscalReportXlsx(JSON.parse(JSON.stringify(metadata)), JSON.parse(JSON.stringify(dataset.summary)), JSON.parse(JSON.stringify(dataset.records)));
      } catch (error) {
        if (error instanceof Error && /^XLSX_/.test(error.message)) throw new BadRequestException(`Excel export rejected (${error.message}). Narrow the report range or use XML/JSON.`);
        throw error;
      }
      content = binary.toString("base64");
      contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    } else if (dto.format === "XML") {
      content = fiscalReportXml(
        JSON.parse(JSON.stringify(metadata)),
        JSON.parse(JSON.stringify(dataset.summary)),
        JSON.parse(JSON.stringify(dataset.records)),
      );
      contentType = "application/xml;charset=utf-8";
    } else if (dto.format === "PRINT") {
      content = dto.register === "ANNEX5_STANDARD_VIEW" ? annex5Html(metadata, dataset.summary, dataset.records) : this.reportHtml(metadata, dataset.summary, dataset.records);
      contentType = "text/html;charset=utf-8";
    } else {
      content = JSON.stringify(
        {
          report: "SoftZeno Fiscal Evidence Report",
          metadata,
          summary: dataset.summary,
          records: dataset.records,
        },
        null,
        2,
      );
      contentType = "application/json;charset=utf-8";
    }
    const outputBytes = binary ?? Buffer.from(content, "utf8");
    const contentSha256 = createHash("sha256").update(outputBytes).digest("hex");
    const receipt = {
      receiptId,
      generatedAt: generatedAt.toISOString(),
      staleAfter: staleAfter.toISOString(),
      reportVersion: "P5-REPORTING-P3-v1.0.0",
      register: dto.register,
      scope: dto.scope,
      format: dto.format,
      recordCount: dataset.records.length,
      datasetSha256,
      contentSha256,
      filename,
      contentType,
      actor: {
        id: actor?.id ?? user.userId,
        name: actor?.name ?? null,
        email: actor?.email ?? user.email,
        role: actor?.role ?? user.role,
      },
      business: {
        id: business.id,
        name: business.name,
        legalName: business.legalName,
        panOrVat: business.panOrVat,
      },
      outlet: outletForReceipt,
      range: {
        mode: range.mode,
        label: unrestrictedHistoricalScope
          ? "All configured fiscal records (unrestricted historical scope)"
          : range.label,
        display: unrestrictedHistoricalScope
          ? {
              fromDate: null,
              toDate: null,
              label: "Unrestricted historical scope",
            }
          : range.display,
        from: reportRangeFrom,
        to: reportRangeTo,
        boundaryPolicy: unrestrictedHistoricalScope
          ? "UNRESTRICTED_HISTORICAL_SCOPE"
          : "HALF_OPEN_UTC_RANGE",
        timezone: range.timezone,
        fiscalYear: range.fiscalYear,
      },
      filters: {
        search: String(dto.search ?? "").trim() || null,
        documentStatus: documentStatus ?? "ALL",
        documentStatusLabel,
        cbmsStatus: cbmsStatus ?? "ALL",
        cbmsStatusLabel,
        correctionStatusLabel: "All void and correction evidence",
      },
    };

    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId: user.userId || null,
        // Existing enum reused intentionally; the precise event is retained in
        // entityType and metadata without requiring a fiscal schema migration.
        action: AuditAction.IRD_AUDIT_PAYLOAD_VIEWED,
        entityType: "IrdFiscalReportExport",
        entityId: receiptId,
        description: `Generated ${dto.format} fiscal evidence report ${filename} (${documentStatusLabel}; ${cbmsStatusLabel}).`,
        metadata: this.canonicalAuditValue({
          eventType: "IRD_FISCAL_REPORT_EXPORTED",
          selectedOutletId: selectedOutletId ?? range.outlet?.id ?? null,
          receipt,
          summary: dataset.summary,
          output: {
            filename,
            contentType,
            contentSha256,
            sizeBytes: outputBytes.length,
            encoding: binary ? "base64" : "utf8",
          },
        }) as Prisma.InputJsonValue,
      },
    });

    return {
      receipt,
      output: {
        filename,
        contentType,
        content,
        sha256: contentSha256,
        sizeBytes: outputBytes.length,
            encoding: binary ? "base64" : "utf8",
      },
      summary: dataset.summary,
      integrity: {
        source: "BACKEND_COMPLETE_FILTERED_DATASET",
        browserRowsUsed: false,
        paginationIndependent: true,
        datasetSha256,
        auditHistoryRecorded: true,
        officialCbmsSeparatedFromManualVerification: true,
      },
    };
  }

  async evidenceReportHistory(
    user: AuthUser,
    query: IrdEvidenceReportHistoryQueryDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.staffPermissionService.require(
      user,
      "ird.export",
      businessId,
      selectedOutletId,
    );
    const page = Math.max(1, Number(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 20)));
    const privileged = this.isBusinessWideReportRole(user);
    if (!privileged && !selectedOutletId) {
      throw new BadRequestException(
        "A selected outlet is required to view fiscal export history.",
      );
    }
    const where: Prisma.AuditLogWhereInput = {
      businessId,
      entityType: "IrdFiscalReportExport",
      ...(!privileged && selectedOutletId
        ? {
            metadata: {
              path: ["selectedOutletId"],
              equals: selectedOutletId,
            },
          }
        : {}),
    };
    const [total, logs] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          entityId: true,
          description: true,
          metadata: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
      }),
    ]);
    const items = logs.map((log) => {
      const metadata =
        log.metadata && typeof log.metadata === "object"
          ? (log.metadata as Record<string, any>)
          : {};
      const receipt =
        metadata.receipt && typeof metadata.receipt === "object"
          ? metadata.receipt
          : {};
      return {
        auditLogId: log.id,
        receiptId: receipt.receiptId ?? log.entityId,
        generatedAt:
          receipt.generatedAt ?? log.createdAt.toISOString(),
        staleAfter: receipt.staleAfter ?? null,
        reportVersion: receipt.reportVersion ?? null,
        register: receipt.register ?? null,
        scope: receipt.scope ?? null,
        format: receipt.format ?? null,
        recordCount: Number(receipt.recordCount ?? 0),
        datasetSha256: receipt.datasetSha256 ?? null,
        contentSha256: receipt.contentSha256 ?? null,
        filename: receipt.filename ?? null,
        contentType: receipt.contentType ?? null,
        actor: receipt.actor ?? log.user ?? null,
        business: receipt.business ?? null,
        outlet: receipt.outlet ?? null,
        range: receipt.range ?? null,
        filters: receipt.filters ?? null,
        summary: metadata.summary ?? null,
        description: log.description,
        createdAt: log.createdAt,
      };
    });
    return {
      items,
      pagination: this.buildPaginationMeta(
        page,
        pageSize,
        total,
        items.length,
      ),
      integrity: {
        source: "AUDIT_LOG",
        entityType: "IrdFiscalReportExport",
        immutableReceiptMetadata: true,
      },
    };
  }

  async taxInvoices(
    user: AuthUser,
    query: IrdQueryDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    const range = await this.resolveDateRange(
      businessId,
      query,
      selectedOutletId,
    );
    const where = this.invoiceWhere(businessId, query, range);
    const { page, pageSize, skip } = this.getPagination(query);
    const [total, aggregate, invoices] = await Promise.all([
      this.prisma.taxInvoice.count({ where }),
      this.prisma.taxInvoice.aggregate({
        where,
        _sum: {
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
        },
      }),
      this.prisma.taxInvoice.findMany({
        where,
        orderBy: { finalizedAt: "desc" },
        skip,
        take: pageSize,
        include: {
          fiscalYear: true,
          businessDay: {
            include: {
              outlet: {
                select: { id: true, name: true, code: true },
              },
            },
          },
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              table: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          createdByUser: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
          items: {
            orderBy: {
              createdAt: "asc",
            },
          },
          printableDocuments: {
            orderBy: [
              {
                printedAt: "desc",
              },
              {
                createdAt: "desc",
              },
            ],
            take: 25,
            select: {
              id: true,
              documentType: true,
              documentNumber: true,
              printNumber: true,
              title: true,
              status: true,
              contentHash: true,
              sourceHash: true,
              printedByUserId: true,
              printedAt: true,
              createdAt: true,
            },
          },
          printLogs: {
            orderBy: { printedAt: "desc" },
            take: 10,
            include: {
              printedByUser: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
          cbmsSyncLogs: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      }),
    ]);
    const correctionsByInvoice = await this.getIrdCorrectionsByInvoice(
      businessId,
      invoices.map((invoice) => invoice.id),
    );
    return {
      range: {
        mode: range.mode,
        label: range.label,
        from: range.from,
        to: range.to,
        timezone: range.timezone,
        display: range.display,
        configuration: range.configuration,
        outlet: range.outlet,
        fiscalYear: range.fiscalYear,
        endExclusive: true,
      },
      totals: {
        recordCount: total,
        taxableAmount: this.money(aggregate._sum.taxableAmount),
        nonTaxableAmount: this.money(aggregate._sum.nonTaxableAmount),
        vatAmount: this.money(aggregate._sum.vatAmount),
        discountAmount: this.money(aggregate._sum.discountAmount),
        grandTotal: this.money(aggregate._sum.grandTotal),
      },
      items: invoices.map((invoice) => {
        const mappedInvoice = this.mapInvoice(invoice);
        return {
          ...mappedInvoice,
          ...this.applyIrdInvoiceCorrections(
            mappedInvoice,
            correctionsByInvoice.get(invoice.id),
          ),
        };
      }),
      pagination: this.buildPaginationMeta(
        page,
        pageSize,
        total,
        invoices.length,
      ),
      integrity: {
        aggregateSource: "DATABASE",
        pageDerivedFallbackUsed: false,
      },
    };
  }

  private async assertCbmsLifecyclePermission(
    user: AuthUser,
    businessId: string,
    selectedOutletId?: string | null,
  ) {
    const allowed = await this.staffPermissionService.can(
      user,
      "ird.cbms.manage",
      businessId,
      selectedOutletId,
    );
    if (!allowed) {
      throw new ForbiddenException(
        "Permission required: ird.cbms.manage",
      );
    }
  }

  private cleanLifecycleReason(
    body?: { reason?: unknown },
    fallback = "Manual CBMS lifecycle update",
  ) {
    const value = String(body?.reason ?? "").trim();
    return value || fallback;
  }

  private isProtectedCbmsStatus(status: CbmsSyncStatus) {
    return (
      status === CbmsSyncStatus.SUCCESS ||
      status === CbmsSyncStatus.MANUALLY_VERIFIED
    );
  }

  private lifecycleFields(
    user: AuthUser,
    action: string,
    reason: string,
    actedAt: Date,
  ) {
    return {
      lastLifecycleAction: action,
      lastLifecycleReason: reason,
      lastLifecycleAt: actedAt,
      lastLifecycleByUserId: user.userId || null,
      lastLifecycleByEmail: user.email || null,
    };
  }

  private canonicalAuditValue(value: unknown): unknown {
    if (value === null || value === undefined) return value ?? null;
    if (typeof value === "bigint") return value.toString();
    if (value instanceof Date) return value.toISOString();
    if (Prisma.Decimal.isDecimal(value)) return value.toString();
    if (Array.isArray(value)) {
      return value.map((item) => this.canonicalAuditValue(item));
    }
    if (typeof value === "object") {
      const source = value as Record<string, unknown>;
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(source).sort()) {
        result[key] = this.canonicalAuditValue(source[key]);
      }
      return result;
    }
    return value;
  }

  private payloadSha256(value: unknown) {
    if (value === null || value === undefined) return null;
    return createHash("sha256")
      .update(JSON.stringify(this.canonicalAuditValue(value)))
      .digest("hex");
  }

  private auditMetadata(
    log: any,
    user: AuthUser,
    action: string,
    reason: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      action,
      reason,
      previousStatus: log.status,
      documentType: this.cbmsLogDocumentType(log),
      documentReference: this.cbmsLogDocumentReference(log),
      actedByUserId: user.userId,
      actedByEmail: user.email,
      actedByRole: user.role,
      requestPayloadSha256: this.payloadSha256(log.requestPayload),
      responsePayloadSha256: this.payloadSha256(log.responsePayload),
      ...extra,
    };
  }

  private async findCbmsLogForLifecycle(
    businessId: string,
    logId: string,
    selectedOutletId?: string | null,
  ) {
    const log = await this.prisma.cbmsSyncLog.findFirst({
      where: {
        id: logId,
        businessId,
        ...(selectedOutletId
          ? {
              taxInvoice: {
                businessDay: {
                  is: { outletId: selectedOutletId },
                },
              },
            }
          : {}),
      },
      include: {
        taxInvoice: true,
      },
    });
    if (!log) {
      throw new NotFoundException(
        "CBMS sync log not found for this business.",
      );
    }
    return log;
  }

  async verifyCbmsManually(
    user: AuthUser,
    logId: string,
    dto: IrdCbmsManualVerificationDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertCbmsLifecyclePermission(
      user,
      businessId,
      selectedOutletId,
    );
    const log = await this.findCbmsLogForLifecycle(
      businessId,
      logId,
      selectedOutletId,
    );
    if (log.status === CbmsSyncStatus.SUCCESS) {
      throw new BadRequestException(
        "Officially successful CBMS records cannot be manually reclassified.",
      );
    }

    const reason = this.cleanLifecycleReason(dto);
    const actedAt = new Date();
    const reference = String(dto.reference).trim();
    const evidenceSource = String(dto.evidenceSource).trim();
    const evidenceNote = String(dto.evidenceNote ?? "").trim() || null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.cbmsSyncLog.update({
        where: { id: log.id },
        data: {
          status: CbmsSyncStatus.MANUALLY_VERIFIED,
          syncedAt: null,
          lastError: null,
          manualVerifiedAt: actedAt,
          manualVerifiedByUserId: user.userId || null,
          manualVerifiedByEmail: user.email || null,
          verificationReference: reference,
          verificationEvidenceSource: evidenceSource,
          verificationEvidenceNote: evidenceNote,
          ...this.lifecycleFields(
            user,
            "MANUAL_VERIFY",
            reason,
            actedAt,
          ),
        },
        include: {
          taxInvoice: true,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId: user.userId || null,
          action: AuditAction.CBMS_MANUAL_VERIFIED,
          entityType: "CbmsSyncLog",
          entityId: log.id,
          description:
            "CBMS record manually verified from external evidence.",
          metadata: this.auditMetadata(
            log,
            user,
            "MANUAL_VERIFY",
            reason,
            {
              verificationReference: reference,
              evidenceSource,
              evidenceNote,
              manualVerifiedAt: actedAt.toISOString(),
            },
          ),
        },
      });
      return record;
    });

    return this.mapCbmsLog(updated);
  }

  async markCbmsFailed(
    user: AuthUser,
    logId: string,
    dto: IrdCbmsLifecycleDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertCbmsLifecyclePermission(
      user,
      businessId,
      selectedOutletId,
    );
    const log = await this.findCbmsLogForLifecycle(
      businessId,
      logId,
      selectedOutletId,
    );
    if (this.isProtectedCbmsStatus(log.status)) {
      throw new BadRequestException(
        "Officially successful or manually verified CBMS records cannot be marked failed.",
      );
    }
    const reason = this.cleanLifecycleReason(dto);
    const actedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.cbmsSyncLog.update({
        where: { id: log.id },
        data: {
          status: CbmsSyncStatus.FAILED,
          lastError: reason,
          syncedAt: null,
          ...this.lifecycleFields(
            user,
            "MARK_FAILED",
            reason,
            actedAt,
          ),
        },
        include: {
          taxInvoice: true,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId: user.userId || null,
          action: AuditAction.CBMS_MANUAL_FAILED,
          entityType: "CbmsSyncLog",
          entityId: log.id,
          description: "CBMS record manually marked failed.",
          metadata: this.auditMetadata(
            log,
            user,
            "MARK_FAILED",
            reason,
            { actedAt: actedAt.toISOString() },
          ),
        },
      });
      return record;
    });
    return this.mapCbmsLog(updated);
  }

  async retryCbmsLog(
    user: AuthUser,
    logId: string,
    dto: IrdCbmsLifecycleDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertCbmsLifecyclePermission(
      user,
      businessId,
      selectedOutletId,
    );
    const log = await this.findCbmsLogForLifecycle(
      businessId,
      logId,
      selectedOutletId,
    );
    if (this.isProtectedCbmsStatus(log.status)) {
      throw new BadRequestException(
        "Officially successful or manually verified CBMS records cannot be retried.",
      );
    }
    const reason = this.cleanLifecycleReason(dto);
    const actedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.cbmsSyncLog.update({
        where: { id: log.id },
        data: {
          status: CbmsSyncStatus.PENDING,
          lastError: null,
          syncedAt: null,
          retryCount: {
            increment: 1,
          },
          ...this.lifecycleFields(
            user,
            "RETRY",
            reason,
            actedAt,
          ),
        },
        include: {
          taxInvoice: true,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId: user.userId || null,
          action: AuditAction.CBMS_RETRY_REQUESTED,
          entityType: "CbmsSyncLog",
          entityId: log.id,
          description: "CBMS retry requested.",
          metadata: this.auditMetadata(
            log,
            user,
            "RETRY",
            reason,
            {
              actedAt: actedAt.toISOString(),
              retryCountBefore: log.retryCount,
            },
          ),
        },
      });
      return record;
    });
    return this.mapCbmsLog(updated);
  }

  async skipCbmsLog(
    user: AuthUser,
    logId: string,
    dto: IrdCbmsLifecycleDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertCbmsLifecyclePermission(
      user,
      businessId,
      selectedOutletId,
    );
    const log = await this.findCbmsLogForLifecycle(
      businessId,
      logId,
      selectedOutletId,
    );
    if (this.isProtectedCbmsStatus(log.status)) {
      throw new BadRequestException(
        "Officially successful or manually verified CBMS records cannot be skipped.",
      );
    }
    const reason = this.cleanLifecycleReason(dto);
    const actedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.cbmsSyncLog.update({
        where: { id: log.id },
        data: {
          status: CbmsSyncStatus.SKIPPED,
          lastError: reason,
          syncedAt: null,
          ...this.lifecycleFields(
            user,
            "SKIP",
            reason,
            actedAt,
          ),
        },
        include: {
          taxInvoice: true,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId: user.userId || null,
          action: AuditAction.CBMS_SKIPPED,
          entityType: "CbmsSyncLog",
          entityId: log.id,
          description: "CBMS record skipped with an audit reason.",
          metadata: this.auditMetadata(
            log,
            user,
            "SKIP",
            reason,
            { actedAt: actedAt.toISOString() },
          ),
        },
      });
      return record;
    });
    return this.mapCbmsLog(updated);
  }

  async bulkCbmsLifecycle(
    user: AuthUser,
    dto: IrdCbmsBulkActionDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    await this.assertCbmsLifecyclePermission(
      user,
      businessId,
      selectedOutletId,
    );
    const reason = this.cleanLifecycleReason(dto);
    const logIds = Array.from(
      new Set(
        dto.logIds
          .map((value) => String(value ?? "").trim())
          .filter(Boolean),
      ),
    );
    if (!logIds.length) {
      throw new BadRequestException(
        "Select at least one CBMS record.",
      );
    }

    const logs = await this.prisma.cbmsSyncLog.findMany({
      where: {
        businessId,
        id: {
          in: logIds,
        },
        ...(selectedOutletId
          ? {
              taxInvoice: {
                businessDay: {
                  is: { outletId: selectedOutletId },
                },
              },
            }
          : {}),
      },
      include: {
        taxInvoice: true,
      },
    });
    if (logs.length !== logIds.length) {
      const foundIds = new Set(logs.map((log) => log.id));
      const missingIds = logIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(
        "CBMS records were not found for this business: " +
          missingIds.join(", "),
      );
    }

    const protectedLogs = logs.filter((log) =>
      this.isProtectedCbmsStatus(log.status),
    );
    if (protectedLogs.length) {
      throw new BadRequestException(
        "Officially successful or manually verified CBMS records cannot be changed through bulk lifecycle actions.",
      );
    }

    const actedAt = new Date();
    const auditAction =
      dto.action === "retry"
        ? AuditAction.CBMS_RETRY_REQUESTED
        : dto.action === "skip"
          ? AuditAction.CBMS_SKIPPED
          : AuditAction.CBMS_MANUAL_FAILED;
    const lifecycleAction =
      dto.action === "retry"
        ? "RETRY"
        : dto.action === "skip"
          ? "SKIP"
          : "MARK_FAILED";

    await this.prisma.$transaction(async (tx) => {
      for (const log of logs) {
        await tx.cbmsSyncLog.update({
          where: { id: log.id },
          data:
            dto.action === "retry"
              ? {
                  status: CbmsSyncStatus.PENDING,
                  lastError: null,
                  syncedAt: null,
                  retryCount: {
                    increment: 1,
                  },
                  ...this.lifecycleFields(
                    user,
                    lifecycleAction,
                    reason,
                    actedAt,
                  ),
                }
              : dto.action === "skip"
                ? {
                    status: CbmsSyncStatus.SKIPPED,
                    lastError: reason,
                    syncedAt: null,
                    ...this.lifecycleFields(
                      user,
                      lifecycleAction,
                      reason,
                      actedAt,
                    ),
                  }
                : {
                    status: CbmsSyncStatus.FAILED,
                    lastError: reason,
                    syncedAt: null,
                    ...this.lifecycleFields(
                      user,
                      lifecycleAction,
                      reason,
                      actedAt,
                    ),
                  },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            userId: user.userId || null,
            action: auditAction,
            entityType: "CbmsSyncLog",
            entityId: log.id,
            description: `Bulk CBMS ${dto.action} action applied.`,
            metadata: this.auditMetadata(
              log,
              user,
              lifecycleAction,
              reason,
              {
                actedAt: actedAt.toISOString(),
                bulk: true,
                bulkCount: logs.length,
              },
            ),
          },
        });
      }
    });

    const updatedLogs = await this.prisma.cbmsSyncLog.findMany({
      where: {
        businessId,
        id: {
          in: logIds,
        },
        ...(selectedOutletId
          ? {
              taxInvoice: {
                businessDay: {
                  is: { outletId: selectedOutletId },
                },
              },
            }
          : {}),
      },
      include: {
        taxInvoice: true,
      },
    });

    return {
      action: dto.action,
      status: "COMPLETED",
      requestedCount: dto.logIds.length,
      processedCount: updatedLogs.length,
      items: updatedLogs.map((log) => this.mapCbmsLog(log)),
    };
  }

  async cbmsQueue(
    user: AuthUser,
    query: IrdQueryDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    const range = await this.resolveDateRange(
      businessId,
      query,
      selectedOutletId,
    );
    const { page, pageSize, skip } = this.getPagination(query);
    const search = query.search?.trim();
    const fiscalDocumentScope: Prisma.TaxInvoiceWhereInput = {
      finalizedAt: {
        gte: range.from,
        lt: range.to,
      },
      ...(range.outlet
        ? {
            businessDay: {
              is: {
                outletId: range.outlet.id,
              },
            },
          }
        : {}),
    };
    const where: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      taxInvoice: {
        is: fiscalDocumentScope,
      },
    };
    if (query.status && query.status !== "all") {
      where.status = query.status as CbmsSyncStatus;
    }
    if (search) {
      where.OR = [
        {
          lastError: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          verificationReference: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          taxInvoice: {
            invoiceCode: {
              contains: search,
              mode: "insensitive",
            },
          },
        },
        {
          taxInvoice: {
            customerName: {
              contains: search,
              mode: "insensitive",
            },
          },
        },
      ];
    }
    // Aggregate the complete fiscal-document scope, not only the filtered page.
    const aggregateWhere: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      taxInvoice: {
        is: fiscalDocumentScope,
      },
    };
    const [total, logs, groupedStatuses] = await Promise.all([
      this.prisma.cbmsSyncLog.count({ where }),
      this.prisma.cbmsSyncLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
        include: {
          taxInvoice: {
            select: {
              id: true,
              invoiceCode: true,
              invoiceNumber: true,
              status: true,
              customerName: true,
              customerPanOrVat: true,
              grandTotal: true,
              vatAmount: true,
              finalizedAt: true,
              businessDay: {
                select: {
                  id: true,
                  outletId: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.cbmsSyncLog.groupBy({
        by: ["status"],
        where: aggregateWhere,
        _count: {
          _all: true,
        },
      }),
    ]);
    const counts = {
      pending: 0,
      success: 0,
      manuallyVerified: 0,
      failed: 0,
      skipped: 0,
    };
    for (const statusRow of groupedStatuses) {
      if (statusRow.status === CbmsSyncStatus.PENDING) {
        counts.pending = statusRow._count._all;
      } else if (statusRow.status === CbmsSyncStatus.SUCCESS) {
        counts.success = statusRow._count._all;
      } else if (statusRow.status === CbmsSyncStatus.MANUALLY_VERIFIED) {
        counts.manuallyVerified = statusRow._count._all;
      } else if (statusRow.status === CbmsSyncStatus.FAILED) {
        counts.failed = statusRow._count._all;
      } else if (statusRow.status === CbmsSyncStatus.SKIPPED) {
        counts.skipped = statusRow._count._all;
      }
    }
    return {
      range: {
        mode: range.mode,
        label: range.label,
        from: range.from,
        to: range.to,
        timezone: range.timezone,
        display: range.display,
        configuration: range.configuration,
        outlet: range.outlet,
        fiscalYear: range.fiscalYear,
      },
      counts,
      items: logs.map((log) => this.mapCbmsLog(log)),
      pagination: this.buildPaginationMeta(page, pageSize, total, logs.length),
      integrity: {
        aggregateSource: "DATABASE_GROUP_BY",
        pageRowsUsedForTotals: false,
        manualVerificationSeparatedFromOfficialSuccess: true,
        periodAnchor: "TAX_INVOICE_FINALIZED_AT",
      },
    };
  }

  async voidReview(
    user: AuthUser,
    query: IrdQueryDto,
    selectedOutletId?: string | null,
  ) {
    const businessId = this.requireBusinessId(user);
    const range = await this.resolveDateRange(
      businessId,
      query,
      selectedOutletId,
    );
    const { page, pageSize, skip } =
      this.getPagination(query);
    const kind: IrdCorrectionKind =
      query.kind ?? "DIRECT_VOID";
    const search =
      String(query.search ?? "").trim();
    const requestedStatus =
      String(query.status ?? "")
        .trim()
        .toUpperCase();

    if (kind === "CREDIT_NOTE") {
      const where: Prisma.CreditNoteWhereInput = {
        businessId,
        ...this.correctionOutletScope(range),
        issuedAt: {
          gte: range.from,
          lt: range.to,
        },
        ...(requestedStatus &&
        requestedStatus !== "ALL"
          ? {
              status: requestedStatus as any,
            }
          : {}),
        ...(search
          ? {
              OR: [
                {
                  creditNoteCode: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  sourceInvoiceCode: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  customerName: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  customerPanOrVat: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  reason: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
              ],
            }
          : {}),
      };
      const [total, records, totals] =
        await Promise.all([
          this.prisma.creditNote.count({
            where,
          }),
          this.prisma.creditNote.findMany({
            where,
            orderBy: {
              issuedAt: "desc",
            },
            skip,
            take: pageSize,
            include: {
              businessDay: {
                include: {
                  outlet: {
                    select: {
                      id: true,
                      name: true,
                      code: true,
                    },
                  },
                },
              },
              items: {
                orderBy: {
                  createdAt: "asc",
                },
              },
            },
          }),
          this.prisma.creditNote.aggregate({
            where,
            _sum: {
              taxableAmount: true,
              nonTaxableAmount: true,
              vatAmount: true,
              grandTotal: true,
            },
          }),
        ]);
      const recordIds = records.map(
        (record) => record.id,
      );
      const documents =
        recordIds.length > 0
          ? await this.prisma.printableDocument.findMany(
              {
                where: {
                  businessId,
                  creditNoteId: {
                    in: recordIds,
                  },
                },
                orderBy: {
                  printedAt: "desc",
                },
                select: {
                  id: true,
                  creditNoteId: true,
                  documentType: true,
                  documentNumber: true,
                  printNumber: true,
                  title: true,
                  status: true,
                  contentHash: true,
                  sourceHash: true,
                  printedByUserId: true,
                  printedAt: true,
                  createdAt: true,
                },
              },
            )
          : [];
      const documentsById = new Map<
        string,
        typeof documents
      >();
      for (const document of documents) {
        const key = String(
          document.creditNoteId ?? "",
        );
        const current =
          documentsById.get(key) ?? [];
        current.push(document);
        documentsById.set(key, current);
      }

      return {
        kind,
        range: {
          mode: range.mode,
          label: range.label,
          from: range.from,
          to: range.to,
          timezone: range.timezone,
          display: range.display,
          configuration: range.configuration,
          outlet: range.outlet,
          fiscalYear: range.fiscalYear,
        },
        totals: {
          recordCount: total,
          taxableAmount: this.money(
            totals._sum.taxableAmount,
          ),
          nonTaxableAmount: this.money(
            totals._sum.nonTaxableAmount,
          ),
          vatAmount: this.money(
            totals._sum.vatAmount,
          ),
          grandTotal: this.money(
            totals._sum.grandTotal,
          ),
        },
        items: records.map((record) => ({
          recordKind: kind,
          id: record.id,
          businessId: record.businessId,
          businessDayId:
            record.businessDayId,
          fiscalYearId:
            record.fiscalYearId,
          taxInvoiceId:
            record.taxInvoiceId,
          orderId: record.orderId,
          documentCode:
            record.creditNoteCode,
          documentNumber:
            record.creditNoteNumber,
          invoiceCode:
            record.creditNoteCode,
          sourceInvoiceCode:
            record.sourceInvoiceCode,
          status: record.status,
          reason: record.reason,
          customerName:
            record.customerName,
          customerPhone:
            record.customerPhone,
          customerPanOrVat:
            record.customerPanOrVat,
          subtotal: this.money(
            record.subtotal,
          ),
          taxableAmount: this.money(
            record.taxableAmount,
          ),
          nonTaxableAmount: this.money(
            record.nonTaxableAmount,
          ),
          vatRate: this.money(
            record.vatRate,
          ),
          vatAmount: this.money(
            record.vatAmount,
          ),
          discountAmount: this.money(
            record.discountAmount,
          ),
          grandTotal: this.money(
            record.grandTotal,
          ),
          refundAmount: this.money(
            record.refundAmount,
          ),
          creditAdjustmentAmount:
            this.money(
              record.creditAdjustmentAmount,
            ),
          actorName:
            record.issuedByName,
          issuedByUserId:
            record.issuedByUserId,
          issuedAt: record.issuedAt,
          finalizedAt:
            record.issuedAt,
          voidedAt: record.voidedAt,
          voidReason:
            record.voidReason,
          voidedByName:
            record.voidedByName,
          note: record.note,
          businessDay:
            record.businessDay,
          items: record.items.map(
            (item) => ({
              ...item,
              unitPrice: this.money(
                item.unitPrice,
              ),
              totalPrice: this.money(
                item.totalPrice,
              ),
              taxableAmount: this.money(
                item.taxableAmount,
              ),
              nonTaxableAmount:
                this.money(
                  item.nonTaxableAmount,
                ),
              vatAmount: this.money(
                item.vatAmount,
              ),
            }),
          ),
          printableDocuments:
            documentsById.get(record.id) ??
            [],
          printLogs: [],
          cbmsSyncLogs: [],
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })),
        pagination: this.buildPaginationMeta(
          page,
          pageSize,
          total,
          records.length,
        ),
        integrity: {
          aggregateSource:
            "DATABASE_AGGREGATE",
          pageRowsUsedForTotals: false,
          registerKind: kind,
          sourceInvoiceReferencesPreserved:
            true,
        },
      };
    }

    if (kind === "SALES_RETURN") {
      const where: Prisma.SalesReturnWhereInput = {
        businessId,
        ...this.correctionOutletScope(range),
        issuedAt: {
          gte: range.from,
          lt: range.to,
        },
        ...(requestedStatus &&
        requestedStatus !== "ALL"
          ? {
              status: requestedStatus as any,
            }
          : {}),
        ...(search
          ? {
              OR: [
                {
                  salesReturnCode: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  sourceInvoiceCode: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  customerName: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  customerPanOrVat: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  reason: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
              ],
            }
          : {}),
      };
      const [total, records, totals] =
        await Promise.all([
          this.prisma.salesReturn.count({
            where,
          }),
          this.prisma.salesReturn.findMany({
            where,
            orderBy: {
              issuedAt: "desc",
            },
            skip,
            take: pageSize,
            include: {
              businessDay: {
                include: {
                  outlet: {
                    select: {
                      id: true,
                      name: true,
                      code: true,
                    },
                  },
                },
              },
              items: {
                orderBy: {
                  createdAt: "asc",
                },
              },
            },
          }),
          this.prisma.salesReturn.aggregate({
            where,
            _sum: {
              taxableAmount: true,
              nonTaxableAmount: true,
              vatAmount: true,
              grandTotal: true,
            },
          }),
        ]);
      const recordIds = records.map(
        (record) => record.id,
      );
      const documents =
        recordIds.length > 0
          ? await this.prisma.printableDocument.findMany(
              {
                where: {
                  businessId,
                  salesReturnId: {
                    in: recordIds,
                  },
                },
                orderBy: {
                  printedAt: "desc",
                },
                select: {
                  id: true,
                  salesReturnId: true,
                  documentType: true,
                  documentNumber: true,
                  printNumber: true,
                  title: true,
                  status: true,
                  contentHash: true,
                  sourceHash: true,
                  printedByUserId: true,
                  printedAt: true,
                  createdAt: true,
                },
              },
            )
          : [];
      const documentsById = new Map<
        string,
        typeof documents
      >();
      for (const document of documents) {
        const key = String(
          document.salesReturnId ?? "",
        );
        const current =
          documentsById.get(key) ?? [];
        current.push(document);
        documentsById.set(key, current);
      }

      return {
        kind,
        range: {
          mode: range.mode,
          label: range.label,
          from: range.from,
          to: range.to,
          timezone: range.timezone,
          display: range.display,
          configuration: range.configuration,
          outlet: range.outlet,
          fiscalYear: range.fiscalYear,
        },
        totals: {
          recordCount: total,
          taxableAmount: this.money(
            totals._sum.taxableAmount,
          ),
          nonTaxableAmount: this.money(
            totals._sum.nonTaxableAmount,
          ),
          vatAmount: this.money(
            totals._sum.vatAmount,
          ),
          grandTotal: this.money(
            totals._sum.grandTotal,
          ),
        },
        items: records.map((record) => ({
          recordKind: kind,
          id: record.id,
          businessId: record.businessId,
          businessDayId:
            record.businessDayId,
          fiscalYearId:
            record.fiscalYearId,
          taxInvoiceId:
            record.taxInvoiceId,
          orderId: record.orderId,
          creditNoteId:
            record.creditNoteId,
          documentCode:
            record.salesReturnCode,
          documentNumber:
            record.salesReturnNumber,
          invoiceCode:
            record.salesReturnCode,
          sourceInvoiceCode:
            record.sourceInvoiceCode,
          status: record.status,
          reason: record.reason,
          customerName:
            record.customerName,
          customerPhone:
            record.customerPhone,
          customerPanOrVat:
            record.customerPanOrVat,
          subtotal: this.money(
            record.subtotal,
          ),
          taxableAmount: this.money(
            record.taxableAmount,
          ),
          nonTaxableAmount: this.money(
            record.nonTaxableAmount,
          ),
          vatRate: this.money(
            record.vatRate,
          ),
          vatAmount: this.money(
            record.vatAmount,
          ),
          discountAmount: this.money(
            record.discountAmount,
          ),
          grandTotal: this.money(
            record.grandTotal,
          ),
          refundAmount: this.money(
            record.refundAmount,
          ),
          creditAdjustmentAmount:
            this.money(
              record.creditAdjustmentAmount,
            ),
          inventoryReturned:
            record.inventoryReturned,
          inventoryReturnedAt:
            record.inventoryReturnedAt,
          actorName:
            record.issuedByName,
          issuedByUserId:
            record.issuedByUserId,
          issuedAt: record.issuedAt,
          finalizedAt:
            record.issuedAt,
          voidedAt: record.voidedAt,
          voidReason:
            record.voidReason,
          voidedByName:
            record.voidedByName,
          note: record.note,
          businessDay:
            record.businessDay,
          items: record.items.map(
            (item) => ({
              ...item,
              unitPrice: this.money(
                item.unitPrice,
              ),
              totalPrice: this.money(
                item.totalPrice,
              ),
              taxableAmount: this.money(
                item.taxableAmount,
              ),
              nonTaxableAmount:
                this.money(
                  item.nonTaxableAmount,
                ),
              vatAmount: this.money(
                item.vatAmount,
              ),
            }),
          ),
          printableDocuments:
            documentsById.get(record.id) ??
            [],
          printLogs: [],
          cbmsSyncLogs: [],
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        })),
        pagination: this.buildPaginationMeta(
          page,
          pageSize,
          total,
          records.length,
        ),
        integrity: {
          aggregateSource:
            "DATABASE_AGGREGATE",
          pageRowsUsedForTotals: false,
          registerKind: kind,
          sourceInvoiceReferencesPreserved:
            true,
        },
      };
    }

    const where: Prisma.TaxInvoiceWhereInput = {
      ...this.invoiceWhere(
        businessId,
        {
          ...query,
          status: "VOIDED",
        },
        range,
      ),
      status: "VOIDED",
    };
    const [total, invoices, totals] =
      await Promise.all([
        this.prisma.taxInvoice.count({
          where,
        }),
        this.prisma.taxInvoice.findMany({
          where,
          orderBy: {
            voidedAt: "desc",
          },
          skip,
          take: pageSize,
          include: {
            fiscalYear: true,
            businessDay: {
              include: {
                outlet: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                  },
                },
              },
            },
            createdByUser: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
            items: {
              orderBy: {
                createdAt: "asc",
              },
            },
            printableDocuments: {
              orderBy: [
                {
                  printedAt: "desc",
                },
                {
                  createdAt: "desc",
                },
              ],
              take: 25,
              select: {
                id: true,
                documentType: true,
                documentNumber: true,
                printNumber: true,
                title: true,
                status: true,
                contentHash: true,
                sourceHash: true,
                printedByUserId: true,
                printedAt: true,
                createdAt: true,
              },
            },
            cbmsSyncLogs: {
              orderBy: {
                createdAt: "desc",
              },
              take: 3,
            },
            printLogs: {
              orderBy: {
                printedAt: "desc",
              },
              take: 10,
            },
          },
        }),
        this.prisma.taxInvoice.aggregate({
          where,
          _sum: {
            taxableAmount: true,
            nonTaxableAmount: true,
            vatAmount: true,
            grandTotal: true,
          },
        }),
      ]);

    return {
      kind,
      range: {
        mode: range.mode,
        label: range.label,
        from: range.from,
        to: range.to,
        timezone: range.timezone,
        display: range.display,
        configuration: range.configuration,
        outlet: range.outlet,
        fiscalYear: range.fiscalYear,
      },
      totals: {
        recordCount: total,
        taxableAmount: this.money(
          totals._sum.taxableAmount,
        ),
        nonTaxableAmount: this.money(
          totals._sum.nonTaxableAmount,
        ),
        vatAmount: this.money(
          totals._sum.vatAmount,
        ),
        grandTotal: this.money(
          totals._sum.grandTotal,
        ),
      },
      items: invoices.map((invoice) => ({
        ...this.mapInvoice(invoice),
        recordKind: kind,
        documentCode:
          invoice.invoiceCode,
        sourceInvoiceCode:
          invoice.invoiceCode,
        reason:
          invoice.voidReason,
        actorName:
          invoice.createdByUser?.name ??
          invoice.createdByUser?.email ??
          null,
        issuedAt:
          invoice.voidedAt ??
          invoice.finalizedAt,
      })),
      pagination: this.buildPaginationMeta(
        page,
        pageSize,
        total,
        invoices.length,
      ),
      integrity: {
        aggregateSource:
          "DATABASE_AGGREGATE",
        pageRowsUsedForTotals: false,
        registerKind: kind,
      },
    };
  }
  private mapInvoice(invoice: any) {
    return {
      id: invoice.id,
      businessId: invoice.businessId,
      orderId: invoice.orderId,
      fiscalYearId: invoice.fiscalYearId,
      fiscalYear: invoice.fiscalYear
        ? {
            id: invoice.fiscalYear.id,
            name: invoice.fiscalYear.name,
            startsAt: invoice.fiscalYear.startsAt,
            endsAt: invoice.fiscalYear.endsAt,
            isActive: invoice.fiscalYear.isActive,
          }
        : undefined,
      invoiceNumber: invoice.invoiceNumber,
      invoiceCode: invoice.invoiceCode,
      status: invoice.status,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerPanOrVat: invoice.customerPanOrVat,
      subtotal: this.money(invoice.subtotal),
      taxableAmount: this.money(invoice.taxableAmount),
      nonTaxableAmount: this.money(invoice.nonTaxableAmount),
      vatRate: this.money(invoice.vatRate),
      vatAmount: this.money(invoice.vatAmount),
      discountAmount: this.money(invoice.discountAmount),
      grandTotal: this.money(invoice.grandTotal),
      customerReliefAmount: this.money(
        invoice.customerReliefAmount ?? 0,
      ),
      customerPayableAmount:
        invoice.customerPayableAmount === null ||
        invoice.customerPayableAmount === undefined
          ? null
          : this.money(invoice.customerPayableAmount),
      fiscalDispositionCode:
        invoice.fiscalDispositionCode ?? null,
      fiscalRuleVersion:
        invoice.fiscalRuleVersion ?? null,
      fiscalResolvedAt:
        invoice.fiscalResolvedAt ?? null,
      fiscalResolvedByUserId:
        invoice.fiscalResolvedByUserId ?? null,
      chargeTreatmentSummarySnapshot:
        invoice.chargeTreatmentSummarySnapshot ?? null,
      createdByUserId: invoice.createdByUserId,
      createdByUser: invoice.createdByUser,
      finalizedAt: invoice.finalizedAt,
      voidedAt: invoice.voidedAt,
      voidReason: invoice.voidReason,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
      businessDay: invoice.businessDay
        ? {
            id: invoice.businessDay.id,
            outletId:
              invoice.businessDay.outletId,
            outlet: invoice.businessDay.outlet
              ? {
                  id: invoice.businessDay.outlet.id,
                  name: invoice.businessDay.outlet.name,
                  code: invoice.businessDay.outlet.code,
                }
              : undefined,
          }
        : undefined,
      order: invoice.order,
      items: invoice.items?.map((item: any) => ({
        id: item.id,
        orderItemId: item.orderItemId,
        menuItemId: item.menuItemId,
        itemName: item.itemName,
        itemDescription:
          item.itemDescription,
        quantity: item.quantity,
        unitPrice: this.money(item.unitPrice),
        totalPrice: this.money(
          item.totalPrice,
        ),
        vatIncluded: item.vatIncluded,
        taxableAmount: this.money(
          item.taxableAmount,
        ),
        nonTaxableAmount: this.money(
          item.nonTaxableAmount,
        ),
        vatAmount: this.money(
          item.vatAmount,
        ),
        originalQuantity:
          item.originalQuantity ?? null,
        originalUnitPrice:
          item.originalUnitPrice === null ||
          item.originalUnitPrice === undefined
            ? null
            : this.money(item.originalUnitPrice),
        originalGrossValue:
          item.originalGrossValue === null ||
          item.originalGrossValue === undefined
            ? null
            : this.money(item.originalGrossValue),
        chargeTreatment:
          item.chargeTreatment ?? null,
        treatedQuantity:
          item.treatedQuantity ?? null,
        reasonCode:
          item.reasonCode ?? null,
        reasonDetails:
          item.reasonDetails ?? null,
        treatmentAppliedByUserId:
          item.treatmentAppliedByUserId ?? null,
        treatmentAppliedAt:
          item.treatmentAppliedAt ?? null,
        customerReliefAmount:
          this.money(item.customerReliefAmount ?? 0),
        customerChargeAmount:
          item.customerChargeAmount === null ||
          item.customerChargeAmount === undefined
            ? null
            : this.money(item.customerChargeAmount),
        fiscalDispositionCode:
          item.fiscalDispositionCode ?? null,
        fiscalRuleVersion:
          item.fiscalRuleVersion ?? null,
        fiscalResolvedAt:
          item.fiscalResolvedAt ?? null,
        fiscalResolvedByUserId:
          item.fiscalResolvedByUserId ?? null,
        operationalTreatmentContractVersion:
          item.operationalTreatmentContractVersion ?? null,
        productionIdentitySnapshot:
          item.productionIdentitySnapshot ?? null,
        createdAt: item.createdAt,
      })),
      printableDocuments:
        invoice.printableDocuments?.map(
          (document: any) => ({
            id: document.id,
            documentType:
              document.documentType,
            documentNumber:
              document.documentNumber,
            printNumber:
              document.printNumber,
            title: document.title,
            status: document.status,
            contentHash:
              document.contentHash,
            sourceHash:
              document.sourceHash,
            printedByUserId:
              document.printedByUserId,
            printedAt: document.printedAt,
            createdAt: document.createdAt,
          }),
        ),
      printLogs: invoice.printLogs?.map((log: any) => ({
        id: log.id,
        printNumber: log.printNumber,
        printedByUserId: log.printedByUserId,
        printedByUser: log.printedByUser,
        printedAt: log.printedAt,
        note: log.note,
      })),
      cbmsSyncLogs: invoice.cbmsSyncLogs?.map((log: any) => this.mapCbmsLog(log)),
    };
  }
  private mapCbmsLog(log: any) {
    return {
      id: log.id,
      taxInvoiceId: log.taxInvoiceId,
      documentType:
        this.cbmsLogDocumentType(log),
      documentReference:
        this.cbmsLogDocumentReference(log),
      documentAmount:
        this.cbmsLogDocumentAmount(log),
      status: log.status,
      officialSyncEvidence:
        log.status === CbmsSyncStatus.SUCCESS,
      manualVerificationEvidence:
        log.status ===
        CbmsSyncStatus.MANUALLY_VERIFIED,
      officialAcceptanceProven:
        log.status ===
          CbmsSyncStatus.SUCCESS &&
        Boolean(
          log.syncedAt ||
            log.responsePayload,
        ),
      externalFilingStatus:
        log.status ===
        CbmsSyncStatus.SUCCESS
          ? "OFFICIAL_SUCCESS_RECORDED"
          : log.status ===
              CbmsSyncStatus.MANUALLY_VERIFIED
            ? "MANUALLY_VERIFIED"
            : "UNVERIFIED",
      requestPayloadSha256:
        this.payloadSha256(
          log.requestPayload,
        ),
      responsePayloadSha256:
        this.payloadSha256(
          log.responsePayload,
        ),
      retryCount: log.retryCount,
      lastError: log.lastError,
      syncedAt: log.syncedAt,
      manualVerifiedAt: log.manualVerifiedAt,
      manualVerifiedByUserId: log.manualVerifiedByUserId,
      manualVerifiedByEmail: log.manualVerifiedByEmail,
      verificationReference: log.verificationReference,
      verificationEvidenceSource: log.verificationEvidenceSource,
      verificationEvidenceNote: log.verificationEvidenceNote,
      lastLifecycleAction: log.lastLifecycleAction,
      lastLifecycleReason: log.lastLifecycleReason,
      lastLifecycleAt: log.lastLifecycleAt,
      lastLifecycleByUserId: log.lastLifecycleByUserId,
      lastLifecycleByEmail: log.lastLifecycleByEmail,
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
      hasAuditPayload: Boolean(
        log.requestPayload ||
          log.responsePayload,
      ),
      taxInvoice: log.taxInvoice
        ? {
            id: log.taxInvoice.id,
            invoiceCode:
              log.taxInvoice.invoiceCode,
            invoiceNumber:
              log.taxInvoice.invoiceNumber,
            status:
              log.taxInvoice.status,
            customerName:
              log.taxInvoice.customerName,
            customerPanOrVat:
              log.taxInvoice.customerPanOrVat,
            grandTotal: this.money(
              log.taxInvoice.grandTotal,
            ),
            vatAmount: this.money(
              log.taxInvoice.vatAmount,
            ),
            finalizedAt:
              log.taxInvoice.finalizedAt,
          }
        : undefined,
    };
  }
}
