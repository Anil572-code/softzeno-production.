import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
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
import { InventoryAuthorityService } from '../services/inventory-authority.service';
import { explicitOutletScopes } from '../../../common/utils/request-outlet-scopes.util';

type AuthRequest = Request & {
  user: { userId: string; email: string; role: string; businessId: string };
};

// SOFTZENO_LANE_C_MULTI_OUTLET_GOVERNANCE_VISIBILITY_CLOSURE_V1
@Controller('inventory/final-closure')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
@ModuleEntitlement(PlatformModuleKey.INVENTORY)
@Permissions('inventory.view')
export class InventoryFinalClosureController {
  constructor(private readonly authority: InventoryAuthorityService) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      email: req.user.email,
      role: req.user.role,
    };
  }

  private outletId(req: AuthRequest) {
    const raw = req.headers['x-softzeno-outlet-id'] || req.headers['x-outlet-id'];
    return Array.isArray(raw) ? raw[0] : raw || null;
  }

  private requiredOutletId(req: AuthRequest) {
    const selectedOutletId = this.outletId(req);
    if (!selectedOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_REQUIRED',
        message:
          'Choose an authorized outlet Work Context before using operational Inventory.',
      });
    }
    return selectedOutletId;
  }

  // Exactly one explicit Work Context; the service independently resolves the fiscal outlet.
  private reconciliationOutlet(req: AuthRequest) {
    const outlet = this.requiredOutletId(req);
    const scopes = explicitOutletScopes(req);
    if (scopes.length !== 1 || scopes[0] !== outlet) throw new ForbiddenException('One matching outlet Work Context is required.');
    return outlet;
  }

  @Get('sales-return-reconciliation/:id')
  @Permissions('inventory.view', 'inventory.reversal.create')
  salesReturnReconciliation(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.authority.salesReturnDisposition(req.user.businessId, this.reconciliationOutlet(req), this.actor(req), id);
  }

  @Post('sales-return-reconciliation/:id/dispositions')
  @Permissions('inventory.view', 'inventory.reversal.create')
  recordReturnDisposition(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.authority.recordSalesReturnDisposition(req.user.businessId, this.reconciliationOutlet(req), this.actor(req), id, body);
  }

  @Post('sales-return-reconciliation/:id/restore-inspected')
  @Permissions('inventory.view', 'inventory.reversal.create')
  restoreInspected(@Req() req: AuthRequest,@Param('id') id:string,@Body() body:unknown) {
    return this.authority.restoreInspectedSalesReturn(req.user.businessId,this.reconciliationOutlet(req),this.actor(req),id,body);
  }

  @Post('sealed-merchandise/:menuItemId/declarations')
  @Permissions('inventory.view', 'inventory.item.manage')
  sealedMerchandiseDeclaration(@Req() req: AuthRequest, @Param('menuItemId') menuItemId: string, @Body() body: unknown) {
    return this.authority.declareSealedMerchandise(req.user.businessId, this.reconciliationOutlet(req), this.actor(req), menuItemId, body);
  }

  @Get('transfer-context')
  @Permissions('inventory.transfer.create')
  transferContext(@Req() req: AuthRequest) {
    return this.authority.finalClosureTransferContext(
      req.user.businessId,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }


  @Get('outlet-item-mappings')
  @Permissions('inventory.item.manage')
  outletItemMappings(
    @Req() req: AuthRequest,
    @Query() query: any,
  ) {
    return this.authority.outletItemMappingsGovernance(
      req.user.businessId,
      this.actor(req),
      this.requiredOutletId(req),
      query,
    );
  }

  @Post('outlet-item-mappings/:id/deactivate')
  @Permissions('inventory.item.manage')
  deactivateOutletItemMapping(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: { reason?: string },
  ) {
    return this.authority.deactivateOutletItemMapping(
      req.user.businessId,
      id,
      String(dto?.reason || ''),
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('outlet-setup-import/history')
  @Permissions('inventory.item.manage')
  outletSetupImportHistory(
    @Req() req: AuthRequest,
    @Query() query: any,
  ) {
    return this.authority.outletSetupImportHistory(
      req.user.businessId,
      this.actor(req),
      this.requiredOutletId(req),
      query,
    );
  }
  @Post('outlet-item-mappings')
  @Permissions('inventory.item.manage')
  upsertOutletItemMapping(
    @Req() req: AuthRequest,
    @Body() dto: any,
  ) {
    return this.authority.upsertOutletItemMapping(
      req.user.businessId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-setup-import/preview')
  @Permissions('inventory.item.manage')
  previewOutletSetupImport(
    @Req() req: AuthRequest,
    @Body() dto: { sourceOutletId?: string },
  ) {
    return this.authority.previewOutletSetupImport(
      req.user.businessId,
      String(dto?.sourceOutletId || ''),
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-setup-import/apply')
  @Permissions('inventory.item.manage')
  applyOutletSetupImport(
    @Req() req: AuthRequest,
    @Body() dto: any,
  ) {
    return this.authority.applyOutletSetupImport(
      req.user.businessId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('quarantines')
  quarantines(@Req() req: AuthRequest) {
    return this.authority.quarantineHolds(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Post('quarantines')
  @Permissions('inventory.adjustment.create')
  createQuarantine(@Req() req: AuthRequest, @Body() dto: any) {
    return this.authority.createQuarantineHold(
      req.user.businessId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('quarantines/:id/release')
  @Permissions('inventory.adjustment.create')
  releaseQuarantine(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.authority.releaseQuarantineHold(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('quarantines/:id/prepare-disposal')
  @Permissions('inventory.wastage.create')
  prepareQuarantineDisposal(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.authority.prepareQuarantineDisposal(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('batches/:batchId/expiry-corrections')
  @Permissions('inventory.adjustment.create')
  correctExpiry(
    @Req() req: AuthRequest,
    @Param('batchId') batchId: string,
    @Body() dto: any,
  ) {
    return this.authority.correctBatchExpiry(
      req.user.businessId,
      batchId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('outlet-transfers')
  @Permissions('inventory.transfer.create')
  transfers(@Req() req: AuthRequest) {
    return this.authority.interOutletTransfers(
      req.user.businessId,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers')
  @Permissions('inventory.transfer.create')
  createTransfer(@Req() req: AuthRequest, @Body() dto: any) {
    return this.authority.createInterOutletTransfer(
      req.user.businessId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/submit')
  @Permissions('inventory.transfer.create')
  submitTransfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.authority.submitInterOutletTransfer(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/approve')
  @Permissions('inventory.transfer.create')
  approveTransfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.authority.approveInterOutletTransfer(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/dispatch')
  @Permissions('inventory.transfer.create')
  dispatchTransfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.authority.dispatchInterOutletTransfer(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/receive')
  @Permissions('inventory.transfer.create')
  receiveTransfer(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    return this.authority.receiveInterOutletTransfer(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/return-outstanding')
  @Permissions('inventory.transfer.create')
  returnOutstanding(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: { reason?: string },
  ) {
    return this.authority.returnInterOutletOutstanding(
      req.user.businessId,
      id,
      String(dto.reason || ''),
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('outlet-transfers/:id/cancel')
  @Permissions('inventory.transfer.create')
  cancelTransfer(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: { reason?: string },
  ) {
    return this.authority.cancelInterOutletTransfer(
      req.user.businessId,
      id,
      String(dto.reason || ''),
      this.actor(req),
      this.requiredOutletId(req),
    );
  }
}
