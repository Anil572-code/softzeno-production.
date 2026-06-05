import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';import {
  AuditAction,
  CbmsSyncStatus,
  OrderStatus,
  PaymentSource,
  PaymentStatus,
  Prisma,
  TaxInvoiceStatus,
} from '@prisma/client';

import { PrismaService } from '../../../database/prisma/prisma.service';

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}
  private isFinalBillableOrderItemStatus(status: unknown): boolean {
    const cleanStatus = String(status || '').toUpperCase();
    return !(
      cleanStatus.includes('PENDING') ||
      cleanStatus.includes('DRAFT') ||
      cleanStatus.includes('UNPLACED') ||
      cleanStatus.includes('CANCEL') ||
      cleanStatus.includes('VOID') ||
      cleanStatus.includes('RETURN') ||
      cleanStatus.includes('REFUND')
    );
  }

  async getOrderBillPreview(businessId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException(
        'Only completed orders can be used for billing preview',
      );
    }

    if (order.items.length === 0) {
      throw new BadRequestException('Order has no items');
    }

    const vatRate = new Prisma.Decimal(0.13);
    const vatDivisor = new Prisma.Decimal(1.13);

    let subtotal = new Prisma.Decimal(0);
    let taxableAmount = new Prisma.Decimal(0);
    let vatAmount = new Prisma.Decimal(0);
    let nonTaxableAmount = new Prisma.Decimal(0);
    const items = order.items.map((item) => {
      const lineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
      const itemName = item.menuItem?.name ?? item.customName ?? 'Custom Item';
      const categoryName =
        item.menuItem?.category?.name ?? item.customCategoryName ?? 'Custom';
      const departmentName =
        item.menuItem?.department?.name ??
        item.customDepartmentName ??
        'Counter';
      const ticketType =
        item.menuItem?.department?.ticketType ??
        item.customTicketType ??
        'BILLING_ONLY';
      // IRD-safe default: custom/manual items are treated as VAT-included.
      const vatIncluded = item.menuItem?.vatIncluded ?? true;
      let itemTaxableAmount = new Prisma.Decimal(0);
      let itemVatAmount = new Prisma.Decimal(0);
      let itemNonTaxableAmount = new Prisma.Decimal(0);
      const taxableBaseLineTotal = vatIncluded
        ? lineTotal.div(vatDivisor).toDecimalPlaces(2)
        : lineTotal;
      itemTaxableAmount = taxableBaseLineTotal;
      itemVatAmount = taxableBaseLineTotal.times(vatRate).toDecimalPlaces(2);
      taxableAmount = taxableAmount.plus(itemTaxableAmount);
      vatAmount = vatAmount.plus(itemVatAmount);
      subtotal = subtotal.plus(taxableBaseLineTotal);
      return {
        orderItemId: item.id,
        menuItemId: item.menuItemId,
        name: itemName,
        category: categoryName,
        department: departmentName,
        ticketType,
        quantity: item.quantity,
        unitPrice: this.toMoney(item.unitPrice),
        totalPrice: this.toMoney(item.totalPrice),
        vatIncluded,
        taxableAmount: this.toMoney(itemTaxableAmount),
        vatAmount: this.toMoney(itemVatAmount),
        nonTaxableAmount: this.toMoney(itemNonTaxableAmount),
        note: item.note,
      };
    });
    const grandTotal = taxableAmount.plus(nonTaxableAmount).plus(vatAmount).toDecimalPlaces(2);

    return {
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        table: order.table
          ? {
              id: order.table.id,
              name: order.table.name,
            }
          : null,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        createdAt: order.createdAt,
        completedAt: order.updatedAt,
      },
      tax: {
        vatRate: '13%',
        vatMode: 'MIXED_VAT_INCLUDED_AND_EXCLUDED',
      },
      items,
      totals: {
        subtotal: this.toMoney(subtotal),
        taxableAmount: this.toMoney(taxableAmount),
        vatAmount: this.toMoney(vatAmount),
        nonTaxableAmount: this.toMoney(nonTaxableAmount),
        discountAmount: this.toMoney(0),
        grandTotal: this.toMoney(grandTotal),
      },
      note: 'This is a bill preview only. It is not a final tax invoice.',
    };
  }

  private toMoney(value: Prisma.Decimal | number | string) {
  return new Prisma.Decimal(value).toFixed(2);
}
async getOrderProvisionalBillPreview(businessId: string, orderId: string) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      table: true,
      items: {
        include: {
          menuItem: {
            include: {
              category: true,
              department: true,
            },
          },
        },
        orderBy: {
          createdAt: 'asc',
        },
      },
      productionTickets: true,
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (order.items.length === 0) {
    throw new BadRequestException('Order has no items');
  }
  const isActiveBillItem = (item: any) => {
    const status = String(item.status || '').toUpperCase();
    return (
      !status.includes('PENDING') &&
      !status.includes('CANCEL') &&
      !status.includes('VOID') &&
      !status.includes('RETURN')
    );
  };
  const activeItems = order.items.filter(isActiveBillItem);
  if (activeItems.length === 0) {
    throw new BadRequestException(
      'Send order items first before printing provisional bill',
    );
  }
  const vatRate = new Prisma.Decimal(0.13);
  const vatDivisor = new Prisma.Decimal(1.13);
  let subtotal = new Prisma.Decimal(0);
  let taxableAmount = new Prisma.Decimal(0);
  let vatAmount = new Prisma.Decimal(0);
  let nonTaxableAmount = new Prisma.Decimal(0);
  const items = activeItems.map((item) => {
    const lineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
    const itemName = item.menuItem?.name ?? item.customName ?? 'Custom Item';
    const categoryName =
      item.menuItem?.category?.name ?? item.customCategoryName ?? 'Custom';
    const departmentName =
      item.menuItem?.department?.name ??
      item.customDepartmentName ??
      'Counter';
    const ticketType =
      item.menuItem?.department?.ticketType ??
      item.customTicketType ??
      'BILLING_ONLY';
    const vatIncluded = item.menuItem?.vatIncluded ?? true;
    let itemTaxableAmount = new Prisma.Decimal(0);
    let itemVatAmount = new Prisma.Decimal(0);
    let itemNonTaxableAmount = new Prisma.Decimal(0);
    const taxableBaseLineTotal = vatIncluded
      ? lineTotal.div(vatDivisor).toDecimalPlaces(2)
      : lineTotal;
    itemTaxableAmount = taxableBaseLineTotal;
    itemVatAmount = taxableBaseLineTotal.times(vatRate).toDecimalPlaces(2);
    taxableAmount = taxableAmount.plus(itemTaxableAmount);
    vatAmount = vatAmount.plus(itemVatAmount);
    subtotal = subtotal.plus(taxableBaseLineTotal);
    return {
      orderItemId: item.id,
      menuItemId: item.menuItemId,
      name: itemName,
      category: categoryName,
      department: departmentName,
      ticketType,
      quantity: item.quantity,
      unitPrice: this.toMoney(item.unitPrice),
      totalPrice: this.toMoney(item.totalPrice),
      vatIncluded,
      taxableAmount: this.toMoney(itemTaxableAmount),
      vatAmount: this.toMoney(itemVatAmount),
      nonTaxableAmount: this.toMoney(itemNonTaxableAmount),
      note: item.note,
      sentAt: item.updatedAt ?? item.createdAt,
    };
  });
  const grandTotal = taxableAmount.plus(nonTaxableAmount).plus(vatAmount).toDecimalPlaces(2);
  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      table: order.table
        ? {
            id: order.table.id,
            name: order.table.name,
          }
        : null,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      createdAt: order.createdAt,
      completedAt: null,
    },
    tax: {
      vatRate: '13%',
      vatMode: 'MIXED_VAT_INCLUDED_AND_EXCLUDED',
    },
    items,
    totals: {
      subtotal: this.toMoney(subtotal),
      taxableAmount: this.toMoney(taxableAmount),
      vatAmount: this.toMoney(vatAmount),
      nonTaxableAmount: this.toMoney(nonTaxableAmount),
      discountAmount: this.toMoney(0),
      grandTotal: this.toMoney(grandTotal),
    },
    note: 'PROVISIONAL BILL ONLY. This is not a final tax invoice.',
  };
}
async printProvisionalBill(
  businessId: string,
  userId: string,
  orderId: string,
) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      billPrintLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
      },
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (order.status === OrderStatus.CANCELLED) {
    throw new BadRequestException('Cancelled orders cannot be printed');
  }
  const billPreview = await this.getOrderProvisionalBillPreview(
    businessId,
    orderId,
  );
  const lastPrintNumber = order.billPrintLogs[0]?.printNumber ?? 0;
  const nextPrintNumber = lastPrintNumber + 1;
  const printLog = await this.prisma.billPrintLog.create({
    data: {
      businessId,
      orderId,
      printedByUserId: userId,
      printNumber: nextPrintNumber,
      note: 'Provisional thermal bill printed before final payment',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.REGULAR_BILL_PRINTED,
    entityType: 'Order',
    entityId: orderId,
    description: `Provisional thermal bill printed for order ${order.orderNumber}`,
    metadata: {
      orderId,
      printNumber: printLog.printNumber,
      printedAt: printLog.printedAt.toISOString(),
      billType: 'PROVISIONAL_BILL',
    },
  });
  return {
    billType: 'PROVISIONAL_BILL',
    label: 'PROVISIONAL BILL - NOT TAX INVOICE',
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt,
    printedBy: printLog.printedByUser,
    ...billPreview,
  };
}
async printRegularBill(
  businessId: string,
  userId: string,
  orderId: string,
) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      billPrintLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
      },
    },
  });

  if (!order) {
    throw new NotFoundException('Order not found');
  }

  if (order.status !== OrderStatus.COMPLETED) {
    throw new BadRequestException(
      'Only completed orders can be printed as regular bill',
    );
  }

  const lastPrintNumber = order.billPrintLogs[0]?.printNumber ?? 0;
  const nextPrintNumber = lastPrintNumber + 1;

  const billPreview = await this.getOrderBillPreview(businessId, orderId);

  const printLog = await this.prisma.billPrintLog.create({
    data: {
      businessId,
      orderId,
      printedByUserId: userId,
      printNumber: nextPrintNumber,
      note: 'Regular bill printed before final tax invoice',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  await this.createAuditLog({
  businessId,
  userId,
  action: AuditAction.REGULAR_BILL_PRINTED,
  entityType: 'Order',
  entityId: orderId,
  description: `Regular bill printed for order ${order.orderNumber}`,
  metadata: {
    orderId,
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt.toISOString(),
  },
});
  return {
    billType: 'REGULAR_BILL',
    label: 'NOT A TAX INVOICE',
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt,
    printedBy: printLog.printedByUser,
    ...billPreview,
  };
}
async ensureCurrentFiscalYear(businessId: string) {
  const fiscalYearName = '2082/83';

  const startsAt = new Date('2025-07-17T00:00:00.000Z');
  const endsAt = new Date('2026-07-16T23:59:59.999Z');

  const fiscalYear = await this.prisma.fiscalYear.upsert({
    where: {
      businessId_name: {
        businessId,
        name: fiscalYearName,
      },
    },
    update: {
      isActive: true,
      startsAt,
      endsAt,
    },
    create: {
      businessId,
      name: fiscalYearName,
      startsAt,
      endsAt,
      isActive: true,
    },
  });

  const sequence = await this.prisma.invoiceSequence.upsert({
    where: {
      businessId_fiscalYearId: {
        businessId,
        fiscalYearId: fiscalYear.id,
      },
    },
    update: {
      isActive: true,
    },
    create: {
      businessId,
      fiscalYearId: fiscalYear.id,
      prefix: fiscalYearName,
      currentNumber: 0,
      isActive: true,
    },
  });

  return {
    fiscalYear,
    sequence,
  };
}

async createFinalTaxInvoiceInTransaction(
  tx: Prisma.TransactionClient,
  businessId: string,
  userId: string,
  orderId: string,
  options: { discountPercent?: number; discountAmount?: number } = {},
) {
  const existingInvoice = await tx.taxInvoice.findFirst({
    where: {
      businessId,
      orderId,
    },
  });
  if (existingInvoice) {
    throw new BadRequestException(
      'Final tax invoice already exists for this order',
    );
  }
  const order = await tx.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      table: true,
      taxInvoice: true,
      items: {
        include: {
          menuItem: {
            include: {
              category: true,
              department: true,
            },
          },
        },
      },
      productionTickets: true,
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (
    order.status !== OrderStatus.COMPLETED &&
    order.status !== OrderStatus.BILLED
  ) {
    throw new BadRequestException(
      'Only billed/completed orders can be converted to final tax invoice',
    );
  }
  if (order.taxInvoice) {
    throw new BadRequestException(
      'Final tax invoice already exists for this order',
    );
  }
  if (order.items.length === 0) {
    throw new BadRequestException('Order has no items');
  }
  // Final invoice is allowed after KOT/BOT is placed.
  // Production ticket completion is operational tracking only, not a fiscal invoice blocker.
  const activeFiscalYear = await tx.fiscalYear.findFirst({
    where: {
      businessId,
      isActive: true,
    },
    orderBy: {
      startsAt: 'desc',
    },
  });
  if (!activeFiscalYear) {
    throw new BadRequestException(
      'No active fiscal year found. Please setup fiscal year first.',
    );
  }
  const activeSequence = await tx.invoiceSequence.findFirst({
    where: {
      businessId,
      fiscalYearId: activeFiscalYear.id,
      isActive: true,
    },
  });
  if (!activeSequence) {
    throw new BadRequestException(
      'No active invoice sequence found. Please setup invoice sequence first.',
    );
  }
  const vatRate = new Prisma.Decimal(0.13);
  const vatDivisor = new Prisma.Decimal(1.13);
  let subtotal = new Prisma.Decimal(0);
  const activeBillItems = order.items.filter((item) => {
    const status = String(item.status || '').toUpperCase();
    return !(
      status.includes('PENDING') ||
      status.includes('DRAFT') ||
      status.includes('UNPLACED') ||
      status.includes('CANCEL') ||
      status.includes('VOID') ||
      status.includes('RETURN') ||
      status.includes('REFUND')
    );
  });
  if (activeBillItems.length === 0) {
    throw new BadRequestException(
      'Order has no billable placed items for final tax invoice',
    );
  }
  const baseRows = activeBillItems.map((item) => {
    const menuLineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
    const vatIncluded = item.menuItem?.vatIncluded ?? true;
    const taxableBaseLineTotal = vatIncluded
      ? menuLineTotal.div(vatDivisor).toDecimalPlaces(2)
      : menuLineTotal;
    subtotal = subtotal.plus(taxableBaseLineTotal);
    return {
      item,
      menuLineTotal,
      taxableBaseLineTotal,
      itemName: item.menuItem?.name ?? item.customName ?? 'Custom Item',
      itemDescription:
        item.menuItem?.description ??
        item.customReason ??
        item.note ??
        undefined,
      vatIncluded,
    };
  });
  const finalSubtotal = subtotal.toDecimalPlaces(2);
  const rawDiscountPercent = new Prisma.Decimal(
    Number.isFinite(Number(options.discountPercent))
      ? Number(options.discountPercent)
      : 0,
  );
  const rawDiscountAmount = new Prisma.Decimal(
    Number.isFinite(Number(options.discountAmount))
      ? Number(options.discountAmount)
      : 0,
  );
  const discountByPercent = rawDiscountPercent.greaterThan(0)
    ? subtotal.times(rawDiscountPercent).div(100)
    : new Prisma.Decimal(0);
  const requestedDiscount = rawDiscountAmount.greaterThan(0)
    ? rawDiscountAmount
    : discountByPercent;
  const discountAmount = Prisma.Decimal.min(
    Prisma.Decimal.max(requestedDiscount, new Prisma.Decimal(0)),
    subtotal,
  ).toDecimalPlaces(2);
  let taxableAmount = new Prisma.Decimal(0);
  let vatAmount = new Prisma.Decimal(0);
  let nonTaxableAmount = new Prisma.Decimal(0);
  const invoiceItems = baseRows.map((row) => {
    const itemDiscount = subtotal.greaterThan(0)
      ? discountAmount.times(row.taxableBaseLineTotal).div(subtotal)
      : new Prisma.Decimal(0);
    const discountedTaxableLineTotal = row.taxableBaseLineTotal
      .minus(itemDiscount)
      .toDecimalPlaces(2);
    const itemTaxableAmount = discountedTaxableLineTotal;
    const itemVatAmount = discountedTaxableLineTotal
      .times(vatRate)
      .toDecimalPlaces(2);
    const itemNonTaxableAmount = new Prisma.Decimal(0);
    taxableAmount = taxableAmount.plus(itemTaxableAmount);
    vatAmount = vatAmount.plus(itemVatAmount);
    return {
      orderItemId: row.item.id,
      menuItemId: row.item.menuItemId,
      itemName: row.itemName,
      itemDescription: row.itemDescription,
      quantity: row.item.quantity,
      unitPrice: new Prisma.Decimal(row.item.unitPrice),
      totalPrice: row.menuLineTotal,
      vatIncluded: row.vatIncluded,
      taxableAmount: itemTaxableAmount.toDecimalPlaces(2),
      nonTaxableAmount: itemNonTaxableAmount.toDecimalPlaces(2),
      vatAmount: itemVatAmount.toDecimalPlaces(2),
    };
  });
  const finalTaxableAmount = taxableAmount.toDecimalPlaces(2);
  const finalVatAmount = vatAmount.toDecimalPlaces(2);
  const finalNonTaxableAmount = nonTaxableAmount.toDecimalPlaces(2);
  const grandTotal = finalTaxableAmount
    .plus(finalNonTaxableAmount)
    .plus(finalVatAmount)
    .toDecimalPlaces(2);
  const sequence = await tx.invoiceSequence.update({
    where: {
      id: activeSequence.id,
    },
    data: {
      currentNumber: {
        increment: 1,
      },
    },
  });
  const invoiceNumber = sequence.currentNumber;
  const invoiceCode = `${activeFiscalYear.name}-${invoiceNumber
    .toString()
    .padStart(6, '0')}`;
  const invoice = await tx.taxInvoice.create({
    data: {
      businessId,
      orderId,
      fiscalYearId: activeFiscalYear.id,
      invoiceNumber,
      invoiceCode,
      status: TaxInvoiceStatus.FINALIZED,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerPanOrVat: null,
      subtotal: finalSubtotal,
      taxableAmount: finalTaxableAmount,
      nonTaxableAmount: finalNonTaxableAmount,
      vatRate,
      vatAmount: finalVatAmount,
      discountAmount,
      grandTotal,
      createdByUserId: userId,
      items: {
        create: invoiceItems,
      },
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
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
      items: true,
    },
  });
  await tx.cbmsSyncLog.create({
    data: {
      businessId,
      taxInvoiceId: invoice.id,
      status: CbmsSyncStatus.PENDING,
      requestPayload: {
        invoiceId: invoice.id,
        invoiceCode: invoice.invoiceCode,
        invoiceNumber: invoice.invoiceNumber,
        fiscalYear: activeFiscalYear.name,
        businessPanOrVat: invoice.business.panOrVat,
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        customerPanOrVat: invoice.customerPanOrVat,
        subtotal: finalSubtotal.toFixed(2),
        taxableAmount: finalTaxableAmount.toFixed(2),
        nonTaxableAmount: finalNonTaxableAmount.toFixed(2),
        vatRate: vatRate.toFixed(2),
        vatAmount: finalVatAmount.toFixed(2),
        discountAmount: discountAmount.toFixed(2),
        grandTotal: grandTotal.toFixed(2),
        finalizedAt: invoice.finalizedAt.toISOString(),
        items: invoice.items.map((item) => ({
          itemName: item.itemName,
          quantity: item.quantity,
          unitPrice: new Prisma.Decimal(item.unitPrice).toFixed(2),
          totalPrice: new Prisma.Decimal(item.totalPrice).toFixed(2),
          taxableAmount: new Prisma.Decimal(item.taxableAmount).toFixed(2),
          nonTaxableAmount: new Prisma.Decimal(item.nonTaxableAmount).toFixed(2),
          vatAmount: new Prisma.Decimal(item.vatAmount).toFixed(2),
        })),
      },
    },
  });
  await tx.auditLog.create({
    data: {
      businessId,
      userId,
      action: AuditAction.FINAL_TAX_INVOICE_CREATED,
      entityType: 'TaxInvoice',
      entityId: invoice.id,
      description: `Final tax invoice ${invoice.invoiceCode} created`,
      metadata: {
        orderId,
        invoiceId: invoice.id,
        invoiceCode: invoice.invoiceCode,
        invoiceNumber,
        grandTotal: grandTotal.toFixed(2),
      },
    },
  });
  return {
    invoiceType: 'FINAL_TAX_INVOICE',
    immutable: true,
    message:
      'Final tax invoice created successfully. This invoice must not be edited or deleted.',
    invoice,
  };
}
async createFinalTaxInvoice(
  businessId: string,
  userId: string,
  orderId: string,
) {
  return this.prisma.$transaction((tx: Prisma.TransactionClient) =>
    this.createFinalTaxInvoiceInTransaction(tx, businessId, userId, orderId),
  );
}
async getInvoiceReceiptBySourceReference(
  businessId: string,
  userId: string,
  sourceReference: string,
) {
  const payment = await this.prisma.paymentReceipt.findFirst({
    where: {
      businessId,
      source: PaymentSource.PosInvoice,
      sourceReference,
      status: {
        notIn: [
          PaymentStatus.Voided,
          PaymentStatus.Refunded,
          PaymentStatus.Failed,
        ],
      },
    },
    include: {
      parts: true,
    },
    orderBy: {
      receivedAt: 'desc',
    },
  });
  if (!payment) {
    throw new NotFoundException('POS invoice payment not found for this source reference');
  }
  const invoiceSearch: Prisma.TaxInvoiceWhereInput[] = [];
  if (payment.taxInvoiceId) {
    invoiceSearch.push({ id: payment.taxInvoiceId });
  }
  if (payment.orderId) {
    invoiceSearch.push({ orderId: payment.orderId });
  }
  if (invoiceSearch.length === 0) {
    throw new NotFoundException('Payment is not linked to an order or invoice');
  }
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      businessId,
      OR: invoiceSearch,
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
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
      items: true,
    },
  });
  if (!invoice) {
    throw new NotFoundException('Source tax invoice not found for this payment');
  }
  const allPayments = payment.orderId
    ? await this.prisma.paymentReceipt.findMany({
        where: {
          businessId,
          orderId: payment.orderId,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
        include: {
          parts: true,
        },
        orderBy: {
          receivedAt: 'asc',
        },
      })
    : [payment];
  const paymentParts = allPayments.flatMap((row) => {
    if (row.parts.length > 0) {
      return row.parts.map((part) => ({
        paymentReceiptId: row.id,
        receiptNumber: row.receiptNumber,
        method: String(part.method),
        amount: this.toMoney(part.amount),
        referenceNumber: part.referenceNumber,
        provider: part.provider,
        bankName: part.bankName,
        settlementStatus: part.settlementStatus
          ? String(part.settlementStatus)
          : String(row.settlementStatus),
        receivedAt: row.receivedAt,
      }));
    }
    return [
      {
        paymentReceiptId: row.id,
        receiptNumber: row.receiptNumber,
        method: String(row.method),
        amount: this.toMoney(row.amount),
        referenceNumber: row.referenceNumber,
        provider: row.provider,
        bankName: row.bankName,
        settlementStatus: String(row.settlementStatus),
        receivedAt: row.receivedAt,
      },
    ];
  });
  const amountByMethod = paymentParts.reduce<Record<string, Prisma.Decimal>>(
    (summary, part) => {
      const method = part.method;
      const current = summary[method] ?? new Prisma.Decimal(0);
      summary[method] = current.plus(part.amount);
      return summary;
    },
    {},
  );
  const cashAmount = amountByMethod.Cash ?? new Prisma.Decimal(0);
  const qrAmount = amountByMethod.QR ?? new Prisma.Decimal(0);
  const cardAmount = amountByMethod.Card ?? new Prisma.Decimal(0);
  const creditAmount = amountByMethod.Credit ?? new Prisma.Decimal(0);
  const paidAmount = cashAmount.plus(qrAmount).plus(cardAmount);
  const grandTotal = new Prisma.Decimal(invoice.grandTotal);
  const dueAmount = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    grandTotal.minus(paidAmount),
  );
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.FINAL_TAX_INVOICE_PRINTED,
    entityType: 'TaxInvoice',
    entityId: invoice.id,
    description: `Source bill receipt viewed/reprinted for invoice ${invoice.invoiceCode}`,
    metadata: {
      invoiceId: invoice.id,
      invoiceCode: invoice.invoiceCode,
      sourceReference,
      paymentReceiptId: payment.id,
      receiptNumber: payment.receiptNumber,
    },
  });
  return {
    billType: 'ORIGINAL_POS_BILL',
    label: 'TAX INVOICE',
    sourceReference,
    paymentReceipt: {
      id: payment.id,
      receiptNumber: payment.receiptNumber,
      method: String(payment.method),
      amount: this.toMoney(payment.amount),
      receivedAmount: this.toMoney(payment.receivedAmount ?? payment.amount),
      changeReturn: this.toMoney(payment.changeReturn ?? 0),
      settlementStatus: String(payment.settlementStatus),
      receivedBy: payment.receivedByName,
      receivedAt: payment.receivedAt,
    },
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceCode: invoice.invoiceCode,
      status: String(invoice.status),
      fiscalYear: invoice.fiscalYear?.name,
      finalizedAt: invoice.finalizedAt,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerPanOrVat: invoice.customerPanOrVat,
      tableName: invoice.order?.table?.name ?? null,
      orderNumber: invoice.order?.orderNumber ?? null,
      orderId: invoice.orderId,
      createdBy: invoice.createdByUser?.name ?? null,
    },
    items: invoice.items.map((item) => ({
      id: item.id,
      name: item.itemName,
      description: item.itemDescription,
      quantity: item.quantity,
      rate: this.toMoney(item.unitPrice),
      total: this.toMoney(item.totalPrice),
      taxableAmount: this.toMoney(item.taxableAmount),
      nonTaxableAmount: this.toMoney(item.nonTaxableAmount),
      vatAmount: this.toMoney(item.vatAmount),
      vatIncluded: item.vatIncluded,
    })),
    totals: {
      subtotal: this.toMoney(invoice.subtotal),
      taxableAmount: this.toMoney(invoice.taxableAmount),
      nonTaxableAmount: this.toMoney(invoice.nonTaxableAmount),
      discount: this.toMoney(invoice.discountAmount),
      serviceCharge: this.toMoney(0),
      tax: this.toMoney(invoice.vatAmount),
      grandTotal: this.toMoney(invoice.grandTotal),
      paidAmount: this.toMoney(paidAmount),
      dueAmount: this.toMoney(dueAmount),
    },
    payments: paymentParts,
    paymentSummary: {
      cash: this.toMoney(cashAmount),
      qr: this.toMoney(qrAmount),
      card: this.toMoney(cardAmount),
      credit: this.toMoney(creditAmount),
      paidAmount: this.toMoney(paidAmount),
      dueAmount: this.toMoney(dueAmount),
      status:
        dueAmount.gt(0) || creditAmount.gt(0)
          ? 'Credit Pending'
          : 'Paid',
    },
  };
}async getInvoiceById(businessId: string, invoiceId: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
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
      items: true,
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }

  return invoice;
}

async getInvoiceByOrderId(businessId: string, orderId: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      businessId,
      orderId,
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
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
      items: true,
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found for this order');
  }

  return invoice;
}
async printFinalInvoice(
  businessId: string,
  userId: string,
  invoiceId: string,
) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    include: {
      printLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
      },
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }

  if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
    throw new BadRequestException(
      'Only finalized tax invoices can be printed',
    );
  }

  const lastPrintNumber = invoice.printLogs[0]?.printNumber ?? 0;
  const nextPrintNumber = lastPrintNumber + 1;

  const printLog = await this.prisma.invoicePrintLog.create({
    data: {
      businessId,
      taxInvoiceId: invoiceId,
      printedByUserId: userId,
      printNumber: nextPrintNumber,
      note: 'Final tax invoice printed',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  await this.createAuditLog({
  businessId,
  userId,
  action: AuditAction.FINAL_TAX_INVOICE_PRINTED,
  entityType: 'TaxInvoice',
  entityId: invoiceId,
  description: `Final tax invoice ${invoice.invoiceCode} printed`,
  metadata: {
    invoiceId,
    invoiceCode: invoice.invoiceCode,
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt.toISOString(),
  },
});
  const fullInvoice = await this.getInvoiceById(businessId, invoiceId);

  return {
    printType: 'FINAL_TAX_INVOICE_PRINT',
    label: 'TAX INVOICE',
    immutable: true,
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt,
    printedBy: printLog.printedByUser,
    invoice: fullInvoice,
    note: 'This is an official final tax invoice print. Invoice totals and invoice number were not changed.',
  };
}
async voidFinalInvoice(
  businessId: string,
  userId: string,
  invoiceId: string,
  reason: string,
) {
  if (!reason || reason.trim().length < 3) {
    throw new BadRequestException('Void reason is required');
  }

  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }

  if (invoice.status === TaxInvoiceStatus.VOIDED) {
    throw new BadRequestException('Tax invoice is already voided');
  }

  if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
    throw new BadRequestException('Only finalized invoices can be voided');
  }

  const voidedInvoice = await this.prisma.taxInvoice.update({
    where: {
      id: invoiceId,
    },
    data: {
      status: TaxInvoiceStatus.VOIDED,
      voidedAt: new Date(),
      voidReason: reason.trim(),
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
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
      items: true,
      printLogs: {
        include: {
          printedByUser: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: {
          printNumber: 'asc',
        },
      },
    },
  });
await this.createAuditLog({
  businessId,
  userId,
  action: AuditAction.FINAL_TAX_INVOICE_VOIDED,
  entityType: 'TaxInvoice',
  entityId: invoiceId,
  description: `Final tax invoice ${voidedInvoice.invoiceCode} voided`,
  metadata: {
    invoiceId,
    invoiceCode: voidedInvoice.invoiceCode,
    reason: reason.trim(),
    voidedAt: voidedInvoice.voidedAt?.toISOString(),
  },
});
  return {
    invoiceType: 'FINAL_TAX_INVOICE',
    status: 'VOIDED',
    immutable: true,
    message:
      'Final tax invoice voided successfully. Invoice number was not reused and invoice was not deleted.',
    invoice: voidedInvoice,
  };
}
private async createAuditLog(params: {
  businessId: string;
  userId?: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  description?: string;
  metadata?: Prisma.InputJsonValue;
}) {
  return this.prisma.auditLog.create({
    data: {
      businessId: params.businessId,
      userId: params.userId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      description: params.description,
      metadata: params.metadata,
    },
  });
}
async getAuditLogs(businessId: string) {
  return this.prisma.auditLog.findMany({
    where: {
      businessId,
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 100,
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
}
async getCbmsSyncLogs(businessId: string) {
  return this.prisma.cbmsSyncLog.findMany({
    where: {
      businessId,
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 100,
    include: {
      taxInvoice: {
        select: {
          id: true,
          invoiceNumber: true,
          invoiceCode: true,
          status: true,
          grandTotal: true,
          finalizedAt: true,
        },
      },
    },
  });
}
}
