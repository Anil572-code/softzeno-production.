import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';

export type DateRange = {
  from: Date;
  to: Date;
  label: string;
  exactDate?: string;
};

const NEPAL_UTC_OFFSET_MINUTES = 5 * 60 + 45;

@Injectable()
export class AiToolsService {
  constructor(private readonly prisma: PrismaService) {}

  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private money(value: unknown) {
    return this.toNumber(value).toFixed(2);
  }

  private startOfNepalDate(year: number, monthIndex: number, day: number) {
    return new Date(Date.UTC(year, monthIndex, day, 0, 0, 0, 0) - NEPAL_UTC_OFFSET_MINUTES * 60 * 1000);
  }

  private endOfNepalDate(year: number, monthIndex: number, day: number) {
    return new Date(Date.UTC(year, monthIndex, day + 1, 0, 0, 0, 0) - NEPAL_UTC_OFFSET_MINUTES * 60 * 1000 - 1);
  }

  private formatIsoDate(year: number, monthIndex: number, day: number) {
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  private dateRangeFromExactDate(date: string): DateRange | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) return null;
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    const day = Number(match[3]);
    if (!Number.isFinite(year) || !Number.isFinite(monthIndex) || !Number.isFinite(day)) return null;
    return {
      from: this.startOfNepalDate(year, monthIndex, day),
      to: this.endOfNepalDate(year, monthIndex, day),
      label: this.formatHumanDate(year, monthIndex, day),
      exactDate: this.formatIsoDate(year, monthIndex, day),
    };
  }

  private formatHumanDate(year: number, monthIndex: number, day: number) {
    const date = new Date(Date.UTC(year, monthIndex, day));
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  getDateRangeFromMessage(message: string): DateRange {
    const text = message.toLowerCase();
    const today = new Date();
    const nepalNow = new Date(today.getTime() + NEPAL_UTC_OFFSET_MINUTES * 60 * 1000);
    const currentYear = nepalNow.getUTCFullYear();
    const currentMonth = nepalNow.getUTCMonth();
    const currentDay = nepalNow.getUTCDate();

    if (/\b(this month|this months|this month's|current month|current month's)\b/.test(text)) {
      return {
        from: this.startOfNepalDate(currentYear, currentMonth, 1),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: 'this month',
        exactDate: undefined,
      };
    }

    if (/\b(last month|previous month|previous month's|last month's)\b/.test(text)) {
      const previousMonthDate = new Date(Date.UTC(currentYear, currentMonth - 1, 1));
      const previousYear = previousMonthDate.getUTCFullYear();
      const previousMonth = previousMonthDate.getUTCMonth();
      const lastDay = new Date(Date.UTC(previousYear, previousMonth + 1, 0)).getUTCDate();
      return {
        from: this.startOfNepalDate(previousYear, previousMonth, 1),
        to: this.endOfNepalDate(previousYear, previousMonth, lastDay),
        label: 'previous month',
        exactDate: undefined,
      };
    }
    if (/\b(all time|lifetime|overall|from start|since beginning)\b/.test(text)) {
      return {
        from: new Date(Date.UTC(1970, 0, 1)),
        to: new Date(Date.UTC(currentYear, currentMonth, currentDay + 1)),
        label: 'all time',
        exactDate: undefined,
      };
    }
    if (/\b(last 7 days|past 7 days|7 days)\b/.test(text)) {
      return {
        from: new Date(Date.UTC(currentYear, currentMonth, currentDay - 6) - NEPAL_UTC_OFFSET_MINUTES * 60 * 1000),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: 'last 7 days',
        exactDate: undefined,
      };
    }
    if (/\b(this week|current week)\b/.test(text)) {
      const current = new Date(Date.UTC(currentYear, currentMonth, currentDay));
      const day = current.getUTCDay();
      const mondayOffset = day === 0 ? -6 : 1 - day;
      const monday = new Date(Date.UTC(currentYear, currentMonth, currentDay + mondayOffset));
      return {
        from: this.startOfNepalDate(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate()),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: 'this week',
        exactDate: undefined,
      };
    }
    if (/\b(previous week|last week)\b/.test(text) && !/\bsunday\b/.test(text)) {
      const current = new Date(Date.UTC(currentYear, currentMonth, currentDay));
      const day = current.getUTCDay();
      const mondayOffset = day === 0 ? -13 : -6 - day;
      const start = new Date(Date.UTC(currentYear, currentMonth, currentDay + mondayOffset));
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 6));
      return {
        from: this.startOfNepalDate(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
        to: this.endOfNepalDate(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
        label: 'previous week',
        exactDate: undefined,
      };
    }
    if (/\b(previous week sunday|last week sunday)\b/.test(text)) {
      const current = new Date(Date.UTC(currentYear, currentMonth, currentDay));
      const day = current.getUTCDay();
      const sundayOffset = day === 0 ? -7 : -day;
      const sunday = new Date(Date.UTC(currentYear, currentMonth, currentDay + sundayOffset));
      return {
        from: this.startOfNepalDate(sunday.getUTCFullYear(), sunday.getUTCMonth(), sunday.getUTCDate()),
        to: this.endOfNepalDate(sunday.getUTCFullYear(), sunday.getUTCMonth(), sunday.getUTCDate()),
        label: 'previous week Sunday',
        exactDate: this.formatIsoDate(sunday.getUTCFullYear(), sunday.getUTCMonth(), sunday.getUTCDate()),
      };
    }

    if (/\byesterday\b/.test(text)) {
      const yesterday = new Date(Date.UTC(currentYear, currentMonth, currentDay - 1));
      return {
        from: this.startOfNepalDate(yesterday.getUTCFullYear(), yesterday.getUTCMonth(), yesterday.getUTCDate()),
        to: this.endOfNepalDate(yesterday.getUTCFullYear(), yesterday.getUTCMonth(), yesterday.getUTCDate()),
        label: 'yesterday',
        exactDate: this.formatIsoDate(yesterday.getUTCFullYear(), yesterday.getUTCMonth(), yesterday.getUTCDate()),
      };
    }

    if (/\btoday\b/.test(text)) {
      return {
        from: this.startOfNepalDate(currentYear, currentMonth, currentDay),
        to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
        label: 'today',
        exactDate: this.formatIsoDate(currentYear, currentMonth, currentDay),
      };
    }

    const isoDate = /(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
    if (isoDate) {
      const year = Number(isoDate[1]);
      const monthIndex = Number(isoDate[2]) - 1;
      const day = Number(isoDate[3]);
      return {
        from: this.startOfNepalDate(year, monthIndex, day),
        to: this.endOfNepalDate(year, monthIndex, day),
        label: this.formatHumanDate(year, monthIndex, day),
        exactDate: this.formatIsoDate(year, monthIndex, day),
      };
    }

    const monthNames = [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ];
    const monthFirstPattern = new RegExp(
      `\\b(${monthNames.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(20\\d{2}))?\\b`,
      'i',
    );
    const monthFirstDate = monthFirstPattern.exec(text);
    if (monthFirstDate) {
      const monthIndex = monthNames.indexOf(monthFirstDate[1].toLowerCase());
      const day = Number(monthFirstDate[2]);
      const year = monthFirstDate[3] ? Number(monthFirstDate[3]) : currentYear;
      return {
        from: this.startOfNepalDate(year, monthIndex, day),
        to: this.endOfNepalDate(year, monthIndex, day),
        label: this.formatHumanDate(year, monthIndex, day),
        exactDate: this.formatIsoDate(year, monthIndex, day),
      };
    }    const monthPattern = new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames.join('|')})\\s+(20\\d{2})\\b`,
      'i',
    );
    const wordDate = monthPattern.exec(text);
    if (wordDate) {
      const day = Number(wordDate[1]);
      const monthIndex = monthNames.indexOf(wordDate[2].toLowerCase());
      const year = Number(wordDate[3]);
      return {
        from: this.startOfNepalDate(year, monthIndex, day),
        to: this.endOfNepalDate(year, monthIndex, day),
        label: this.formatHumanDate(year, monthIndex, day),
        exactDate: this.formatIsoDate(year, monthIndex, day),
      };
    }

    const monthPatternNoYear = new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames.join('|')})\\b`,
      'i',
    );
    const wordDateNoYear = monthPatternNoYear.exec(text);
    if (wordDateNoYear) {
      const day = Number(wordDateNoYear[1]);
      const monthIndex = monthNames.indexOf(wordDateNoYear[2].toLowerCase());
      const year = currentYear;
      return {
        from: this.startOfNepalDate(year, monthIndex, day),
        to: this.endOfNepalDate(year, monthIndex, day),
        label: this.formatHumanDate(year, monthIndex, day),
        exactDate: this.formatIsoDate(year, monthIndex, day),
      };
    }    return {
      from: this.startOfNepalDate(currentYear, currentMonth, currentDay),
      to: this.endOfNepalDate(currentYear, currentMonth, currentDay),
      label: 'today',
      exactDate: this.formatIsoDate(currentYear, currentMonth, currentDay),
    };
  }

  private async findBusinessDayIds(businessId: string, exactDate?: string) {
    if (!exactDate) return [];
    const dateRange = this.dateRangeFromExactDate(exactDate);
    if (!dateRange) return [];

    const rows = await this.prisma.businessDay.findMany({
      where: {
        businessId,
        businessDate: {
          gte: new Date(`${exactDate}T00:00:00.000Z`),
          lt: new Date(new Date(`${exactDate}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000),
        },
      },
      select: { id: true },
    });

    return rows.map((row) => row.id);
  }

  private buildInvoiceDateWhere(businessId: string, range: DateRange, businessDayIds: string[]) {
    return {
      businessId,
      status: 'FINALIZED' as any,
      ...(businessDayIds.length
        ? { businessDayId: { in: businessDayIds } }
        : {
            finalizedAt: {
              gte: range.from,
              lte: range.to,
            },
          }),
    };
  }

  private buildPaymentDateWhere(businessId: string, range: DateRange, businessDayIds: string[]) {
    return {
      businessId,
      status: { in: ['Completed', 'Settled', 'PartiallySettled'] as any[] },
      ...(businessDayIds.length
        ? { businessDayId: { in: businessDayIds } }
        : {
            receivedAt: {
              gte: range.from,
              lte: range.to,
            },
          }),
    };
  }

  private buildPaymentBreakdown(payments: Array<any>) {
    const breakdown: Record<string, number> = {};
    let total = 0;
    for (const payment of payments) {
      if (Array.isArray(payment.parts) && payment.parts.length) {
        for (const part of payment.parts) {
          const method = String(part.method || 'Unknown');
          const amount = this.toNumber(part.amount);
          breakdown[method] = (breakdown[method] || 0) + amount;
          total += amount;
        }
      } else {
        const method = String(payment.method || 'Unknown');
        const amount = this.toNumber(payment.amount);
        breakdown[method] = (breakdown[method] || 0) + amount;
        total += amount;
      }
    }
    return {
      total,
      breakdown,
      formattedBreakdown: Object.fromEntries(
        Object.entries(breakdown).map(([method, amount]) => [method, this.money(amount)]),
      ),
    };
  }

  async getSalesSummary(businessId: string, range: DateRange) {
    const businessDayIds = await this.findBusinessDayIds(businessId, range.exactDate);
    const invoices = await this.prisma.taxInvoice.findMany({
      where: this.buildInvoiceDateWhere(businessId, range, businessDayIds),
      include: { items: true },
      orderBy: { finalizedAt: 'asc' },
    });
    const invoiceIds = invoices.map((invoice) => invoice.id);
    const orderIds = invoices.map((invoice) => invoice.orderId).filter(Boolean);
    const [linkedPayments, datePayments] = await Promise.all([
      invoiceIds.length || orderIds.length
        ? this.prisma.paymentReceipt.findMany({
            where: {
              businessId,
              status: { in: ['Completed', 'Settled', 'PartiallySettled'] as any[] },
              OR: [
                ...(invoiceIds.length ? [{ taxInvoiceId: { in: invoiceIds } }] : []),
                ...(orderIds.length ? [{ orderId: { in: orderIds } }] : []),
              ],
            },
            include: { parts: true },
            orderBy: { receivedAt: 'asc' },
          })
        : Promise.resolve([]),
      this.prisma.paymentReceipt.findMany({
        where: this.buildPaymentDateWhere(businessId, range, businessDayIds),
        include: { parts: true },
        orderBy: { receivedAt: 'asc' },
      }),
    ]);
    const totals = invoices.reduce(
      (acc, invoice) => {
        acc.subtotal += this.toNumber(invoice.subtotal);
        acc.taxableAmount += this.toNumber(invoice.taxableAmount);
        acc.nonTaxableAmount += this.toNumber(invoice.nonTaxableAmount);
        acc.vatAmount += this.toNumber(invoice.vatAmount);
        acc.discountAmount += this.toNumber(invoice.discountAmount);
        acc.grandTotal += this.toNumber(invoice.grandTotal);
        acc.itemCount += invoice.items.reduce((sum, item) => sum + this.toNumber(item.quantity), 0);
        return acc;
      },
      {
        subtotal: 0,
        taxableAmount: 0,
        nonTaxableAmount: 0,
        vatAmount: 0,
        discountAmount: 0,
        grandTotal: 0,
        itemCount: 0,
      },
    );
    const linkedPaymentSummary = this.buildPaymentBreakdown(linkedPayments);
    const datePaymentSummary = this.buildPaymentBreakdown(datePayments);
    const itemTotals = new Map<string, { name: string; quantity: number; amount: number }>();
    for (const invoice of invoices) {
      for (const item of invoice.items) {
        const key = item.menuItemId || item.itemName;
        const current = itemTotals.get(key) || { name: item.itemName, quantity: 0, amount: 0 };
        current.quantity += this.toNumber(item.quantity);
        current.amount += this.toNumber(item.totalPrice);
        itemTotals.set(key, current);
      }
    }
    const topItems = Array.from(itemTotals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
      .map((item) => ({
        name: item.name,
        quantity: item.quantity,
        amount: this.money(item.amount),
      }));
    return {
      label: range.label,
      exactDate: range.exactDate,
      invoiceCount: invoices.length,
      itemCount: totals.itemCount,
      subtotal: this.money(totals.subtotal),
      taxableAmount: this.money(totals.taxableAmount),
      nonTaxableAmount: this.money(totals.nonTaxableAmount),
      vatAmount: this.money(totals.vatAmount),
      discountAmount: this.money(totals.discountAmount),
      grandTotal: this.money(totals.grandTotal),
      paymentBreakdown: linkedPaymentSummary.formattedBreakdown,
      paymentTotal: this.money(linkedPaymentSummary.total),
      linkedPaymentCount: linkedPayments.length,
      datePaymentBreakdown: datePaymentSummary.formattedBreakdown,
      datePaymentTotal: this.money(datePaymentSummary.total),
      datePaymentCount: datePayments.length,
      topItems,
      source: businessDayIds.length ? 'business_day' : 'finalized_at',
    };
  }

  async getLowStock(businessId: string, limit = 12) {
    const rows = await this.prisma.inventoryItem.findMany({
      where: {
        businessId,
        isActive: true,
        isTrashed: false,
      },
      orderBy: [{ section: 'asc' }, { name: 'asc' }],
      take: 300,
    });

    return rows
      .map((item) => {
        const currentStock = this.toNumber(item.currentStock);
        const reservedStock = this.toNumber((item as any).reservedStock);
        const lowStockLimit = this.toNumber(item.lowStockLimit);
        const availableStock = Math.max(currentStock - reservedStock, 0);
        return {
          id: item.id,
          name: item.name,
          section: item.section,
          unit: item.unit,
          currentStock: this.money(currentStock),
          reservedStock: this.money(reservedStock),
          availableStock: this.money(availableStock),
          lowStockLimit: this.money(lowStockLimit),
          isOutOfStock: availableStock <= 0,
          isLowStock: availableStock <= lowStockLimit,
        };
      })
      .filter((item) => item.isLowStock)
      .sort((a, b) => Number(a.availableStock) - Number(b.availableStock))
      .slice(0, limit);
  }

  async getCashSummary(businessId: string, range: DateRange) {
    const businessDayIds = await this.findBusinessDayIds(businessId, range.exactDate);
    const [sessions, movements, payments] = await Promise.all([
      this.prisma.cashSession.findMany({
        where: {
          businessId,
          ...(businessDayIds.length
            ? { businessDayId: { in: businessDayIds } }
            : { openedAt: { gte: range.from, lte: range.to } }),
        },
        orderBy: { openedAt: 'desc' },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          businessId,
          ...(businessDayIds.length
            ? { businessDayId: { in: businessDayIds } }
            : { createdAt: { gte: range.from, lte: range.to } }),
        },
      }),
      this.prisma.paymentReceipt.findMany({
        where: this.buildPaymentDateWhere(businessId, range, businessDayIds),
        include: { parts: true },
        orderBy: { receivedAt: 'asc' },
      }),
    ]);
    const normalizeMethod = (value: unknown) => String(value || 'Unknown').replace(/_/g, ' ').trim();
    const isCashMethod = (method: string) => method.toLowerCase().replace(/[\s_-]/g, '') === 'cash';
    const paymentBreakdown: Record<string, number> = {};
    let totalPaymentCollected = 0;
    let totalCashPayment = 0;
    for (const payment of payments) {
      const parts = Array.isArray((payment as any).parts) ? (payment as any).parts : [];
      if (parts.length) {
        for (const part of parts) {
          const method = normalizeMethod(part.method);
          const amount = this.toNumber(part.amount);
          paymentBreakdown[method] = (paymentBreakdown[method] || 0) + amount;
          totalPaymentCollected += amount;
          if (isCashMethod(method)) {
            totalCashPayment += amount;
          }
        }
      } else {
        const method = normalizeMethod((payment as any).method);
        const amount = this.toNumber((payment as any).amount);
        paymentBreakdown[method] = (paymentBreakdown[method] || 0) + amount;
        totalPaymentCollected += amount;
        if (isCashMethod(method)) {
          totalCashPayment += amount;
        }
      }
    }
    const normalizeDirection = (value: unknown) =>
      String(value || '').toLowerCase().replace(/[\s_-]/g, '');
    const totalCashIn = movements
      .filter((movement) => normalizeDirection((movement as any).direction) === 'cashin')
      .reduce((sum, movement) => sum + this.toNumber((movement as any).amount), 0);
    const totalCashOut = movements
      .filter((movement) => normalizeDirection((movement as any).direction) === 'cashout')
      .reduce((sum, movement) => sum + this.toNumber((movement as any).amount), 0);
    const expectedCash = sessions.reduce((sum, session) => sum + this.toNumber((session as any).expectedCash), 0);
    const countedCash = sessions.reduce((sum, session) => sum + this.toNumber((session as any).countedCash), 0);
    const difference = sessions.reduce((sum, session) => sum + this.toNumber((session as any).difference), 0);
    return {
      label: range.label,
      exactDate: range.exactDate,
      cashPaymentTotal: this.money(totalCashPayment),
      totalPaymentCollected: this.money(totalPaymentCollected),
      paymentBreakdown: Object.fromEntries(
        Object.entries(paymentBreakdown).map(([method, amount]) => [method, this.money(amount)]),
      ),
      cashIn: this.money(totalCashIn),
      cashOut: this.money(totalCashOut),
      expectedCash: this.money(expectedCash),
      countedCash: this.money(countedCash),
      difference: this.money(difference),
      sessionCount: sessions.length,
      openSessions: sessions.filter((session) => String((session as any).status).toLowerCase() === 'open').length,
      closedSessions: sessions.filter((session) => String((session as any).status).toLowerCase() === 'closed').length,
      movementsCount: movements.length,
      paymentCount: payments.length,
      source: businessDayIds.length ? 'business_day' : 'date_range',
    };
  }  private looksLikeBillDateQuery(clean: string) {
    const text = clean.toLowerCase();
    return /\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}|today|yesterday)\b/i.test(text) ||
      /\b\d{1,2}(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/i.test(text);
  }
  private cleanBillSearchTerm(query: string) {
    return String(query || '')
      .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/gi, ' ')
      .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/gi, ' ')
      .replace(/\b(today|yesterday|todays|today's)\b/gi, ' ')
      .replace(/\b(find|search|show|open|old|bill|bills|invoice|invoices|receipt|receipts|number|code|from|on|of|for|with|customer|pan|vat|details|detail|copy|reprint|dated|date)\b/gi, ' ')
      .replace(/[#:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  async searchBills(businessId: string, query: string, limit = 5) {
    const clean = String(query || '').trim();
    const range = this.getDateRangeFromMessage(clean);
    const looksLikeDate = this.looksLikeBillDateQuery(clean);
    const searchTerm = this.cleanBillSearchTerm(clean);
    const needsSpecificValue =
      /\b(customer pan|pan|vat|invoice code|bill number|invoice number|customer phone|phone)\b/i.test(clean);
    if (needsSpecificValue && !searchTerm && !looksLikeDate) {
      return [];
    }
    const businessDayIds = looksLikeDate ? await this.findBusinessDayIds(businessId, range.exactDate) : [];
    const dateWhere = looksLikeDate
      ? businessDayIds.length
        ? { businessDayId: { in: businessDayIds } }
        : {
            finalizedAt: {
              gte: range.from,
              lte: range.to,
            },
          }
      : {};
    const searchWhere = searchTerm
      ? {
          OR: [
            { invoiceCode: { contains: searchTerm, mode: 'insensitive' as any } },
            { customerName: { contains: searchTerm, mode: 'insensitive' as any } },
            { customerPhone: { contains: searchTerm, mode: 'insensitive' as any } },
            { customerPanOrVat: { contains: searchTerm, mode: 'insensitive' as any } },
          ],
        }
      : {};
    const rows = await this.prisma.taxInvoice.findMany({
      where: {
        businessId,
        ...dateWhere,
        ...searchWhere,
      },
      select: {
        id: true,
        orderId: true,
        invoiceCode: true,
        invoiceNumber: true,
        customerName: true,
        customerPhone: true,
        customerPanOrVat: true,
        status: true,
        grandTotal: true,
        finalizedAt: true,
      },
      orderBy: { finalizedAt: 'desc' },
      take: limit,
    });
    const invoiceIds = rows.map((row) => row.id);
    const orderIds = rows.map((row) => row.orderId).filter(Boolean);
    const linkedPayments =
      invoiceIds.length || orderIds.length
        ? await this.prisma.paymentReceipt.findMany({
            where: {
              businessId,
              status: { in: ['Completed', 'Settled', 'PartiallySettled'] as any[] },
              OR: [
                ...(invoiceIds.length ? [{ taxInvoiceId: { in: invoiceIds } }] : []),
                ...(orderIds.length ? [{ orderId: { in: orderIds } }] : []),
              ],
            },
            include: { parts: true },
          })
        : [];
    return rows.map((row) => {
      const payments = linkedPayments.filter(
        (payment) =>
          payment.taxInvoiceId === row.id ||
          (!payment.taxInvoiceId && row.orderId && payment.orderId === row.orderId),
      );
      const paymentSummary = this.buildPaymentBreakdown(payments);
      return {
        ...row,
        grandTotal: this.money(row.grandTotal),
        paymentTotal: this.money(paymentSummary.total),
        paymentBreakdown: paymentSummary.formattedBreakdown,
        paymentCount: payments.length,
      };
    });
  }

  async getStaffActivity(businessId: string, range: DateRange) {
    const logs = await this.prisma.auditLog.findMany({
      where: {
        businessId,
        createdAt: {
          gte: range.from,
          lte: range.to,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const byAction: Record<string, number> = {};
    const byUser: Record<string, number> = {};
    for (const log of logs) {
      byAction[String(log.action)] = (byAction[String(log.action)] || 0) + 1;
      const userKey = log.userId || 'System';
      byUser[userKey] = (byUser[userKey] || 0) + 1;
    }

    return {
      label: range.label,
      exactDate: range.exactDate,
      totalLogs: logs.length,
      byAction,
      byUser,
      recent: logs.slice(0, 10).map((log) => ({
        action: String(log.action),
        entityType: log.entityType,
        entityId: log.entityId,
        description: log.description,
        createdAt: log.createdAt,
      })),
    };
  }
  private extractTableToken(message: string) {
    const text = String(message || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const match = /\b([A-Z]{1,3})[-\s]?(\d{1,3})\b/.exec(text);
    return match ? `${match[1]}-${match[2]}` : null;
  }

  private normalizeLoose(value: unknown) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractAreaName(message: string) {
    const text = this.normalizeLoose(message)
      .replace(/\b(how many|count|number of|show|list|tell me|there are|are there|is there|in|on|of|the|tables|table|areas|area)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (/\b(main hall|ground hall|ground floor|first floor|second floor|roof top|garden area|outdoor area|indoor hall)\b/.test(this.normalizeLoose(message))) {
      return /\b(main hall|ground hall|ground floor|first floor|second floor|roof top|garden area|outdoor area|indoor hall)\b/.exec(this.normalizeLoose(message))?.[1] || null;
    }

    if (text && /\b(main|ground|first|second|third|roof|garden|outdoor|indoor|hall|floor)\b/.test(text)) {
      return text.replace(/\b(hall|floor)\b/g, '').replace(/\s+/g, ' ').trim() || text;
    }

    return null;
  }

  private extractMenuCategoryName(message: string) {
    const text = this.normalizeLoose(message);
    const direct = /\b(starter|starters|momo|sekuwa|drinks|beverage|beverages|hookah|bar|food|snacks)\b/.exec(text);
    if (direct?.[1]) return direct[1].replace(/s$/, '');

    const count = /\bhow many\s+([a-z][a-z\s]{2,30})\s+(?:are there|items|item)\b/.exec(text);
    if (count?.[1]) {
      return count[1]
        .replace(/\b(menu|category|categories|items|item)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return null;
  }

  private orderTotal(order: any) {
    if (order?.taxInvoice?.grandTotal !== undefined && order?.taxInvoice?.grandTotal !== null) {
      return this.toNumber(order.taxInvoice.grandTotal);
    }

    return Array.isArray(order?.items)
      ? order.items.reduce((sum: number, item: any) => sum + this.toNumber(item.totalPrice), 0)
      : 0;
  }

  private cleanOrder(order: any) {
    const items = Array.isArray(order?.items) ? order.items : [];
    return {
      orderNumber: order?.orderNumber || null,
      code: order?.orderNumber ? `#${order.orderNumber}` : 'No order number',
      status: String(order?.status || 'UNKNOWN'),
      customerName: order?.customerName || 'Walk-in / not saved',
      customerPhone: order?.customerPhone || null,
      tableName: order?.table?.name || 'No table',
      areaName: order?.table?.area?.name || 'No area',
      total: this.money(this.orderTotal(order)),
      updatedAt: order?.updatedAt || order?.createdAt || null,
      invoiceCode: order?.taxInvoice?.invoiceCode || null,
      invoiceStatus: order?.taxInvoice?.status || null,
      items: items.map((item: any) => ({
        name: item?.menuItem?.name || item?.customName || 'Item',
        quantity: this.toNumber(item?.quantity),
        unitPrice: this.money(item?.unitPrice),
        total: this.money(item?.totalPrice),
        status: String(item?.status || ''),
        note: item?.note || null,
      })),
    };
  }

  private activeOrderStatuses() {
    return ['OPEN', 'SENT_TO_KITCHEN', 'BILLED'] as any[];
  }

  async getFloorAreaSummary(businessId: string, message = '') {
    const areaName = this.extractAreaName(message);
    const areas = await this.prisma.floorArea.findMany({
      where: {
        businessId,
        ...(areaName
          ? {
              name: {
                contains: areaName,
                mode: 'insensitive' as any,
              },
            }
          : {}),
      },
      include: {
        tables: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    return {
      areaName,
      totalAreas: areas.length,
      totalTables: areas.reduce((sum, area) => sum + area.tables.length, 0),
      areas: areas.map((area) => {
        const tables = area.tables || [];
        return {
          id: area.id,
          name: area.name,
          isActive: area.isActive,
          tableCount: tables.length,
          free: tables.filter((table) => String(table.status).toUpperCase() === 'FREE').length,
          occupied: tables.filter((table) => String(table.status).toUpperCase() === 'OCCUPIED').length,
          billed: tables.filter((table) => String(table.status).toUpperCase() === 'BILLED').length,
          reserved: tables.filter((table) => String(table.status).toUpperCase() === 'RESERVED').length,
          seats: tables.reduce((sum, table) => sum + this.toNumber((table as any).seats || table.capacity), 0),
          tables: tables.map((table) => ({
            name: table.name,
            status: table.status,
            seats: (table as any).seats || table.capacity,
          })),
        };
      }),
    };
  }

  async getTableStatus(businessId: string, message = '') {
    const areaName = this.extractAreaName(message);
    const tableToken = this.extractTableToken(message);

    const rows = await this.prisma.restaurantTable.findMany({
      where: {
        businessId,
        ...(tableToken ? { name: { equals: tableToken, mode: 'insensitive' as any } } : {}),
        ...(areaName ? { area: { name: { contains: areaName, mode: 'insensitive' as any } } } : {}),
      },
      include: {
        area: true,
        orders: {
          where: { status: { in: this.activeOrderStatuses() } },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          include: { taxInvoice: true },
        },
      },
      orderBy: [{ areaId: 'asc' }, { name: 'asc' }],
      take: 500,
    });

    const normalizedRows = rows.map((row) => {
      const activeOrder = row.orders?.[0] || null;
      return {
        id: row.id,
        name: row.name,
        status: String(row.status || 'UNKNOWN').toUpperCase(),
        areaName: row.area?.name || 'No area',
        capacity: row.capacity,
        seats: (row as any).seats || row.capacity,
        activeOrder: activeOrder
          ? {
              orderNumber: activeOrder.orderNumber,
              status: activeOrder.status,
              invoiceCode: activeOrder.taxInvoice?.invoiceCode || null,
              total: this.money(activeOrder.taxInvoice?.grandTotal || 0),
            }
          : null,
      };
    });

    return {
      supported: true,
      tableToken,
      areaName,
      total: normalizedRows.length,
      free: normalizedRows.filter((row) => row.status === 'FREE').length,
      occupied: normalizedRows.filter((row) => row.status === 'OCCUPIED').length,
      billed: normalizedRows.filter((row) => row.status === 'BILLED').length,
      reserved: normalizedRows.filter((row) => row.status === 'RESERVED').length,
      matched: tableToken ? normalizedRows.filter((row) => row.name.toUpperCase() === tableToken) : [],
      rows: normalizedRows.slice(0, 50),
    };
  }

  async getTableDetail(businessId: string, message = '') {
    const tableToken = this.extractTableToken(message);
    if (!tableToken) {
      return { found: false, tableToken, reason: 'NO_TABLE_TOKEN' };
    }

    const table = await this.prisma.restaurantTable.findFirst({
      where: { businessId, name: { equals: tableToken, mode: 'insensitive' as any } },
      include: {
        area: true,
        orders: {
          where: { status: { in: this.activeOrderStatuses() } },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          include: {
            taxInvoice: true,
            items: { include: { menuItem: true } },
          },
        },
      },
    });

    if (!table) return { found: false, tableToken, reason: 'NOT_FOUND' };

    const activeOrder = table.orders?.[0] || null;
    return {
      found: true,
      table: {
        name: table.name,
        status: table.status,
        areaName: table.area?.name || 'No area',
        capacity: table.capacity,
        seats: (table as any).seats || table.capacity,
        shape: table.shape || 'Not set',
        activeOrder: activeOrder ? this.cleanOrder(activeOrder) : null,
      },
    };
  }

  async getTableBillLookup(businessId: string, message = '') {
    const tableToken = this.extractTableToken(message);
    if (!tableToken) return { found: false, tableToken, reason: 'NO_TABLE_TOKEN' };

    const table = await this.prisma.restaurantTable.findFirst({
      where: { businessId, name: { equals: tableToken, mode: 'insensitive' as any } },
      include: {
        area: true,
        orders: {
          where: { status: { in: this.activeOrderStatuses() } },
          orderBy: { updatedAt: 'desc' },
          take: 1,
          include: {
            taxInvoice: true,
            items: { include: { menuItem: true } },
          },
        },
      },
    });

    if (!table) return { found: false, tableToken, reason: 'NOT_FOUND' };

    const activeOrder = table.orders?.[0] || null;
    return {
      found: true,
      tableName: table.name,
      areaName: table.area?.name || 'No area',
      tableStatus: table.status,
      order: activeOrder ? this.cleanOrder(activeOrder) : null,
    };
  }

  async getOrderLookup(businessId: string, message = '') {
    const tableToken = this.extractTableToken(message);
    let table: any = null;

    if (tableToken) {
      table = await this.prisma.restaurantTable.findFirst({
        where: { businessId, name: { equals: tableToken, mode: 'insensitive' as any } },
        include: { area: true },
      });

      if (!table) {
        return { supported: true, tableToken, orders: [], notFoundTable: true };
      }
    }

    const orders = await this.prisma.order.findMany({
      where: {
        businessId,
        status: { in: this.activeOrderStatuses() },
        ...(table ? { tableId: table.id } : {}),
      },
      include: {
        table: { include: { area: true } },
        taxInvoice: true,
        items: { include: { menuItem: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: table ? 10 : 20,
    });

    return {
      supported: true,
      tableToken,
      orders: orders.map((order) => this.cleanOrder(order)),
    };
  }

  async getMenuSummary(businessId: string, message = '') {
    const categoryName = this.extractMenuCategoryName(message);
    const [items, categories, types, departments] = await Promise.all([
      this.prisma.menuItem.findMany({
        where: {
          businessId,
          isDeleted: false,
          ...(categoryName ? { category: { name: { contains: categoryName, mode: 'insensitive' as any } } } : {}),
        },
        include: { category: true, department: true, type: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
      this.prisma.menuCategory.findMany({ where: { businessId }, orderBy: { name: 'asc' } }),
      this.prisma.menuType.findMany({ where: { businessId }, include: { category: true }, orderBy: { name: 'asc' } }),
      this.prisma.productionDepartment.findMany({ where: { businessId }, orderBy: { name: 'asc' } }),
    ]);

    return {
      categoryName,
      totalItems: items.length,
      availableItems: items.filter((item) => item.isAvailable).length,
      unavailableItems: items.filter((item) => !item.isAvailable).length,
      visibleInPos: items.filter((item) => item.showInPOS).length,
      hiddenFromPos: items.filter((item) => !item.showInPOS).length,
      totalCategories: categories.length,
      activeCategories: categories.filter((category) => category.isActive).length,
      totalTypes: types.length,
      activeTypes: types.filter((type) => type.isActive).length,
      totalDepartments: departments.length,
      activeDepartments: departments.filter((department) => department.isActive).length,
      categoryBreakdown: categories.map((category) => ({
        name: category.name,
        isActive: category.isActive,
        itemCount: items.filter((item) => item.categoryId === category.id).length,
      })),
      departmentBreakdown: departments.map((department) => ({
        name: department.name,
        ticketType: department.ticketType,
        isActive: department.isActive,
        itemCount: items.filter((item) => item.departmentId === department.id).length,
      })),
    };
  }

  async getMenuCategorySummary(businessId: string, message = '') {
    const categoryName = this.extractMenuCategoryName(message);
    return this.getMenuSummary(businessId, categoryName ? `${categoryName} items` : message);
  }
}