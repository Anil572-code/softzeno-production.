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
import { CloseCashSessionDto } from '../dto/close-cash-session.dto';
import { CreateCashMovementDto } from '../dto/create-cash-movement.dto';
import { OpenCashSessionDto } from '../dto/open-cash-session.dto';
import { PayOrderDto } from '../dto/pay-order.dto';
import { PaymentActionDto } from '../dto/payment-action.dto';
import { SettlePaymentsDto } from '../dto/settle-payments.dto';
import { VoidCashMovementDto } from '../dto/void-cash-movement.dto';
import { PaymentsService } from '../services/payments.service';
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
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}
  @Get('payments')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getPayments(@Req() req: AuthRequest) {
    return this.paymentsService.getPayments(req.user.businessId);
  }
  @Post('orders/:orderId/finalize-bill')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  finalizeBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.paymentsService.finalizeBill(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
    );
  }
  @Post('orders/:orderId/settle')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  settleBill(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderDto,
  ) {
    return this.paymentsService.settleBill(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
    );
  }
  @Post('orders/:orderId/pay')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  payOrder(
    @Req() req: AuthRequest,
    @Param('orderId') orderId: string,
    @Body() body: PayOrderDto,
  ) {
    return this.paymentsService.payOrder(
      req.user.businessId,
      req.user.userId,
      orderId,
      body,
    );
  }
  @Get('cash-sessions/current')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCurrentCashSession(@Req() req: AuthRequest) {
    return this.paymentsService.getCurrentCashSession(req.user.businessId);
  }
  @Post('cash-sessions/movements')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  createCashMovement(@Req() req: AuthRequest, @Body() body: CreateCashMovementDto) {
    return this.paymentsService.createCashMovement(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Patch('cash-sessions/movements/:movementId/void')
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
    );
  }

  @Get('cash-sessions/:sessionId/movements')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCashSessionMovements(
    @Req() req: AuthRequest,
    @Param('sessionId') sessionId: string,
  ) {
    return this.paymentsService.getCashSessionMovements(
      req.user.businessId,
      sessionId,
    );
  }

  @Get('cash-sessions')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCashSessions(@Req() req: AuthRequest) {
    return this.paymentsService.getCashSessions(req.user.businessId);
  }
  @Post('cash-sessions/open')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  openCashSession(@Req() req: AuthRequest, @Body() body: OpenCashSessionDto) {
    return this.paymentsService.openCashSession(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Post('cash-sessions/close')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  closeCashSession(@Req() req: AuthRequest, @Body() body: CloseCashSessionDto) {
    return this.paymentsService.closeCashSession(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Patch('payments/settle')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  markPaymentsSettled(@Req() req: AuthRequest, @Body() body: SettlePaymentsDto) {
    return this.paymentsService.markPaymentsSettled(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Get('payments/audit-logs')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  getPaymentAuditLogs(@Req() req: AuthRequest) {
    return this.paymentsService.getPaymentAuditLogs(req.user.businessId);
  }
  @Patch('payments/:paymentId/void')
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
    );
  }
  @Patch('payments/:paymentId/refund')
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
    );
  }
}