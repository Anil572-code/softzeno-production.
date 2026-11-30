import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import {
  BusinessDayStatus,
  OrderItemStatus,
  OrderStatus,
  Prisma,
  ProductionExceptionStatus,
  ProductionTicketStatus,
  TaxInvoiceStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { BusinessDaysService } from "../../business-days/services/business-days.service";
import { TablesService } from "../../tables/services/tables.service";
import { readCombinedRefundActivity } from "../../../common/utils/durable-refund-reporting.util";
import { summarizeCanonicalPayments } from "../../../common/utils/payment-reporting.util";
import { calculateCanonicalInventoryStockValue } from "../../../common/utils/inventory-costing.util";

type DashboardUser = {
  id?: string;
  businessId?: string;
  role?: string;
  email?: string;
};

type DashboardOptions = {
  outletId?: string;
  terminalId?: string;
};

type DashboardSalesTrendRange = "7d" | "30d" | "12m";

type DashboardSalesTrendOptions = DashboardOptions & {
  range?: string;
};

type InventorySummaryRow = {
  activeItems: bigint | number;
  lowStockItems: bigint | number;
  outOfStockItems: bigint | number;
};

type InventoryAttentionRow = {
  id: string;
  name: string;
  section: string;
  unit: string;
  currentStock: Prisma.Decimal | number | string;
  lowStockLimit: Prisma.Decimal | number | string;
};

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly businessDaysService: BusinessDaysService,
    private readonly tablesService: TablesService,
  ) {}

  async getSalesTrend(
    user: DashboardUser,
    options: DashboardSalesTrendOptions = {},
  ) {
    const businessId = String(user.businessId || "").trim();
    if (!businessId) {
      throw new ForbiddenException("Business context is required.");
    }

    const range = this.normalizeSalesTrendRange(options.range);
    const operationContext = await this.businessDaysService.getCurrentBusinessDay(
      user,
      {
        outletId: options.outletId,
        terminalId: options.terminalId,
      },
    );

    const outlet = operationContext.outlet;
    const resolvedBusinessDate =
      operationContext.operationContext.resolvedBusinessDate;
    const resolvedDate = this.businessDateToDate(resolvedBusinessDate);
    const scopedBusinessDay =
      operationContext.businessDay ||
      (await this.prisma.businessDay.findFirst({
        where: {
          businessId,
          outletId: outlet.id,
          businessDate: resolvedDate,
        },
        orderBy: [{ openedAt: "desc" }, { createdAt: "desc" }],
      }));
    const scopeBusinessDate = scopedBusinessDay
      ? this.dateKey(scopedBusinessDay.businessDate)
      : resolvedBusinessDate;

    const definition = this.salesTrendDefinition(range, scopeBusinessDate);
    const allBusinessDays = await this.prisma.businessDay.findMany({
      where: {
        businessId,
        outletId: outlet.id,
        businessDate: {
          gte: this.businessDateToDate(definition.previousStart),
          lte: this.businessDateToDate(definition.currentEnd),
        },
      },
      select: { id: true, businessDate: true },
      orderBy: [{ businessDate: "asc" }, { id: "asc" }],
    });

    const currentDays = allBusinessDays.filter((day) => {
      const key = this.dateKey(day.businessDate);
      return key >= definition.currentStart && key <= definition.currentEnd;
    });
    const previousDays = allBusinessDays.filter((day) => {
      const key = this.dateKey(day.businessDate);
      return key >= definition.previousStart && key <= definition.previousEnd;
    });
    const currentDayIds = currentDays.map((day) => day.id);
    const previousDayIds = previousDays.map((day) => day.id);

    const emptyInvoiceAggregate = {
      _count: { _all: 0 },
      _sum: {
        grandTotal: null,
        vatAmount: null,
        discountAmount: null,
      },
    };

    const [
      currentInvoiceSummary,
      previousInvoiceSummary,
      currentInvoiceGroups,
      currentPaymentRows,
    ] = await Promise.all([
      currentDayIds.length
        ? this.prisma.taxInvoice.aggregate({
            where: {
              businessId,
              businessDayId: { in: currentDayIds },
              status: TaxInvoiceStatus.FINALIZED,
            },
            _count: { _all: true },
            _sum: {
              grandTotal: true,
              vatAmount: true,
              discountAmount: true,
            },
          })
        : Promise.resolve(emptyInvoiceAggregate),
      previousDayIds.length
        ? this.prisma.taxInvoice.aggregate({
            where: {
              businessId,
              businessDayId: { in: previousDayIds },
              status: TaxInvoiceStatus.FINALIZED,
            },
            _count: { _all: true },
            _sum: {
              grandTotal: true,
              vatAmount: true,
              discountAmount: true,
            },
          })
        : Promise.resolve(emptyInvoiceAggregate),
      currentDayIds.length
        ? this.prisma.taxInvoice.groupBy({
            by: ["businessDayId"],
            where: {
              businessId,
              businessDayId: { in: currentDayIds },
              status: TaxInvoiceStatus.FINALIZED,
            },
            _count: { _all: true },
            _sum: { grandTotal: true },
          })
        : Promise.resolve([]),
      currentDayIds.length
        ? this.prisma.paymentReceipt.findMany({
            where: {
              businessId,
              businessDayId: { in: currentDayIds },
            },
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
          })
        : Promise.resolve([]),
    ]);

    const currentNetSales = this.number(currentInvoiceSummary._sum.grandTotal);
    const currentBillCount = currentInvoiceSummary._count._all;
    const previousNetSales = this.number(previousInvoiceSummary._sum.grandTotal);
    const previousBillCount = previousInvoiceSummary._count._all;
    const payments = summarizeCanonicalPayments(currentPaymentRows);
    const refundActivity = await readCombinedRefundActivity(this.prisma, businessId, {businessDayIds: currentDayIds, outletId: outlet.id});
    const durableRefunds = refundActivity.durableConfirmed;
    const points = this.buildSalesTrendPoints(
      definition,
      currentDays,
      currentInvoiceGroups,
    );

    return {
      generatedAt: new Date().toISOString(),
      range,
      scope: {
        outletId: outlet.id,
        outletName: outlet.name,
        businessDate: scopeBusinessDate,
        timezone: operationContext.operationContext.timezone,
      },
      currentPeriod: {
        startDate: definition.currentStart,
        endDate: definition.currentEnd,
        netSales: this.round(currentNetSales),
        billCount: currentBillCount,
        averageTicket:
          currentBillCount > 0 ? this.round(currentNetSales / currentBillCount) : 0,
        durableRefunds,
        refundActivity,
        cash: payments.cash,
        nonCash: payments.nonCash,
        collected: payments.collected,
        vatAmount: this.round(this.number(currentInvoiceSummary._sum.vatAmount)),
        discountAmount: this.round(
          this.number(currentInvoiceSummary._sum.discountAmount),
        ),
      },
      previousPeriod: {
        startDate: definition.previousStart,
        endDate: definition.previousEnd,
        netSales: this.round(previousNetSales),
        billCount: previousBillCount,
      },
      changePercent:
        previousNetSales > 0
          ? this.round(
              ((currentNetSales - previousNetSales) / previousNetSales) * 100,
              1,
            )
          : null,
      points,
    };
  }

  async getOverview(user: DashboardUser, options: DashboardOptions = {}) {
    const businessId = String(user.businessId || "").trim();
    if (!businessId) {
      throw new ForbiddenException("Business context is required.");
    }

    const operationContext = await this.businessDaysService.getCurrentBusinessDay(
      user,
      {
        outletId: options.outletId,
        terminalId: options.terminalId,
      },
    );

    const outlet = operationContext.outlet;
    const resolvedBusinessDate =
      operationContext.operationContext.resolvedBusinessDate;
    const resolvedDate = this.businessDateToDate(resolvedBusinessDate);

    const scopedBusinessDay =
      operationContext.businessDay ||
      (await this.prisma.businessDay.findFirst({
        where: {
          businessId,
          outletId: outlet.id,
          businessDate: resolvedDate,
        },
        orderBy: [{ openedAt: "desc" }, { createdAt: "desc" }],
      }));

    const scopeBusinessDate = scopedBusinessDay
      ? this.dateKey(scopedBusinessDay.businessDate)
      : resolvedBusinessDate;
    const scopeDayId = scopedBusinessDay?.id || null;
    const queryDayId = scopeDayId || "__softzeno_no_business_day__";

    const weekDateKeys = Array.from({ length: 7 }, (_, index) =>
      this.addDays(scopeBusinessDate, index - 6),
    );
    const weekDateValues = weekDateKeys.map((dateKey) =>
      this.businessDateToDate(dateKey),
    );

    const weekBusinessDays = await this.prisma.businessDay.findMany({
      where: {
        businessId,
        outletId: outlet.id,
        businessDate: { in: weekDateValues },
      },
      select: { id: true, businessDate: true },
    });
    const weekDayIds = weekBusinessDays.map((day) => day.id);
    const expiryThreshold = new Date();
    expiryThreshold.setDate(expiryThreshold.getDate() + 30);

    const [
      invoiceSummary,
      weeklyInvoiceGroups,
      paymentRows,
      orderGroups,
      recentOrders,
      productionGroups,
      pendingExceptions,
      currentCashSession,
      tableStatuses,
      inventorySummaryRows,
      inventoryValuationItems,
      inventoryValuationBatches,
      inventoryAttentionRows,
      expiryAlerts,
      expiredBatches,
      topItems,
    ] = await Promise.all([
      this.prisma.taxInvoice.aggregate({
        where: {
          businessId,
          businessDayId: queryDayId,
          status: TaxInvoiceStatus.FINALIZED,
        },
        _count: { _all: true },
        _sum: {
          grandTotal: true,
          vatAmount: true,
          discountAmount: true,
        },
      }),
      weekDayIds.length
        ? this.prisma.taxInvoice.groupBy({
            by: ["businessDayId"],
            where: {
              businessId,
              businessDayId: { in: weekDayIds },
              status: TaxInvoiceStatus.FINALIZED,
            },
            _count: { _all: true },
            _sum: { grandTotal: true },
          })
        : Promise.resolve([]),
      this.prisma.paymentReceipt.findMany({
        where: { businessId, businessDayId: queryDayId },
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
      }),
      this.prisma.order.groupBy({
        by: ["status"],
        where: { businessId, businessDayId: queryDayId },
        _count: { _all: true },
      }),
      this.prisma.order.findMany({
        where: { businessId, businessDayId: queryDayId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 6,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          customerName: true,
          customerPhone: true,
          createdAt: true,
          updatedAt: true,
          table: { select: { id: true, name: true } },
          items: { select: { totalPrice: true, status: true } },
        },
      }),
      this.prisma.productionTicket.groupBy({
        by: ["status"],
        where: { businessId, businessDayId: queryDayId },
        _count: { _all: true },
      }),
      this.prisma.productionException.count({
        where: {
          businessId,
          businessDayId: queryDayId,
          status: ProductionExceptionStatus.PENDING_FRONT_DESK,
        },
      }),
      this.prisma.cashSession.findFirst({
        where: {
          businessId,
          businessDayId: queryDayId,
          outletId: outlet.id,
          ...(options.terminalId ? { terminalId: options.terminalId } : {}),
        },
        orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      }),
      this.tablesService.getLiveStatuses(businessId, outlet.id),
      this.prisma.$queryRaw<InventorySummaryRow[]>(Prisma.sql`
        SELECT
          COUNT(*)::bigint AS "activeItems",
          COUNT(*) FILTER (
            WHERE "currentStock" > 0
              AND "currentStock" <= "lowStockLimit"
          )::bigint AS "lowStockItems",
          COUNT(*) FILTER (
            WHERE "currentStock" <= 0
          )::bigint AS "outOfStockItems"
        FROM "InventoryItem"
        WHERE "businessId" = ${businessId}
          AND "isActive" = true
          AND "isTrashed" = false
      `),
      this.prisma.inventoryItem.findMany({
        where: { businessId, isActive: true, isTrashed: false },
        select: {
          id: true,
          batchTracking: true,
          currentStock: true,
          costPrice: true,
        },
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
          quantityRemaining: { gt: 0 },
          item: { isActive: true, isTrashed: false },
        },
        select: {
          itemId: true,
          quantityRemaining: true,
          unitCost: true,
        },
      }),
      this.prisma.$queryRaw<InventoryAttentionRow[]>(Prisma.sql`
        SELECT
          "id",
          "name",
          "section"::text AS "section",
          "unit",
          "currentStock",
          "lowStockLimit"
        FROM "InventoryItem"
        WHERE "businessId" = ${businessId}
          AND "isActive" = true
          AND "isTrashed" = false
          AND "currentStock" <= "lowStockLimit"
        ORDER BY
          CASE WHEN "currentStock" <= 0 THEN 0 ELSE 1 END ASC,
          ("lowStockLimit" - "currentStock") DESC,
          "name" ASC,
          "id" ASC
        LIMIT 5
      `),
      this.prisma.inventoryStockBatch.count({
        where: {
          businessId,
          quantityRemaining: { gt: 0 },
          expiryDate: { gte: new Date(), lte: expiryThreshold },
          item: { isActive: true, isTrashed: false },
        },
      }),
      this.prisma.inventoryStockBatch.count({
        where: {
          businessId,
          quantityRemaining: { gt: 0 },
          expiryDate: { lt: new Date() },
          item: { isActive: true, isTrashed: false },
        },
      }),
      scopeDayId
        ? this.prisma.taxInvoiceItem.groupBy({
            by: ["itemName"],
            where: {
              taxInvoice: {
                businessId,
                businessDayId: scopeDayId,
                status: TaxInvoiceStatus.FINALIZED,
              },
            },
            _sum: { quantity: true, totalPrice: true },
            orderBy: { _sum: { totalPrice: "desc" } },
            take: 5,
          })
        : Promise.resolve([]),
    ]);

    const orderCountByStatus = this.countByStatus(orderGroups);
    const productionCountByStatus = this.countByStatus(productionGroups);
    const payments = summarizeCanonicalPayments(paymentRows);
    const refundActivity = await readCombinedRefundActivity(this.prisma, businessId, {businessDayIds: scopeDayId ? [scopeDayId] : [], outletId: outlet.id});
    const durableRefunds = refundActivity.durableConfirmed;
    const weekly = this.buildWeeklyTrend(
      weekDateKeys,
      weekBusinessDays,
      weeklyInvoiceGroups,
    );
    const currentWeeklyValue = weekly[weekly.length - 1]?.total || 0;
    const previousWeeklyValue = weekly[weekly.length - 2]?.total || 0;
    const trendPercent =
      previousWeeklyValue > 0
        ? ((currentWeeklyValue - previousWeeklyValue) / previousWeeklyValue) * 100
        : currentWeeklyValue > 0
          ? 100
          : 0;

    const grandTotal = this.number(invoiceSummary._sum.grandTotal);
    const invoiceCount = invoiceSummary._count._all;
    const tableCounts = tableStatuses.counts;
    const inventorySummary = inventorySummaryRows[0] || {
      activeItems: 0,
      lowStockItems: 0,
      outOfStockItems: 0,
    };
    const inventoryValuation = calculateCanonicalInventoryStockValue(
      inventoryValuationItems,
      inventoryValuationBatches,
    );
    const totalLiveOrders = [
      OrderStatus.OPEN,
      OrderStatus.SENT_TO_KITCHEN,
      OrderStatus.BILLED,
    ].reduce(
      (sum, status) => sum + (orderCountByStatus[status] || 0),
      0,
    );

    return {
      generatedAt: new Date().toISOString(),
      scope: {
        businessDayId: scopeDayId,
        businessDate: scopeBusinessDate,
        status: scopedBusinessDay?.status || null,
        isOpen: scopedBusinessDay?.status === BusinessDayStatus.OPEN,
        openedAt: scopedBusinessDay?.openedAt || null,
        closedAt: scopedBusinessDay?.closedAt || null,
        operationalState: operationContext.operational.state,
        operationalMessage: operationContext.operational.message,
        canCreateOrders: operationContext.operational.canCreateOrders,
        requiresClosure: operationContext.operational.requiresClosure,
        timezone: operationContext.operationContext.timezone,
        cutoffTime: operationContext.operationContext.cutoffTime,
        outlet: { id: outlet.id, name: outlet.name, code: outlet.code },
        terminalId: options.terminalId || null,
      },
      sales: {
        grandTotal,
        invoiceCount,
        averageTicket: invoiceCount > 0 ? grandTotal / invoiceCount : 0,
        vatAmount: this.number(invoiceSummary._sum.vatAmount),
        discountAmount: this.number(invoiceSummary._sum.discountAmount),
        trendPercent: this.round(trendPercent, 1),
        weekly,
      },
      payments,
      durableRefunds,
      refundActivity,
      orders: {
        totalLive: totalLiveOrders,
        open: orderCountByStatus[OrderStatus.OPEN] || 0,
        sentToProduction:
          orderCountByStatus[OrderStatus.SENT_TO_KITCHEN] || 0,
        billedUnsettled: orderCountByStatus[OrderStatus.BILLED] || 0,
        completed: orderCountByStatus[OrderStatus.COMPLETED] || 0,
        settled: orderCountByStatus[OrderStatus.SETTLED] || 0,
        cancelled: orderCountByStatus[OrderStatus.CANCELLED] || 0,
        recent: recentOrders.map((order) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          tableName: order.table?.name || null,
          customerName: order.customerName || null,
          customerPhone: order.customerPhone || null,
          amount: order.items
            .filter((item) => item.status !== OrderItemStatus.CANCELLED)
            .reduce((sum, item) => sum + this.number(item.totalPrice), 0),
          itemCount: order.items.filter(
            (item) => item.status !== OrderItemStatus.CANCELLED,
          ).length,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
        })),
      },
      production: {
        pending:
          (productionCountByStatus[ProductionTicketStatus.PENDING] || 0) +
          (productionCountByStatus[ProductionTicketStatus.PRINTED] || 0),
        preparing:
          productionCountByStatus[ProductionTicketStatus.IN_PROGRESS] || 0,
        ready:
          productionCountByStatus[ProductionTicketStatus.COMPLETED] || 0,
        cancelled:
          productionCountByStatus[ProductionTicketStatus.CANCELLED] || 0,
        exceptions: pendingExceptions,
      },
      tables: {
        total:
          tableCounts.FREE +
          tableCounts.OCCUPIED +
          tableCounts.RESERVED +
          tableCounts.BILLED,
        free: tableCounts.FREE,
        occupied: tableCounts.OCCUPIED,
        reserved: tableCounts.RESERVED,
        billed: tableCounts.BILLED,
      },
      cash: currentCashSession
        ? {
            id: currentCashSession.id,
            sessionNumber: currentCashSession.sessionNumber,
            status: currentCashSession.status,
            openingCash: this.number(currentCashSession.openingCash),
            expectedCash: this.number(currentCashSession.expectedCash),
            countedCash:
              currentCashSession.countedCash === null
                ? null
                : this.number(currentCashSession.countedCash),
            difference:
              currentCashSession.difference === null
                ? null
                : this.number(currentCashSession.difference),
            openedAt: currentCashSession.openedAt,
            closedAt: currentCashSession.closedAt,
          }
        : null,
      inventory: {
        activeItems: Number(inventorySummary.activeItems || 0),
        lowStockItems: Number(inventorySummary.lowStockItems || 0),
        outOfStockItems: Number(inventorySummary.outOfStockItems || 0),
        expiryAlerts,
        expiredBatches,
        stockValue: this.number(inventoryValuation.value),
        valuationIncompleteItems: inventoryValuation.incompleteItemIds.length,
        attention: inventoryAttentionRows.map((item) => ({
          id: item.id,
          name: item.name,
          section: item.section,
          unit: item.unit,
          currentStock: this.number(item.currentStock),
          lowStockLimit: this.number(item.lowStockLimit),
          severity: this.number(item.currentStock) <= 0 ? "OUT" : "LOW",
        })),
      },
      topItems: topItems.map((item) => ({
        name: item.itemName,
        quantity: Number(item._sum.quantity || 0),
        revenue: this.number(item._sum.totalPrice),
      })),
    };
  }

  private normalizeSalesTrendRange(value?: string): DashboardSalesTrendRange {
    if (!value || value === "7d") return "7d";
    if (value === "30d" || value === "12m") return value;
    throw new BadRequestException(
      "Dashboard sales range must be one of: 7d, 30d, 12m.",
    );
  }

  private salesTrendDefinition(
    range: DashboardSalesTrendRange,
    endDate: string,
  ) {
    const currentStart =
      range === "7d"
        ? this.addDays(endDate, -6)
        : range === "30d"
          ? this.addDays(endDate, -29)
          : this.firstDayOfMonth(this.addMonths(endDate, -11));
    const currentEnd = endDate;
    const currentLength = this.daysInclusive(currentStart, currentEnd);
    const previousEnd = this.addDays(currentStart, -1);
    const previousStart = this.addDays(previousEnd, -(currentLength - 1));

    return {
      range,
      currentStart,
      currentEnd,
      previousStart,
      previousEnd,
    };
  }

  private buildSalesTrendPoints(
    definition: ReturnType<DashboardService["salesTrendDefinition"]>,
    businessDays: Array<{ id: string; businessDate: Date }>,
    groups: Array<{
      businessDayId: string | null;
      _count: { _all: number };
      _sum: { grandTotal: Prisma.Decimal | null };
    }>,
  ) {
    const totalsByDayId = new Map(
      groups.map((group) => [
        group.businessDayId || "",
        {
          netSales: this.number(group._sum.grandTotal),
          billCount: group._count._all,
        },
      ]),
    );
    const totalsByDate = new Map<string, { netSales: number; billCount: number }>();

    for (const day of businessDays) {
      const dateKey = this.dateKey(day.businessDate);
      const totals = totalsByDayId.get(day.id) || { netSales: 0, billCount: 0 };
      const existing = totalsByDate.get(dateKey) || { netSales: 0, billCount: 0 };
      existing.netSales += totals.netSales;
      existing.billCount += totals.billCount;
      totalsByDate.set(dateKey, existing);
    }

    if (definition.range === "12m") {
      const monthKeys = Array.from({ length: 12 }, (_, index) =>
        this.monthKey(this.addMonths(definition.currentStart, index)),
      );
      return monthKeys.map((monthKey) => {
        let netSales = 0;
        let billCount = 0;
        for (const [dateKey, totals] of totalsByDate.entries()) {
          if (this.monthKey(dateKey) !== monthKey) continue;
          netSales += totals.netSales;
          billCount += totals.billCount;
        }
        const periodStart = `${monthKey}-01`;
        return {
          key: monthKey,
          label: new Intl.DateTimeFormat("en-US", {
            month: "short",
            timeZone: "UTC",
          }).format(this.businessDateToDate(periodStart)),
          periodStart,
          netSales: this.round(netSales),
          billCount,
          averageTicket: billCount > 0 ? this.round(netSales / billCount) : 0,
        };
      });
    }

    const pointCount = definition.range === "30d" ? 30 : 7;
    return Array.from({ length: pointCount }, (_, index) => {
      const dateKey = this.addDays(definition.currentStart, index);
      const totals = totalsByDate.get(dateKey) || { netSales: 0, billCount: 0 };
      const date = this.businessDateToDate(dateKey);
      return {
        key: dateKey,
        label:
          definition.range === "7d"
            ? new Intl.DateTimeFormat("en-US", {
                weekday: "short",
                timeZone: "UTC",
              }).format(date)
            : new Intl.DateTimeFormat("en-US", {
                day: "numeric",
                month: "short",
                timeZone: "UTC",
              }).format(date),
        periodStart: dateKey,
        netSales: this.round(totals.netSales),
        billCount: totals.billCount,
        averageTicket:
          totals.billCount > 0
            ? this.round(totals.netSales / totals.billCount)
            : 0,
      };
    });
  }

  private daysInclusive(startDate: string, endDate: string) {
    const difference =
      this.businessDateToDate(endDate).getTime() -
      this.businessDateToDate(startDate).getTime();
    return Math.floor(difference / 86_400_000) + 1;
  }

  private firstDayOfMonth(dateKey: string) {
    return `${dateKey.slice(0, 7)}-01`;
  }

  private monthKey(dateKey: string) {
    return dateKey.slice(0, 7);
  }

  private addMonths(dateKey: string, months: number) {
    const date = this.businessDateToDate(dateKey);
    date.setUTCMonth(date.getUTCMonth() + months, 1);
    return this.dateKey(date);
  }


  private buildWeeklyTrend(
    dateKeys: string[],
    businessDays: Array<{ id: string; businessDate: Date }>,
    groups: Array<{
      businessDayId: string | null;
      _count: { _all: number };
      _sum: { grandTotal: Prisma.Decimal | null };
    }>,
  ) {
    const businessDayByDate = new Map(
      businessDays.map((day) => [this.dateKey(day.businessDate), day.id]),
    );
    const totalsByDay = new Map(
      groups.map((group) => [
        group.businessDayId || "",
        {
          total: this.number(group._sum.grandTotal),
          invoiceCount: group._count._all,
        },
      ]),
    );

    return dateKeys.map((dateKey) => {
      const dayId = businessDayByDate.get(dateKey) || "";
      const totals = totalsByDay.get(dayId) || {
        total: 0,
        invoiceCount: 0,
      };
      const date = this.businessDateToDate(dateKey);
      return {
        date: dateKey,
        label: new Intl.DateTimeFormat("en-US", {
          weekday: "short",
          timeZone: "UTC",
        }).format(date),
        total: this.round(totals.total),
        invoiceCount: totals.invoiceCount,
      };
    });
  }

  private countByStatus(
    groups: Array<{ status: string; _count: { _all: number } }>,
  ) {
    return groups.reduce<Record<string, number>>((counts, group) => {
      counts[group.status] = group._count._all;
      return counts;
    }, {});
  }

  private number(value: unknown) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private round(value: number, precision = 2) {
    const factor = 10 ** precision;
    return Math.round((value + Number.EPSILON) * factor) / factor;
  }

  private dateKey(date: Date) {
    return date.toISOString().slice(0, 10);
  }

  private businessDateToDate(dateKey: string) {
    return new Date(`${dateKey}T00:00:00.000Z`);
  }

  private addDays(dateKey: string, days: number) {
    const date = this.businessDateToDate(dateKey);
    date.setUTCDate(date.getUTCDate() + days);
    return this.dateKey(date);
  }
}
