import { Injectable, NotFoundException } from '@nestjs/common';
import {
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
type ReportQuery = Record<string, string | undefined>;
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}
  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  private money(value: unknown) {
    return this.toNumber(value).toFixed(2);
  }
  private clean(value: unknown) {
    return String(value ?? '').trim();
  }
  private parseDate(value: unknown) {
    const cleanValue = this.clean(value);
    if (!cleanValue) return null;
    const date = new Date(cleanValue);
    if (Number.isNaN(date.getTime())) return null;
    return date;
  }
  private startOfToday() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
  }
  private endOfToday() {
    const date = new Date();
    date.setHours(23, 59, 59, 999);
    return date;
  }
  private daysAgo(days: number) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    date.setHours(0, 0, 0, 0);
    return date;
  }
  private getRange(query: ReportQuery, mode: 'today' | 'last30' = 'last30') {
    const from = this.parseDate(query.from);
    const to = this.parseDate(query.to);
    const fallbackFrom = mode === 'today' ? this.startOfToday() : this.daysAgo(30);
    const fallbackTo = mode === 'today' ? this.endOfToday() : new Date();
    return {
      from: from ?? fallbackFrom,
      to: to ?? fallbackTo,
    };
  }
  private getTake(query: ReportQuery) {
    const take = Number(query.take ?? 100);
    if (!Number.isFinite(take)) return 100;
    return Math.min(Math.max(Math.floor(take), 1), 500);
  }
  private dateWhere(field: string, from: Date, to: Date) {
    return {
      [field]: {
        gte: from,
        lte: to,
      },
    };
  }
  private serializeDecimalObject<T extends Record<string, any>>(row: T) {
    const copy: Record<string, any> = { ...row };
    for (const key of Object.keys(copy)) {
      const value = copy[key];
      if (
        value &&
        typeof value === 'object' &&
        typeof value.toString === 'function' &&
        value.constructor?.name === 'Decimal'
      ) {
        copy[key] = value.toString();
      }
    }
    return copy as T;
  }
  private serializePayment(payment: any) {
    return {
      ...this.serializeDecimalObject(payment),
      parts: Array.isArray(payment.parts)
        ? payment.parts.map((part: any) => this.serializeDecimalObject(part))
        : [],
    };
  }
  private serializeInvoice(invoice: any) {
    return {
      ...this.serializeDecimalObject(invoice),
      items: Array.isArray(invoice.items)
        ? invoice.items.map((item: any) => this.serializeDecimalObject(item))
        : undefined,
    };
  }
  async getOverview(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query, 'today');
    const [
      invoices,
      payments,
      cashSessions,
      cashMovements,
      cbmsLogs,
      ledgerAccounts,
      inventoryItems,
      inventoryBatches,
    ] = await Promise.all([
      this.prisma.taxInvoice.findMany({
        where: {
          businessId,
          finalizedAt: {
            gte: from,
            lte: to,
          },
        },
      }),
      this.prisma.paymentReceipt.findMany({
        where: {
          businessId,
          receivedAt: {
            gte: from,
            lte: to,
          },
        },
        include: {
          parts: true,
        },
      }),
      this.prisma.cashSession.findMany({
        where: {
          businessId,
          openedAt: {
            gte: from,
            lte: to,
          },
        },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          businessId,
          createdAt: {
            gte: from,
            lte: to,
          },
        },
      }),
      this.prisma.cbmsSyncLog.findMany({
        where: {
          businessId,
          createdAt: {
            gte: from,
            lte: to,
          },
        },
      }),
      this.prisma.ledgerAccount.findMany({
        where: {
          businessId,
        },
      }),
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          isTrashed: false,
        },
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
        },
      }),
    ]);
    const finalizedInvoices = invoices.filter(
      (invoice) => invoice.status === TaxInvoiceStatus.FINALIZED,
    );
    const sales = finalizedInvoices.reduce(
      (acc, invoice) => {
        acc.subtotal += this.toNumber(invoice.subtotal);
        acc.taxableAmount += this.toNumber(invoice.taxableAmount);
        acc.nonTaxableAmount += this.toNumber(invoice.nonTaxableAmount);
        acc.vatAmount += this.toNumber(invoice.vatAmount);
        acc.discountAmount += this.toNumber(invoice.discountAmount);
        acc.grandTotal += this.toNumber(invoice.grandTotal);
        return acc;
      },
      {
        subtotal: 0,
        taxableAmount: 0,
        nonTaxableAmount: 0,
        vatAmount: 0,
        discountAmount: 0,
        grandTotal: 0,
      },
    );
    const paymentSummary = payments.reduce(
      (acc, payment) => {
        const amount = this.toNumber(payment.amount);
        acc.total += amount;
        if (payment.method === PaymentMethod.Cash) acc.cash += amount;
        if (payment.method === PaymentMethod.QR) acc.qr += amount;
        if (payment.method === PaymentMethod.Card) acc.card += amount;
        if (payment.method === PaymentMethod.Credit) acc.credit += amount;
        if (payment.method === PaymentMethod.Mixed) acc.mixed += amount;
        if (payment.settlementStatus === PaymentSettlementStatus.Pending) {
          acc.pendingSettlement += amount;
        }
        if (payment.status === PaymentStatus.Voided) acc.voided += amount;
        if (payment.status === PaymentStatus.Refunded) acc.refunded += amount;
        return acc;
      },
      {
        total: 0,
        cash: 0,
        qr: 0,
        card: 0,
        credit: 0,
        mixed: 0,
        pendingSettlement: 0,
        voided: 0,
        refunded: 0,
      },
    );
    const cashSummary = cashSessions.reduce(
      (acc, session) => {
        acc.expectedCash += this.toNumber(session.expectedCash);
        acc.cashIn += this.toNumber(session.cashIn);
        acc.cashOut += this.toNumber(session.cashOut);
        acc.difference += this.toNumber(session.difference);
        return acc;
      },
      {
        expectedCash: 0,
        cashIn: 0,
        cashOut: 0,
        difference: 0,
      },
    );
    const cashMovementSummary = cashMovements.reduce(
      (acc, movement) => {
        if (movement.direction === 'CashIn') {
          acc.cashIn += this.toNumber(movement.amount);
        } else {
          acc.cashOut += this.toNumber(movement.amount);
        }
        return acc;
      },
      {
        cashIn: 0,
        cashOut: 0,
      },
    );
    const cbmsSummary = cbmsLogs.reduce(
      (acc, log) => {
        if (log.status === CbmsSyncStatus.PENDING) acc.pending += 1;
        if (log.status === CbmsSyncStatus.SUCCESS) acc.success += 1;
        if (log.status === CbmsSyncStatus.FAILED) acc.failed += 1;
        if (log.status === CbmsSyncStatus.SKIPPED) acc.skipped += 1;
        return acc;
      },
      {
        pending: 0,
        success: 0,
        failed: 0,
        skipped: 0,
      },
    );
    const ledgerSummary = ledgerAccounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        if (account.status === LedgerAccountStatus.Active) acc.activeAccounts += 1;
        if (account.status === LedgerAccountStatus.Blocked) acc.blockedAccounts += 1;
        if (account.status === LedgerAccountStatus.Archived) acc.archivedAccounts += 1;
        if (account.type === 'Supplier') {
          acc.supplierPayable += balance;
        } else {
          acc.customerDue += balance;
        }
        return acc;
      },
      {
        customerDue: 0,
        supplierPayable: 0,
        activeAccounts: 0,
        blockedAccounts: 0,
        archivedAccounts: 0,
      },
    );
    const inventorySummary = inventoryItems.reduce(
      (acc, item) => {
        const stock = this.toNumber(item.currentStock);
        const lowLimit = this.toNumber(item.lowStockLimit);
        const cost = this.toNumber(item.costPrice);
        acc.stockValue += stock * cost;
        if (item.isActive) acc.activeItems += 1;
        if (stock <= lowLimit) acc.lowStockItems += 1;
        return acc;
      },
      {
        activeItems: 0,
        lowStockItems: 0,
        stockValue: 0,
      },
    );
    const now = Date.now();
    const expiredBatches = inventoryBatches.filter((batch) => {
      if (!batch.expiryDate) return false;
      return batch.expiryDate.getTime() < now && this.toNumber(batch.quantityRemaining) > 0;
    });
    return {
      range: {
        from,
        to,
      },
      sales: {
        invoiceCount: finalizedInvoices.length,
        voidedInvoiceCount: invoices.filter((invoice) => invoice.status === TaxInvoiceStatus.VOIDED).length,
        subtotal: this.money(sales.subtotal),
        taxableAmount: this.money(sales.taxableAmount),
        nonTaxableAmount: this.money(sales.nonTaxableAmount),
        vatAmount: this.money(sales.vatAmount),
        discountAmount: this.money(sales.discountAmount),
        grandTotal: this.money(sales.grandTotal),
        averageTicket: this.money(
          finalizedInvoices.length > 0 ? sales.grandTotal / finalizedInvoices.length : 0,
        ),
      },
      payments: {
        receiptCount: payments.length,
        total: this.money(paymentSummary.total),
        cash: this.money(paymentSummary.cash),
        qr: this.money(paymentSummary.qr),
        card: this.money(paymentSummary.card),
        credit: this.money(paymentSummary.credit),
        mixed: this.money(paymentSummary.mixed),
        pendingSettlement: this.money(paymentSummary.pendingSettlement),
        voided: this.money(paymentSummary.voided),
        refunded: this.money(paymentSummary.refunded),
      },
      cash: {
        sessionCount: cashSessions.length,
        openSessions: cashSessions.filter((session) => session.status === CashSessionStatus.Open).length,
        closedSessions: cashSessions.filter((session) => session.status === CashSessionStatus.Closed).length,
        expectedCash: this.money(cashSummary.expectedCash),
        cashIn: this.money(cashSummary.cashIn),
        cashOut: this.money(cashSummary.cashOut),
        difference: this.money(cashSummary.difference),
        movementCashIn: this.money(cashMovementSummary.cashIn),
        movementCashOut: this.money(cashMovementSummary.cashOut),
      },
      cbms: cbmsSummary,
      ledger: {
        customerDue: this.money(ledgerSummary.customerDue),
        supplierPayable: this.money(ledgerSummary.supplierPayable),
        activeAccounts: ledgerSummary.activeAccounts,
        blockedAccounts: ledgerSummary.blockedAccounts,
        archivedAccounts: ledgerSummary.archivedAccounts,
      },
      inventory: {
        activeItems: inventorySummary.activeItems,
        lowStockItems: inventorySummary.lowStockItems,
        expiredBatches: expiredBatches.length,
        stockValue: this.money(inventorySummary.stockValue),
      },
      certificationNote:
        'This dashboard is IRD/CBMS-ready reporting foundation only. Actual certification/approval must come from IRD or an authorized approval process.',
    };
  }
  async getTaxInvoices(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const take = this.getTake(query);
    const search = this.clean(query.search);
    const status = this.clean(query.status);
    const where: Prisma.TaxInvoiceWhereInput = {
      businessId,
      finalizedAt: {
        gte: from,
        lte: to,
      },
    };
    if (status && status !== 'All') {
      where.status = status as TaxInvoiceStatus;
    }
    if (search) {
      where.OR = [
        { invoiceCode: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search, mode: 'insensitive' } },
        { customerPanOrVat: { contains: search, mode: 'insensitive' } },
      ];
    }
    const invoices = await this.prisma.taxInvoice.findMany({
      where,
      include: {
        _count: {
          select: {
            items: true,
            cbmsSyncLogs: true,
            printLogs: true,
          },
        },
      },
      orderBy: {
        finalizedAt: 'desc',
      },
      take,
    });
    const totals = invoices.reduce(
      (acc, invoice) => {
        acc.grandTotal += this.toNumber(invoice.grandTotal);
        acc.vatAmount += this.toNumber(invoice.vatAmount);
        acc.taxableAmount += this.toNumber(invoice.taxableAmount);
        acc.nonTaxableAmount += this.toNumber(invoice.nonTaxableAmount);
        return acc;
      },
      {
        grandTotal: 0,
        vatAmount: 0,
        taxableAmount: 0,
        nonTaxableAmount: 0,
      },
    );
    return {
      range: { from, to },
      count: invoices.length,
      totals: {
        grandTotal: this.money(totals.grandTotal),
        vatAmount: this.money(totals.vatAmount),
        taxableAmount: this.money(totals.taxableAmount),
        nonTaxableAmount: this.money(totals.nonTaxableAmount),
      },
      invoices: invoices.map((invoice) => this.serializeInvoice(invoice)),
    };
  }
  async getTaxInvoiceDetail(businessId: string, id: string) {
    const invoice = await this.prisma.taxInvoice.findFirst({
      where: {
        id,
        businessId,
      },
      include: {
        items: true,
        cbmsSyncLogs: {
          orderBy: {
            createdAt: 'desc',
          },
        },
        printLogs: {
          orderBy: {
            printedAt: 'desc',
          },
        },
        fiscalYear: true,
        order: true,
      },
    });
    if (!invoice) {
      throw new NotFoundException('Tax invoice not found');
    }
    return this.serializeInvoice(invoice);
  }
  async getPaymentReceipts(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const take = this.getTake(query);
    const search = this.clean(query.search);
    const method = this.clean(query.method);
    const status = this.clean(query.status);
    const settlementStatus = this.clean(query.settlementStatus);
    const source = this.clean(query.source);
    const where: Prisma.PaymentReceiptWhereInput = {
      businessId,
      receivedAt: {
        gte: from,
        lte: to,
      },
    };
    if (method && method !== 'All') where.method = method as PaymentMethod;
    if (status && status !== 'All') where.status = status as PaymentStatus;
    if (settlementStatus && settlementStatus !== 'All') {
      where.settlementStatus = settlementStatus as PaymentSettlementStatus;
    }
    if (source && source !== 'All') where.source = source as any;
    if (search) {
      where.OR = [
        { receiptNumber: { contains: search, mode: 'insensitive' } },
        { sourceReference: { contains: search, mode: 'insensitive' } },
        { accountName: { contains: search, mode: 'insensitive' } },
        { referenceNumber: { contains: search, mode: 'insensitive' } },
        { receivedByName: { contains: search, mode: 'insensitive' } },
      ];
    }
    const payments = await this.prisma.paymentReceipt.findMany({
      where,
      include: {
        parts: true,
      },
      orderBy: {
        receivedAt: 'desc',
      },
      take,
    });
    const totals = payments.reduce(
      (acc, payment) => {
        const amount = this.toNumber(payment.amount);
        acc.total += amount;
        if (payment.method === PaymentMethod.Cash) acc.cash += amount;
        if (payment.method === PaymentMethod.QR) acc.qr += amount;
        if (payment.method === PaymentMethod.Card) acc.card += amount;
        if (payment.method === PaymentMethod.Credit) acc.credit += amount;
        if (payment.method === PaymentMethod.Mixed) acc.mixed += amount;
        return acc;
      },
      {
        total: 0,
        cash: 0,
        qr: 0,
        card: 0,
        credit: 0,
        mixed: 0,
      },
    );
    return {
      range: { from, to },
      count: payments.length,
      totals: {
        total: this.money(totals.total),
        cash: this.money(totals.cash),
        qr: this.money(totals.qr),
        card: this.money(totals.card),
        credit: this.money(totals.credit),
        mixed: this.money(totals.mixed),
      },
      payments: payments.map((payment) => this.serializePayment(payment)),
    };
  }
  async getCashSessions(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const take = this.getTake(query);
    const status = this.clean(query.status);
    const search = this.clean(query.search);
    const where: Prisma.CashSessionWhereInput = {
      businessId,
      openedAt: {
        gte: from,
        lte: to,
      },
    };
    if (status && status !== 'All') {
      where.status = status as CashSessionStatus;
    }
    if (search) {
      where.OR = [
        { sessionNumber: { contains: search, mode: 'insensitive' } },
        { terminalId: { contains: search, mode: 'insensitive' } },
        { openedByName: { contains: search, mode: 'insensitive' } },
        { closedByName: { contains: search, mode: 'insensitive' } },
      ];
    }
    const sessions = await this.prisma.cashSession.findMany({
      where,
      orderBy: {
        openedAt: 'desc',
      },
      take,
    });
    const totals = sessions.reduce(
      (acc, session) => {
        acc.openingCash += this.toNumber(session.openingCash);
        acc.expectedCash += this.toNumber(session.expectedCash);
        acc.countedCash += this.toNumber(session.countedCash);
        acc.cashIn += this.toNumber(session.cashIn);
        acc.cashOut += this.toNumber(session.cashOut);
        acc.difference += this.toNumber(session.difference);
        return acc;
      },
      {
        openingCash: 0,
        expectedCash: 0,
        countedCash: 0,
        cashIn: 0,
        cashOut: 0,
        difference: 0,
      },
    );
    return {
      range: { from, to },
      count: sessions.length,
      totals: {
        openingCash: this.money(totals.openingCash),
        expectedCash: this.money(totals.expectedCash),
        countedCash: this.money(totals.countedCash),
        cashIn: this.money(totals.cashIn),
        cashOut: this.money(totals.cashOut),
        difference: this.money(totals.difference),
      },
      sessions: sessions.map((session) => this.serializeDecimalObject(session)),
    };
  }
  async getCashSessionDetail(businessId: string, id: string) {
    const session = await this.prisma.cashSession.findFirst({
      where: {
        id,
        businessId,
      },
    });
    if (!session) {
      throw new NotFoundException('Cash session not found');
    }
    const [payments, movements] = await Promise.all([
      this.prisma.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: id,
        },
        include: {
          parts: true,
        },
        orderBy: {
          receivedAt: 'desc',
        },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          businessId,
          cashSessionId: id,
        },
        orderBy: {
          createdAt: 'desc',
        },
      }),
    ]);
    return {
      session: this.serializeDecimalObject(session),
      payments: payments.map((payment) => this.serializePayment(payment)),
      movements: movements.map((movement) => this.serializeDecimalObject(movement)),
    };
  }
  async getCbmsSyncLogs(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const take = this.getTake(query);
    const status = this.clean(query.status);
    const search = this.clean(query.search);
    const where: Prisma.CbmsSyncLogWhereInput = {
      businessId,
      createdAt: {
        gte: from,
        lte: to,
      },
    };
    if (status && status !== 'All') {
      where.status = status as CbmsSyncStatus;
    }
    if (search) {
      where.OR = [
        { lastError: { contains: search, mode: 'insensitive' } },
        {
          taxInvoice: {
            invoiceCode: {
              contains: search,
              mode: 'insensitive',
            },
          },
        },
      ];
    }
    const logs = await this.prisma.cbmsSyncLog.findMany({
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
      orderBy: {
        createdAt: 'desc',
      },
      take,
    });
    const counts = logs.reduce(
      (acc, log) => {
        if (log.status === CbmsSyncStatus.PENDING) acc.pending += 1;
        if (log.status === CbmsSyncStatus.SUCCESS) acc.success += 1;
        if (log.status === CbmsSyncStatus.FAILED) acc.failed += 1;
        if (log.status === CbmsSyncStatus.SKIPPED) acc.skipped += 1;
        return acc;
      },
      {
        pending: 0,
        success: 0,
        failed: 0,
        skipped: 0,
      },
    );
    return {
      range: { from, to },
      counts,
      logs: logs.map((log) => ({
        ...log,
        taxInvoice: log.taxInvoice
          ? this.serializeDecimalObject(log.taxInvoice)
          : null,
      })),
    };
  }
  async getLedgerSummary(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const [accounts, entries] = await Promise.all([
      this.prisma.ledgerAccount.findMany({
        where: {
          businessId,
        },
        orderBy: {
          currentBalance: 'desc',
        },
        take: 50,
      }),
      this.prisma.ledgerEntry.findMany({
        where: {
          businessId,
          createdAt: {
            gte: from,
            lte: to,
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: 100,
        include: {
          account: {
            select: {
              id: true,
              code: true,
              name: true,
              type: true,
              status: true,
            },
          },
        },
      }),
    ]);
    const summary = accounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        if (account.type === 'Supplier') {
          acc.supplierPayable += balance;
        } else {
          acc.customerDue += balance;
        }
        if (account.status === LedgerAccountStatus.Blocked) acc.blockedAccounts += 1;
        if (account.status === LedgerAccountStatus.Archived) acc.archivedAccounts += 1;
        return acc;
      },
      {
        customerDue: 0,
        supplierPayable: 0,
        blockedAccounts: 0,
        archivedAccounts: 0,
      },
    );
    const entrySummary = entries.reduce(
      (acc, entry) => {
        acc.debit += this.toNumber(entry.debitAmount);
        acc.credit += this.toNumber(entry.creditAmount);
        if (entry.isVoided) acc.voided += 1;
        return acc;
      },
      {
        debit: 0,
        credit: 0,
        voided: 0,
      },
    );
    return {
      range: { from, to },
      summary: {
        customerDue: this.money(summary.customerDue),
        supplierPayable: this.money(summary.supplierPayable),
        blockedAccounts: summary.blockedAccounts,
        archivedAccounts: summary.archivedAccounts,
        periodDebit: this.money(entrySummary.debit),
        periodCredit: this.money(entrySummary.credit),
        voidedEntries: entrySummary.voided,
      },
      topAccounts: accounts.map((account) => this.serializeDecimalObject(account)),
      recentEntries: entries.map((entry) => this.serializeDecimalObject(entry)),
    };
  }
  async getInventorySummary(businessId: string, query: ReportQuery) {
    const { from, to } = this.getRange(query);
    const [items, batches, movements] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          isTrashed: false,
        },
        orderBy: {
          updatedAt: 'desc',
        },
        take: 200,
      }),
      this.prisma.inventoryStockBatch.findMany({
        where: {
          businessId,
        },
        orderBy: {
          updatedAt: 'desc',
        },
        take: 200,
      }),
      this.prisma.inventoryStockMovement.findMany({
        where: {
          businessId,
          createdAt: {
            gte: from,
            lte: to,
          },
        },
        include: {
          item: {
            select: {
              id: true,
              name: true,
              unit: true,
              section: true,
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: 200,
      }),
    ]);
    const summary = items.reduce(
      (acc, item) => {
        const stock = this.toNumber(item.currentStock);
        const lowLimit = this.toNumber(item.lowStockLimit);
        const cost = this.toNumber(item.costPrice);
        if (item.isActive) acc.activeItems += 1;
        if (stock <= lowLimit) acc.lowStockItems += 1;
        acc.stockValue += stock * cost;
        return acc;
      },
      {
        activeItems: 0,
        lowStockItems: 0,
        stockValue: 0,
      },
    );
    const now = Date.now();
    const expiredBatches = batches.filter((batch) => {
      if (!batch.expiryDate) return false;
      return batch.expiryDate.getTime() < now && this.toNumber(batch.quantityRemaining) > 0;
    });
    const movementSummary = movements.reduce(
      (acc, movement) => {
        const qty = this.toNumber(movement.quantity);
        const value = this.toNumber(movement.totalCost);
        acc.quantity += qty;
        acc.value += value;
        acc.byAction[movement.actionType] =
          (acc.byAction[movement.actionType] ?? 0) + qty;
        return acc;
      },
      {
        quantity: 0,
        value: 0,
        byAction: {} as Record<string, number>,
      },
    );
    return {
      range: { from, to },
      summary: {
        activeItems: summary.activeItems,
        lowStockItems: summary.lowStockItems,
        expiredBatches: expiredBatches.length,
        stockValue: this.money(summary.stockValue),
        movementQuantity: this.money(movementSummary.quantity),
        movementValue: this.money(movementSummary.value),
        movementsByAction: movementSummary.byAction,
      },
      lowStockItems: items
        .filter((item) => this.toNumber(item.currentStock) <= this.toNumber(item.lowStockLimit))
        .slice(0, 30)
        .map((item) => this.serializeDecimalObject(item)),
      expiredBatches: expiredBatches.slice(0, 30).map((batch) => this.serializeDecimalObject(batch)),
      recentMovements: movements.map((movement) => this.serializeDecimalObject(movement)),
    };
  }
}
