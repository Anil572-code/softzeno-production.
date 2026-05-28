const fs = require("fs");
const path = require("path");
const root = process.cwd();
const paymentsDir = path.join(root, "app", "backend", "src", "modules", "payments");
const dtoDir = path.join(paymentsDir, "dto");
const controllerFile = path.join(paymentsDir, "controllers", "payments.controller.ts");
const serviceFile = path.join(paymentsDir, "services", "payments.service.ts");
const moduleFile = path.join(paymentsDir, "payments.module.ts");
for (const file of [controllerFile, serviceFile, moduleFile]) {
  if (!fs.existsSync(file)) throw new Error("Missing file: " + file);
  fs.copyFileSync(
    file,
    `${file}.bak-payments-production-1d-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
}
fs.mkdirSync(dtoDir, { recursive: true });
fs.writeFileSync(
  path.join(dtoDir, "open-cash-session.dto.ts"),
`export type OpenCashSessionDto = {
  openingCash?: number | string;
  terminalId?: string;
};
`,
  "utf8"
);
fs.writeFileSync(
  path.join(dtoDir, "close-cash-session.dto.ts"),
`export type CloseCashSessionDto = {
  countedCash?: number | string;
  closeNote?: string;
};
`,
  "utf8"
);
fs.writeFileSync(
  path.join(dtoDir, "settle-payments.dto.ts"),
`export type SettlePaymentsDto = {
  paymentIds?: string[];
  settlementReference?: string;
  bankName?: string;
  settlementNote?: string;
};
`,
  "utf8"
);
const controller = `import {
  Body,
  Controller,
  Get,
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
import { OpenCashSessionDto } from '../dto/open-cash-session.dto';
import { SettlePaymentsDto } from '../dto/settle-payments.dto';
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
  @Get('cash-sessions/current')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getCurrentCashSession(@Req() req: AuthRequest) {
    return this.paymentsService.getCurrentCashSession(req.user.businessId);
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
}
`;
const service = `import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementDirection,
  CashSession,
  CashSessionStatus,
  PaymentAuditAction,
  PaymentMethod,
  PaymentReceipt,
  PaymentSettlementStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CloseCashSessionDto } from '../dto/close-cash-session.dto';
import { OpenCashSessionDto } from '../dto/open-cash-session.dto';
import { SettlePaymentsDto } from '../dto/settle-payments.dto';
type CashSessionSummary = CashSession & {
  computedExpectedCash?: string;
};
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}
  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  private parseMoney(value: unknown, label: string, options?: { allowZero?: boolean }) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new BadRequestException(\`\${label} must be a valid number\`);
    }
    const rounded = Math.round((parsed + Number.EPSILON) * 100) / 100;
    const allowZero = options?.allowZero ?? true;
    if (rounded < 0 || (!allowZero && rounded <= 0)) {
      throw new BadRequestException(
        allowZero
          ? \`\${label} cannot be negative\`
          : \`\${label} must be greater than 0\`,
      );
    }
    return rounded;
  }
  private toDecimal(value: number) {
    return new Prisma.Decimal(value);
  }
  private cleanText(value: unknown, fallback = '') {
    return String(value ?? '').trim() || fallback;
  }
  private async getUserName(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || 'Softzeno User';
  }
  private serializePayment(payment: PaymentReceipt & { parts?: unknown[] }) {
    return {
      ...payment,
      amount: payment.amount.toString(),
      receivedAmount: payment.receivedAmount?.toString() ?? null,
      changeReturn: payment.changeReturn?.toString() ?? null,
      refundedAmount: payment.refundedAmount?.toString() ?? null,
      parts: payment.parts ?? [],
    };
  }
  private serializeCashSession(session: CashSession | CashSessionSummary | null) {
    if (!session) return null;
    return {
      ...session,
      openingCash: session.openingCash.toString(),
      expectedCash: session.expectedCash.toString(),
      countedCash: session.countedCash?.toString() ?? null,
      cashIn: session.cashIn.toString(),
      cashOut: session.cashOut.toString(),
      difference: session.difference?.toString() ?? null,
      computedExpectedCash: session.computedExpectedCash,
    };
  }
  private async createAuditLog(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      userId?: string;
      userName?: string;
      action: PaymentAuditAction;
      entityType: string;
      entityId: string;
      reason?: string;
      beforeData?: Prisma.InputJsonValue;
      afterData?: Prisma.InputJsonValue;
    },
  ) {
    await tx.paymentAuditLog.create({
      data: {
        businessId: payload.businessId,
        userId: payload.userId,
        userName: payload.userName,
        action: payload.action,
        entityType: payload.entityType,
        entityId: payload.entityId,
        reason: payload.reason,
        beforeData: payload.beforeData,
        afterData: payload.afterData,
      },
    });
  }
  private buildCashSessionNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('');
    return 'CS-' + stamp + '-' + String(count + 1).padStart(4, '0');
  }
  private buildSettlementBatchNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('');
    return 'SET-' + stamp + '-' + String(count + 1).padStart(4, '0');
  }
  private async calculateCashSessionExpected(
    tx: Prisma.TransactionClient,
    businessId: string,
    sessionId: string,
  ) {
    const [cashPayments, movements] = await Promise.all([
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: sessionId,
          method: PaymentMethod.Cash,
          status: {
            in: [
              PaymentStatus.Completed,
              PaymentStatus.PartiallySettled,
              PaymentStatus.Settled,
            ],
          },
        },
        select: { amount: true },
      }),
      tx.cashMovement.findMany({
        where: {
          businessId,
          cashSessionId: sessionId,
        },
        select: {
          direction: true,
          amount: true,
        },
      }),
    ]);
    const paymentCashIn = cashPayments.reduce(
      (sum, payment) => sum + this.toNumber(payment.amount),
      0,
    );
    const movementCashIn = movements
      .filter((movement) => movement.direction === CashMovementDirection.CashIn)
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    const movementCashOut = movements
      .filter((movement) => movement.direction === CashMovementDirection.CashOut)
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    return {
      paymentCashIn,
      movementCashIn,
      movementCashOut,
      expectedCash: movementCashIn + paymentCashIn - movementCashOut,
    };
  }
  async getPayments(businessId: string) {
    const payments = await this.prisma.paymentReceipt.findMany({
      where: { businessId },
      include: { parts: true },
      orderBy: { receivedAt: 'desc' },
      take: 250,
    });
    return {
      payments: payments.map((payment) => this.serializePayment(payment)),
    };
  }
  async getCurrentCashSession(businessId: string) {
    const session = await this.prisma.cashSession.findFirst({
      where: {
        businessId,
        status: CashSessionStatus.Open,
      },
      orderBy: { openedAt: 'desc' },
    });
    if (!session) {
      return { session: null, payments: [] };
    }
    const [payments, expected] = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: session.id,
        },
        include: { parts: true },
        orderBy: { receivedAt: 'desc' },
      });
      const calculation = await this.calculateCashSessionExpected(
        tx,
        businessId,
        session.id,
      );
      return [rows, calculation] as const;
    });
    return {
      session: this.serializeCashSession({
        ...session,
        computedExpectedCash: expected.expectedCash.toFixed(2),
      }),
      payments: payments.map((payment) => this.serializePayment(payment)),
    };
  }
  async getCashSessions(businessId: string) {
    const sessions = await this.prisma.cashSession.findMany({
      where: { businessId },
      orderBy: { openedAt: 'desc' },
      take: 100,
    });
    return {
      sessions: sessions.map((session) => this.serializeCashSession(session)),
    };
  }
  async openCashSession(
    businessId: string,
    userId: string,
    body: OpenCashSessionDto,
  ) {
    const openingCash = this.parseMoney(body.openingCash, 'Opening cash');
    const terminalId = this.cleanText(body.terminalId) || null;
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const existingOpen = await tx.cashSession.findFirst({
        where: {
          businessId,
          status: CashSessionStatus.Open,
          ...(terminalId ? { terminalId } : {}),
        },
      });
      if (existingOpen) {
        throw new BadRequestException('A cash drawer session is already open');
      }
      const sessionCount = await tx.cashSession.count({ where: { businessId } });
      const session = await tx.cashSession.create({
        data: {
          businessId,
          sessionNumber: this.buildCashSessionNumber(sessionCount),
          status: CashSessionStatus.Open,
          terminalId,
          openingCash: this.toDecimal(openingCash),
          expectedCash: this.toDecimal(openingCash),
          cashIn: this.toDecimal(openingCash),
          cashOut: this.toDecimal(0),
          openedById: userId,
          openedByName: userName,
        },
      });
      await tx.cashMovement.create({
        data: {
          businessId,
          cashSessionId: session.id,
          direction: CashMovementDirection.CashIn,
          amount: this.toDecimal(openingCash),
          note: 'Opening cash',
          userId,
          userName,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.CashSessionOpened,
        entityType: 'CashSession',
        entityId: session.id,
        afterData: {
          sessionNumber: session.sessionNumber,
          openingCash,
          terminalId,
        },
      });
      return this.serializeCashSession(session);
    });
  }
  async closeCashSession(
    businessId: string,
    userId: string,
    body: CloseCashSessionDto,
  ) {
    const countedCash = this.parseMoney(body.countedCash, 'Counted cash');
    const closeNote = this.cleanText(body.closeNote);
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.cashSession.findFirst({
        where: {
          businessId,
          status: CashSessionStatus.Open,
        },
        orderBy: { openedAt: 'desc' },
      });
      if (!session) {
        throw new NotFoundException('No open cash drawer session found');
      }
      const calculation = await this.calculateCashSessionExpected(
        tx,
        businessId,
        session.id,
      );
      const difference = countedCash - calculation.expectedCash;
      const updated = await tx.cashSession.update({
        where: { id: session.id },
        data: {
          status: CashSessionStatus.Closed,
          expectedCash: this.toDecimal(calculation.expectedCash),
          countedCash: this.toDecimal(countedCash),
          cashIn: this.toDecimal(calculation.paymentCashIn + calculation.movementCashIn),
          cashOut: this.toDecimal(calculation.movementCashOut),
          difference: new Prisma.Decimal(difference),
          closedAt: new Date(),
          closedById: userId,
          closedByName: userName,
          closeNote: closeNote || undefined,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.CashSessionClosed,
        entityType: 'CashSession',
        entityId: session.id,
        reason: closeNote || undefined,
        beforeData: {
          status: session.status,
          expectedCash: session.expectedCash.toString(),
        },
        afterData: {
          status: updated.status,
          expectedCash: updated.expectedCash.toString(),
          countedCash: updated.countedCash?.toString(),
          difference: updated.difference?.toString(),
        },
      });
      return this.serializeCashSession(updated);
    });
  }
  async markPaymentsSettled(
    businessId: string,
    userId: string,
    body: SettlePaymentsDto,
  ) {
    const paymentIds = Array.isArray(body.paymentIds)
      ? [...new Set(body.paymentIds.filter(Boolean))]
      : [];
    const settlementReference = this.cleanText(body.settlementReference);
    const bankName = this.cleanText(body.bankName);
    const settlementNote = this.cleanText(body.settlementNote);
    if (paymentIds.length === 0) {
      throw new BadRequestException('Select at least one payment to settle');
    }
    if (!settlementReference) {
      throw new BadRequestException('Settlement reference is required');
    }
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const payments = await tx.paymentReceipt.findMany({
        where: {
          businessId,
          id: { in: paymentIds },
        },
      });
      if (payments.length !== paymentIds.length) {
        throw new NotFoundException('One or more selected payments were not found');
      }
      for (const payment of payments) {
        if (payment.method === PaymentMethod.Cash || payment.method === PaymentMethod.Credit) {
          throw new BadRequestException('Cash and credit payments do not require bank settlement');
        }
        if (
          payment.settlementStatus === PaymentSettlementStatus.Settled ||
          payment.status === PaymentStatus.Voided ||
          payment.status === PaymentStatus.Refunded
        ) {
          throw new BadRequestException('One or more selected payments cannot be settled');
        }
      }
      const totalAmount = payments.reduce(
        (sum, payment) => sum + this.toNumber(payment.amount),
        0,
      );
      const batchCount = await tx.paymentSettlementBatch.count({ where: { businessId } });
      const batch = await tx.paymentSettlementBatch.create({
        data: {
          businessId,
          batchNumber: this.buildSettlementBatchNumber(batchCount),
          method: payments[0]?.method ?? PaymentMethod.QR,
          bankName: bankName || undefined,
          settlementReference,
          totalAmount: this.toDecimal(totalAmount),
          status: PaymentSettlementStatus.Settled,
          settledById: userId,
          settledByName: userName,
          note: settlementNote || undefined,
        },
      });
      await tx.paymentReceipt.updateMany({
        where: {
          businessId,
          id: { in: paymentIds },
        },
        data: {
          settlementStatus: PaymentSettlementStatus.Settled,
          status: PaymentStatus.Settled,
          settlementBatchId: batch.id,
          settlementReference,
          bankName: bankName || undefined,
          settledAt: new Date(),
          settledById: userId,
          settledByName: userName,
          settlementNote: settlementNote || undefined,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentSettled,
        entityType: 'PaymentSettlementBatch',
        entityId: batch.id,
        reason: settlementNote || undefined,
        afterData: {
          paymentIds,
          settlementReference,
          totalAmount,
          bankName,
        },
      });
      return {
        batch: {
          ...batch,
          totalAmount: batch.totalAmount.toString(),
        },
        paymentIds,
      };
    });
  }
}
`;
const moduleContent = `import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { PaymentsController } from './controllers/payments.controller';
import { PaymentsService } from './services/payments.service';
@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
`;
fs.writeFileSync(controllerFile, controller, "utf8");
fs.writeFileSync(serviceFile, service, "utf8");
fs.writeFileSync(moduleFile, moduleContent, "utf8");
console.log("Payments Production Phase 1D hardened backend files written.");
