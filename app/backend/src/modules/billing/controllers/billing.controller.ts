import {
  Body,
  Controller,
  ForbiddenException,
  BadRequestException,
  Get,
  Param,
  Query,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { BillingService } from '../services/billing.service';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { BillingRecordAccessService } from '../services/billing-record-access.service';
import { BillArchiveQueryDto } from '../dto/bill-archive-query.dto';
import { BillingPreviewQueryDto } from '../dto/billing-preview-query.dto';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard)
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    private readonly staffPermissionService: StaffPermissionService,
    private readonly recordAccess: BillingRecordAccessService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  // Keep record-scoped authorization bound to the active Work Context.
  // The access service independently resolves the record's actual outlet.
  private recordActor(req: AuthRequest) {
    const rawOutletId = req.headers['x-softzeno-outlet-id'] ?? req.headers['x-outlet-id'];
    const activeOutletId = String(
      Array.isArray(rawOutletId) ? rawOutletId[0] ?? '' : rawOutletId ?? '',
    ).trim();
    return { ...req.user, activeOutletId };
  }

@Get('documents/:documentId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getPrintableDocumentById(
  @Req() req: AuthRequest,
  @Param('documentId') documentId: string,
) {
  await this.recordAccess.requireForDocument(this.recordActor(req), documentId, 'read');
  return this.billingService.getPrintableDocumentById(
    req.user.businessId,
    documentId,
  );
}
@Get('orders/:orderId/documents')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getOrderPrintableDocuments(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'read');
  return this.billingService.getOrderPrintableDocuments(
    req.user.businessId,
    orderId,
  );
}
@Get('invoices/:invoiceId/documents')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoicePrintableDocuments(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'read');
  return this.billingService.getInvoicePrintableDocuments(
    req.user.businessId,
    invoiceId,
  );
}
  @Get('orders/:orderId/preview')
@ModuleEntitlement(PlatformModuleKey.POS)
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  async getOrderBillPreview(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Query() query: BillingPreviewQueryDto,
  ) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'preview');
    return this.billingService.getOrderBillPreview(
      req.user.businessId,
      orderId,
      query,
    );
  }
  @Post('orders/:orderId/print-provisional-bill')
@ModuleEntitlement(PlatformModuleKey.POS)
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  async printProvisionalBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
  ) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'printOriginal');
    return this.billingService.printProvisionalBill(
      req.user.businessId,
      req.user.userId,
      orderId,
    );
  }
  @Post('orders/:orderId/print-regular-bill')
@ModuleEntitlement(PlatformModuleKey.POS)
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printRegularBill(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'printOriginal');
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
@ModuleEntitlement(PlatformModuleKey.POS)
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async createFinalTaxInvoice(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
  @Body() body: Record<string, unknown> = {},
) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'finalize');
  return this.billingService.createFinalTaxInvoice(
    req.user.businessId,
    req.user.userId,
    orderId,
    body,
  );
}

// data-softzeno-bill-archive-pagination-controller
@Get('invoices/archive')
@ModuleEntitlement(PlatformModuleKey.BILL_ARCHIVE)
@Roles(
  'OWNER',
  'MANAGER',
  'CASHIER',
  'ACCOUNTANT',
)
async listInvoiceArchive(
  @Req() req: AuthRequest,
  @Query() query: BillArchiveQueryDto,
) {
  const outletId = await this.resolveArchiveOutlet(req, query.scope, query.outletId);
  return this.billingService.listInvoiceArchive(req.user.businessId, query, outletId);
}

// Explicitly selected archive scope never changes the operational Work Context.
// The existing module guard checks both the operational and requested outlets.
private async resolveArchiveOutlet(req: AuthRequest, scope?: string, requested?: string) {
  const active = this.recordActor(req).activeOutletId;
  if (scope !== undefined && scope !== 'outlet' && scope !== 'business') {
    throw new BadRequestException('Invalid archive scope.');
  }
  if (requested !== undefined && typeof requested !== 'string') {
    throw new BadRequestException('Invalid archive outlet.');
  }
  if (!active) throw new ForbiddenException('An active outlet Work Context is required for Bill Archive.');
  const target = String(requested ?? '').trim();
  if (scope === 'business') {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('Business-wide history requires the business owner.');
    if (target) throw new BadRequestException('Business-wide archive scope cannot include an outlet filter.');
    await this.staffPermissionService.require(req.user, 'billArchive.view', req.user.businessId, active);
    return undefined;
  }
  // Even an OWNER must resolve a tenant-owned outlet. The same canonical
  // permission authority checks active staff assignments and billArchive.view.
  const outletId = target || active;
  await this.staffPermissionService.require(req.user, 'billArchive.view', req.user.businessId, outletId);
  return outletId;
}

@Get('invoices/archive/outlets')
@ModuleEntitlement(PlatformModuleKey.BILL_ARCHIVE)
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async listArchiveOutlets(@Req() req: AuthRequest) {
  const candidates = await this.billingService.archiveOutletCandidates(req.user.businessId, req.user.role === 'OWNER' ? undefined : req.user.userId);
  const allowed = await Promise.all(candidates.map(async (outlet) => {
    if (!(await this.staffPermissionService.can(req.user, 'billArchive.view', req.user.businessId, outlet.id))) return null;
    try {
      await this.subscriptionPolicy.assertModuleOperationalAccess(req.user.businessId, PlatformModuleKey.BILL_ARCHIVE, outlet.id);
    } catch (error) {
      if (error instanceof ForbiddenException) return null;
      throw error;
    }
    return outlet;
  }));
  return allowed.filter((outlet) => outlet !== null);
}

// Archive-only reads allow a separately authorized outlet. Do not extend this
// context override to POS settlement, fiscal mutations, or printing endpoints.
@Get('invoices/archive/:invoiceId/:section')
@ModuleEntitlement(PlatformModuleKey.BILL_ARCHIVE)
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getScopedArchiveInvoice(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
  @Param('section') section: string,
  @Query('scope') scope?: string,
  @Query('outletId') requested?: string,
) {
  const outletId = await this.resolveArchiveOutlet(req, scope, requested);
  const businessId = req.user.businessId;
  await this.billingService.requireArchiveInvoiceScope(businessId, invoiceId, outletId);
  await this.recordAccess.requireForInvoice({ ...this.recordActor(req), activeOutletId: outletId }, invoiceId, 'read');
  switch (section) {
    case 'overview': return this.billingService.getInvoiceById(businessId, invoiceId);
    case 'documents': return this.billingService.getInvoicePrintableDocuments(businessId, invoiceId);
    case 'credit-notes': return this.billingService.getInvoiceCreditNotes(businessId, invoiceId);
    case 'sales-returns': return this.billingService.getInvoiceSalesReturns(businessId, invoiceId);
    default: throw new BadRequestException('Invalid archive invoice section.');
  }
}
@Get('invoices/source/:sourceReference/receipt')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoiceReceiptBySourceReference(
  @Req() req: AuthRequest,
  @Param('sourceReference') sourceReference: string,
) {
  await this.recordAccess.requireForReceiptSource(this.recordActor(req), sourceReference, 'read');
  return this.billingService.getInvoiceReceiptBySourceReference(
    req.user.businessId,
    req.user.userId,
    sourceReference,
  );
}
@Get('invoices/:invoiceId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoiceById(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'read');
  return this.billingService.getInvoiceById(
    req.user.businessId,
    invoiceId,
  );
}

@Get('invoices/by-order/:orderId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoiceByOrderId(
  @Req() req: AuthRequest,
  @Param('orderId') orderId: string,
) {
  await this.recordAccess.requireForOrder(this.recordActor(req), orderId, 'read');
  return this.billingService.getInvoiceByOrderId(
    req.user.businessId,
    orderId,
  );
}
@Post('invoices/:invoiceId/print')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printFinalInvoice(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'printOriginal');
  return this.billingService.printFinalInvoice(
    req.user.businessId,
    req.user.userId,
    invoiceId,
  );
}

@Post('invoices/:invoiceId/print-copy')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printFinalInvoiceCopy(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
  @Body() body: { reason?: string },
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'reprint');
  return this.billingService.printFinalInvoiceCopy(
    req.user.businessId,
    req.user.userId,
    invoiceId,
    body?.reason,
  );
}

@Post('invoices/:invoiceId/print-customer-receipt')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printCustomerReceipt(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'printOriginal');
  return this.billingService.printCustomerReceipt(
    req.user.businessId,
    req.user.userId,
    invoiceId,
  );
}

@Post('invoices/:invoiceId/credit-note')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
async createCreditNote(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
  @Body() body: any,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'adjust');
  return this.billingService.createCreditNote(
    req.user.businessId,
    req.user.userId,
    invoiceId,
    body,
  );
}
@Get('credit-notes/:creditNoteId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getCreditNoteById(
  @Req() req: AuthRequest,
  @Param('creditNoteId') creditNoteId: string,
) {
  await this.recordAccess.requireForCreditNote(this.recordActor(req), creditNoteId, 'read');
  return this.billingService.getCreditNoteById(
    req.user.businessId,
    creditNoteId,
  );
}
@Get('invoices/:invoiceId/credit-notes')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoiceCreditNotes(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'read');
  return this.billingService.getInvoiceCreditNotes(
    req.user.businessId,
    invoiceId,
  );
}
@Post('credit-notes/:creditNoteId/print')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printCreditNote(
  @Req() req: AuthRequest,
  @Param('creditNoteId') creditNoteId: string,
) {
  await this.recordAccess.requireForCreditNote(this.recordActor(req), creditNoteId, 'printOriginal');
  return this.billingService.printCreditNote(
    req.user.businessId,
    req.user.userId,
    creditNoteId,
  );
}

@Post('invoices/:invoiceId/sales-return')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
async createSalesReturn(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
  @Body() body: any,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'adjust');
  return this.billingService.createSalesReturn(
    req.user.businessId,
    req.user.userId,
    invoiceId,
    body,
  );
}
@Get('sales-returns/:salesReturnId')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getSalesReturnById(
  @Req() req: AuthRequest,
  @Param('salesReturnId') salesReturnId: string,
) {
  await this.recordAccess.requireForSalesReturn(this.recordActor(req), salesReturnId, 'read');
  return this.billingService.getSalesReturnById(
    req.user.businessId,
    salesReturnId,
  );
}
@Get('invoices/:invoiceId/sales-returns')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async getInvoiceSalesReturns(
  @Req() req: AuthRequest,
  @Param('invoiceId') invoiceId: string,
) {
  await this.recordAccess.requireForInvoice(this.recordActor(req), invoiceId, 'read');
  return this.billingService.getInvoiceSalesReturns(
    req.user.businessId,
    invoiceId,
  );
}
@Post('sales-returns/:salesReturnId/print')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
async printSalesReturn(
  @Req() req: AuthRequest,
  @Param('salesReturnId') salesReturnId: string,
) {
  await this.recordAccess.requireForSalesReturn(this.recordActor(req), salesReturnId, 'printOriginal');
  return this.billingService.printSalesReturn(
    req.user.businessId,
    req.user.userId,
    salesReturnId,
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
async getAuditLogs(@Req() req: AuthRequest) {
  await this.recordAccess.requireBusinessWideFiscalAudit(this.recordActor(req));
  return this.billingService.getAuditLogs(req.user.businessId);
}
@Get('cbms-sync-logs')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
async getCbmsSyncLogs(@Req() req: AuthRequest) {
  await this.recordAccess.requireBusinessWideFiscalAudit(this.recordActor(req));
  return this.billingService.getCbmsSyncLogs(req.user.businessId);
}
}

