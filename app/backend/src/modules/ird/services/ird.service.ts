import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { IrdQueryDto, IrdRangeMode } from "../dto/ird-query.dto";
type AuthUser = {
  userId: string;
  email: string;
  role: string;
  businessId?: string | null;
};
@Injectable()
export class IrdService {
  constructor(private readonly prisma: PrismaService) {}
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
  private getDateRange(query: IrdQueryDto) {
    const mode = (query.range || "thisMonth") as IrdRangeMode;
    const now = new Date();
    if (query.from && query.to) {
      const explicitFrom = new Date(query.from);
      const explicitTo = new Date(query.to);
      if (!Number.isNaN(explicitFrom.getTime()) && !Number.isNaN(explicitTo.getTime())) {
        return {
          from: explicitFrom,
          to: explicitTo,
          mode,
        };
      }
    }
    let from = new Date(now);
    let to = new Date(now);
    if (mode === "today") {
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    } else if (mode === "thisWeek") {
      const day = now.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
      to = new Date(from);
      to.setDate(from.getDate() + 7);
    } else if (mode === "30days") {
      from = new Date(now);
      from.setDate(now.getDate() - 30);
      to = new Date(now);
      to.setDate(now.getDate() + 1);
    } else if (mode === "custom") {
      if (!query.from || !query.to) {
        throw new BadRequestException("Custom range requires from and to dates.");
      }
      from = new Date(query.from);
      to = new Date(query.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
        throw new BadRequestException("Invalid custom date range.");
      }
      to.setDate(to.getDate() + 1);
    } else {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    }
    return { from, to, mode };
  }  private getLimit(query: IrdQueryDto) {
    const limit = Number(query.limit || 100);
    if (!Number.isFinite(limit)) return 100;
    return Math.min(Math.max(limit, 1), 250);
  }
  private invoiceWhere(businessId: string, query: IrdQueryDto): Prisma.TaxInvoiceWhereInput {
    const { from, to } = this.getDateRange(query);
    const search = query.search?.trim();
    const where: Prisma.TaxInvoiceWhereInput = {
      businessId,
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
  async overview(user: AuthUser, query: IrdQueryDto) {
    const businessId = this.requireBusinessId(user);
    const { from, to, mode } = this.getDateRange(query);
    const invoiceWhere: Prisma.TaxInvoiceWhereInput = {
      businessId,
      finalizedAt: {
        gte: from,
        lt: to,
      },
    };
    const [
      business,
      activeFiscalYear,
      activeSequence,
      invoices,
      cbmsCounts,
      latestInvoices,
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
      this.prisma.fiscalYear.findFirst({
        where: { businessId, isActive: true },
        orderBy: { startsAt: "desc" },
      }),
      this.prisma.invoiceSequence.findFirst({
        where: { businessId, isActive: true },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.taxInvoice.findMany({
        where: invoiceWhere,
        select: {
          status: true,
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
          createdAt: {
            gte: from,
            lt: to,
          },
        },
        _count: {
          _all: true,
        },
      }),
      this.prisma.taxInvoice.findMany({
        where: invoiceWhere,
        orderBy: { finalizedAt: "desc" },
        take: 10,
        include: {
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
    ]);
    const totals = invoices.reduce(
      (acc, invoice) => {
        acc.invoiceCount += 1;
        acc.taxableSales += this.money(invoice.taxableAmount);
        acc.nonTaxableSales += this.money(invoice.nonTaxableAmount);
        acc.vatTotal += this.money(invoice.vatAmount);
        acc.discountTotal += this.money(invoice.discountAmount);
        acc.grandTotal += this.money(invoice.grandTotal);
        if (invoice.status === "VOIDED") {
          acc.voidedCount += 1;
        } else {
          acc.finalizedCount += 1;
        }
        return acc;
      },
      {
        invoiceCount: 0,
        finalizedCount: 0,
        voidedCount: 0,
        taxableSales: 0,
        nonTaxableSales: 0,
        vatTotal: 0,
        discountTotal: 0,
        grandTotal: 0,
      },
    );
    const cbms = {
      pending: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      total: 0,
    };
    for (const row of cbmsCounts) {
      const count = row._count._all;
      cbms.total += count;
      if (row.status === "PENDING") cbms.pending = count;
      if (row.status === "SUCCESS") cbms.success = count;
      if (row.status === "FAILED") cbms.failed = count;
      if (row.status === "SKIPPED") cbms.skipped = count;
    }
    return {
      range: {
        mode,
        from,
        to,
      },
      business,
      fiscal: {
        activeFiscalYear,
        activeSequence,
      },
      totals,
      cbms,
      latestInvoices: latestInvoices.map((invoice) => this.mapInvoice(invoice)),
    };
  }
  async taxInvoices(user: AuthUser, query: IrdQueryDto) {
    const businessId = this.requireBusinessId(user);
    const invoices = await this.prisma.taxInvoice.findMany({
      where: this.invoiceWhere(businessId, query),
      orderBy: { finalizedAt: "desc" },
      take: this.getLimit(query),
      include: {
        fiscalYear: true,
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
    });
    return {
      items: invoices.map((invoice) => this.mapInvoice(invoice)),
    };
  }
  async cbmsQueue(user: AuthUser, query: IrdQueryDto) {
    const businessId = this.requireBusinessId(user);
    const { from, to } = this.getDateRange(query);
    const search = query.search?.trim();
    const where: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      createdAt: {
        gte: from,
        lt: to,
      },
    };
    if (query.status && query.status !== "all") {
      where.status = query.status as any;
    }
    if (search) {
      where.OR = [
        { lastError: { contains: search, mode: "insensitive" } },
        { taxInvoice: { invoiceCode: { contains: search, mode: "insensitive" } } },
        { taxInvoice: { customerName: { contains: search, mode: "insensitive" } } },
      ];
    }
    const logs = await this.prisma.cbmsSyncLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: this.getLimit(query),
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
          },
        },
      },
    });
    return {
      items: logs.map((log) => this.mapCbmsLog(log)),
    };
  }
  async voidReview(user: AuthUser, query: IrdQueryDto) {
    const businessId = this.requireBusinessId(user);
    const invoices = await this.prisma.taxInvoice.findMany({
      where: {
        ...this.invoiceWhere(businessId, {
          ...query,
          status: "VOIDED",
        }),
        status: "VOIDED",
      },
      orderBy: { voidedAt: "desc" },
      take: this.getLimit(query),
      include: {
        fiscalYear: true,
        createdByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        cbmsSyncLogs: {
          orderBy: { createdAt: "desc" },
          take: 3,
        },
        printLogs: {
          orderBy: { printedAt: "desc" },
          take: 10,
        },
      },
    });
    return {
      items: invoices.map((invoice) => this.mapInvoice(invoice)),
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
      createdByUserId: invoice.createdByUserId,
      createdByUser: invoice.createdByUser,
      finalizedAt: invoice.finalizedAt,
      voidedAt: invoice.voidedAt,
      voidReason: invoice.voidReason,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
      order: invoice.order,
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
      businessId: log.businessId,
      taxInvoiceId: log.taxInvoiceId,
      status: log.status,
      requestPayload: log.requestPayload,
      responsePayload: log.responsePayload,
      retryCount: log.retryCount,
      lastError: log.lastError,
      syncedAt: log.syncedAt,
      createdAt: log.createdAt,
      updatedAt: log.updatedAt,
      taxInvoice: log.taxInvoice
        ? {
            ...log.taxInvoice,
            grandTotal: this.money(log.taxInvoice.grandTotal),
            vatAmount: this.money(log.taxInvoice.vatAmount),
          }
        : undefined,
    };
  }
}
