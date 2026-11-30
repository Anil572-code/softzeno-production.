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
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CollectLedgerPaymentDto,
  CreateLedgerAccountDto,
  CustomerAdvanceAllocationDto,
  CustomerAdvanceReceiptDto,
  LedgerFollowUpDto,
  LedgerLogsQueryDto,
  ManualLedgerAdjustmentDto,
  ReverseCustomerAdvanceAllocationDto,
  ReceivableWriteOffDecisionDto,
  ReceivableWriteOffRequestDto,
  ReceivableWriteOffReversalDto,
  ReverseSupplierAdvanceAllocationDto,
  SupplierAdvanceAllocationDto,
  SupplierAdvanceReceiptDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
  VoidLedgerEntryDto,
} from '../dto/ledger.dto';
import { LedgerAccountsRegisterQueryDto } from '../dto/ledger-register-query.dto';
import { LinkPartyLedgerIdentityDto, PartyLedgerAuditQueryDto } from '../dto/party-ledger.dto';
import {
  LedgerIdentityDirectoryQueryDto,
  OpenProfessionalLedgerAccountDto,
  ProfessionalLedgerActivityQueryDto,
  ProfessionalLedgerOpenItemsQueryDto,
  ProfessionalLedgerPayablesQueryDto,
  ProfessionalLedgerStatementQueryDto,
  UpdateProfessionalLedgerProfileDto,
} from '../dto/professional-ledger.dto';
import { LedgerService } from '../services/ledger.service';
import { PartyLedgerAuthorityService } from '../services/party-ledger-authority.service';
import { ProfessionalLedgerService } from '../services/professional-ledger.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('ledger')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Permissions('ledger.view')
export class LedgerController {
  constructor(
    private readonly ledgerService: LedgerService,
    private readonly partyLedger: PartyLedgerAuthorityService,
    private readonly professionalLedger: ProfessionalLedgerService,
  ) {}

  private selectedOutletId(req: AuthRequest) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    return typeof value === 'string' && value.trim()
      ? value.trim()
      : null;
  }

  private requiredOutletId(req: AuthRequest) {
    const outletId = this.selectedOutletId(req);

    if (!outletId) {
      throw new BadRequestException({
        code: 'LEDGER_CURRENT_OUTLET_REQUIRED',
        message:
          'Select an authorized outlet in Work Context before using operational Ledger actions.',
      });
    }

    return outletId;
  }

  private requireReadOutlet(req: AuthRequest) {
    return this.ledgerService.requireReadOutlet(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
    );
  }
  @Get('party-overview')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  partyOverview(@Req() req: AuthRequest) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.partyLedger.overview(req.user.businessId, outletId),
    );
  }

  @Get('reconciliation')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.reconciliation.view')
  reconciliation(@Req() req: AuthRequest) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.partyLedger.reconciliation(req.user.businessId, outletId),
    );
  }

  @Get('party-audit')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.audit.view')
  partyAudit(
    @Req() req: AuthRequest,
    @Query() query: PartyLedgerAuditQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.partyLedger.audit(req.user.businessId, outletId, query),
    );
  }

  @Get('accounts/:id/identity')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getPartyIdentity(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.partyLedger.identity(req.user.businessId, id, outletId),
    );
  }

  @Get('accounts/:id/identity-candidates')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  getPartyIdentityCandidates(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.partyLedger.identityCandidates(req.user.businessId, id, outletId),
    );
  }

  @Post('accounts/:id/identity-link')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.identity.link')
  linkPartyIdentity(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: LinkPartyLedgerIdentityDto,
  ) {
    return this.partyLedger.linkIdentity(
      req.user.businessId,
      id,
      body,
      { userId: req.user.userId, name: req.user.email },
    );
  }

  @Get('identity-directory')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  identityDirectory(
    @Req() req: AuthRequest,
    @Query() query: LedgerIdentityDirectoryQueryDto,
  ) {
    return this.professionalLedger.identityDirectory(req.user.businessId, query);
  }

  @Post('accounts/open')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  openProfessionalAccount(
    @Req() req: AuthRequest,
    @Body() body: OpenProfessionalLedgerAccountDto,
  ) {
    return this.professionalLedger.openAccount(
      req.user.businessId,
      body,
      { userId: req.user.userId, name: req.user.email },
    );
  }

  @Get('accounts/:id/profile')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getProfessionalProfile(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.profile(req.user.businessId, id, outletId),
    );
  }

  @Patch('accounts/:id/profile')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  updateProfessionalProfile(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: UpdateProfessionalLedgerProfileDto,
  ) {
    return this.professionalLedger.updateProfile(
      req.user.businessId,
      id,
      body,
      { userId: req.user.userId, name: req.user.email },
    );
  }

  @Get('accounts')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getAccounts(
    @Req() req: AuthRequest,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getAccounts(req.user.businessId, outletId, {
        type,
        status,
        search,
      }),
    );
  }
  @Get('accounts/register')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getAccountRegister(
    @Req() req: AuthRequest,
    @Query() query: LedgerAccountsRegisterQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getAccountRegister(req.user.businessId, outletId, query),
    );
  }

  @Get('logs')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getLogs(@Req() req: AuthRequest, @Query() query: LedgerLogsQueryDto) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getLogs(req.user.businessId, outletId, query),
    );
  }
  @Post('accounts')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  createAccount(@Req() req: AuthRequest, @Body() body: CreateLedgerAccountDto) {
    return this.ledgerService.createAccount(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.selectedOutletId(req),
      body,
    );
  }
  @Get('accounts/:id/open-items')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getProfessionalOpenItems(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Query() query: ProfessionalLedgerOpenItemsQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.openItems(
        req.user.businessId,
        id,
        outletId,
        query,
      ),
    );
  }

  @Get('accounts/:id/activity')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getProfessionalActivity(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Query() query: ProfessionalLedgerActivityQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.activity(
        req.user.businessId,
        id,
        outletId,
        query,
      ),
    );
  }

  @Get('payables')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getProfessionalPayables(
    @Req() req: AuthRequest,
    @Query() query: ProfessionalLedgerPayablesQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.payablesQueue(
        req.user.businessId,
        outletId,
        query,
      ),
    );
  }

  @Get('accounts/:id/statement')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getStatement(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Query() query: ProfessionalLedgerStatementQueryDto,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.statement(
        req.user.businessId,
        id,
        outletId,
        query,
      ),
    );
  }
  @Get('accounts/:id/statement/source/:entryId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getStatementSourceDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
  ) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.professionalLedger.sourceDocument(
        req.user.businessId,
        id,
        entryId,
        outletId,
      ),
    );
  }

  @Patch('accounts/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  updateAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: UpdateLedgerAccountDto,
  ) {
    return this.ledgerService.updateAccount(req.user.businessId, id, body);
  }
  @Patch('accounts/:id/follow-up')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  @Permissions('ledger.view')
  updateFollowUp(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: LedgerFollowUpDto,
  ) {
    return this.ledgerService.updateFollowUp(
      req.user.businessId,
      req.user.userId,
      id,
      body,
    );
  }
  @Patch('accounts/:id/block')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  blockAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.ledgerService.blockAccount(req.user.businessId, id, reason);
  }
  @Patch('accounts/:id/unblock')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  unblockAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.unblockAccount(req.user.businessId, id);
  }
  @Patch('accounts/:id/archive')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  archiveAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.ledgerService.archiveAccount(req.user.businessId, id, reason);
  }
  @Patch('accounts/:id/restore')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.account.manage')
  restoreAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.restoreAccount(req.user.businessId, id);
  }
  @Post('entries/:id/void')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  voidEntry(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: VoidLedgerEntryDto,
  ) {
    return this.ledgerService.voidEntry(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      id,
      body,
    );
  }
  @Post('manual-adjustment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.adjustment.create')
  manualAdjustment(
    @Req() req: AuthRequest,
    @Body() body: ManualLedgerAdjustmentDto,
  ) {
    return this.ledgerService.manualAdjustment(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }
  @Post('collect-payment')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  @Permissions('ledger.payment.collect')
  collectPayment(
    @Req() req: AuthRequest,
    @Body() body: CollectLedgerPaymentDto,
  ) {
    return this.ledgerService.collectPayment(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }
  @Post('customer-advance')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  @Permissions('ledger.payment.collect')
  receiveCustomerAdvance(
    @Req() req: AuthRequest,
    @Body() body: CustomerAdvanceReceiptDto,
  ) {
    return this.ledgerService.receiveCustomerAdvance(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Post('customer-advance/allocate')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.payment.collect')
  allocateCustomerAdvance(
    @Req() req: AuthRequest,
    @Body() body: CustomerAdvanceAllocationDto,
  ) {
    return this.ledgerService.allocateCustomerAdvance(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Post('customer-advance/allocation/reverse')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  reverseCustomerAdvanceAllocation(
    @Req() req: AuthRequest,
    @Body() body: ReverseCustomerAdvanceAllocationDto,
  ) {
    return this.ledgerService.reverseCustomerAdvanceAllocation(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Get('accounts/:id/customer-advances')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  customerAdvances(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getCustomerAdvances(
        req.user.businessId,
        id,
        outletId,
      ),
    );
  }

  @Get('accounts/:id/receivable-write-offs')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  receivableWriteOffs(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getReceivableWriteOffs(
        req.user.businessId,
        id,
        outletId,
      ),
    );
  }

  @Post('receivable-write-off/request')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.adjustment.create')
  requestReceivableWriteOff(
    @Req() req: AuthRequest,
    @Body() body: ReceivableWriteOffRequestDto,
  ) {
    return this.ledgerService.requestReceivableWriteOff(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Post('receivable-write-off/:requestAuditEventId/approve')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  approveReceivableWriteOff(
    @Req() req: AuthRequest,
    @Param('requestAuditEventId') requestAuditEventId: string,
    @Body() body: ReceivableWriteOffDecisionDto,
  ) {
    return this.ledgerService.approveReceivableWriteOff(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      requestAuditEventId,
      body,
    );
  }

  @Post('receivable-write-off/:requestAuditEventId/reject')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  rejectReceivableWriteOff(
    @Req() req: AuthRequest,
    @Param('requestAuditEventId') requestAuditEventId: string,
    @Body() body: ReceivableWriteOffDecisionDto,
  ) {
    return this.ledgerService.rejectReceivableWriteOff(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      requestAuditEventId,
      body,
    );
  }

  @Post('receivable-write-off/:approvalAuditEventId/reverse')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  reverseReceivableWriteOff(
    @Req() req: AuthRequest,
    @Param('approvalAuditEventId') approvalAuditEventId: string,
    @Body() body: ReceivableWriteOffReversalDto,
  ) {
    return this.ledgerService.reverseReceivableWriteOff(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      approvalAuditEventId,
      body,
    );
  }

  @Post('supplier-advance')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.supplierPayment.create')
  receiveSupplierAdvance(
    @Req() req: AuthRequest,
    @Body() body: SupplierAdvanceReceiptDto,
  ) {
    return this.ledgerService.receiveSupplierAdvance(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Get('accounts/:id/supplier-advances')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.view')
  getSupplierAdvances(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.requireReadOutlet(req).then((outletId) =>
      this.ledgerService.getSupplierAdvances(
        req.user.businessId,
        id,
        outletId,
      ),
    );
  }

  @Post('supplier-advance/allocate')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.supplierPayment.create')
  allocateSupplierAdvance(
    @Req() req: AuthRequest,
    @Body() body: SupplierAdvanceAllocationDto,
  ) {
    return this.ledgerService.allocateSupplierAdvance(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Post('supplier-advance/allocation/reverse')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.entry.void')
  reverseSupplierAdvanceAllocation(
    @Req() req: AuthRequest,
    @Body() body: ReverseSupplierAdvanceAllocationDto,
  ) {
    return this.ledgerService.reverseSupplierAdvanceAllocation(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }

  @Post('supplier-payment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  @Permissions('ledger.supplierPayment.create')
  supplierPayment(@Req() req: AuthRequest, @Body() body: SupplierPaymentDto) {
    return this.ledgerService.supplierPayment(
      req.user.businessId,
      req.user.userId,
      req.user.role,
      this.requiredOutletId(req),
      body,
    );
  }
}
