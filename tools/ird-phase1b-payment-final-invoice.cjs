const fs = require("fs");
const path = require("path");
const root = process.cwd();
const serviceFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "payments",
  "services",
  "payments.service.ts"
);
const moduleFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "payments",
  "payments.module.ts"
);
for (const file of [serviceFile, moduleFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
  fs.copyFileSync(
    file,
    `${file}.bak-ird-phase1b-payment-invoice-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}`
  );
}
let service = fs.readFileSync(serviceFile, "utf8");
if (!service.includes("BillingService")) {
  service = service.replace(
    "import { OrdersService } from '../../orders/services/orders.service';",
    "import { BillingService } from '../../billing/services/billing.service';\nimport { OrdersService } from '../../orders/services/orders.service';"
  );
}
service = service.replace(
`  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
  ) {}`,
`  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly billingService: BillingService,
  ) {}`
);
const oldBlock = `      const completedOrder = await this.ordersService.completeOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentCreated,
        entityType: 'PaymentReceipt',
        entityId: payment.id,
        afterData: {
          orderId,
          receiptNumber: payment.receiptNumber,
          amount: payableAmount,
          totalReceived,
          changeReturn,
          method: receiptMethod,
          settlementStatus: receiptSettlementStatus,
        },
      });
      return {
        payment: this.serializePayment(payment),
        order: completedOrder,
      };`;
const newBlock = `      const completedOrder = await this.ordersService.completeOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
      const invoiceResult =
        await this.billingService.createFinalTaxInvoiceInTransaction(
          tx,
          businessId,
          userId,
          orderId,
        );
      const updatedPayment = await tx.paymentReceipt.update({
        where: {
          id: payment.id,
        },
        data: {
          taxInvoiceId: invoiceResult.invoice.id,
        },
        include: {
          parts: true,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentCreated,
        entityType: 'PaymentReceipt',
        entityId: updatedPayment.id,
        afterData: {
          orderId,
          invoiceId: invoiceResult.invoice.id,
          invoiceCode: invoiceResult.invoice.invoiceCode,
          receiptNumber: updatedPayment.receiptNumber,
          amount: payableAmount,
          totalReceived,
          changeReturn,
          method: receiptMethod,
          settlementStatus: receiptSettlementStatus,
        },
      });
      return {
        payment: this.serializePayment(updatedPayment),
        order: completedOrder,
        invoice: invoiceResult.invoice,
      };`;
if (!service.includes(oldBlock)) {
  throw new Error("Could not find payOrder completion/audit return block. Send lines around completeOrderInTransaction in payments.service.ts.");
}
service = service.replace(oldBlock, newBlock);
fs.writeFileSync(serviceFile, service, "utf8");
let moduleText = fs.readFileSync(moduleFile, "utf8");
if (!moduleText.includes("BillingModule")) {
  moduleText = moduleText.replace(
    "import { PrismaModule } from '../../database/prisma/prisma.module';",
    "import { PrismaModule } from '../../database/prisma/prisma.module';\nimport { BillingModule } from '../billing/billing.module';"
  );
  moduleText = moduleText.replace(
    "imports: [PrismaModule, OrdersModule],",
    "imports: [PrismaModule, OrdersModule, BillingModule],"
  );
}
fs.writeFileSync(moduleFile, moduleText, "utf8");
console.log("IRD Phase 1B payment + final invoice transaction patch applied.");
