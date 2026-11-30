import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { PlatformModuleKey } from '@prisma/client';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import {
  CreateProcurementCapitalAssetAcceptanceDto,
  CreateProcurementGoodsReceiptDto,
  CreateProcurementEvidenceDto,
  CreateProcurementPurchaseOrderDto,
  CreateQuickProcurementPurchaseOrderDto,
  CreateQuickProcurementPurchaseAndReceiveDto,
  CreateProcurementPurchaseRequestDto,
  CreateProcurementRfqDto,
  CreateProcurementSupplierBillDto,
  CreateProcurementSupplierReturnDto,
  CreateProcurementVendorDto,
  ProcurementRequestActionDto,
  ProcurementSupplierBillActionDto,
  ReceiveProcurementSupplierReplacementDto,
  RecordProcurementSupplierCreditDto,
  RecordProcurementQuotationDto,
  RemoveProcurementEvidenceDto,
  SubstituteProcurementPurchaseOrderSupplierDto,
  UpdateProcurementPurchaseOrderDto,
  UpdateProcurementPurchaseRequestDto,
  UpdateProcurementRfqDto,
  UpdateProcurementSupplierBillDto,
  UpdateProcurementVendorDto,
  UpdateProcurementReceivingPolicyDto,
} from '../dto/procurement.dto';
import { ProcurementService } from '../services/procurement.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('procurement')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
@ModuleEntitlement(PlatformModuleKey.INVENTORY)
@Permissions('procurement.view')
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      role: req.user.role,
      businessId: req.user.businessId,
      selectedOutletId: this.outletId(req, false),
    };
  }

  private outletId(req: AuthRequest, required = true) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const outletId =
      typeof value === 'string' && value.trim()
        ? value.trim()
        : null;

    if (required && !outletId) {
      throw new BadRequestException({
        code: 'OUTLET_CONTEXT_REQUIRED',
        message:
          'Select an outlet in Work Context before using Procurement.',
      });
    }

    return outletId;
  }

  @Get('lookups')
  @Permissions('procurement.view')
  lookups(@Req() req: AuthRequest) {
    return this.procurement.lookups(this.actor(req), this.outletId(req));
  }

  @Get('workspace-policy')
  @Permissions('procurement.view')
  workspacePolicy(@Req() req: AuthRequest) {
    return this.procurement.workspacePolicy(this.actor(req), this.outletId(req));
  }

  @Patch('workspace-policy/receiving')
  @Permissions('procurement.receipt.approve')
  updateReceivingPolicy(
    @Req() req: AuthRequest,
    @Body() dto: UpdateProcurementReceivingPolicyDto,
  ) {
    return this.procurement.updateReceivingPolicy(
      this.actor(req),
      this.outletId(req),
      dto,
    );
  }

  @Get('vendors')
  @Permissions('procurement.view')
  listVendors(@Req() req: AuthRequest) {
    return this.procurement.listVendors(req.user.businessId);
  }

  @Get('vendors/:id')
  @Permissions('procurement.vendor.manage')
  getVendorForManagement(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getVendorForManagement(this.actor(req), id);
  }

  @Post('vendors')
  @Permissions('procurement.vendor.manage')
  createVendor(
    @Req() req: AuthRequest,
    @Body() dto: CreateProcurementVendorDto,
  ) {
    return this.procurement.createVendor(this.actor(req), dto);
  }

  @Patch('vendors/:id')
  @Permissions('procurement.vendor.manage')
  updateVendor(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateProcurementVendorDto,
  ) {
    return this.procurement.updateVendor(this.actor(req), id, dto);
  }

  @Get('requests')
  @Permissions('procurement.view')
  listRequests(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.procurement.listRequests(
      this.actor(req),
      this.outletId(req),
      status,
      page,
      pageSize,
    );
  }

  @Get('requests/:id')
  @Permissions('procurement.view')
  getRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.procurement.getRequest(this.actor(req), id);
  }

  @Post('requests')
  @Permissions('procurement.request.create')
  createRequest(
    @Req() req: AuthRequest,
    @Body() dto: CreateProcurementPurchaseRequestDto,
  ) {
    return this.procurement.createRequest(
      this.actor(req),
      this.outletId(req),
      dto,
    );
  }

  @Patch('requests/:id')
  @Permissions('procurement.request.create')
  updateRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateProcurementPurchaseRequestDto,
  ) {
    return this.procurement.updateRequest(this.actor(req), id, dto);
  }

  @Post('requests/:id/submit')
  @Permissions('procurement.request.submit')
  submitRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.submitRequest(this.actor(req), id, dto);
  }

  @Post('requests/:id/approve')
  @Permissions('procurement.request.approve')
  approveRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.approveRequest(this.actor(req), id, dto);
  }

  @Post('requests/:id/reject')
  @Permissions('procurement.request.approve')
  rejectRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.rejectRequest(this.actor(req), id, dto);
  }

  @Post('requests/:id/cancel')
  @Permissions('procurement.request.cancel')
  cancelRequest(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.cancelRequest(this.actor(req), id, dto);
  }

  @Get('evidence')
  @Permissions('procurement.view')
  listEvidence(
    @Req() req: AuthRequest,
    @Query('entityType') entityType: string,
    @Query('entityId') entityId: string,
  ) {
    return this.procurement.listEvidence(
      this.actor(req),
      entityType,
      entityId,
    );
  }

  @Post('evidence')
  @Permissions('procurement.view')
  addEvidence(
    @Req() req: AuthRequest,
    @Body() dto: CreateProcurementEvidenceDto,
  ) {
    return this.procurement.addEvidence(this.actor(req), dto);
  }

  @Post('evidence/:id/remove')
  @Permissions('procurement.view')
  removeEvidence(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: RemoveProcurementEvidenceDto,
  ) {
    return this.procurement.removeEvidence(this.actor(req), id, dto);
  }

  @Get('audit')
  @Permissions('procurement.audit.view')
  auditEvents(
    @Req() req: AuthRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.procurement.auditEvents(
      this.actor(req),
      entityType,
      entityId,
      this.outletId(req),
    );
  }

  @Get('rfqs')
  @Permissions('procurement.view')
  listRfqs(@Req() req: AuthRequest, @Query('status') status?: string) {
    return this.procurement.listRfqs(this.actor(req), this.outletId(req), status);
  }

  @Get('rfqs/:id')
  @Permissions('procurement.view')
  getRfq(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getRfq(this.actor(req), id);
  }

  @Post('rfqs')
  @Permissions('procurement.rfq.manage')
  createRfq(@Req() req: AuthRequest, @Body() dto: CreateProcurementRfqDto) {
    return this.procurement.createRfq(this.actor(req), this.outletId(req), dto);
  }

  @Patch('rfqs/:id')
  @Permissions('procurement.rfq.manage')
  updateRfq(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateProcurementRfqDto,
  ) {
    return this.procurement.updateRfq(this.actor(req), id, dto);
  }

  @Post('rfqs/:id/issue')
  @Permissions('procurement.rfq.manage')
  issueRfq(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.issueRfq(this.actor(req), id, dto);
  }

  @Post('rfqs/:id/cancel')
  @Permissions('procurement.rfq.manage')
  cancelRfq(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.cancelRfq(this.actor(req), id, dto);
  }

  @Post('quotations')
  @Permissions('procurement.rfq.manage')
  recordQuotation(@Req() req: AuthRequest, @Body() dto: RecordProcurementQuotationDto) {
    return this.procurement.recordQuotation(this.actor(req), dto);
  }

  @Post('quotations/:id/select')
  @Permissions('procurement.rfq.manage')
  selectQuotation(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.selectQuotation(this.actor(req), id, dto);
  }

  @Get('purchase-orders')
  @Permissions('procurement.view')
  listPurchaseOrders(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.procurement.listPurchaseOrders(this.actor(req), this.outletId(req), status, page, pageSize);
  }

  @Get('purchase-orders/:id')
  @Permissions('procurement.view')
  getPurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getPurchaseOrder(this.actor(req), id);
  }

  @Post('purchase-orders/quick')
  @Permissions('procurement.po.create')
  createQuickPurchaseOrder(
    @Req() req: AuthRequest,
    @Body() dto: CreateQuickProcurementPurchaseOrderDto,
  ) {
    return this.procurement.createQuickPurchaseOrder(
      this.actor(req),
      this.outletId(req),
      dto,
    );
  }

  @Post('purchases/quick-receive')
  @Permissions('procurement.po.create')
  createQuickPurchaseAndReceive(
    @Req() req: AuthRequest,
    @Body() dto: CreateQuickProcurementPurchaseAndReceiveDto,
  ) {
    return this.procurement.createQuickPurchaseAndReceive(
      this.actor(req),
      this.outletId(req),
      dto,
    );
  }

  @Post('purchase-orders')
  @Permissions('procurement.po.create')
  createPurchaseOrder(@Req() req: AuthRequest, @Body() dto: CreateProcurementPurchaseOrderDto) {
    return this.procurement.createPurchaseOrder(this.actor(req), this.outletId(req), dto);
  }

  @Patch('purchase-orders/:id')
  @Permissions('procurement.po.create')
  updatePurchaseOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateProcurementPurchaseOrderDto,
  ) {
    return this.procurement.updatePurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/submit')
  @Permissions('procurement.po.create')
  submitPurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.submitPurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/approve')
  @Permissions('procurement.po.approve')
  approvePurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.approvePurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/reject')
  @Permissions('procurement.po.approve')
  rejectPurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.rejectPurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/issue')
  @Permissions('procurement.po.issue')
  issuePurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.issuePurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/cancel')
  @Permissions('procurement.po.cancel')
  cancelPurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.cancelPurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/close')
  @Permissions('procurement.po.cancel')
  closePurchaseOrder(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.closePurchaseOrder(this.actor(req), id, dto);
  }

  @Post('purchase-orders/:id/substitute-supplier')
  @Permissions('procurement.po.cancel')
  substitutePurchaseOrderSupplier(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: SubstituteProcurementPurchaseOrderSupplierDto,
  ) {
    return this.procurement.substitutePurchaseOrderSupplier(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('capital-asset-acceptances')
  @Permissions('procurement.view')
  listCapitalAssetAcceptances(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
  ) {
    return this.procurement.listCapitalAssetAcceptances(
      this.actor(req),
      this.outletId(req),
      status,
    );
  }

  @Get('capital-asset-acceptances/:id')
  @Permissions('procurement.view')
  getCapitalAssetAcceptance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.procurement.getCapitalAssetAcceptance(
      this.actor(req),
      id,
    );
  }

  @Post('capital-asset-acceptances')
  @Permissions('procurement.receipt.create')
  createCapitalAssetAcceptance(
    @Req() req: AuthRequest,
    @Body() dto: CreateProcurementCapitalAssetAcceptanceDto,
  ) {
    return this.procurement.createCapitalAssetAcceptance(
      this.actor(req),
      this.outletId(req),
      dto,
    );
  }

  @Post('capital-asset-acceptances/:id/post')
  @Permissions('procurement.receipt.post')
  postCapitalAssetAcceptance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.postCapitalAssetAcceptance(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('capital-asset-acceptances/:id/cancel')
  @Permissions('procurement.receipt.create')
  cancelCapitalAssetAcceptance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ProcurementRequestActionDto,
  ) {
    return this.procurement.cancelCapitalAssetAcceptance(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('capital-asset-acceptances/:id/retry-assets-handoff')
  @Permissions('procurement.receipt.post')
  retryCapitalAssetAcceptanceAssetsHandoff(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.procurement.retryCapitalAssetAcceptanceAssetsHandoff(
      this.actor(req),
      id,
    );
  }

  @Get('goods-receipts')
  @Permissions('procurement.view')
  listGoodsReceipts(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.procurement.listGoodsReceipts(this.actor(req), this.outletId(req), status, page, pageSize);
  }

  @Get('goods-receipts/:id')
  @Permissions('procurement.view')
  getGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getGoodsReceipt(this.actor(req), id);
  }

  @Post('goods-receipts')
  @Permissions('procurement.receipt.create')
  createGoodsReceipt(@Req() req: AuthRequest, @Body() dto: CreateProcurementGoodsReceiptDto) {
    return this.procurement.createGoodsReceipt(this.actor(req), this.outletId(req), dto);
  }

  @Post('goods-receipts/record')
  @Permissions('procurement.receipt.create')
  recordGoodsReceipt(@Req() req: AuthRequest, @Body() dto: CreateProcurementGoodsReceiptDto) {
    return this.procurement.recordGoodsReceipt(this.actor(req), this.outletId(req), dto);
  }

  @Post('goods-receipts/:id/initialize')
  @Permissions('procurement.receipt.create')
  initializeGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.initializeGoodsReceipt(this.actor(req), id);
  }

  @Post('goods-receipts/:id/submit')
  @Permissions('procurement.receipt.create')
  submitGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.submitGoodsReceipt(this.actor(req), id, dto);
  }

  @Post('goods-receipts/:id/approve')
  @Permissions('procurement.receipt.approve')
  approveGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.approveGoodsReceipt(this.actor(req), id, dto);
  }

  @Post('goods-receipts/:id/approve-post')
  @Permissions('procurement.receipt.approve')
  approveAndPostGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.approveAndPostGoodsReceipt(this.actor(req), id, dto);
  }

  @Post('goods-receipts/:id/post')
  @Permissions('procurement.receipt.post')
  postGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.postGoodsReceipt(this.actor(req), id, dto);
  }

  @Post('goods-receipts/:id/cancel')
  @Permissions('procurement.receipt.create')
  cancelGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.cancelGoodsReceipt(this.actor(req), id, dto);
  }

  @Post('goods-receipts/:id/reverse')
  @Permissions('procurement.receipt.post')
  reverseGoodsReceipt(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.reverseGoodsReceipt(this.actor(req), id, dto);
  }


  @Get('supplier-returns')
  @Permissions('procurement.view')
  listSupplierReturns(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.procurement.listSupplierReturns(this.actor(req), this.outletId(req), status, page, pageSize);
  }

  @Get('supplier-returns/eligibility/:goodsReceiptId')
  @Permissions('procurement.return.create')
  getSupplierReturnEligibility(@Req() req: AuthRequest, @Param('goodsReceiptId') goodsReceiptId: string) {
    return this.procurement.getSupplierReturnEligibility(this.actor(req), goodsReceiptId);
  }

  @Get('supplier-returns/:id')
  @Permissions('procurement.view')
  getSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getSupplierReturn(this.actor(req), id);
  }

  @Post('supplier-returns')
  @Permissions('procurement.return.create')
  createSupplierReturn(@Req() req: AuthRequest, @Body() dto: CreateProcurementSupplierReturnDto) {
    return this.procurement.createSupplierReturn(this.actor(req), this.outletId(req), dto);
  }

  @Post('supplier-returns/:id/submit')
  @Permissions('procurement.return.create')
  submitSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.submitSupplierReturn(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/approve')
  @Permissions('procurement.return.approve')
  approveSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.approveSupplierReturn(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/reject')
  @Permissions('procurement.return.approve')
  rejectSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.rejectSupplierReturn(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/post')
  @Permissions('procurement.return.post')
  postSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.postSupplierReturn(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/cancel')
  @Permissions('procurement.return.create')
  cancelSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.cancelSupplierReturn(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/reverse')
  @Permissions('procurement.return.post')
  reverseSupplierReturn(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementRequestActionDto) {
    return this.procurement.reverseSupplierReturn(this.actor(req), id, dto);
  }

  @Get('supplier-returns/:id/credit-preview')
  @Permissions('procurement.return.post')
  getSupplierReturnCreditPreview(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getSupplierReturnCreditPreview(this.actor(req), id);
  }

  @Post('supplier-returns/:id/retry-finance')
  @Permissions('procurement.return.post')
  retrySupplierReturnFinance(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.retrySupplierReturnFinance(this.actor(req), id);
  }

  @Post('supplier-returns/:id/record-credit')
  @Permissions('procurement.return.post')
  recordSupplierReturnCredit(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: RecordProcurementSupplierCreditDto) {
    return this.procurement.recordSupplierReturnCredit(this.actor(req), id, dto);
  }

  @Post('supplier-returns/:id/receive-replacement')
  @Permissions('procurement.return.post')
  receiveSupplierReturnReplacement(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ReceiveProcurementSupplierReplacementDto) {
    return this.procurement.receiveSupplierReturnReplacement(this.actor(req), id, dto);
  }


  @Get('supplier-bills')
  @Permissions('procurement.view')
  listSupplierBills(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.procurement.listSupplierBills(this.actor(req), this.outletId(req), status, page, pageSize);
  }

  @Get('supplier-bills/prepare/:purchaseOrderId')
  @Permissions('procurement.bill.create')
  prepareSupplierBill(@Req() req: AuthRequest, @Param('purchaseOrderId') purchaseOrderId: string) {
    return this.procurement.prepareSupplierBill(this.actor(req), purchaseOrderId);
  }

  @Get('supplier-bills/:id')
  @Permissions('procurement.view')
  getSupplierBill(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.getSupplierBill(this.actor(req), id);
  }

  @Post('supplier-bills')
  @Permissions('procurement.bill.create')
  createSupplierBill(@Req() req: AuthRequest, @Body() dto: CreateProcurementSupplierBillDto) {
    return this.procurement.createSupplierBill(this.actor(req), this.outletId(req), dto);
  }

  @Patch('supplier-bills/:id')
  @Permissions('procurement.bill.create')
  updateSupplierBill(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateProcurementSupplierBillDto) {
    return this.procurement.updateSupplierBill(this.actor(req), id, dto);
  }

  @Post('supplier-bills/:id/submit')
  @Permissions('procurement.bill.submit')
  submitSupplierBill(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementSupplierBillActionDto) {
    return this.procurement.submitSupplierBill(this.actor(req), id, dto);
  }

  @Post('supplier-bills/:id/approve')
  @Permissions('procurement.bill.approve')
  approveSupplierBill(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementSupplierBillActionDto) {
    return this.procurement.approveSupplierBill(this.actor(req), id, dto);
  }

  @Post('supplier-bills/:id/retry-finance')
  @Permissions('procurement.bill.approve')
  retrySupplierBillFinance(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.procurement.retrySupplierBillFinance(this.actor(req), id);
  }

  @Post('supplier-bills/:id/reject')
  @Permissions('procurement.bill.approve')
  rejectSupplierBill(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementSupplierBillActionDto) {
    return this.procurement.rejectSupplierBill(this.actor(req), id, dto);
  }

  @Post('supplier-bills/:id/cancel')
  @Permissions('procurement.bill.cancel')
  cancelSupplierBill(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: ProcurementSupplierBillActionDto) {
    return this.procurement.cancelSupplierBill(this.actor(req), id, dto);
  }

  @Get('reports/register-review')
  @Permissions('procurement.view')
  registerReview(@Req() req: AuthRequest, @Query('from') from: string, @Query('to') to: string, @Query('scope') scope?: string) {
    const primary = req.headers['x-softzeno-outlet-id'];
    const legacy = req.headers['x-outlet-id'];
    if (Array.isArray(primary) || Array.isArray(legacy) ||
        (typeof primary === 'string' && primary.includes(',')) ||
        (typeof legacy === 'string' && legacy.includes(',')) ||
        (primary && legacy && primary.trim() !== legacy.trim())) {
      throw new BadRequestException('Ambiguous outlet context.');
    }
    return this.procurement.procurementRegisterReview(this.actor(req), this.outletId(req)!, from, to, scope);
  }

  @Get('reports')
  @Permissions('procurement.view')
  reports(
    @Req() req: AuthRequest,
    @Query('from') fromDate?: string,
    @Query('to') toDate?: string,
  ) {
    return this.procurement.procurementReports(
      this.actor(req),
      this.outletId(req),
      fromDate,
      toDate,
    );
  }

  @Get('finance-handoffs')
  @Permissions('procurement.bill.approve')
  listFinanceHandoffs(@Req() req: AuthRequest, @Query('status') status?: string) {
    return this.procurement.listFinanceHandoffs(this.actor(req), this.outletId(req), status);
  }

}
