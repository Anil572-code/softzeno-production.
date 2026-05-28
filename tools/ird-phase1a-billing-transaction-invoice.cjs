const fs = require("fs");
const path = require("path");
const root = process.cwd();
const serviceFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "billing",
  "services",
  "billing.service.ts"
);
const moduleFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "billing",
  "billing.module.ts"
);
for (const file of [serviceFile, moduleFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
  fs.copyFileSync(
    file,
    `${file}.bak-ird-phase1a-transaction-invoice-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}`
  );
}
let text = fs.readFileSync(serviceFile, "utf8");
const startNeedle = "async createFinalTaxInvoice(";
const endNeedle = "async getInvoiceById";
const start = text.indexOf(startNeedle);
const end = text.indexOf(endNeedle, start);
if (start === -1 || end === -1) {
  throw new Error("Could not locate createFinalTaxInvoice block safely.");
}
const replacement = `async createFinalTaxInvoiceInTransaction(
  tx: Prisma.TransactionClient,
  businessId: string,
  userId: string,
  orderId: string,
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
  if (order.status !== OrderStatus.COMPLETED) {
    throw new BadRequestException(
      'Only completed orders can be converted to final tax invoice',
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
  const unfinishedTickets = order.productionTickets.some(
    (ticket) =>
      ticket.status !== 'COMPLETED' && ticket.status !== 'CANCELLED',
  );
  if (unfinishedTickets) {
    throw new BadRequestException(
      'All production tickets must be completed before final invoice',
    );
  }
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
  const vatDivisor = new Prisma.Decimal(1.13);
  const vatRate = new Prisma.Decimal(0.13);
  let subtotal = new Prisma.Decimal(0);
  let taxableAmount = new Prisma.Decimal(0);
  let vatAmount = new Prisma.Decimal(0);
  let nonTaxableAmount = new Prisma.Decimal(0);
  const invoiceItems = order.items.map((item) => {
    const lineTotal = new Prisma.Decimal(item.totalPrice);
    subtotal = subtotal.plus(lineTotal);
    let itemTaxableAmount = new Prisma.Decimal(0);
    let itemVatAmount = new Prisma.Decimal(0);
    let itemNonTaxableAmount = new Prisma.Decimal(0);
    if (item.menuItem.vatIncluded) {
      itemTaxableAmount = lineTotal.div(vatDivisor);
      itemVatAmount = lineTotal.minus(itemTaxableAmount);
      taxableAmount = taxableAmount.plus(itemTaxableAmount);
      vatAmount = vatAmount.plus(itemVatAmount);
    } else {
      itemNonTaxableAmount = lineTotal;
      nonTaxableAmount = nonTaxableAmount.plus(itemNonTaxableAmount);
    }
    return {
      orderItemId: item.id,
      menuItemId: item.menuItemId,
      itemName: item.menuItem.name,
      itemDescription: item.menuItem.description,
      quantity: item.quantity,
      unitPrice: new Prisma.Decimal(item.unitPrice),
      totalPrice: lineTotal,
      vatIncluded: item.menuItem.vatIncluded,
      taxableAmount: itemTaxableAmount.toDecimalPlaces(2),
      nonTaxableAmount: itemNonTaxableAmount.toDecimalPlaces(2),
      vatAmount: itemVatAmount.toDecimalPlaces(2),
    };
  });
  const finalSubtotal = subtotal.toDecimalPlaces(2);
  const finalTaxableAmount = taxableAmount.toDecimalPlaces(2);
  const finalVatAmount = vatAmount.toDecimalPlaces(2);
  const finalNonTaxableAmount = nonTaxableAmount.toDecimalPlaces(2);
  const discountAmount = new Prisma.Decimal(0);
  const grandTotal = subtotal.toDecimalPlaces(2);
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
  const invoiceCode = \`\${activeFiscalYear.name}-\${invoiceNumber
    .toString()
    .padStart(6, '0')}\`;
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
      description: \`Final tax invoice \${invoice.invoiceCode} created\`,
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
`;
text = text.slice(0, start) + replacement + text.slice(end);
fs.writeFileSync(serviceFile, text, "utf8");
let moduleText = fs.readFileSync(moduleFile, "utf8");
moduleText = `import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { BillingController } from './controllers/billing.controller';
import { BillingService } from './services/billing.service';
@Module({
  imports: [PrismaModule],
  controllers: [BillingController],
  providers: [BillingService],
  exports: [BillingService],
})
export class BillingModule {}
`;
fs.writeFileSync(moduleFile, moduleText, "utf8");
console.log("IRD Phase 1A Billing transaction-safe invoice refactor applied.");
