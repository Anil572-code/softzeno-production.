import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { BillingService } from '../services/billing.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('orders/:orderId/preview')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getOrderBillPreview(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
  ) {
    return this.billingService.getOrderBillPreview(
      req.user.businessId,
      orderId,
    );
  }
  @Post('orders/:orderId/print-provisional-bill')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  printProvisionalBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
  ) {
    return this.billingService.printProvisionalBill(
      req.user.businessId,
      req.user.userId,
      orderId,
    );
  }
  @Post('orders/:orderId/print-regular-bill')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
printRegularBill(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  return this.billingService.printRegularBill(
    req.user.businessId,
    req.user.userId,
    orderId,
  );
}
@Post('fiscal-year/ensure-current')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
ensureCurrentFiscalYear(@Req() req: AuthRequest) {
  return this.billingService.ensureCurrentFiscalYear(req.user.businessId);
}

@Post('orders/:orderId/final-tax-invoice')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
createFinalTaxInvoice(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  return this.billingService.createFinalTaxInvoice(
    req.user.businessId,
    req.user.userId,
    orderId,
  );
}

@Get('invoices/source/:sourceReference/receipt')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
getInvoiceReceiptBySourceReference(
  @Req() req: AuthRequest,
  @Param('sourceReference') sourceReference: string,
) {
  return this.billingService.getInvoiceReceiptBySourceReference(
    req.user.businessId,
    req.user.userId,
    sourceReference,
  );
}@Get('invoices/:invoiceId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
getInvoiceById(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  return this.billingService.getInvoiceById(
    req.user.businessId,
    invoiceId,
  );
}

@Get('invoices/by-order/:orderId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
getInvoiceByOrderId(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  return this.billingService.getInvoiceByOrderId(
    req.user.businessId,
    orderId,
  );
}
@Post('invoices/:invoiceId/print')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
printFinalInvoice(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  return this.billingService.printFinalInvoice(
    req.user.businessId,
    req.user.userId,
    invoiceId,
  );
}
@Patch('invoices/:invoiceId/void')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
voidFinalInvoice(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
  @Body('reason') reason: string,
) {
  return this.billingService.voidFinalInvoice(
  req.user.businessId,
  req.user.userId,
  invoiceId,
  reason,
);
}
@Get('audit-logs')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
getAuditLogs(@Req() req: AuthRequest) {
  return this.billingService.getAuditLogs(req.user.businessId);
}
@Get('cbms-sync-logs')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
getCbmsSyncLogs(@Req() req: AuthRequest) {
  return this.billingService.getCbmsSyncLogs(req.user.businessId);
}
}
