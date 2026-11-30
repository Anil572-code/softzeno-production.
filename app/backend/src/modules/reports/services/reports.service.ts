import { receiptRefundPosition, receiptRefundPositionSelect, receiptRefundPositionSummary } from "../../../common/utils/receipt-refund-position.util";
import { readCombinedRefundActivity } from "../../../common/utils/durable-refund-reporting.util";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BusinessDayStatus,
  CashSessionStatus,
  CbmsSyncStatus,
  LedgerAccountStatus,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  buildPaginationMeta,
  parsePagination,
} from '../../../common/utils/pagination.util';
import {
  canonicalPaymentCollectedAmount,
  summarizeCanonicalPayments,
} from '../../../common/utils/payment-reporting.util';
import { calculateCanonicalInventoryStockValue } from '../../../common/utils/inventory-costing.util';

type ReportQuery = Record<string, string | undefined>;
export type ReportKind =
  | 'invoices'
  | 'payments'
  | 'cash'
  | 'ledger'
  | 'inventory'
  | 'cbms';

type ReportPreset = 'today' | 'yesterday' | '7days' | '30days' | 'custom';
type ReportScope = {
  mode: 'businessDay' | 'range';
  preset: ReportPreset | 'businessDay';
  label: string;
  id: string | null;
  businessDate: string | null;
  status: BusinessDayStatus | null;
  outletId: string | null;
  outletName: string | null;
  outletCode: string | null;
  timezone: string;
  openingTime: string | null;
  cutoffTime: string | null;
  openedAt: Date | null;
  closedAt: Date | null;
  from: Date;
  to: Date;
  openedByName: string | null;
  closedByName: string | null;
  openingCash: Prisma.Decimal | null;
  expectedCash: Prisma.Decimal | null;
  countedCash: Prisma.Decimal | null;
  cashDifference: Prisma.Decimal | null;
  unresolvedCount: number;
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private clean(value: unknown) {
    return String(value ?? '').trim();
  }

  private paymentMethodLabel(value: unknown) {
    const method = this.clean(value);
    if (method === 'DigitalPayment') return 'E-Wallet';
    if (method === 'BankTransfer') return 'Bank Transfer';
    if (method === 'QR') return 'Legacy QR';
    if (method === 'Credit') return 'Credit / Account';
    return method;
  }

  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private money(value: unknown) {
    return this.toNumber(value).toFixed(2);
  }

  private serialize(value: unknown): any {
    if (value === null || value === undefined) return value;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map((entry) => this.serialize(entry));
    if (typeof value === 'object') {
      const candidate = value as Record<string, unknown>;
      if (Prisma.Decimal.isDecimal(value)) {
        return value.toString();
      }
      return Object.fromEntries(
        Object.entries(candidate).map(([key, entry]) => [key, this.serialize(entry)]),
      );
    }
    return value;
  }

  private dateKey(value: Date) {
    return value.toISOString().slice(0, 10);
  }

  private parseKind(value: string): ReportKind {
    const cleanKind = this.clean(value).toLowerCase();
    if (
      cleanKind === 'invoices' ||
      cleanKind === 'payments' ||
      cleanKind === 'cash' ||
      cleanKind === 'ledger' ||
      cleanKind === 'inventory' ||
      cleanKind === 'cbms'
    ) {
      return cleanKind;
    }
    throw new BadRequestException('Unsupported report register.');
  }

  private parseDate(value: unknown, field: string) {
    const cleanValue = this.clean(value);
    if (!cleanValue) return null;
    const date = new Date(cleanValue);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${field} is not a valid date.`);
    }
    return date;
  }

  private zonedParts(date: Date, timezone: string) {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = Object.fromEntries(
      formatter
        .formatToParts(date)
        .filter((part) => part.type !== 'literal')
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

  private localDayBoundary(reference: Date, timezone: string, dayOffset = 0) {
    const parts = this.zonedParts(reference, timezone);
    const localMidnightUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day + dayOffset,
      0,
      0,
      0,
      0,
    );
    let candidate = new Date(localMidnightUtc);
    let offset = this.timezoneOffsetMinutes(candidate, timezone);
    candidate = new Date(localMidnightUtc - offset * 60_000);
    offset = this.timezoneOffsetMinutes(candidate, timezone);
    return new Date(localMidnightUtc - offset * 60_000);
  }

  private resolveRangeScope(
    timezone: string,
    query: ReportQuery,
    outlet?: { id?: string | null; name?: string | null; code?: string | null },
  ): ReportScope {
    const explicitFrom = this.parseDate(query.from, 'from');
    const explicitTo = this.parseDate(query.to, 'to');
    const requestedPreset = this.clean(query.range).toLowerCase();
    const now = new Date();

    if (explicitFrom || explicitTo || requestedPreset === 'custom') {
      if (!explicitFrom || !explicitTo) {
        throw new BadRequestException('Custom report periods require both from and to.');
      }
      if (explicitFrom.getTime() > explicitTo.getTime()) {
        throw new BadRequestException('Report period from must be before to.');
      }
      return {
        mode: 'range',
        preset: 'custom',
        label: 'Custom Range',
        id: null,
        businessDate: null,
        status: null,
        outletId: outlet?.id ?? null,
        outletName: outlet?.name ?? null,
        outletCode: outlet?.code ?? null,
        timezone,
        openingTime: null,
        cutoffTime: null,
        openedAt: null,
        closedAt: null,
        from: explicitFrom,
        to: explicitTo,
        openedByName: null,
        closedByName: null,
        openingCash: null,
        expectedCash: null,
        countedCash: null,
        cashDifference: null,
        unresolvedCount: 0,
      };
    }

    const preset: ReportPreset =
      requestedPreset === 'today' ||
      requestedPreset === 'yesterday' ||
      requestedPreset === '7days' ||
      requestedPreset === '30days'
        ? requestedPreset
        : '30days';
    const startToday = this.localDayBoundary(now, timezone);
    let from = startToday;
    let to = now;
    let label = 'Today';

    if (preset === 'yesterday') {
      from = this.localDayBoundary(now, timezone, -1);
      to = new Date(startToday.getTime() - 1);
      label = 'Yesterday';
    } else if (preset === '7days') {
      from = this.localDayBoundary(now, timezone, -6);
      label = 'Last 7 Days';
    } else if (preset === '30days') {
      from = this.localDayBoundary(now, timezone, -29);
      label = 'Last 30 Days';
    }

    return {
      mode: 'range',
      preset,
      label,
      id: null,
      businessDate: null,
      status: null,
      outletId: outlet?.id ?? null,
      outletName: outlet?.name ?? null,
      outletCode: outlet?.code ?? null,
      timezone,
      openingTime: null,
      cutoffTime: null,
      openedAt: null,
      closedAt: null,
      from,
      to,
      openedByName: null,
      closedByName: null,
      openingCash: null,
      expectedCash: null,
      countedCash: null,
      cashDifference: null,
      unresolvedCount: 0,
    };
  }

  private businessDayScope(day: any): ReportScope {
    const timezone = day.timezone || day.outlet?.timezone || 'Asia/Kathmandu';
    return {
      mode: 'businessDay',
      preset: 'businessDay',
      label: `${this.dateKey(day.businessDate)} Business Day`,
      id: day.id,
      businessDate: this.dateKey(day.businessDate),
      status: day.status,
      outletId: day.outletId,
      outletName: day.outlet?.name ?? null,
      outletCode: day.outlet?.code ?? null,
      timezone,
      openingTime: day.openingTime,
      cutoffTime: day.cutoffTime,
      openedAt: day.openedAt,
      closedAt: day.closedAt,
      from: day.openedAt,
      to: day.closedAt ?? new Date(),
      openedByName: day.openedByName,
      closedByName: day.closedByName,
      openingCash: day.openingCash,
      expectedCash: day.expectedCash,
      countedCash: day.countedCash,
      cashDifference: day.cashDifference,
      unresolvedCount: day.unresolvedCount,
    };
  }

  private async resolveScope(
    businessId: string,
    query: ReportQuery,
  ): Promise<ReportScope> {
    const requestedBusinessDayId = this.clean(query.businessDayId);
    const outletId = this.clean(query.outletId);
    const hasExplicitPeriod = Boolean(
      this.clean(query.range) || this.clean(query.from) || this.clean(query.to),
    );
    const include = {
      outlet: {
        select: { id: true, name: true, code: true, timezone: true },
      },
    } as const;

    if (requestedBusinessDayId) {
      const businessDay = await this.prisma.businessDay.findFirst({
        where: {
          id: requestedBusinessDayId,
          businessId,
          ...(outletId ? { outletId } : {}),
        },
        include,
      });
      if (!businessDay) throw new NotFoundException('Business day was not found.');
      return this.businessDayScope(businessDay);
    }

    if (!hasExplicitPeriod) {
      const activeBusinessDay = await this.prisma.businessDay.findFirst({
        where: {
          businessId,
          status: { in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING] },
          ...(outletId ? { outletId } : {}),
        },
        orderBy: { openedAt: 'desc' },
        include,
      });
      if (activeBusinessDay) return this.businessDayScope(activeBusinessDay);
    }

    const latestBusinessDay = await this.prisma.businessDay.findFirst({
      where: { businessId, ...(outletId ? { outletId } : {}) },
      orderBy: [{ businessDate: 'desc' }, { openedAt: 'desc' }],
      include,
    });
    const timezone =
      this.clean(query.timezone) ||
      latestBusinessDay?.timezone ||
      latestBusinessDay?.outlet?.timezone ||
      'Asia/Kathmandu';
    return this.resolveRangeScope(timezone, query, {
      id: latestBusinessDay?.outletId ?? null,
      name: latestBusinessDay?.outlet?.name ?? null,
      code: latestBusinessDay?.outlet?.code ?? null,
    });
  }

  private scopePayload(scope: ReportScope) {
    return this.serialize({
      mode: scope.mode,
      preset: scope.preset,
      label: scope.label,
      id: scope.id,
      businessDate: scope.businessDate,
      status: scope.status,
      outletId: scope.outletId,
      outletName: scope.outletName,
      outletCode: scope.outletCode,
      timezone: scope.timezone,
      openingTime: scope.openingTime,
      cutoffTime: scope.cutoffTime,
      openedAt: scope.openedAt,
      closedAt: scope.closedAt,
      from: scope.from,
      to: scope.to,
      openedByName: null,
      closedByName: null,
      openingCash: null,
      expectedCash: null,
      countedCash: null,
      cashDifference: null,
      unresolvedCount: 0,
    });
  }

  private invoiceScopeWhere(scope: ReportScope): Prisma.TaxInvoiceWhereInput {
    return scope.mode === 'businessDay'
      ? { businessDayId: scope.id as string }
      : { finalizedAt: { gte: scope.from, lte: scope.to } };
  }

  private paymentScopeWhere(scope: ReportScope): Prisma.PaymentReceiptWhereInput {
    return scope.mode === 'businessDay'
      ? { businessDayId: scope.id as string }
      : { receivedAt: { gte: scope.from, lte: scope.to } };
  }

  private cashSessionScopeWhere(scope: ReportScope): Prisma.CashSessionWhereInput {
    return scope.mode === 'businessDay'
      ? { businessDayId: scope.id as string }
      : { openedAt: { gte: scope.from, lte: scope.to } };
  }

  private ledgerScopeWhere(scope: ReportScope): Prisma.LedgerEntryWhereInput {
    return scope.mode === 'businessDay'
      ? { businessDayId: scope.id as string }
      : { createdAt: { gte: scope.from, lte: scope.to } };
  }

  private inventoryScopeWhere(scope: ReportScope): Prisma.InventoryStockMovementWhereInput {
    return { createdAt: { gte: scope.from, lte: scope.to } };
  }

  private cbmsScopeWhere(scope: ReportScope): Prisma.CbmsSyncLogWhereInput {
    return scope.mode === 'businessDay'
      ? { taxInvoice: { businessDayId: scope.id as string } }
      : { createdAt: { gte: scope.from, lte: scope.to } };
  }

  private pagination(query: ReportQuery, maxPageSize = 100) {
    return parsePagination(query, {
      defaultPageSize: 25,
      maxPage: 1_000_000,
      maxPageSize,
    });
  }

  private paginatedResponse<T>(
    items: T[],
    page: number,
    pageSize: number,
    total: number,
  ) {
    return buildPaginationMeta(
      { page, pageSize, total, itemCount: items.length },
      { emptyTotalPages: 0, clampPageToTotal: false },
    );
  }

  private previousScope(scope: ReportScope): ReportScope {
    const duration = Math.max(1, scope.to.getTime() - scope.from.getTime());
    const to = new Date(scope.from.getTime() - 1);
    const from = new Date(to.getTime() - duration);
    return {
      ...scope,
      mode: 'range',
      preset: 'custom',
      label: 'Previous Period',
      id: null,
      businessDate: null,
      status: null,
      openedAt: null,
      closedAt: null,
      from,
      to,
      openedByName: null,
      closedByName: null,
      openingCash: null,
      expectedCash: null,
      countedCash: null,
      cashDifference: null,
      unresolvedCount: 0,
    };
  }

  private percentChange(current: number, previous: number) {
    if (!Number.isFinite(previous) || previous === 0) return null;
    return ((current - previous) / Math.abs(previous)) * 100;
  }

  private localDateKey(value: Date, timezone: string) {
    const parts = this.zonedParts(value, timezone);
    return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  }

  private dailyBuckets(scope: ReportScope) {
    const start = this.localDayBoundary(scope.from, scope.timezone);
    const end = this.localDayBoundary(scope.to, scope.timezone);
    const buckets: Array<{ key: string; label: string }> = [];
    let cursor = start;
    for (let guard = 0; guard < 370 && cursor.getTime() <= end.getTime(); guard += 1) {
      const key = this.localDateKey(cursor, scope.timezone);
      const label = new Intl.DateTimeFormat('en-US', {
        timeZone: scope.timezone,
        month: 'short',
        day: 'numeric',
      }).format(cursor);
      buckets.push({ key, label });
      cursor = this.localDayBoundary(cursor, scope.timezone, 1);
    }
    return buckets;
  }

  async getContext(businessId: string, query: ReportQuery) {
    const outletId = this.clean(query.outletId);
    const requestedBusinessDayId = this.clean(query.businessDayId);
    const businessDays = await this.prisma.businessDay.findMany({
      where: { businessId, ...(outletId ? { outletId } : {}) },
      include: {
        outlet: {
          select: { id: true, name: true, code: true, timezone: true },
        },
      },
      orderBy: [{ businessDate: 'desc' }, { openedAt: 'desc' }],
      take: 90,
    });
    const currentBusinessDay = businessDays.find(
      (day) =>
        day.status === BusinessDayStatus.OPEN ||
        day.status === BusinessDayStatus.CLOSING,
    );
    const explicitlySelectedBusinessDay = requestedBusinessDayId
      ? businessDays.find((day) => day.id === requestedBusinessDayId) ?? null
      : null;
    const defaultScope = await this.resolveScope(businessId, query);
    const serializeDay = (day: (typeof businessDays)[number]) =>
      this.scopePayload(this.businessDayScope(day));

    return {
      currentBusinessDay: currentBusinessDay ? serializeDay(currentBusinessDay) : null,
      selectedBusinessDay: explicitlySelectedBusinessDay
        ? serializeDay(explicitlySelectedBusinessDay)
        : currentBusinessDay
          ? serializeDay(currentBusinessDay)
          : null,
      businessDays: businessDays.map(serializeDay),
      defaultScope: this.scopePayload(defaultScope),
      periodOptions: [
        { value: 'today', label: 'Today' },
        { value: 'yesterday', label: 'Yesterday' },
        { value: '7days', label: 'Last 7 Days' },
        { value: '30days', label: 'Last 30 Days' },
        { value: 'custom', label: 'Custom Date Range' },
      ],
      defaults: {
        pageSize: 25,
        timezone: defaultScope.timezone,
        range: defaultScope.mode === 'businessDay' ? 'businessDay' : defaultScope.preset,
      },
      message:
        defaultScope.mode === 'businessDay'
          ? 'Reports default to the active Business Day.'
          : 'Reports remain available without Day In and default to Last 30 Days.',
    };
  }

  async getOverview(businessId: string, query: ReportQuery, allowedKinds: readonly ReportKind[]) {
    const unavailable = new Set<ReportKind>();
    const read = async <T>(kind: ReportKind, load: () => Promise<T[]>): Promise<T[]> => {
      if (!allowedKinds.includes(kind)) return [];
      try { return await load(); } catch { unavailable.add(kind); return []; }
    };
    const scope = await this.resolveScope(businessId, query);
    const previousScope = this.previousScope(scope);
    // Existing reports controller requires business-wide payment permissions.
    // Calendar ranges are business-wide; day mode uses the authorized day/outlet.
    const refundActivity = allowedKinds.includes('payments')
      ? await readCombinedRefundActivity(this.prisma, businessId, scope.mode === 'businessDay'
        ? {businessDayIds: scope.id ? [scope.id] : [], ...(scope.outletId ? {outletId: scope.outletId} : {})}
        : {from: scope.from, to: scope.to}).catch(() => null)
      : null;
    const durableRefunds = refundActivity?.durableConfirmed ?? null;

    let [
      invoices,
      payments,
      cashSessions,
      cbmsLogs,
      ledgerAccounts,
      ledgerEntries,
      inventoryItems,
      inventoryBatches,
      inventoryMovements,
      previousInvoices,
      previousPayments,
      previousCashSessions,
    ] = await Promise.all([
      read('invoices', () => this.prisma.taxInvoice.findMany({
        where: { businessId, ...this.invoiceScopeWhere(scope) },
        select: {
          status: true,
          subtotal: true,
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
          grandTotal: true,
          finalizedAt: true,
        },
      })),
      read('payments', () => this.prisma.paymentReceipt.findMany({
        where: { businessId, ...this.paymentScopeWhere(scope) },
        select: {
          method: true,
          status: true,
          source: true,
          settlementStatus: true,
          amount: true,
          refundedAmount: true,
          receivedAt: true,
          parts: {
            select: {
              method: true,
              amount: true,
              settlementStatus: true,
            },
          },
        },
      })),
      read('cash', () => this.prisma.cashSession.findMany({
        where: { businessId, ...this.cashSessionScopeWhere(scope) },
        select: {
          status: true,
          openingCash: true,
          expectedCash: true,
          countedCash: true,
          cashIn: true,
          cashOut: true,
          difference: true,
        },
      })),
      read('cbms', () => this.prisma.cbmsSyncLog.findMany({
        where: { businessId, ...this.cbmsScopeWhere(scope) },
        select: { status: true },
      })),
      read('ledger', () => this.prisma.ledgerAccount.findMany({
        where: { businessId },
        select: { type: true, status: true, currentBalance: true },
      })),
      read('ledger', () => this.prisma.ledgerEntry.findMany({
        where: { businessId, ...this.ledgerScopeWhere(scope) },
        select: { debitAmount: true, creditAmount: true, isVoided: true },
      })),
      read('inventory', () => this.prisma.inventoryItem.findMany({
        where: { businessId, isTrashed: false },
        select: {
          id: true,
          isActive: true,
          batchTracking: true,
          currentStock: true,
          lowStockLimit: true,
          costPrice: true,
        },
      })),
      read('inventory', () => this.prisma.inventoryStockBatch.findMany({
        where: { businessId },
        select: {
          itemId: true,
          expiryDate: true,
          quantityRemaining: true,
          unitCost: true,
        },
      })),
      read('inventory', () => this.prisma.inventoryStockMovement.findMany({
        where: {
          businessId,
          ...this.inventoryScopeWhere(scope),
        },
        select: { quantity: true, totalCost: true, actionType: true },
      })),
      read('invoices', () => this.prisma.taxInvoice.findMany({
        where: { businessId, ...this.invoiceScopeWhere(previousScope) },
        select: { status: true, grandTotal: true },
      })),
      read('payments', () => this.prisma.paymentReceipt.findMany({
        where: { businessId, ...this.paymentScopeWhere(previousScope) },
        select: {
          method: true,
          status: true,
          source: true,
          settlementStatus: true,
          amount: true,
          refundedAmount: true,
          parts: {
            select: {
              method: true,
              amount: true,
              settlementStatus: true,
            },
          },
        },
      })),
      read('cash', () => this.prisma.cashSession.findMany({
        where: { businessId, ...this.cashSessionScopeWhere(previousScope) },
        select: { expectedCash: true },
      })),
    ]);

    // If one query in a provider fails, discard all partial results from it.
    if (unavailable.has('invoices')) { invoices = []; previousInvoices = []; }
    if (unavailable.has('payments')) { payments = []; previousPayments = []; }
    if (unavailable.has('cash')) { cashSessions = []; previousCashSessions = []; }
    if (unavailable.has('cbms')) cbmsLogs = [];
    if (unavailable.has('ledger')) { ledgerAccounts = []; ledgerEntries = []; }
    if (unavailable.has('inventory')) { inventoryItems = []; inventoryBatches = []; inventoryMovements = []; }
    const ready = (kind: ReportKind) => allowedKinds.includes(kind) && !unavailable.has(kind);

    const finalizedInvoices = invoices.filter(
      (invoice) => invoice.status === TaxInvoiceStatus.FINALIZED,
    );
    const voidedInvoices = invoices.filter(
      (invoice) => invoice.status === TaxInvoiceStatus.VOIDED,
    );
    const sales = finalizedInvoices.reduce(
      (acc, invoice) => {
        acc.subtotal += this.toNumber(invoice.subtotal);
        acc.taxable += this.toNumber(invoice.taxableAmount);
        acc.nonTaxable += this.toNumber(invoice.nonTaxableAmount);
        acc.vat += this.toNumber(invoice.vatAmount);
        acc.discount += this.toNumber(invoice.discountAmount);
        acc.total += this.toNumber(invoice.grandTotal);
        return acc;
      },
      { subtotal: 0, taxable: 0, nonTaxable: 0, vat: 0, discount: 0, total: 0 },
    );

    const paymentSummary = summarizeCanonicalPayments(payments);

    const cashSummary = cashSessions.reduce(
      (acc, session) => {
        acc.opening += this.toNumber(session.openingCash);
        acc.expected += this.toNumber(session.expectedCash);
        acc.counted += this.toNumber(session.countedCash);
        acc.cashIn += this.toNumber(session.cashIn);
        acc.cashOut += this.toNumber(session.cashOut);
        acc.difference += this.toNumber(session.difference);
        if (session.status === CashSessionStatus.Open) acc.open += 1;
        if (session.status === CashSessionStatus.Closed) acc.closed += 1;
        return acc;
      },
      {
        opening: 0,
        expected: 0,
        counted: 0,
        cashIn: 0,
        cashOut: 0,
        difference: 0,
        open: 0,
        closed: 0,
      },
    );
    const cbms = cbmsLogs.reduce(
      (acc, log) => {
        if (log.status === CbmsSyncStatus.PENDING) acc.pending += 1;
        if (log.status === CbmsSyncStatus.SUCCESS) acc.success += 1;
        if (log.status === CbmsSyncStatus.MANUALLY_VERIFIED) {
          acc.manuallyVerified += 1;
        }
        if (log.status === CbmsSyncStatus.FAILED) acc.failed += 1;
        if (log.status === CbmsSyncStatus.SKIPPED) acc.skipped += 1;
        return acc;
      },
      {
        pending: 0,
        success: 0,
        manuallyVerified: 0,
        failed: 0,
        skipped: 0,
      },
    );

    const ledger = ledgerAccounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        if (account.type === 'Supplier') acc.supplierPayable += balance;
        else acc.customerDue += balance;
        if (account.status === LedgerAccountStatus.Active) acc.active += 1;
        if (account.status === LedgerAccountStatus.Blocked) acc.blocked += 1;
        if (account.status === LedgerAccountStatus.Archived) acc.archived += 1;
        return acc;
      },
      { customerDue: 0, supplierPayable: 0, active: 0, blocked: 0, archived: 0 },
    );
    const ledgerPeriod = ledgerEntries.reduce(
      (acc, entry) => {
        if (entry.isVoided) {
          acc.voided += 1;
          return acc;
        }
        acc.debit += this.toNumber(entry.debitAmount);
        acc.credit += this.toNumber(entry.creditAmount);
        return acc;
      },
      { debit: 0, credit: 0, voided: 0 },
    );

    const inventory = inventoryItems.reduce(
      (acc, item) => {
        const stock = this.toNumber(item.currentStock);
        const limit = this.toNumber(item.lowStockLimit);
        if (item.isActive) acc.active += 1;
        if (stock <= limit) acc.low += 1;
        if (stock <= 0) acc.out += 1;
        return acc;
      },
      { active: 0, low: 0, out: 0 },
    );
    const inventoryValuation = calculateCanonicalInventoryStockValue(
      inventoryItems.map((item) => ({
        id: item.id,
        batchTracking: item.batchTracking,
        currentStock: item.currentStock,
        costPrice: item.costPrice,
      })),
      inventoryBatches,
    );
    const now = Date.now();
    const expiredBatches = inventoryBatches.filter(
      (batch) =>
        Boolean(batch.expiryDate) &&
        (batch.expiryDate?.getTime() ?? 0) < now &&
        this.toNumber(batch.quantityRemaining) > 0,
    ).length;
    const inventoryMovement = inventoryMovements.reduce(
      (acc, movement) => {
        acc.quantity += this.toNumber(movement.quantity);
        acc.value += this.toNumber(movement.totalCost);
        return acc;
      },
      { quantity: 0, value: 0 },
    );

    const previousSalesTotal = previousInvoices
      .filter((invoice) => invoice.status === TaxInvoiceStatus.FINALIZED)
      .reduce((sum, invoice) => sum + this.toNumber(invoice.grandTotal), 0);
    const previousPaymentsTotal = summarizeCanonicalPayments(
      previousPayments,
    ).total;
    const previousExpectedCash = previousCashSessions.reduce(
      (sum, session) => sum + this.toNumber(session.expectedCash),
      0,
    );

    const buckets = this.dailyBuckets(scope);
    const seriesMap = new Map(
      buckets.map((bucket) => [
        bucket.key,
        { bucket: bucket.key, label: bucket.label, sales: 0, payments: 0 },
      ]),
    );
    for (const invoice of finalizedInvoices) {
      if (!invoice.finalizedAt) continue;
      const key = this.localDateKey(invoice.finalizedAt, scope.timezone);
      const bucket = seriesMap.get(key);
      if (bucket) bucket.sales += this.toNumber(invoice.grandTotal);
    }
    for (const payment of payments) {
      if (!payment.receivedAt) continue;
      const key = this.localDateKey(payment.receivedAt, scope.timezone);
      const bucket = seriesMap.get(key);
      if (bucket) bucket.payments += canonicalPaymentCollectedAmount(payment);
    }

    const paymentMix = Object.values(PaymentMethod).map((method) => ({
      method,
      amount: this.money(paymentSummary.byMethod[method]?.amount ?? 0),
      count: paymentSummary.byMethod[method]?.count ?? 0,
    }));

    const alerts = [
      ...(scope.unresolvedCount > 0
        ? [
            {
              key: 'unresolved',
              tone: 'danger',
              label: 'Operational blockers',
              value: scope.unresolvedCount,
              message: 'Resolve open operational blockers before Day Out.',
            },
          ]
        : []),
      ...(voidedInvoices.length > 0
        ? [
            {
              key: 'voided',
              tone: 'attention',
              label: 'Voided invoices',
              value: voidedInvoices.length,
              message: 'Review fiscal void reasons and audit history.',
            },
          ]
        : []),
      ...(paymentSummary.pendingSettlement > 0
        ? [
            {
              key: 'settlement',
              tone: 'attention',
              label: 'Pending settlement',
              value: this.money(paymentSummary.pendingSettlement),
              message: 'E-Wallet, Card or Cheque receipts still require clearing.',
            },
          ]
        : []),
      ...(cbms.failed > 0
        ? [
            {
              key: 'cbms',
              tone: 'danger',
              label: 'CBMS failures',
              value: cbms.failed,
              message: 'Failed fiscal sync records require review.',
            },
          ]
        : []),
      ...(inventory.low > 0
        ? [
            {
              key: 'inventory',
              tone: 'attention',
              label: 'Low stock',
              value: inventory.low,
              message: 'Inventory items are at or below reorder level.',
            },
          ]
        : []),
    ];

    const result = {
      scope: this.scopePayload(scope),
      metrics: {
        sales: this.money(sales.total),
        invoices: finalizedInvoices.length,
        voidedInvoices: voidedInvoices.length,
        taxableAmount: this.money(sales.taxable),
        vatAmount: this.money(sales.vat),
        averageTicket: this.money(
          finalizedInvoices.length ? sales.total / finalizedInvoices.length : 0,
        ),
        payments: this.money(paymentSummary.total),
        receipts: paymentSummary.receiptCount,
        pendingSettlement: this.money(paymentSummary.pendingSettlement),
        expectedCash: this.money(cashSummary.expected),
        cashDifference: this.money(cashSummary.difference),
        openCashSessions: cashSummary.open,
        customerDue: this.money(ledger.customerDue),
        supplierPayable: this.money(ledger.supplierPayable),
        ledgerDebit: this.money(ledgerPeriod.debit),
        ledgerCredit: this.money(ledgerPeriod.credit),
        stockValue: this.money(inventoryValuation.value),
        valuationIncompleteItems: inventoryValuation.incompleteItemIds.length,
        activeItems: inventory.active,
        lowStockItems: inventory.low,
        outOfStockItems: inventory.out,
        expiredBatches,
        inventoryMovementQuantity: this.money(inventoryMovement.quantity),
        inventoryMovementValue: this.money(inventoryMovement.value),
        cbmsPending: cbms.pending,
        cbmsSuccess: cbms.success,
        cbmsManuallyVerified: cbms.manuallyVerified,
        cbmsFailed: cbms.failed,
        cbmsSkipped: cbms.skipped,
      },
      comparison: {
        salesPercent: this.percentChange(sales.total, previousSalesTotal),
        paymentsPercent: this.percentChange(paymentSummary.total, previousPaymentsTotal),
        expectedCashPercent: this.percentChange(cashSummary.expected, previousExpectedCash),
        previousFrom: previousScope.from.toISOString(),
        previousTo: previousScope.to.toISOString(),
      },
      series: Array.from(seriesMap.values()).map((entry) => ({
        ...entry,
        sales: this.money(entry.sales),
        payments: this.money(entry.payments),
      })),
      paymentMix,
      operations: {
        invoices: { finalized: finalizedInvoices.length, voided: voidedInvoices.length },
        payments: {
          received: paymentSummary.receiptCount,
          pendingAmount: this.money(paymentSummary.pendingSettlement),
        },
        cash: { open: cashSummary.open, closed: cashSummary.closed },
        ledger: { active: ledger.active, blocked: ledger.blocked },
        inventory: { low: inventory.low, out: inventory.out },
        cbms: {
          pending: cbms.pending,
          manuallyVerified: cbms.manuallyVerified,
          failed: cbms.failed,
        },
      },
      areas: [
        {
          key: 'invoices',
          label: 'Sales & Invoices',
          primary: this.money(sales.total),
          secondary: `${finalizedInvoices.length} finalized • ${voidedInvoices.length} voided`,
          status: voidedInvoices.length ? 'Review' : 'Clear',
          tone: voidedInvoices.length ? 'attention' : 'clear',
        },
        {
          key: 'payments',
          label: 'Payments',
          primary: this.money(paymentSummary.total),
          secondary: `${paymentSummary.receiptCount} active receipts • ${this.money(paymentSummary.pendingSettlement)} pending`,
          status: paymentSummary.pendingSettlement ? 'Settlement' : 'Clear',
          tone: paymentSummary.pendingSettlement ? 'attention' : 'clear',
        },
        {
          key: 'cash',
          label: 'Cash Drawer',
          primary: this.money(cashSummary.expected),
          secondary: `${cashSummary.open} open • ${cashSummary.closed} closed`,
          status: cashSummary.difference ? 'Difference' : 'Clear',
          tone: cashSummary.difference ? 'danger' : 'clear',
        },
        {
          key: 'ledger',
          label: 'Ledger',
          primary: this.money(ledger.customerDue + ledger.supplierPayable),
          secondary: `${ledger.active} active • ${ledger.blocked} blocked`,
          status: ledger.customerDue + ledger.supplierPayable > 0 ? 'Review' : 'Clear',
          tone: ledger.customerDue + ledger.supplierPayable > 0 ? 'attention' : 'clear',
        },
        {
          key: 'inventory',
          label: 'Inventory',
          primary: this.money(inventoryValuation.value),
          secondary: `${inventory.low} low • ${inventory.out} out`,
          status: inventory.low ? 'Attention' : 'Healthy',
          tone: inventory.low ? 'attention' : 'clear',
        },
        {
          key: 'cbms',
          label: 'Fiscal / CBMS',
          primary: `${cbms.pending} pending`,
          secondary: `${cbms.success} official • ${cbms.manuallyVerified} verified • ${cbms.failed} failed`,
          status: cbms.failed
            ? 'Failed'
            : cbms.pending
              ? 'Pending'
              : cbms.manuallyVerified
                ? 'Review evidence'
                : 'Clear',
          tone: cbms.failed || cbms.pending || cbms.manuallyVerified
            ? 'attention'
            : 'clear',
        },
      ],
      alerts,
      inventorySnapshotNote:
        'Inventory balances are the current stock snapshot; stock movements are scoped to the selected report period.',
      certificationNote:
        'IRD and CBMS figures are sourced from finalized invoices and sync logs. Formal certification remains subject to the authorized Nepal IRD process.',
    };
    const metricGroups: Record<ReportKind, readonly string[]> = {
      invoices: ['sales', 'invoices', 'voidedInvoices', 'taxableAmount', 'vatAmount', 'averageTicket'],
      payments: ['payments', 'receipts', 'pendingSettlement'],
      cash: ['expectedCash', 'cashDifference', 'openCashSessions'],
      ledger: ['customerDue', 'supplierPayable', 'ledgerDebit', 'ledgerCredit'],
      inventory: ['stockValue', 'valuationIncompleteItems', 'activeItems', 'lowStockItems', 'outOfStockItems', 'expiredBatches', 'inventoryMovementQuantity', 'inventoryMovementValue'],
      cbms: ['cbmsPending', 'cbmsSuccess', 'cbmsManuallyVerified', 'cbmsFailed', 'cbmsSkipped'],
    };
    const visibleMetrics = new Set(Object.keys(metricGroups).flatMap(key => ready(key as ReportKind) ? metricGroups[key as ReportKind] : []));
    return {
      ...result,
      metrics: Object.fromEntries(Object.entries(result.metrics).filter(([key]) => visibleMetrics.has(key))),
      operations: Object.fromEntries(Object.entries(result.operations).filter(([key]) => ready(key as ReportKind))),
      comparison: { ...result.comparison,
        salesPercent: ready('invoices') ? result.comparison.salesPercent : null,
        paymentsPercent: ready('payments') ? result.comparison.paymentsPercent : null,
        expectedCashPercent: ready('cash') ? result.comparison.expectedCashPercent : null,
      },
      series: ready('invoices') && ready('payments') ? result.series : [],
      paymentMix: ready('payments') ? result.paymentMix : [],
      areas: result.areas.filter(area => ready(area.key as ReportKind)),
      alerts: result.alerts.filter(alert => {
        const sources: Record<string, ReportKind> = { unresolved: 'cash', voided: 'invoices', settlement: 'payments', cbms: 'cbms', inventory: 'inventory' };
        return Boolean(sources[alert.key]) && ready(sources[alert.key]);
      }),
      ...(ready('payments') ? {durableRefunds, durableRefundsAvailable: durableRefunds !== null, refundActivity, refundActivityAvailable: refundActivity !== null} : {}),
      availableKinds: allowedKinds.filter(ready),
      unavailableKinds: Array.from(unavailable),
    };
  }

  async getRegister(
    businessId: string,
    kindValue: string,
    query: ReportQuery,
  ) {
    const kind = this.parseKind(kindValue);
    return this.getRegisterInternal(businessId, kind, query, 100);
  }

  private async getRegisterInternal(
    businessId: string,
    kind: ReportKind,
    query: ReportQuery,
    maxPageSize: number,
  ) {
    const scope = await this.resolveScope(businessId, query);
    const { page, pageSize, skip } = this.pagination(query, maxPageSize);

    if (kind === 'invoices') {
      return this.invoiceRegister(businessId, scope, query, page, pageSize, skip);
    }
    if (kind === 'payments') {
      return this.paymentRegister(businessId, scope, query, page, pageSize, skip);
    }
    if (kind === 'cash') {
      return this.cashRegister(businessId, scope, query, page, pageSize, skip);
    }
    if (kind === 'ledger') {
      return this.ledgerRegister(businessId, scope, query, page, pageSize, skip);
    }
    if (kind === 'inventory') {
      return this.inventoryRegister(businessId, scope, query, page, pageSize, skip);
    }
    return this.cbmsRegister(businessId, scope, query, page, pageSize, skip);
  }

  private async invoiceRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const status = this.clean(query.status);
    const where: Prisma.TaxInvoiceWhereInput = {
      businessId,
      ...this.invoiceScopeWhere(scope),
      ...(status && status !== 'All'
        ? { status: status as TaxInvoiceStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { invoiceCode: { contains: search, mode: 'insensitive' } },
              { customerName: { contains: search, mode: 'insensitive' } },
              { customerPhone: { contains: search, mode: 'insensitive' } },
              { customerPanOrVat: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const totalsWhere: Prisma.TaxInvoiceWhereInput =
      status && status !== 'All'
        ? where
        : { ...where, status: TaxInvoiceStatus.FINALIZED };
    const [items, total, totalsCount, aggregate, statuses] = await Promise.all([
      this.prisma.taxInvoice.findMany({
        where,
        orderBy: { finalizedAt: query.sort === 'oldest' ? 'asc' : 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.taxInvoice.count({ where }),
      this.prisma.taxInvoice.count({ where: totalsWhere }),
      this.prisma.taxInvoice.aggregate({
        where: totalsWhere,
        _sum: {
          grandTotal: true,
          taxableAmount: true,
          nonTaxableAmount: true,
          vatAmount: true,
          discountAmount: true,
        },
      }),
      this.prisma.taxInvoice.groupBy({
        by: ['status'],
        where: { businessId, ...this.invoiceScopeWhere(scope) },
        _count: { _all: true },
      }),
    ]);
    return {
      scope: this.scopePayload(scope),
      items: this.serialize(items),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: this.serialize({
        count: totalsCount,
        recordCount: total,
        grandTotal: aggregate._sum.grandTotal ?? new Prisma.Decimal(0),
        taxableAmount: aggregate._sum.taxableAmount ?? new Prisma.Decimal(0),
        nonTaxableAmount: aggregate._sum.nonTaxableAmount ?? new Prisma.Decimal(0),
        vatAmount: aggregate._sum.vatAmount ?? new Prisma.Decimal(0),
        discountAmount: aggregate._sum.discountAmount ?? new Prisma.Decimal(0),
      }),
      facets: {
        statuses: statuses.map((entry) => ({
          value: entry.status,
          count: entry._count._all,
        })),
      },
      filters: { search, status: status || 'All', sort: query.sort || 'newest' },
    };
  }

  private async paymentRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const method = this.clean(query.method);
    const status = this.clean(query.status);
    const settlement = this.clean(query.settlement);
    const where: Prisma.PaymentReceiptWhereInput = {
      businessId,
      ...this.paymentScopeWhere(scope),
      ...(method && method !== 'All' ? { method: method as PaymentMethod } : {}),
      ...(status && status !== 'All' ? { status: status as PaymentStatus } : {}),
      ...(settlement && settlement !== 'All'
        ? { settlementStatus: settlement as PaymentSettlementStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { receiptNumber: { contains: search, mode: 'insensitive' } },
              { sourceReference: { contains: search, mode: 'insensitive' } },
              { accountName: { contains: search, mode: 'insensitive' } },
              { referenceNumber: { contains: search, mode: 'insensitive' } },
              { receivedByName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total, totalPayments, methods, settlements, statuses] =
      await this.prisma.$transaction(async tx => Promise.all([
        tx.paymentReceipt.findMany({
          where,
          include: { parts: true, refundTransactions: receiptRefundPositionSelect },
          orderBy: { receivedAt: query.sort === 'oldest' ? 'asc' : 'desc' },
          skip,
          take: pageSize,
        }),
        tx.paymentReceipt.count({ where }),
        tx.paymentReceipt.findMany({
          where,
          select: {
            id: true, businessId: true, outletId: true, refundedAt: true,
            refundTransactions: receiptRefundPositionSelect,
            method: true,
            status: true,
            source: true,
            settlementStatus: true,
            amount: true,
            refundedAmount: true,
            parts: {
              select: {
                id: true,
                method: true,
                amount: true,
                settlementStatus: true,
              },
            },
          },
        }),
        tx.paymentReceipt.groupBy({
          by: ['method'],
          where: { businessId, ...this.paymentScopeWhere(scope) },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        tx.paymentReceipt.groupBy({
          by: ['settlementStatus'],
          where: { businessId, ...this.paymentScopeWhere(scope) },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        tx.paymentReceipt.groupBy({
          by: ['status'],
          where: { businessId, ...this.paymentScopeWhere(scope) },
          _count: { _all: true },
        }),
      ]), {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
    const paymentTotals = summarizeCanonicalPayments(totalPayments);
    const scopeRefundActivity = await readCombinedRefundActivity(this.prisma, businessId, scope.mode === 'businessDay'
      ? {businessDayIds: scope.id ? [scope.id] : [], ...(scope.outletId ? {outletId: scope.outletId} : {})}
      : {from: scope.from, to: scope.to}).catch(() => null);
    return {
      scopeRefundActivity,
      scopeRefundActivityAvailable: scopeRefundActivity !== null,
      scopeRefundActivityIgnoresReceiptFilters: true,
      scope: this.scopePayload(scope),
      items: this.serialize(items.map(({refundTransactions,...payment})=>({...payment,...receiptRefundPosition({...payment,refundTransactions})}))),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: this.serialize({
        lifetimeReceiptPosition: receiptRefundPositionSummary(totalPayments),
        count: paymentTotals.receiptCount,
        recordCount: total,
        total: paymentTotals.total,
        outgoing: paymentTotals.outgoing,
        refunded: paymentTotals.refunded,
        voided: paymentTotals.voided,
        pendingSettlement: paymentTotals.pendingSettlement,
        pendingSettlementCount: paymentTotals.pendingSettlementCount,
        byMethod: paymentTotals.byMethod,
        bySettlement: paymentTotals.bySettlement,
      }),
      facets: {
        methods: methods.map((entry) => ({
          value: entry.method,
          count: entry._count._all,
        })),
        settlements: settlements.map((entry) => ({
          value: entry.settlementStatus,
          count: entry._count._all,
        })),
        statuses: statuses.map((entry) => ({
          value: entry.status,
          count: entry._count._all,
        })),
      },
      filters: {
        search,
        method: method || 'All',
        status: status || 'All',
        settlement: settlement || 'All',
        sort: query.sort || 'newest',
      },
    };
  }

  private async cashRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const status = this.clean(query.status);
    const where: Prisma.CashSessionWhereInput = {
      businessId,
      ...this.cashSessionScopeWhere(scope),
      ...(status && status !== 'All'
        ? { status: status as CashSessionStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { sessionNumber: { contains: search, mode: 'insensitive' } },
              { terminalId: { contains: search, mode: 'insensitive' } },
              { openedByName: { contains: search, mode: 'insensitive' } },
              { closedByName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total, aggregate, statuses] = await Promise.all([
      this.prisma.cashSession.findMany({
        where,
        orderBy: { openedAt: query.sort === 'oldest' ? 'asc' : 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.cashSession.count({ where }),
      this.prisma.cashSession.aggregate({
        where,
        _sum: {
          openingCash: true,
          expectedCash: true,
          countedCash: true,
          cashIn: true,
          cashOut: true,
          difference: true,
        },
      }),
      this.prisma.cashSession.groupBy({
        by: ['status'],
        where: { businessId, ...this.cashSessionScopeWhere(scope) },
        _count: { _all: true },
      }),
    ]);
    return {
      scope: this.scopePayload(scope),
      items: this.serialize(items),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: this.serialize({
        count: total,
        openingCash: aggregate._sum.openingCash ?? new Prisma.Decimal(0),
        expectedCash: aggregate._sum.expectedCash ?? new Prisma.Decimal(0),
        countedCash: aggregate._sum.countedCash ?? new Prisma.Decimal(0),
        cashIn: aggregate._sum.cashIn ?? new Prisma.Decimal(0),
        cashOut: aggregate._sum.cashOut ?? new Prisma.Decimal(0),
        difference: aggregate._sum.difference ?? new Prisma.Decimal(0),
      }),
      facets: {
        statuses: statuses.map((entry) => ({
          value: entry.status,
          count: entry._count._all,
        })),
      },
      filters: { search, status: status || 'All', sort: query.sort || 'newest' },
    };
  }

  private async ledgerRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const kind = this.clean(query.entryKind);
    const direction = this.clean(query.direction);
    const voided = this.clean(query.voided);
    const where: Prisma.LedgerEntryWhereInput = {
      businessId,
      ...this.ledgerScopeWhere(scope),
      ...(kind && kind !== 'All' ? { kind: kind as any } : {}),
      ...(direction && direction !== 'All'
        ? { direction: direction as any }
        : {}),
      ...(voided === 'true' ? { isVoided: true } : {}),
      ...(voided === 'false' ? { isVoided: false } : {}),
      ...(search
        ? {
            OR: [
              { sourceReference: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { note: { contains: search, mode: 'insensitive' } },
              {
                account: {
                  is: {
                    OR: [
                      { name: { contains: search, mode: 'insensitive' } },
                      { code: { contains: search, mode: 'insensitive' } },
                      { phone: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };
    const totalsWhere: Prisma.LedgerEntryWhereInput =
      voided === 'true' || voided === 'false'
        ? where
        : { ...where, isVoided: false };
    const [items, total, totalsCount, aggregate, kinds, directions, accounts] =
      await Promise.all([
        this.prisma.ledgerEntry.findMany({
          where,
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                phone: true,
                type: true,
                status: true,
                currentBalance: true,
              },
            },
          },
          orderBy: { createdAt: query.sort === 'oldest' ? 'asc' : 'desc' },
          skip,
          take: pageSize,
        }),
        this.prisma.ledgerEntry.count({ where }),
        this.prisma.ledgerEntry.count({ where: totalsWhere }),
        this.prisma.ledgerEntry.aggregate({
          where: totalsWhere,
          _sum: { debitAmount: true, creditAmount: true },
        }),
        this.prisma.ledgerEntry.groupBy({
          by: ['kind'],
          where: { businessId, ...this.ledgerScopeWhere(scope) },
          _count: { _all: true },
        }),
        this.prisma.ledgerEntry.groupBy({
          by: ['direction'],
          where: { businessId, ...this.ledgerScopeWhere(scope) },
          _count: { _all: true },
        }),
        this.prisma.ledgerAccount.findMany({
          where: { businessId },
          select: { type: true, status: true, currentBalance: true },
        }),
      ]);
    const accountSummary = accounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        if (account.type === 'Supplier') acc.supplierPayable += balance;
        else acc.customerDue += balance;
        if (account.status === LedgerAccountStatus.Blocked) acc.blocked += 1;
        if (account.status === LedgerAccountStatus.Archived) acc.archived += 1;
        return acc;
      },
      { customerDue: 0, supplierPayable: 0, blocked: 0, archived: 0 },
    );
    return {
      scope: this.scopePayload(scope),
      items: this.serialize(items),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: this.serialize({
        count: totalsCount,
        recordCount: total,
        debit: aggregate._sum.debitAmount ?? new Prisma.Decimal(0),
        credit: aggregate._sum.creditAmount ?? new Prisma.Decimal(0),
        customerDue: accountSummary.customerDue,
        supplierPayable: accountSummary.supplierPayable,
        blockedAccounts: accountSummary.blocked,
        archivedAccounts: accountSummary.archived,
      }),
      facets: {
        kinds: kinds.map((entry) => ({ value: entry.kind, count: entry._count._all })),
        directions: directions.map((entry) => ({
          value: entry.direction,
          count: entry._count._all,
        })),
      },
      filters: {
        search,
        entryKind: kind || 'All',
        direction: direction || 'All',
        voided: voided || 'All',
        sort: query.sort || 'newest',
      },
    };
  }

  private async inventoryRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const actionType = this.clean(query.actionType);
    const where: Prisma.InventoryStockMovementWhereInput = {
      businessId,
      createdAt: { gte: scope.from, lte: scope.to },
      ...(actionType && actionType !== 'All' ? { actionType } : {}),
      ...(search
        ? {
            OR: [
              { actionType: { contains: search, mode: 'insensitive' } },
              { note: { contains: search, mode: 'insensitive' } },
              { referenceType: { contains: search, mode: 'insensitive' } },
              {
                item: {
                  is: {
                    OR: [
                      { name: { contains: search, mode: 'insensitive' } },
                      { unit: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total, aggregate, actions, inventoryItems, batches] =
      await Promise.all([
        this.prisma.inventoryStockMovement.findMany({
          where,
          include: {
            item: {
              select: {
                id: true,
                name: true,
                unit: true,
                section: true,
                currentStock: true,
                lowStockLimit: true,
                costPrice: true,
              },
            },
            batch: {
              select: { id: true, batchNo: true, expiryDate: true },
            },
          },
          orderBy: { createdAt: query.sort === 'oldest' ? 'asc' : 'desc' },
          skip,
          take: pageSize,
        }),
        this.prisma.inventoryStockMovement.count({ where }),
        this.prisma.inventoryStockMovement.aggregate({
          where,
          _sum: { quantity: true, totalCost: true },
        }),
        this.prisma.inventoryStockMovement.groupBy({
          by: ['actionType'],
          where: {
            businessId,
            ...this.inventoryScopeWhere(scope),
          },
          _count: { _all: true },
          _sum: { quantity: true, totalCost: true },
        }),
        this.prisma.inventoryItem.findMany({
          where: { businessId, isTrashed: false },
          select: {
            id: true,
            name: true,
            batchTracking: true,
            currentStock: true,
            lowStockLimit: true,
            costPrice: true,
            isActive: true,
          },
        }),
        this.prisma.inventoryStockBatch.findMany({
          where: { businessId },
          select: {
            itemId: true,
            expiryDate: true,
            quantityRemaining: true,
            unitCost: true,
          },
        }),
      ]);
    const stock = inventoryItems.reduce(
      (acc, item) => {
        const current = this.toNumber(item.currentStock);
        const limit = this.toNumber(item.lowStockLimit);
        if (item.isActive) acc.active += 1;
        if (current <= limit) acc.low += 1;
        if (current <= 0) acc.out += 1;
        return acc;
      },
      { active: 0, low: 0, out: 0 },
    );
    const stockValuation = calculateCanonicalInventoryStockValue(
      inventoryItems.map((item) => ({
        id: item.id,
        batchTracking: item.batchTracking,
        currentStock: item.currentStock,
        costPrice: item.costPrice,
      })),
      batches,
    );
    const now = Date.now();
    const expired = batches.filter(
      (batch) =>
        Boolean(batch.expiryDate) &&
        (batch.expiryDate?.getTime() ?? 0) < now &&
        this.toNumber(batch.quantityRemaining) > 0,
    ).length;
    return {
      scope: this.scopePayload(scope),
      items: this.serialize(items),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: this.serialize({
        count: total,
        movementQuantity: aggregate._sum.quantity ?? new Prisma.Decimal(0),
        movementValue: aggregate._sum.totalCost ?? new Prisma.Decimal(0),
        activeItems: stock.active,
        lowStockItems: stock.low,
        outOfStockItems: stock.out,
        stockValue: stockValuation.value,
        valuationIncompleteItems: stockValuation.incompleteItemIds.length,
        expiredBatches: expired,
      }),
      facets: {
        actionTypes: actions.map((entry) => ({
          value: entry.actionType,
          count: entry._count._all,
        })),
      },
      filters: {
        search,
        actionType: actionType || 'All',
        sort: query.sort || 'newest',
      },
      snapshotNote:
        `Stock balances are current and use actual batch cost or non-batch weighted-average cost. ${stockValuation.incompleteItemIds.length} item(s) have incomplete legacy cost evidence. Movement rows and movement totals use the selected report period.`,
    };
  }

  private async cbmsRegister(
    businessId: string,
    scope: ReportScope,
    query: ReportQuery,
    page: number,
    pageSize: number,
    skip: number,
  ) {
    const search = this.clean(query.search);
    const status = this.clean(query.status);
    const where: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      ...this.cbmsScopeWhere(scope),
      ...(status && status !== 'All'
        ? { status: status as CbmsSyncStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { lastError: { contains: search, mode: 'insensitive' } },
              {
                taxInvoice: {
                  is: {
                    OR: [
                      { invoiceCode: { contains: search, mode: 'insensitive' } },
                      { customerName: { contains: search, mode: 'insensitive' } },
                      { customerPhone: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [items, total, statuses] = await Promise.all([
      this.prisma.cbmsSyncLog.findMany({
        where,
        include: {
          taxInvoice: {
            select: {
              id: true,
              invoiceCode: true,
              invoiceNumber: true,
              status: true,
              grandTotal: true,
              vatAmount: true,
              finalizedAt: true,
              customerName: true,
              customerPhone: true,
            },
          },
        },
        orderBy: { createdAt: query.sort === 'oldest' ? 'asc' : 'desc' },
        skip,
        take: pageSize,
      }),
      this.prisma.cbmsSyncLog.count({ where }),
      this.prisma.cbmsSyncLog.groupBy({
        by: ['status'],
        where: { businessId, ...this.cbmsScopeWhere(scope) },
        _count: { _all: true },
      }),
    ]);
    const statusMap = Object.fromEntries(
      statuses.map((entry) => [entry.status, entry._count._all]),
    );
    return {
      scope: this.scopePayload(scope),
      items: this.serialize(items),
      pagination: this.paginatedResponse(items, page, pageSize, total),
      totals: {
        count: total,
        pending: statusMap[CbmsSyncStatus.PENDING] ?? 0,
        success: statusMap[CbmsSyncStatus.SUCCESS] ?? 0,
        manuallyVerified:
          statusMap[CbmsSyncStatus.MANUALLY_VERIFIED] ?? 0,
        failed: statusMap[CbmsSyncStatus.FAILED] ?? 0,
        skipped: statusMap[CbmsSyncStatus.SKIPPED] ?? 0,
      },
      facets: {
        statuses: statuses.map((entry) => ({
          value: entry.status,
          count: entry._count._all,
        })),
      },
      filters: { search, status: status || 'All', sort: query.sort || 'newest' },
    };
  }

  async getExport(businessId: string, kindValue: string, query: ReportQuery) {
    const kind = this.parseKind(kindValue);
    const report = await this.getRegisterInternal(
      businessId,
      kind,
      { ...query, page: '1', pageSize: '10000' },
      10_000,
    );
    const items = report.items as Array<Record<string, unknown>>;
    const columns = this.exportColumns(kind);
    const escape = (value: unknown) => {
      const serialized = value === null || value === undefined ? '' : String(value);
      const safe = typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(serialized) && !/^-?\d+(?:\.\d+)?$/.test(serialized) ? "'" + serialized : serialized;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const csv = [
      columns.map((column) => escape(column.label)).join(','),
      ...items.map((item) =>
        columns.map((column) => escape(column.value(item))).join(','),
      ),
    ].join('\r\n');
    const scope = report.scope as { businessDate?: string | null; preset?: string; from?: string } | null;
    const scopeKey = scope?.businessDate || scope?.preset || (scope?.from ? String(scope.from).slice(0, 10) : 'period');
    return {
      filename: `softzeno-${kind}-${scopeKey}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      csv,
      rowCount: items.length,
      truncated: report.pagination.total > items.length,
      scope: report.scope,
    };
  }

  private exportColumns(kind: ReportKind) {
    type ExportColumn = {
      label: string;
      value: (row: Record<string, unknown>) => unknown;
    };
    const nested = (row: Record<string, unknown>, key: string) =>
      row[key] && typeof row[key] === 'object'
        ? (row[key] as Record<string, unknown>)
        : {};
    const commonDate = (value: unknown) =>
      value ? new Date(String(value)).toISOString() : '';
    const map: Record<ReportKind, ExportColumn[]> = {
      invoices: [
        { label: 'Invoice', value: (row) => row.invoiceCode },
        { label: 'Status', value: (row) => row.status },
        { label: 'Customer', value: (row) => row.customerName },
        { label: 'Phone', value: (row) => row.customerPhone },
        { label: 'Taxable', value: (row) => row.taxableAmount },
        { label: 'VAT', value: (row) => row.vatAmount },
        { label: 'Grand Total', value: (row) => row.grandTotal },
        { label: 'Finalized At', value: (row) => commonDate(row.finalizedAt) },
      ],
      payments: [
        { label: 'Receipt', value: (row) => row.receiptNumber },
        { label: 'Method', value: (row) => this.paymentMethodLabel(row.method) },
        { label: 'Status', value: (row) => row.status },
        { label: 'Settlement', value: (row) => row.settlementStatus },
        { label: 'Account', value: (row) => row.accountName },
        { label: 'Original receipt amount', value: (row) => row.amount },
        { label: 'Lifetime recorded refunds', value: (row) => row.lifetimeRefundedAmount },
        { label: 'Lifetime net receipt amount', value: (row) => row.lifetimeNetReceiptAmount },
        { label: 'Lifetime refund basis', value: (row) => row.lifetimeRefundBasis },
        { label: 'Reference', value: (row) => row.referenceNumber },
        { label: 'Received At', value: (row) => commonDate(row.receivedAt) },
      ],
      cash: [
        { label: 'Session', value: (row) => row.sessionNumber },
        { label: 'Status', value: (row) => row.status },
        { label: 'Terminal', value: (row) => row.terminalId },
        { label: 'Opening', value: (row) => row.openingCash },
        { label: 'Expected', value: (row) => row.expectedCash },
        { label: 'Counted', value: (row) => row.countedCash },
        { label: 'Difference', value: (row) => row.difference },
        { label: 'Opened At', value: (row) => commonDate(row.openedAt) },
        { label: 'Closed At', value: (row) => commonDate(row.closedAt) },
      ],
      ledger: [
        { label: 'Account', value: (row) => nested(row, 'account').name },
        { label: 'Code', value: (row) => nested(row, 'account').code },
        { label: 'Kind', value: (row) => row.kind },
        { label: 'Direction', value: (row) => row.direction },
        { label: 'Debit', value: (row) => row.debitAmount },
        { label: 'Credit', value: (row) => row.creditAmount },
        { label: 'Reference', value: (row) => row.sourceReference },
        { label: 'Description', value: (row) => row.description },
        { label: 'Created At', value: (row) => commonDate(row.createdAt) },
      ],
      inventory: [
        { label: 'Item', value: (row) => nested(row, 'item').name },
        { label: 'Action', value: (row) => row.actionType },
        { label: 'Quantity', value: (row) => row.quantity },
        { label: 'Unit Cost', value: (row) => row.unitCost },
        { label: 'Total Cost', value: (row) => row.totalCost },
        { label: 'Stock Before', value: (row) => row.stockBefore },
        { label: 'Stock After', value: (row) => row.stockAfter },
        { label: 'Reference', value: (row) => row.referenceType },
        { label: 'Created At', value: (row) => commonDate(row.createdAt) },
      ],
      cbms: [
        { label: 'Invoice', value: (row) => nested(row, 'taxInvoice').invoiceCode },
        { label: 'Status', value: (row) => row.status },
        { label: 'Retry Count', value: (row) => row.retryCount },
        { label: 'Last Error', value: (row) => row.lastError },
        { label: 'Synced At', value: (row) => commonDate(row.syncedAt) },
        { label: 'Created At', value: (row) => commonDate(row.createdAt) },
      ],
    };
    return map[kind];
  }

  async getTaxInvoiceDetail(businessId: string, id: string, includeCbms = false) {
    const invoice = await this.prisma.taxInvoice.findFirst({
      where: { id, businessId },
      include: {
        items: true,
        cbmsSyncLogs: includeCbms ? { orderBy: { createdAt: 'desc' } } : false,
        printLogs: { orderBy: { printedAt: 'desc' } },
        fiscalYear: true,
        order: true,
      },
    });
    if (!invoice) throw new NotFoundException('Tax invoice not found');
    return this.serialize(invoice);
  }

  async getCashSessionDetail(businessId: string, id: string) {
    const session = await this.prisma.cashSession.findFirst({
      where: { id, businessId },
    });
    if (!session) throw new NotFoundException('Cash session not found');
    const [payments, movements] = await Promise.all([
      this.prisma.paymentReceipt.findMany({
        where: { businessId, cashSessionId: id },
        include: { parts: true },
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.cashMovement.findMany({
        where: { businessId, cashSessionId: id },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return this.serialize({ session, payments, movements });
  }

  // Legacy response adapters keep older pages and integrations operational.
  async getLegacyTaxInvoices(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'invoices', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      count: report.pagination.total,
      totals: report.totals,
      invoices: report.items,
      pagination: report.pagination,
      scope: report.scope,
    };
  }

  async getLegacyPaymentReceipts(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'payments', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      count: report.pagination.total,
      totals: report.totals,
      payments: report.items,
      pagination: report.pagination,
      scope: report.scope,
    };
  }

  async getLegacyCashSessions(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'cash', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      count: report.pagination.total,
      totals: report.totals,
      sessions: report.items,
      pagination: report.pagination,
      scope: report.scope,
    };
  }

  async getLegacyCbmsSyncLogs(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'cbms', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      counts: report.totals,
      logs: report.items,
      pagination: report.pagination,
      scope: report.scope,
    };
  }

  async getLegacyLedgerSummary(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'ledger', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      summary: report.totals,
      topAccounts: [],
      recentEntries: report.items,
      pagination: report.pagination,
      scope: report.scope,
    };
  }

  async getLegacyInventorySummary(businessId: string, query: ReportQuery) {
    const report = await this.getRegisterInternal(businessId, 'inventory', query, 500);
    return {
      range: report.scope
        ? { from: (report.scope as any).from, to: (report.scope as any).to }
        : null,
      summary: report.totals,
      lowStockItems: [],
      expiredBatches: [],
      recentMovements: report.items,
      pagination: report.pagination,
      scope: report.scope,
      snapshotNote: (report as any).snapshotNote,
    };
  }
}
