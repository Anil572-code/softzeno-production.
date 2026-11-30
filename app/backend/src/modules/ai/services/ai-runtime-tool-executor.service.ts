import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { AiToolsService, DateRange } from "./ai-tools.service";
import type { AiRuntimePlan } from "./ai-runtime-types";
import type { AiBusinessQuery } from "./ai-reasoning-types";
import {
  canonicalPaymentNetAmount,
  summarizeCanonicalPayments,
} from "../../../common/utils/payment-reporting.util";

const NEPAL_UTC_OFFSET_MINUTES = 5 * 60 + 45;

@Injectable()
export class AiRuntimeToolExecutorService {
  constructor(
    private readonly tools: AiToolsService,
    private readonly prisma: PrismaService,
  ) {}

  async execute(businessId: string, message: string, plan: AiRuntimePlan) {
    const tool = plan.tool;
    const effectiveMessage = this.enrichMessage(message, plan);

    switch (tool) {
      case "business_query":
        return this.getBusinessQuery(businessId, plan);
      case "sales_summary": {
        const range = this.getSmartDateRange(effectiveMessage, "sales");
        return this.tools.getSalesSummary(businessId, range);
      }
      case "top_selling_items": {
        const range = this.getSmartDateRange(effectiveMessage, "sales");
        return this.tools.getSalesSummary(businessId, range);
      }
      case "low_stock":
        return this.tools.getLowStock(businessId);
      case "cash_summary": {
        const range = this.getSmartDateRange(effectiveMessage, "cash");
        return this.tools.getCashSummary(businessId, range);
      }
      case "bill_search":
        return this.tools.searchBills(businessId, effectiveMessage);
      case "bill_summary":
        return this.getBillSummary(businessId, effectiveMessage);
      case "business_reasoning":
        return this.getBusinessReasoning(businessId, effectiveMessage);
      case "staff_activity": {
        const range = this.getSmartDateRange(effectiveMessage, "activity");
        return this.tools.getStaffActivity(businessId, range);
      }
      case "table_status":
        return this.tools.getTableStatus(businessId, effectiveMessage);
      case "table_detail":
        return this.tools.getTableDetail(businessId, effectiveMessage);
      case "table_bill_lookup":
        return this.tools.getTableBillLookup(businessId, effectiveMessage);
      case "order_lookup":
        return this.tools.getOrderLookup(businessId, effectiveMessage);
      case "order_summary":
        return this.getOrderSummary(businessId, effectiveMessage);
      case "floor_area_summary":
        return this.tools.getFloorAreaSummary(businessId, effectiveMessage);
      case "table_filter_summary":
        return this.getTableFilterSummary(businessId, effectiveMessage);
      case "floor_area_comparison":
        return this.getFloorAreaComparison(businessId, effectiveMessage);
      case "menu_summary":
        return this.tools.getMenuSummary(businessId, effectiveMessage);
      case "menu_category_summary":
        return this.tools.getMenuCategorySummary(businessId, effectiveMessage);
      case "inventory_item_lookup":
        return this.getInventoryItemLookup(
          businessId,
          plan.entities?.inventoryItemName || message,
        );
      case "inventory_summary":
        return this.getInventorySummary(businessId);
      case "inventory_restock_suggestion":
        return this.getInventoryRestockSuggestion(
          businessId,
          plan.entities?.inventoryItemName || message,
        );
      case "ledger_summary":
        return this.getLedgerSummary(businessId, effectiveMessage);
      case "ledger_due_summary":
        return this.getLedgerDueSummary(businessId, effectiveMessage);
      case "payment_status_lookup":
        return this.getPaymentStatusLookup(
          businessId,
          plan.entities?.tableName || effectiveMessage,
        );
      default:
        return null;
    }
  }

  private enrichMessage(message: string, plan: AiRuntimePlan) {
    const parts = [message];
    if (plan.entities?.tableName) parts.push(plan.entities.tableName);
    if (plan.entities?.areaName) parts.push(plan.entities.areaName);
    if (plan.entities?.menuCategoryName)
      parts.push(plan.entities.menuCategoryName);
    if (plan.entities?.inventoryItemName)
      parts.push(plan.entities.inventoryItemName);
    return parts.filter(Boolean).join(" ");
  }

  private toNumber(value: unknown) {
    const parsed = Number(value || 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private money(value: unknown) {
    return this.toNumber(value).toFixed(2);
  }

  private normalize(value: unknown) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private nepalNow() {
    const now = new Date();
    return new Date(now.getTime() + NEPAL_UTC_OFFSET_MINUTES * 60 * 1000);
  }

  private startOfNepalDate(year: number, monthIndex: number, day: number) {
    return new Date(
      Date.UTC(year, monthIndex, day, 0, 0, 0, 0) -
        NEPAL_UTC_OFFSET_MINUTES * 60 * 1000,
    );
  }

  private endOfNepalDate(year: number, monthIndex: number, day: number) {
    return new Date(
      Date.UTC(year, monthIndex, day + 1, 0, 0, 0, 0) -
        NEPAL_UTC_OFFSET_MINUTES * 60 * 1000 -
        1,
    );
  }

  private monthNames() {
    return [
      "january",
      "february",
      "march",
      "april",
      "may",
      "june",
      "july",
      "august",
      "september",
      "october",
      "november",
      "december",
    ];
  }

  private getSmartDateRange(
    message: string,
    purpose: "sales" | "cash" | "activity" | "bills" = "sales",
  ): DateRange {
    const text = this.normalize(message);
    const now = this.nepalNow();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();
    const currentDay = now.getUTCDate();

    if (
      /\b(this month|this months|this month's|current month|current month's)\b/.test(
        text,
      )
    ) {
      return {
        from: this.startOfNepalDate(currentYear, currentMonth, 1),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: "this month",
      };
    }

    if (
      /\b(last month|previous month|previous month's|last month's)\b/.test(text)
    ) {
      const previousMonthDate = new Date(
        Date.UTC(currentYear, currentMonth - 1, 1),
      );
      const previousYear = previousMonthDate.getUTCFullYear();
      const previousMonth = previousMonthDate.getUTCMonth();
      const lastDay = new Date(
        Date.UTC(previousYear, previousMonth + 1, 0),
      ).getUTCDate();
      return {
        from: this.startOfNepalDate(previousYear, previousMonth, 1),
        to: this.endOfNepalDate(previousYear, previousMonth, lastDay),
        label: "previous month",
      };
    }

    const monthNames = this.monthNames();
    const monthOnlyPattern = new RegExp(
      `\\b(${monthNames.join("|")})(?:\\s+(20\\d{2}))?\\b`,
      "i",
    );
    const monthOnly = monthOnlyPattern.exec(text);
    const hasDayNearMonth =
      /\b\d{1,2}(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(
        text,
      ) ||
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?\b/i.test(
        text,
      );
    if (monthOnly && !hasDayNearMonth) {
      const monthIndex = monthNames.indexOf(monthOnly[1].toLowerCase());
      const year = monthOnly[2] ? Number(monthOnly[2]) : currentYear;
      const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
      const toDay =
        year === currentYear && monthIndex === currentMonth
          ? currentDay
          : lastDay;
      return {
        from: this.startOfNepalDate(year, monthIndex, 1),
        to: this.endOfNepalDate(year, monthIndex, toDay),
        label: monthOnly[2] ? `${monthOnly[1]} ${year}` : monthOnly[1],
      };
    }

    if (
      /\b(till now|until now|up to now|so far|today so far|so far today)\b/.test(
        text,
      )
    ) {
      return {
        from: this.startOfNepalDate(currentYear, currentMonth, currentDay),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: "today so far",
      };
    }

    if (
      /\b(overall|lifetime|from start|from beginning|since beginning|all time)\b/.test(
        text,
      )
    ) {
      return {
        from: new Date(Date.UTC(1970, 0, 1)),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: "all time",
      };
    }

    return this.tools.getDateRangeFromMessage(message);
  }

  private extractStatusFilter(message: string) {
    const text = this.normalize(message);
    if (/\bbilled\b/.test(text)) return "BILLED";
    if (/\boccupied\b/.test(text)) return "OCCUPIED";
    if (/\breserved\b/.test(text)) return "RESERVED";
    if (/\b(free|available)\b/.test(text)) return "FREE";
    return null;
  }

  private async getBillSummary(businessId: string, message: string) {
    const range = this.getSmartDateRange(message, "bills");
    const wantsList =
      /\b(send|show|list|check|view|see|all|every|records|record)\b/i.test(
        message,
      );
    const where: any = {
      businessId,
      finalizedAt: { gte: range.from, lte: range.to },
    };

    const [aggregate, recent] = await Promise.all([
      (this.prisma as any).taxInvoice?.aggregate({
        where,
        _count: { _all: true },
        _sum: { grandTotal: true },
      }),
      (this.prisma as any).taxInvoice?.findMany({
        where,
        select: {
          invoiceCode: true,
          invoiceNumber: true,
          customerName: true,
          status: true,
          grandTotal: true,
          finalizedAt: true,
        },
        orderBy: { finalizedAt: "desc" },
        take: wantsList ? 20 : 8,
      }),
    ]);

    const rows = Array.isArray(recent) ? recent : [];
    return {
      label: range.label,
      count: aggregate?._count?._all || 0,
      grandTotal: this.money(aggregate?._sum?.grandTotal || 0),
      wantsList,
      shown: rows.length,
      rows: rows.map((row: any) => ({
        invoiceCode: row.invoiceCode || row.invoiceNumber || "Invoice",
        customerName: row.customerName || "Walk-in / not saved",
        status: row.status,
        grandTotal: this.money(row.grandTotal),
        finalizedAt: row.finalizedAt,
      })),
    };
  }

  private async getCorrectedBillSummary(businessId: string, message: string) {
    const text = this.normalize(message);
    const hasDate =
      /\b(today|yesterday|week|month|january|february|march|april|may|june|july|august|september|october|november|december|20\d{2}|till now|until now|all time|overall)\b/.test(
        text,
      );
    const now = this.nepalNow();
    const range = hasDate
      ? this.getSmartDateRange(message, "bills")
      : {
          from: new Date(Date.UTC(1970, 0, 1)),
          to: this.endOfNepalDate(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate(),
          ),
          label: "all time",
        };

    const creditWhere: any = {
      businessId,
      status: { not: "VOIDED" },
      issuedAt: { gte: range.from, lte: range.to },
    };
    const returnWhere: any = {
      businessId,
      status: { not: "VOIDED" },
      issuedAt: { gte: range.from, lte: range.to },
    };

    const [creditAggregate, returnAggregate, creditRows, returnRows] =
      await Promise.all([
        (this.prisma as any).creditNote?.aggregate({
          where: creditWhere,
          _count: { _all: true },
          _sum: {
            grandTotal: true,
            refundAmount: true,
            creditAdjustmentAmount: true,
          },
        }),
        (this.prisma as any).salesReturn?.aggregate({
          where: returnWhere,
          _count: { _all: true },
          _sum: {
            grandTotal: true,
            refundAmount: true,
            creditAdjustmentAmount: true,
          },
        }),
        (this.prisma as any).creditNote?.findMany({
          where: creditWhere,
          orderBy: { issuedAt: "desc" },
          take: 8,
          select: {
            creditNoteCode: true,
            sourceInvoiceCode: true,
            customerName: true,
            grandTotal: true,
            refundAmount: true,
            creditAdjustmentAmount: true,
            issuedAt: true,
            status: true,
          },
        }),
        (this.prisma as any).salesReturn?.findMany({
          where: returnWhere,
          orderBy: { issuedAt: "desc" },
          take: 8,
          select: {
            salesReturnCode: true,
            sourceInvoiceCode: true,
            customerName: true,
            grandTotal: true,
            refundAmount: true,
            creditAdjustmentAmount: true,
            issuedAt: true,
            status: true,
          },
        }),
      ]);

    const creditCount = creditAggregate?._count?._all || 0;
    const returnCount = returnAggregate?._count?._all || 0;
    const creditNotes = (Array.isArray(creditRows) ? creditRows : []).map(
      (row: any) => ({
        type: "Credit Note",
        code: row.creditNoteCode,
        sourceInvoiceCode: row.sourceInvoiceCode,
        customerName: row.customerName || "Walk-in / not saved",
        grandTotal: this.money(row.grandTotal),
        refundAmount: this.money(row.refundAmount),
        creditAdjustmentAmount: this.money(row.creditAdjustmentAmount),
        status: row.status,
        issuedAt: row.issuedAt,
      }),
    );
    const salesReturns = (Array.isArray(returnRows) ? returnRows : []).map(
      (row: any) => ({
        type: "Sales Return",
        code: row.salesReturnCode,
        sourceInvoiceCode: row.sourceInvoiceCode,
        customerName: row.customerName || "Walk-in / not saved",
        grandTotal: this.money(row.grandTotal),
        refundAmount: this.money(row.refundAmount),
        creditAdjustmentAmount: this.money(row.creditAdjustmentAmount),
        status: row.status,
        issuedAt: row.issuedAt,
      }),
    );

    return {
      label: range.label,
      creditNoteCount: creditCount,
      salesReturnCount: returnCount,
      totalCorrections: creditCount + returnCount,
      creditNoteValue: this.money(creditAggregate?._sum?.grandTotal || 0),
      salesReturnValue: this.money(returnAggregate?._sum?.grandTotal || 0),
      rows: [...creditNotes, ...salesReturns].slice(0, 10),
    };
  }

  private async getBusinessReasoning(businessId: string, message: string) {
    const text = this.normalize(message);
    const now = this.nepalNow();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();
    const currentDay = now.getUTCDate();
    const todayRange: DateRange = {
      from: this.startOfNepalDate(currentYear, currentMonth, currentDay),
      to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
      label: "today",
    };
    const yesterdayDate = new Date(
      Date.UTC(currentYear, currentMonth, currentDay - 1),
    );
    const yesterdayRange: DateRange = {
      from: this.startOfNepalDate(
        yesterdayDate.getUTCFullYear(),
        yesterdayDate.getUTCMonth(),
        yesterdayDate.getUTCDate(),
      ),
      to: this.endOfNepalDate(
        yesterdayDate.getUTCFullYear(),
        yesterdayDate.getUTCMonth(),
        yesterdayDate.getUTCDate(),
      ),
      label: "yesterday",
    };
    const thisWeekRange = this.getSmartDateRange("this week", "sales");
    const previousWeekRange = this.getSmartDateRange("previous week", "sales");
    const thisMonthRange = this.getSmartDateRange("this month", "sales");

    const [today, yesterday, thisWeek, previousWeek, thisMonth, lowStock] =
      await Promise.all([
        this.tools.getSalesSummary(businessId, todayRange),
        this.tools.getSalesSummary(businessId, yesterdayRange),
        this.tools.getSalesSummary(businessId, thisWeekRange),
        this.tools.getSalesSummary(businessId, previousWeekRange),
        this.tools.getSalesSummary(businessId, thisMonthRange),
        this.tools.getLowStock(businessId, 20),
      ]);

    const topItems =
      Array.isArray(thisMonth?.topItems) && thisMonth.topItems.length
        ? thisMonth.topItems
        : [];
    const lowStockNames = new Set(
      (Array.isArray(lowStock) ? lowStock : []).map((item: any) =>
        this.normalize(item.name),
      ),
    );
    const safeTopItem =
      topItems.find(
        (item: any) => !lowStockNames.has(this.normalize(item.name)),
      ) ||
      topItems[0] ||
      null;
    const todayTotal = this.toNumber(today?.grandTotal);
    const yesterdayTotal = this.toNumber(yesterday?.grandTotal);
    const thisWeekTotal = this.toNumber(thisWeek?.grandTotal);
    const previousWeekTotal = this.toNumber(previousWeek?.grandTotal);

    return {
      questionType: /\b(promote|promotion|tomorrow|suggest|recommend)\b/.test(
        text,
      )
        ? "promotion"
        : /\b(why|down|decrease|drop|going down|reason)\b/.test(text)
          ? "sales_down"
          : "improve_sales",
      today,
      yesterday,
      thisWeek,
      previousWeek,
      thisMonth,
      lowStock: Array.isArray(lowStock) ? lowStock : [],
      recommendation: safeTopItem,
      trend: {
        todayTotal,
        yesterdayTotal,
        todayVsYesterday: todayTotal - yesterdayTotal,
        thisWeekTotal,
        previousWeekTotal,
        weekVsPreviousWeek: thisWeekTotal - previousWeekTotal,
      },
      note: "This reasoning uses finalized invoices and low-stock data only. It does not yet include footfall, weather, campaign data, or customer feedback.",
    };
  }

  private async getOrderSummary(businessId: string, message: string) {
    const text = this.normalize(message);
    const isTakeaway = /\b(takeaway|take away|take-away)\b/.test(text);
    const activeStatuses = ["OPEN", "SENT_TO_KITCHEN", "BILLED"];
    const todayRange = this.getSmartDateRange("today", "bills");
    const baseWhere: any = { businessId };
    if (isTakeaway) baseWhere.tableId = null;

    const [totalCount, activeCount, todayCount, recent] = await Promise.all([
      (this.prisma as any).order?.count({ where: baseWhere }),
      (this.prisma as any).order?.count({
        where: { ...baseWhere, status: { in: activeStatuses } },
      }),
      (this.prisma as any).order?.count({
        where: {
          ...baseWhere,
          createdAt: { gte: todayRange.from, lte: todayRange.to },
        },
      }),
      (this.prisma as any).order?.findMany({
        where: baseWhere,
        include: { table: { include: { area: true } }, taxInvoice: true },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
    ]);

    return {
      scope: isTakeaway ? "take-away" : "orders",
      totalCount: totalCount || 0,
      activeCount: activeCount || 0,
      todayCount: todayCount || 0,
      recent: (Array.isArray(recent) ? recent : []).map((order: any) => ({
        code: `#${order.orderNumber}`,
        status: order.status,
        tableName: order.table?.name || "Take-away",
        areaName: order.table?.area?.name || null,
        invoiceCode: order.taxInvoice?.invoiceCode || null,
        updatedAt: order.updatedAt,
      })),
      note: isTakeaway
        ? "Take-away orders are detected as orders without a table link."
        : null,
    };
  }

  private async getTableFilterSummary(businessId: string, message: string) {
    const status = this.extractStatusFilter(message);
    const areaName = await this.resolveAreaName(businessId, message);
    const where: any = { businessId };
    if (status) where.status = { equals: status, mode: "insensitive" };
    if (areaName) {
      const area = await (this.prisma as any).floorArea?.findFirst({
        where: { businessId, name: { equals: areaName, mode: "insensitive" } },
        select: { id: true, name: true },
      });
      if (area?.id) where.areaId = area.id;
    }

    const rows = await (this.prisma as any).restaurantTable?.findMany({
      where,
      include: { area: true },
      orderBy: [{ area: { sortOrder: "asc" } }, { name: "asc" }],
      take: 500,
    });
    const tables = Array.isArray(rows) ? rows : [];
    return {
      status,
      areaName,
      count: tables.length,
      tables: tables.map((table: any) => ({
        name: table.name,
        status: table.status,
        areaName: table.area?.name || "No area",
        seats: this.toNumber(table.seats || table.capacity),
      })),
    };
  }

  private async getFloorAreaComparison(businessId: string, message: string) {
    const metric = this.comparisonMetric(message);
    const areas = await (this.prisma as any).floorArea?.findMany({
      where: { businessId },
      include: { tables: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      take: 200,
    });
    const rows = (Array.isArray(areas) ? areas : []).map((area: any) => {
      const tables = Array.isArray(area.tables) ? area.tables : [];
      const free = tables.filter(
        (table: any) => String(table.status).toUpperCase() === "FREE",
      ).length;
      const occupied = tables.filter(
        (table: any) => String(table.status).toUpperCase() === "OCCUPIED",
      ).length;
      const billed = tables.filter(
        (table: any) => String(table.status).toUpperCase() === "BILLED",
      ).length;
      const reserved = tables.filter(
        (table: any) => String(table.status).toUpperCase() === "RESERVED",
      ).length;
      const seats = tables.reduce(
        (sum: number, table: any) =>
          sum + this.toNumber(table.seats || table.capacity),
        0,
      );
      return {
        name: area.name,
        tableCount: tables.length,
        seats,
        free,
        occupied,
        billed,
        reserved,
        isActive: area.isActive,
      };
    });
    const sorted = [...rows].sort(
      (a: any, b: any) => this.toNumber(b[metric]) - this.toNumber(a[metric]),
    );
    return { metric, winner: sorted[0] || null, areas: sorted };
  }

  private comparisonMetric(message: string) {
    const text = this.normalize(message);
    if (/\bseat|seats|capacity\b/.test(text)) return "seats";
    if (/\bfree|available\b/.test(text)) return "free";
    if (/\boccupied\b/.test(text)) return "occupied";
    if (/\bbilled\b/.test(text)) return "billed";
    if (/\breserved\b/.test(text)) return "reserved";
    return "tableCount";
  }

  private async resolveAreaName(businessId: string, message: string) {
    const text = this.normalize(message);
    const areas = await (this.prisma as any).floorArea?.findMany({
      where: { businessId },
      select: { name: true },
      take: 200,
    });
    const names = (areas || []).map((area: any) => String(area.name || ""));
    return (
      names.find((name: string) => text.includes(this.normalize(name))) || null
    );
  }

  private async getInventoryItemLookup(businessId: string, itemName: string) {
    const cleanName = String(itemName || "")
      .replace(/\b(stock|stocks|inventory|details?|information)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanName) return { found: false, itemName };

    const include = {
      category: true,
      itemType: true,
      location: true,
      supplier: true,
      stockBatches: { orderBy: { createdAt: "desc" }, take: 5 },
    };

    let item = await (this.prisma as any).inventoryItem?.findFirst({
      where: {
        businessId,
        isTrashed: false,
        name: { equals: cleanName, mode: "insensitive" },
      },
      include,
    });

    if (!item) {
      const candidates = await (this.prisma as any).inventoryItem?.findMany({
        where: {
          businessId,
          isTrashed: false,
          name: { contains: cleanName, mode: "insensitive" },
        },
        select: { name: true },
        orderBy: { name: "asc" },
        take: 10,
      });

      if (Array.isArray(candidates) && candidates.length > 1) {
        return {
          found: false,
          ambiguous: true,
          itemName: cleanName,
          candidates: candidates.map((candidate: any) => candidate.name),
        };
      }

      if (Array.isArray(candidates) && candidates.length === 1) {
        item = await (this.prisma as any).inventoryItem?.findFirst({
          where: {
            businessId,
            isTrashed: false,
            name: {
              equals: candidates[0].name,
              mode: "insensitive",
            },
          },
          include,
        });
      }
    }

    if (!item) return { found: false, itemName: cleanName };
    return {
      found: true,
      item: {
        name: item.name,
        section: item.section,
        unit: item.unit,
        currentStock: this.toNumber(item.currentStock),
        lowStockLimit: this.toNumber(item.lowStockLimit),
        costPrice: this.toNumber(item.costPrice),
        categoryName: item.category?.name || null,
        locationName: item.location?.name || null,
        supplierName: item.supplier?.name || null,
        isActive: item.isActive,
        batchCount: Array.isArray(item.stockBatches)
          ? item.stockBatches.length
          : 0,
        batches: (item.stockBatches || []).map((batch: any) => ({
          batchNo: batch.batchNo || "No batch no",
          quantityRemaining: this.toNumber(batch.quantityRemaining),
          expiryDate: batch.expiryDate || null,
        })),
      },
    };
  }

  private async getInventorySummary(businessId: string) {
    const rows = await (this.prisma as any).inventoryItem?.findMany({
      where: { businessId, isTrashed: false },
      orderBy: { name: "asc" },
      take: 1000,
    });
    const items = Array.isArray(rows) ? rows : [];
    return {
      totalItems: items.length,
      activeItems: items.filter((item: any) => item.isActive).length,
      inactiveItems: items.filter((item: any) => !item.isActive).length,
      lowStockItems: items.filter(
        (item: any) =>
          this.toNumber(item.currentStock) <= this.toNumber(item.lowStockLimit),
      ).length,
      zeroStockItems: items.filter(
        (item: any) => this.toNumber(item.currentStock) <= 0,
      ).length,
      topItems: items.slice(0, 20).map((item: any) => ({
        name: item.name,
        currentStock: this.toNumber(item.currentStock),
        unit: item.unit,
        lowStockLimit: this.toNumber(item.lowStockLimit),
      })),
    };
  }

  private async getInventoryRestockSuggestion(
    businessId: string,
    itemName: string,
  ) {
    const lookup = await this.getInventoryItemLookup(businessId, itemName);
    if (!lookup?.found) return { found: false, itemName };
    const item = lookup.item;
    if (!item) return { found: false, itemName };
    const currentStock = this.toNumber(item.currentStock);
    const lowStockLimit = this.toNumber(item.lowStockLimit);
    const minimumToLowLimit = Math.max(0, lowStockLimit - currentStock);
    const saferTarget =
      lowStockLimit > 0 ? lowStockLimit * 2 : currentStock + 1;
    const suggestedAdd = Math.max(
      minimumToLowLimit,
      saferTarget - currentStock,
    );
    return {
      found: true,
      item,
      currentStock,
      lowStockLimit,
      minimumToLowLimit,
      saferTarget,
      suggestedAdd,
      note: "This is a stock guidance estimate from current stock and low-stock limit only. It does not use future reservations or daily usage forecasting yet.",
    };
  }

  private async getLedgerSummary(businessId: string, message: string) {
    const text = this.normalize(message);
    const wantsList =
      /\b(show|list|display|view|get|all accounts|account list|all ledger)\b/.test(
        text,
      );
    const typeFilter = /\bstaff\b/.test(text)
      ? "Staff"
      : /\bsupplier\b/.test(text)
        ? "Supplier"
        : /\bcustomer\b/.test(text)
          ? "Customer"
          : null;
    const where: any = { businessId };
    if (typeFilter) where.type = typeFilter;
    const rows = await (this.prisma as any).ledgerAccount?.findMany({
      where,
      orderBy: [{ status: "asc" }, { type: "asc" }, { name: "asc" }],
      take: wantsList ? 200 : 1000,
    });
    const accounts = Array.isArray(rows) ? rows : [];
    const byStatus = this.groupCount(accounts, "status");
    const byType = this.groupCount(accounts, "type");
    const nonZero = accounts.filter(
      (account: any) =>
        Math.abs(this.toNumber(account.currentBalance)) > 0.0001,
    );
    return {
      wantsList,
      typeFilter,
      totalAccounts: accounts.length,
      activeAccounts: accounts.filter(
        (account: any) => String(account.status) === "Active",
      ).length,
      blockedAccounts: accounts.filter(
        (account: any) => String(account.status) === "Blocked",
      ).length,
      archivedAccounts: accounts.filter(
        (account: any) => String(account.status) === "Archived",
      ).length,
      nonZeroBalanceAccounts: nonZero.length,
      byStatus,
      byType,
      accounts: wantsList
        ? accounts.slice(0, 30).map((account: any) => ({
            code: account.code,
            name: account.name,
            type: account.type,
            status: account.status,
            currentBalance: this.toNumber(account.currentBalance),
            phone: account.phone || null,
          }))
        : [],
    };
  }

  private async getLedgerDueSummary(businessId: string, message: string) {
    const text = this.normalize(message);
    const highestOnly = /\b(highest|largest|most|maximum|max)\b/.test(text);
    const typeFilter = /\bstaff\b/.test(text)
      ? "Staff"
      : /\bsupplier\b/.test(text)
        ? "Supplier"
        : /\bcustomer|credit holder|credit\b/.test(text)
          ? "Customer"
          : null;
    const where: any = { businessId, status: { not: "Archived" } };
    if (typeFilter) where.type = typeFilter;
    const rows = await (this.prisma as any).ledgerAccount?.findMany({
      where,
      orderBy: [{ currentBalance: "desc" }, { name: "asc" }],
      take: 100,
    });
    const accounts = (Array.isArray(rows) ? rows : []).filter(
      (account: any) =>
        Math.abs(this.toNumber(account.currentBalance)) > 0.0001,
    );
    return {
      typeFilter,
      count: accounts.length,
      highestOnly,
      totalBalance: accounts.reduce(
        (sum: number, account: any) =>
          sum + this.toNumber(account.currentBalance),
        0,
      ),
      accounts: accounts.slice(0, 20).map((account: any) => ({
        code: account.code,
        name: account.name,
        type: account.type,
        status: account.status,
        currentBalance: this.toNumber(account.currentBalance),
        phone: account.phone || null,
        nextFollowUpDate: account.nextFollowUpDate || null,
      })),
      note: "Ledger balance direction depends on account type and your accounting rule. This list shows non-zero balances that need review or settlement.",
    };
  }

  private groupCount(rows: any[], field: string) {
    return rows.reduce((acc: Record<string, number>, row: any) => {
      const key = String(row?.[field] || "Unknown");
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
  }

  private async getPaymentStatusLookup(
    businessId: string,
    tableOrMessage: string,
  ) {
    const tableToken = this.extractTableToken(tableOrMessage);
    if (!tableToken) return { found: false, reason: "NO_TABLE", tableToken };

    const table = await (this.prisma as any).restaurantTable?.findFirst({
      where: { businessId, name: { equals: tableToken, mode: "insensitive" } },
      include: {
        area: true,
        orders: {
          where: { status: { in: ["OPEN", "SENT_TO_KITCHEN", "BILLED"] } },
          orderBy: { updatedAt: "desc" },
          take: 1,
          include: { taxInvoice: true },
        },
      },
    });
    if (!table) return { found: false, reason: "TABLE_NOT_FOUND", tableToken };

    const order = table.orders?.[0] || null;
    if (!order)
      return {
        found: true,
        tableName: table.name,
        areaName: table.area?.name || "No area",
        order: null,
        payments: [],
      };

    const invoice = order.taxInvoice || null;
    const payments = await (this.prisma as any).paymentReceipt?.findMany({
      where: {
        businessId,
        OR: [
          { orderId: order.id },
          ...(invoice?.id ? [{ taxInvoiceId: invoice.id }] : []),
        ],
        status: { not: "Voided" },
      },
      orderBy: { receivedAt: "desc" },
      take: 20,
      include: {
        parts: true,
      },
    });
    const paymentRows = payments || [];
    const paymentReporting = summarizeCanonicalPayments(paymentRows);
    const posSettlementRows = paymentRows.filter((payment: any) => {
      const source = String(payment.source ?? "")
        .trim()
        .toLowerCase()
        .replace(/[\s_-]+/g, "");
      return ![
        "ledgercollection",
        "supplierpayment",
        "staffsettlement",
      ].includes(source);
    });
    const settlementCoveredTotal = posSettlementRows.reduce(
      (sum: number, payment: any) =>
        sum + canonicalPaymentNetAmount(payment),
      0,
    );
    const paidTotal = paymentReporting.collected;
    const creditTotal = paymentReporting.creditTracked;
    const creditCollectedTotal = paymentReporting.creditCollected;
    const fiscalTotal = invoice ? this.toNumber(invoice.grandTotal) : 0;
    const customerPayable = invoice
      ? this.toNumber(invoice.customerPayableAmount ?? invoice.grandTotal)
      : 0;
    const customerRelief = invoice
      ? this.toNumber(invoice.customerReliefAmount ?? 0)
      : 0;
    return {
      found: true,
      tableName: table.name,
      areaName: table.area?.name || "No area",
      order: {
        orderNumber: order.orderNumber,
        status: order.status,
        invoiceCode: invoice?.invoiceCode || null,
        invoiceStatus: invoice?.status || null,
        grandTotal: fiscalTotal,
        fiscalTotal,
        customerPayable,
        customerRelief,
      },
      paidTotal,
      collectedTotal: paidTotal,
      creditTotal,
      creditCollectedTotal,
      settlementCoveredTotal,
      balance:
        customerPayable > 0
          ? Math.max(0, customerPayable - settlementCoveredTotal)
          : 0,
      paymentCount: paymentRows.length,
      payments: paymentRows.map((payment: any) => ({
        receiptNumber: payment.receiptNumber,
        source: payment.source,
        method: payment.method,
        amount: this.toNumber(payment.amount),
        receivedAmount: this.toNumber(payment.receivedAmount ?? 0),
        creditAmount: Array.isArray(payment.parts)
          ? payment.parts
              .filter((part: any) => String(part.method) === "Credit")
              .reduce(
                (sum: number, part: any) => sum + this.toNumber(part.amount),
                0,
              )
          : String(payment.method) === "Credit"
            ? this.toNumber(payment.amount)
            : 0,
        status: payment.status,
        settlementStatus: payment.settlementStatus,
        receivedAt: payment.receivedAt,
      })),
    };
  }

  private async getBusinessQuery(businessId: string, plan: AiRuntimePlan) {
    const query = plan.metadata?.businessQuery as AiBusinessQuery | undefined;
    if (!query) {
      return {
        answersQuestion: false,
        error: "Missing canonical business query.",
      };
    }

    switch (query.domain) {
      case "ORDERS":
        return this.queryOrders(businessId, query);
      case "ORDER_ITEMS":
        return this.queryOrderItems(businessId, query);
      case "BILLS":
        return this.queryBills(businessId, query);
      case "LEDGER":
        return this.queryLedgerAccounts(businessId, query);
      case "IRD":
        return this.queryFiscalRecords(businessId, query);
      default:
        return {
          answersQuestion: false,
          error: `Unsupported query domain ${String(query.domain)}`,
        };
    }
  }

  private queryDateRange(query: AiBusinessQuery, purpose: "sales" | "bills") {
    const reference = query.filters.dateReference;
    if (!reference) {
      return {
        from: new Date(Date.UTC(1970, 0, 1)),
        to: new Date(Date.UTC(2999, 11, 31, 23, 59, 59, 999)),
        label: "all time",
      };
    }
    return this.getSmartDateRange(reference, purpose);
  }

  private async queryOrders(businessId: string, query: AiBusinessQuery) {
    const range = this.queryDateRange(query, "bills");
    const where: any = { businessId };
    if (query.filters.dateReference) {
      where.createdAt = { gte: range.from, lte: range.to };
    }
    if (query.filters.statuses?.length) {
      where.status = { in: query.filters.statuses };
    }

    const orderBy = {
      createdAt: query.sort?.direction === "ASC" ? "asc" : "desc",
    };
    const select = {
      orderNumber: true,
      status: true,
      customerName: true,
      createdAt: true,
      table: { select: { name: true } },
      taxInvoice: { select: { invoiceCode: true, grandTotal: true } },
    };

    if (query.operation === "COUNT") {
      const [count, latest] = await Promise.all([
        (this.prisma as any).order?.count({ where }),
        (this.prisma as any).order?.findFirst({
          where,
          orderBy: { createdAt: "desc" },
          select,
        }),
      ]);
      return {
        answersQuestion: true,
        kind: "ORDER_COUNT",
        query,
        label: range.label,
        count: Number(count || 0),
        record: latest ? this.cleanBusinessOrder(latest) : null,
      };
    }

    if (query.operation === "DETAIL" || query.operation === "RANK") {
      const record = await (this.prisma as any).order?.findFirst({
        where,
        orderBy,
        select,
      });
      return {
        answersQuestion: true,
        kind: "ORDER_DETAIL",
        query,
        label: range.label,
        record: record ? this.cleanBusinessOrder(record) : null,
      };
    }

    const [count, rows] = await Promise.all([
      (this.prisma as any).order?.count({ where }),
      (this.prisma as any).order?.findMany({
        where,
        orderBy,
        take: Math.max(1, Math.min(50, query.limit || 20)),
        select,
      }),
    ]);
    return {
      answersQuestion: true,
      kind: "ORDER_LIST",
      query,
      label: range.label,
      count: Number(count || 0),
      shown: Array.isArray(rows) ? rows.length : 0,
      rows: (Array.isArray(rows) ? rows : []).map((row: any) =>
        this.cleanBusinessOrder(row),
      ),
    };
  }

  private cleanBusinessOrder(row: any) {
    return {
      code: `#${row.orderNumber}`,
      status: row.status,
      tableName: row.table?.name || "Take-away",
      customerName: row.customerName || "Walk-in / not saved",
      createdAt: row.createdAt,
      invoiceCode: row.taxInvoice?.invoiceCode || null,
      amount: this.money(row.taxInvoice?.grandTotal || 0),
    };
  }

  private async queryOrderItems(businessId: string, query: AiBusinessQuery) {
    const range = this.queryDateRange(query, "sales");
    const invoiceWhere: any = { businessId, status: "FINALIZED" };
    if (query.filters.dateReference) {
      invoiceWhere.finalizedAt = { gte: range.from, lte: range.to };
    }
    const orderBy = {
      taxInvoice: {
        finalizedAt: query.sort?.direction === "DESC" ? "desc" : "asc",
      },
    };
    const select = {
      itemName: true,
      quantity: true,
      totalPrice: true,
      createdAt: true,
      taxInvoice: {
        select: {
          invoiceCode: true,
          finalizedAt: true,
          order: { select: { orderNumber: true } },
        },
      },
    };
    const where = { taxInvoice: { is: invoiceWhere } };

    if (query.operation === "COUNT") {
      const count = await (this.prisma as any).taxInvoiceItem?.count({ where });
      return {
        answersQuestion: true,
        kind: "ORDER_ITEM_COUNT",
        query,
        label: range.label,
        count: Number(count || 0),
      };
    }

    if (query.operation === "DETAIL" || query.operation === "RANK") {
      const row = await (this.prisma as any).taxInvoiceItem?.findFirst({
        where,
        orderBy,
        select,
      });
      return {
        answersQuestion: true,
        kind: "ORDER_ITEM_DETAIL",
        query,
        label: range.label,
        record: row
          ? {
              itemName: row.itemName,
              quantity: row.quantity,
              amount: this.money(row.totalPrice),
              soldAt: row.taxInvoice?.finalizedAt || row.createdAt,
              invoiceCode: row.taxInvoice?.invoiceCode || null,
              orderCode: row.taxInvoice?.order?.orderNumber
                ? `#${row.taxInvoice.order.orderNumber}`
                : null,
            }
          : null,
      };
    }

    const [count, rows] = await Promise.all([
      (this.prisma as any).taxInvoiceItem?.count({ where }),
      (this.prisma as any).taxInvoiceItem?.findMany({
        where,
        orderBy,
        take: Math.max(1, Math.min(50, query.limit || 20)),
        select,
      }),
    ]);
    return {
      answersQuestion: true,
      kind: "ORDER_ITEM_LIST",
      query,
      label: range.label,
      count: Number(count || 0),
      shown: Array.isArray(rows) ? rows.length : 0,
      rows: (Array.isArray(rows) ? rows : []).map((row: any) => ({
        itemName: row.itemName,
        quantity: row.quantity,
        amount: this.money(row.totalPrice),
        soldAt: row.taxInvoice?.finalizedAt || row.createdAt,
        invoiceCode: row.taxInvoice?.invoiceCode || null,
      })),
    };
  }

  private async queryBills(businessId: string, query: AiBusinessQuery) {
    if (query.filters.corrected) {
      const corrected = await this.getCorrectedBillSummary(
        businessId,
        query.filters.dateReference || "today",
      );
      return {
        answersQuestion: true,
        kind: "CORRECTED_BILL_QUERY",
        query,
        count: Number(corrected.totalCorrections || 0),
        ...corrected,
        rows: corrected.rows || [],
      };
    }

    const range = this.queryDateRange(query, "bills");
    const where: any = {
      businessId,
      finalizedAt: { gte: range.from, lte: range.to },
    };
    if (query.filters.statuses?.length) {
      where.status = { in: query.filters.statuses };
    }
    const orderBy = {
      finalizedAt: query.sort?.direction === "ASC" ? "asc" : "desc",
    };
    const select = {
      invoiceCode: true,
      status: true,
      customerName: true,
      grandTotal: true,
      vatAmount: true,
      finalizedAt: true,
    };

    if (query.operation === "COUNT") {
      const [aggregate, latest] = await Promise.all([
        (this.prisma as any).taxInvoice?.aggregate({
          where,
          _count: { _all: true },
          _sum: { grandTotal: true },
        }),
        (this.prisma as any).taxInvoice?.findFirst({
          where,
          orderBy: { finalizedAt: "desc" },
          select,
        }),
      ]);
      return {
        answersQuestion: true,
        kind: "BILL_COUNT",
        query,
        label: range.label,
        count: Number(aggregate?._count?._all || 0),
        grandTotal: this.money(aggregate?._sum?.grandTotal || 0),
        record: latest ? this.cleanBusinessBill(latest) : null,
      };
    }

    if (query.operation === "DETAIL" || query.operation === "RANK") {
      const row = await (this.prisma as any).taxInvoice?.findFirst({
        where,
        orderBy,
        select,
      });
      return {
        answersQuestion: true,
        kind: "BILL_DETAIL",
        query,
        label: range.label,
        record: row ? this.cleanBusinessBill(row) : null,
      };
    }

    const [aggregate, rows] = await Promise.all([
      (this.prisma as any).taxInvoice?.aggregate({
        where,
        _count: { _all: true },
        _sum: { grandTotal: true },
      }),
      (this.prisma as any).taxInvoice?.findMany({
        where,
        orderBy,
        take: Math.max(1, Math.min(50, query.limit || 20)),
        select,
      }),
    ]);
    return {
      answersQuestion: true,
      kind: "BILL_LIST",
      query,
      label: range.label,
      count: Number(aggregate?._count?._all || 0),
      grandTotal: this.money(aggregate?._sum?.grandTotal || 0),
      rows: (Array.isArray(rows) ? rows : []).map((row: any) =>
        this.cleanBusinessBill(row),
      ),
    };
  }

  private cleanBusinessBill(row: any) {
    return {
      invoiceCode: row.invoiceCode,
      status: row.status,
      customerName: row.customerName || "Walk-in / not saved",
      grandTotal: this.money(row.grandTotal),
      vatAmount: this.money(row.vatAmount),
      finalizedAt: row.finalizedAt,
    };
  }

  private async queryLedgerAccounts(
    businessId: string,
    query: AiBusinessQuery,
  ) {
    const where: any = { businessId };
    if (query.filters.accountType === "CUSTOMER") where.type = "Customer";
    if (query.filters.accountType === "SUPPLIER") where.type = "Supplier";
    if (query.filters.statuses?.length)
      where.status = { in: query.filters.statuses };
    const select = {
      code: true,
      name: true,
      type: true,
      status: true,
      currentBalance: true,
      phone: true,
      createdAt: true,
    };

    if (query.operation === "COUNT") {
      const [count, active, archived, nonZero] = await Promise.all([
        (this.prisma as any).ledgerAccount?.count({ where }),
        (this.prisma as any).ledgerAccount?.count({
          where: { ...where, status: "Active" },
        }),
        (this.prisma as any).ledgerAccount?.count({
          where: { ...where, status: "Archived" },
        }),
        (this.prisma as any).ledgerAccount?.count({
          where: { ...where, currentBalance: { not: 0 } },
        }),
      ]);
      return {
        answersQuestion: true,
        kind: "LEDGER_COUNT",
        query,
        count: Number(count || 0),
        activeCount: Number(active || 0),
        archivedCount: Number(archived || 0),
        nonZeroCount: Number(nonZero || 0),
      };
    }

    if (query.operation === "RANK" || query.operation === "DETAIL") {
      const row = await (this.prisma as any).ledgerAccount?.findFirst({
        where,
        orderBy:
          query.sort?.field === "currentBalance"
            ? {
                currentBalance: query.sort.direction === "ASC" ? "asc" : "desc",
              }
            : { createdAt: query.sort?.direction === "ASC" ? "asc" : "desc" },
        select,
      });
      return {
        answersQuestion: true,
        kind: "LEDGER_DETAIL",
        query,
        record: row ? this.cleanLedgerAccount(row) : null,
      };
    }

    const [count, rows] = await Promise.all([
      (this.prisma as any).ledgerAccount?.count({ where }),
      (this.prisma as any).ledgerAccount?.findMany({
        where,
        orderBy: { name: "asc" },
        take: Math.max(1, Math.min(50, query.limit || 30)),
        select,
      }),
    ]);
    return {
      answersQuestion: true,
      kind: "LEDGER_LIST",
      query,
      count: Number(count || 0),
      shown: Array.isArray(rows) ? rows.length : 0,
      rows: (Array.isArray(rows) ? rows : []).map((row: any) =>
        this.cleanLedgerAccount(row),
      ),
    };
  }

  private cleanLedgerAccount(row: any) {
    return {
      code: row.code,
      name: row.name,
      type: row.type,
      status: row.status,
      currentBalance: this.money(row.currentBalance),
      phone: row.phone || null,
      createdAt: row.createdAt,
    };
  }

  private async queryFiscalRecords(businessId: string, query: AiBusinessQuery) {
    const range = this.queryDateRange(query, "bills");
    const where = {
      businessId,
      status: "FINALIZED",
      finalizedAt: { gte: range.from, lte: range.to },
    };
    const aggregate = await (this.prisma as any).taxInvoice?.aggregate({
      where,
      _count: { _all: true },
      _sum: {
        taxableAmount: true,
        nonTaxableAmount: true,
        vatAmount: true,
        grandTotal: true,
      },
    });
    return {
      answersQuestion: true,
      kind: "FISCAL_SUMMARY",
      query,
      label: range.label,
      count: Number(aggregate?._count?._all || 0),
      invoiceCount: Number(aggregate?._count?._all || 0),
      taxableAmount: this.money(aggregate?._sum?.taxableAmount || 0),
      nonTaxableAmount: this.money(aggregate?._sum?.nonTaxableAmount || 0),
      vatAmount: this.money(aggregate?._sum?.vatAmount || 0),
      grandTotal: this.money(aggregate?._sum?.grandTotal || 0),
    };
  }

  private extractTableToken(message: string) {
    const text = String(message || "")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
    const match = /\b([A-Z]{1,3})[-\s]?(\d{1,3})\b/.exec(text);
    return match ? `${match[1]}-${match[2]}` : null;
  }
}
