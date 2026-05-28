const fs = require("fs");
const path = require("path");
const root = process.cwd();
const paymentsDir = path.join(root, "app", "backend", "src", "modules", "payments");
const controllerFile = path.join(paymentsDir, "controllers", "payments.controller.ts");
const serviceFile = path.join(paymentsDir, "services", "payments.service.ts");
const moduleFile = path.join(paymentsDir, "payments.module.ts");
const appModuleFile = path.join(root, "app", "backend", "src", "app.module.ts");
for (const file of [controllerFile, serviceFile, moduleFile, appModuleFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
  fs.copyFileSync(
    file,
    `${file}.bak-payments-backend-phase1c-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
}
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
  openCashSession(
    @Req() req: AuthRequest,
    @Body('openingCash') openingCash: number,
  ) {
    return this.paymentsService.openCashSession(
      req.user.businessId,
      req.user.userId,
      openingCash,
    );
  }
  @Post('cash-sessions/close')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  closeCashSession(
    @Req() req: AuthRequest,
    @Body('countedCash') countedCash: number,
    @Body('closeNote') closeNote?: string,
  ) {
    return this.paymentsService.closeCashSession(
      req.user.businessId,
      req.user.userId,
      countedCash,
      closeNote,
    );
  }
  @Patch('payments/settle')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  markPaymentsSettled(
    @Req() req: AuthRequest,
    @Body()
    body: {
      paymentIds?: string[];
      settlementReference?: string;
      bankName?: string;
      settlementNote?: string;
    },
  ) {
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
  CashSessionStatus,
  PaymentAuditAction,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}
  private toDecimal(value: unknown) {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new BadRequestException('Amount must be a valid positive number');
    }
    return new Prisma.Decimal(parsed);
  }
  private toNumber(value: unknown) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  private getUserName(userId: string) {
    return this.prisma.user
      .findUnique({
        where: { id: userId },
        select: { name: true, email: true },
      })
      .then((user) => user?.name || user?.email || 'Softzeno User');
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
  async getPayments(businessId: string) {
    const payments = await this.prisma.paymentReceipt.findMany({
      where: { businessId },
      include: { parts: true },
      orderBy: { receivedAt: 'desc' },
      take: 250,
    });
    return { payments };
  }
  async getCurrentCashSession(businessId: string) {
    const session = await this.prisma.cashSession.findFirst({
      where: {
        businessId,
        status: CashSessionStatus.Open,
      },
      orderBy: { openedAt: 'desc' },
    });
    const payments = session
      ? await this.prisma.paymentReceipt.findMany({
          where: {
            businessId,
            cashSessionId: session.id,
          },
          include: { parts: true },
          orderBy: { receivedAt: 'desc' },
        })
      : [];
    return { session, payments };
  }
  async getCashSessions(businessId: string) {
    const sessions = await this.prisma.cashSession.findMany({
      where: { businessId },
      orderBy: { openedAt: 'desc' },
      take: 100,
    });
    return { sessions };
  }
  async openCashSession(
    businessId: string,
    userId: string,
    openingCash: number,
  ) {
    const openingCashDecimal = this.toDecimal(openingCash);
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const existingOpen = await tx.cashSession.findFirst({
        where: {
          businessId,
          status: CashSessionStatus.Open,
        },
      });
      if (existingOpen) {
        throw new BadRequestException('A cash drawer session is already open');
      }
      const sessionCount = await tx.cashSession.count({
        where: { businessId },
      });
      const session = await tx.cashSession.create({
        data: {
          businessId,
          sessionNumber: this.buildCashSessionNumber(sessionCount),
          status: CashSessionStatus.Open,
          openingCash: openingCashDecimal,
          expectedCash: openingCashDecimal,
          openedById: userId,
          openedByName: userName,
        },
      });
      await tx.cashMovement.create({
        data: {
          businessId,
          cashSessionId: session.id,
          direction: CashMovementDirection.CashIn,
          amount: openingCashDecimal,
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
          openingCash: openingCash,
        },
      });
      return session;
    });
  }
  async closeCashSession(
    businessId: string,
    userId: string,
    countedCash: number,
    closeNote?: string,
  ) {
    const countedCashDecimal = this.toDecimal(countedCash);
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
      const cashPayments = await tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: session.id,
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
      });
      const movements = await tx.cashMovement.findMany({
        where: {
          businessId,
          cashSessionId: session.id,
        },
        select: {
          direction: true,
          amount: true,
        },
      });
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
      const expectedCash =
        this.toNumber(session.openingCash) +
        paymentCashIn +
        movementCashIn -
        this.toNumber(session.openingCash) -
        movementCashOut;
      const finalExpectedCash =
        this.toNumber(session.openingCash) + paymentCashIn + movementCashIn - this.toNumber(session.openingCash) - movementCashOut;
      const expected = finalExpectedCash;
      const difference = this.toNumber(countedCashDecimal) - expected;
      const updated = await tx.cashSession.update({
        where: { id: session.id },
        data: {
          status: CashSessionStatus.Closed,
          expectedCash: this.toDecimal(expected),
          countedCash: countedCashDecimal,
          cashIn: this.toDecimal(paymentCashIn + movementCashIn),
          cashOut: this.toDecimal(movementCashOut),
          difference: new Prisma.Decimal(difference),
          closedAt: new Date(),
          closedById: userId,
          closedByName: userName,
          closeNote: closeNote?.trim() || undefined,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.CashSessionClosed,
        entityType: 'CashSession',
        entityId: session.id,
        reason: closeNote,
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
      return updated;
    });
  }
  async markPaymentsSettled(
    businessId: string,
    userId: string,
    body: {
      paymentIds?: string[];
      settlementReference?: string;
      bankName?: string;
      settlementNote?: string;
    },
  ) {
    const paymentIds = body.paymentIds ?? [];
    const settlementReference = body.settlementReference?.trim();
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
      const alreadyFinal = payments.find(
        (payment) =>
          payment.settlementStatus === PaymentSettlementStatus.Settled ||
          payment.status === PaymentStatus.Voided ||
          payment.status === PaymentStatus.Refunded,
      );
      if (alreadyFinal) {
        throw new BadRequestException(
          'One or more selected payments cannot be settled',
        );
      }
      const totalAmount = payments.reduce(
        (sum, payment) => sum + this.toNumber(payment.amount),
        0,
      );
      const batchCount = await tx.paymentSettlementBatch.count({
        where: { businessId },
      });
      const batch = await tx.paymentSettlementBatch.create({
        data: {
          businessId,
          batchNumber: this.buildSettlementBatchNumber(batchCount),
          method: payments[0]?.method ?? PaymentMethod.QR,
          bankName: body.bankName?.trim() || undefined,
          settlementReference,
          totalAmount: this.toDecimal(totalAmount),
          status: PaymentSettlementStatus.Settled,
          settledById: userId,
          settledByName: userName,
          note: body.settlementNote?.trim() || undefined,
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
          bankName: body.bankName?.trim() || undefined,
          settledAt: new Date(),
          settledById: userId,
          settledByName: userName,
          settlementNote: body.settlementNote?.trim() || undefined,
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentSettled,
        entityType: 'PaymentSettlementBatch',
        entityId: batch.id,
        reason: body.settlementNote,
        afterData: {
          paymentIds,
          settlementReference,
          totalAmount,
        },
      });
      return {
        batch,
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
let appModule = fs.readFileSync(appModuleFile, "utf8");
if (!appModule.includes("PaymentsModule")) {
  appModule = appModule.replace(
    "import { InventoryModule } from './modules/inventory/inventory.module';",
    "import { InventoryModule } from './modules/inventory/inventory.module';\nimport { PaymentsModule } from './modules/payments/payments.module';"
  );
  appModule = appModule.replace(
    "    , InventoryModule",
    "    , InventoryModule\n    , PaymentsModule"
  );
}
fs.writeFileSync(appModuleFile, appModule, "utf8");
console.log("Payments backend Phase 1C files written safely.");
