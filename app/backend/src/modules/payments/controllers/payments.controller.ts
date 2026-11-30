import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { CashActivityQueryDto } from '../dto/cash-activity-query.dto';
import { CashSessionsQueryDto } from '../dto/cash-sessions-query.dto';
import { CloseCashSessionDto } from '../dto/close-cash-session.dto';
import { CreateCashMovementDto } from '../dto/create-cash-movement.dto';
import { OpenCashSessionDto } from '../dto/open-cash-session.dto';
import { FinalizeAndSettleOrderDto, PayOrderDto } from '../dto/pay-order.dto';
import { PaymentActionDto } from '../dto/payment-action.dto';
import { PaymentAuditQueryDto } from '../dto/payment-audit-query.dto';
import { SettlePaymentsDto } from '../dto/settle-payments.dto';
import { SettlementHistoryQueryDto } from '../dto/settlement-history-query.dto';
import { VoidCashMovementDto } from '../dto/void-cash-movement.dto';
import { PaymentsQueryDto } from "../dto/payments-query.dto";
import { assertRefundOperatorScope, operatorReserve, operatorConfirm, operatorReconcile } from '../services/durable-refund-operator';
import { PaymentsService } from '../services/payments.service';
import { OutletPaymentConfigurationService } from '../../outlets/services/outlet-payment-configuration.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly outletPaymentConfiguration: OutletPaymentConfigurationService,
  ) {}

  private requireSelectedOutletId(req: AuthRequest) {
    const primaryOutletHeader = req.headers["x-softzeno-outlet-id"];
    const fallbackOutletHeader = req.headers["x-outlet-id"];
    const headerValue = primaryOutletHeader ?? fallbackOutletHeader;
    const selectedOutletId = String(
      Array.isArray(headerValue) ? headerValue[0] ?? "" : headerValue ?? "",
    ).trim();
    if (!selectedOutletId) {
      throw new BadRequestException({
        code: "WORK_CONTEXT_OUTLET_REQUIRED",
        message: "Select an outlet Work Context before using Payments.",
      });
    }
    return selectedOutletId;
  }

  private assertRequestedOutletMatchesWorkContext(
    selectedOutletId: string,
    requestedOutletId?: unknown,
  ) {
    const requested = String(requestedOutletId ?? "").trim();
    if (requested && requested !== selectedOutletId) {
      throw new BadRequestException({
        code: "WORK_CONTEXT_OUTLET_MISMATCH",
        message: "The requested outlet does not match the active Work Context.",
        selectedOutletId,
        requestedOutletId: requested,
      });
    }
  }
  // data-softzeno-payments-pagination-controller
  @Get("payments")
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions("payments.view")
  @Roles(
    "OWNER",
    "MANAGER",
    "CASHIER",
    "ACCOUNTANT",
  )
  getPayments(
    @Req() req: AuthRequest,
    @Query() query: PaymentsQueryDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      query.outletId,
    );
    return this.paymentsService.getPayments(
      req.user.businessId,
      query,
      selectedOutletId,
    );
  }
  @Get('orders/:orderId/final-settlement-preview')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.finalize')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  getFinalSettlementPreview(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
  ) {
    return this.paymentsService.getFinalSettlementPreview(
      req.user.businessId,
      orderId,
      this.requireSelectedOutletId(req),
    );
  }

  @Post('orders/:orderId/finalize-bill')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.finalize')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  finalizeBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    return this.paymentsService.finalizeBill(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
      selectedOutletId,
    );
  }
  @Post('orders/:orderId/finalize-and-settle')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.finalize', 'pos.bill.settle')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  async finalizeAndSettleBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: FinalizeAndSettleOrderDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    const policy = await this.outletPaymentConfiguration.assertSettlementAllowed(
      req.user.businessId,
      selectedOutletId,
      body.terminalId,
      body.parts,
    );
    body.parts = policy.parts as typeof body.parts;
    return this.paymentsService.finalizeAndSettleBill(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
      selectedOutletId,
    );
  }

  @Post('orders/:orderId/takeaway-advance')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.settle')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  async collectTakeawayAdvance(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    const policy = await this.outletPaymentConfiguration.assertSettlementAllowed(
      req.user.businessId,
      selectedOutletId,
      body.terminalId,
      body.parts,
    );
    body.parts = policy.parts as typeof body.parts;
    return this.paymentsService.collectTakeawayAdvance(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
      selectedOutletId,
    );
  }

  @Post('orders/:orderId/settle')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.settle')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  async settleBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    const policy = await this.outletPaymentConfiguration.assertSettlementAllowed(
      req.user.businessId,
      selectedOutletId,
      body.terminalId,
      body.parts,
    );
    body.parts = policy.parts as typeof body.parts;
    return this.paymentsService.settleBill(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
      selectedOutletId,
    );
  }
  @Post('orders/:orderId/pay')
  @ModuleEntitlement(PlatformModuleKey.POS)
  @Permissions('pos.bill.settle')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  async payOrder(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    const policy = await this.outletPaymentConfiguration.assertSettlementAllowed(
      req.user.businessId,
      selectedOutletId,
      body.terminalId,
      body.parts,
    );
    body.parts = policy.parts as typeof body.parts;
    return this.paymentsService.payOrder(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
      selectedOutletId,
    );
  }
  @Get('cash-sessions/current')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.view')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCurrentCashSession(
    @Req() req: AuthRequest,
    @Query('outletId') outletId?: string,
    @Query('terminalId') terminalId?: string,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(selectedOutletId, outletId);
    return this.paymentsService.getCurrentCashSession(
      req.user.businessId,
      selectedOutletId,
      terminalId,
    );
  }
  @Post('cash-sessions/movements')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashMovement.create')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  createCashMovement(@Req() req: AuthRequest, @Body() body: CreateCashMovementDto) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    return this.paymentsService.createCashMovement(
      req.user.businessId,
      req.user.userId,
      body,
      selectedOutletId,
    );
  }
  @Patch('cash-sessions/movements/:movementId/void')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashMovement.void')
  @Roles('OWNER', 'MANAGER')
  voidCashMovement(
    @Req() req: AuthRequest,
    @Param('movementId') movementId: string,
    @Body() body: VoidCashMovementDto,
  ) {
    return this.paymentsService.voidCashMovement(
      req.user.businessId,
      req.user.userId,
      movementId,
      body,
      this.requireSelectedOutletId(req),
    );
  }

  @Get('cash-sessions/:sessionId/movements')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.view')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCashSessionMovements(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
  ) {
    return this.paymentsService.getCashSessionMovements(
      req.user.businessId,
      sessionId,
      this.requireSelectedOutletId(req),
    );
  }

  @Get('cash-sessions')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.view')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCashSessions(
    @Req() req: AuthRequest,
    @Query() query: CashSessionsQueryDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      query.outletId,
    );
    return this.paymentsService.getCashSessions(
      req.user.businessId,
      query,
      selectedOutletId,
    );
  }

  @Get('cash-activity')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.view')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCashActivity(
    @Req() req: AuthRequest,
    @Query() query: CashActivityQueryDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      query.outletId,
    );
    return this.paymentsService.getCashActivity(
      req.user.businessId,
      query,
      selectedOutletId,
    );
  }
  @Post('cash-sessions/open')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.open')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  openCashSession(@Req() req: AuthRequest, @Body() body: OpenCashSessionDto) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    return this.paymentsService.openCashSession(
      req.user.businessId,
      req.user.userId,
      body,
      selectedOutletId,
    );
  }
  @Post('cash-sessions/close')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.cashDrawer.close')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  closeCashSession(@Req() req: AuthRequest, @Body() body: CloseCashSessionDto) {
    const selectedOutletId = this.requireSelectedOutletId(req);
    this.assertRequestedOutletMatchesWorkContext(
      selectedOutletId,
      body.outletId,
    );
    body.outletId = selectedOutletId;
    return this.paymentsService.closeCashSession(
      req.user.businessId,
      req.user.userId,
      body,
      selectedOutletId,
    );
  }
  @Get('payments/settlement-bank-accounts')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.settlement.view')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  getSettlementBankAccounts(@Req() req: AuthRequest) {
    return this.paymentsService.getSettlementBankAccounts(
      req.user.businessId,
    );
  }

  @Patch('payments/settle')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.settlement.manage')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  markPaymentsSettled(@Req() req: AuthRequest, @Body() body: SettlePaymentsDto) {
    const selectedOutletId = this.requireSelectedOutletId(req);

    return this.paymentsService.markPaymentsSettled(
      req.user.businessId,
      req.user.userId,
      body,
      selectedOutletId,
    );
  }
  @Get('payments/audit-logs')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.audit.view')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  getPaymentAuditLogs(
    @Req() req: AuthRequest,
    @Query() query: PaymentAuditQueryDto,
  ) {
    return this.paymentsService.getPaymentAuditLogs(
      req.user.businessId,
      query,
      this.requireSelectedOutletId(req),
    );
  }

  @Get('payments/settlement-history')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.settlement.view')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT', 'CASHIER')
  getSettlementHistory(
    @Req() req: AuthRequest,
    @Query() query: SettlementHistoryQueryDto,
  ) {
    const selectedOutletId = this.requireSelectedOutletId(req);

    return this.paymentsService.getSettlementHistory(
      req.user.businessId,
      query,
      selectedOutletId,
    );
  }
  @Patch('payments/:paymentId/void')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.void')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  voidPayment(
    @Req() req: AuthRequest,
    @Param('paymentId') paymentId: string,
    @Body() body: PaymentActionDto,
  ) {
    return this.paymentsService.voidPayment(
      req.user.businessId,
      req.user.userId,
      paymentId,
      body,
      this.requireSelectedOutletId(req),
    );
  }
  // Durable refund operator candidate: same entitlement and permission as legacy refunds.
  @Get('outlets/:outletId/payments/:paymentId/durable-refunds')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.refund')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  durableRefundContext(@Req() req: AuthRequest, @Param('outletId') outletId: string, @Param('paymentId') paymentId: string) {
    assertRefundOperatorScope(outletId, req.headers, req.query);
    if (req.body && Object.keys(req.body).length) throw new BadRequestException("GET refund context does not accept a body.");
    return this.paymentsService.durableRefundOperatorContext(req.user.businessId,paymentId,outletId);
  }
  @Post('outlets/:outletId/payments/:paymentId/durable-refunds')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.refund')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  durableRefundReserve(@Req() req: AuthRequest, @Param('outletId') outletId: string, @Param('paymentId') paymentId: string, @Body() body: unknown) {
    assertRefundOperatorScope(outletId, req.headers, req.query);
    return this.paymentsService.reserveDurableRefundCandidate(req.user.businessId,req.user.userId,paymentId,operatorReserve(body),outletId);
  }
  @Post('outlets/:outletId/durable-refunds/:refundId/confirm')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.refund')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  durableRefundConfirm(@Req() req: AuthRequest, @Param('outletId') outletId: string, @Param('refundId') refundId: string, @Body() body: unknown) {
    assertRefundOperatorScope(outletId, req.headers, req.query);
    return this.paymentsService.confirmDurableRefundCandidate(req.user.businessId,req.user.userId,refundId,operatorConfirm(body),outletId);
  }
  @Post('outlets/:outletId/durable-refunds/:refundId/reconcile')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.refund')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  durableRefundReconcile(@Req() req: AuthRequest, @Param('outletId') outletId: string, @Param('refundId') refundId: string, @Body() body: unknown) {
    assertRefundOperatorScope(outletId, req.headers, req.query);
    return this.paymentsService.reconcileDurableRefundCandidate(req.user.businessId,req.user.userId,refundId,operatorReconcile(body),outletId);
  }

  @Patch('payments/:paymentId/refund')
  @ModuleEntitlement(PlatformModuleKey.PAYMENTS)
  @Permissions('payments.refund')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  refundPayment(
    @Req() req: AuthRequest,
    @Param('paymentId') paymentId: string,
    @Body() body: PaymentActionDto,
  ) {
    return this.paymentsService.refundPayment(
      req.user.businessId,
      req.user.userId,
      paymentId,
      body,
      this.requireSelectedOutletId(req),
    );
  }
}