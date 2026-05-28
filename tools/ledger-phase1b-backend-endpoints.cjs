const fs = require("fs");
const path = require("path");
const root = process.cwd();
const ledgerDir = path.join(root, "app", "backend", "src", "modules", "ledger");
const dtoDir = path.join(ledgerDir, "dto");
const controllerDir = path.join(ledgerDir, "controllers");
const serviceDir = path.join(ledgerDir, "services");
const controllerFile = path.join(controllerDir, "ledger.controller.ts");
const serviceFile = path.join(serviceDir, "ledger.service.ts");
const moduleFile = path.join(ledgerDir, "ledger.module.ts");
const appModuleFile = path.join(root, "app", "backend", "src", "app.module.ts");
fs.mkdirSync(dtoDir, { recursive: true });
fs.mkdirSync(controllerDir, { recursive: true });
fs.mkdirSync(serviceDir, { recursive: true });
for (const file of [controllerFile, serviceFile, moduleFile, appModuleFile]) {
  if (fs.existsSync(file)) {
    fs.copyFileSync(
      file,
      `${file}.bak-ledger-phase1b-${new Date().toISOString().replace(/[:.]/g, "-")}`
    );
  }
}
fs.writeFileSync(
  path.join(dtoDir, "ledger.dto.ts"),
`export type CreateLedgerAccountDto = {
  type?: "Customer" | "Supplier" | "Staff" | "Owner" | "Other";
  code?: string;
  name?: string;
  phone?: string;
  email?: string;
  panOrVat?: string;
  address?: string;
  contactPerson?: string;
  creditLimit?: number | string;
  openingBalance?: number | string;
  notes?: string;
};
export type UpdateLedgerAccountDto = Partial<CreateLedgerAccountDto> & {
  status?: "Active" | "Blocked" | "Archived";
  blockedReason?: string;
};
export type ManualLedgerAdjustmentDto = {
  accountId?: string;
  direction?: "Debit" | "Credit";
  amount?: number | string;
  description?: string;
  note?: string;
};
export type CollectLedgerPaymentDto = {
  accountId?: string;
  amount?: number | string;
  method?: "Cash" | "QR" | "Card";
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  note?: string;
};
export type SupplierPaymentDto = {
  accountId?: string;
  amount?: number | string;
  method?: "Cash" | "QR" | "Card";
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  note?: string;
};
`,
  "utf8"
);
const controller = `import {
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
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CollectLedgerPaymentDto,
  CreateLedgerAccountDto,
  ManualLedgerAdjustmentDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
} from '../dto/ledger.dto';
import { LedgerService } from '../services/ledger.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('ledger')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}
  @Get('accounts')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getAccounts(
    @Req() req: AuthRequest,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.ledgerService.getAccounts(req.user.businessId, {
      type,
      status,
      search,
    });
  }
  @Post('accounts')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createAccount(@Req() req: AuthRequest, @Body() body: CreateLedgerAccountDto) {
    return this.ledgerService.createAccount(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Get('accounts/:id/statement')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getStatement(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.getStatement(req.user.businessId, id);
  }
  @Patch('accounts/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: UpdateLedgerAccountDto,
  ) {
    return this.ledgerService.updateAccount(req.user.businessId, id, body);
  }
  @Patch('accounts/:id/block')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  blockAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.ledgerService.blockAccount(req.user.businessId, id, reason);
  }
  @Patch('accounts/:id/unblock')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  unblockAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.unblockAccount(req.user.businessId, id);
  }
  @Patch('accounts/:id/archive')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  archiveAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.archiveAccount(req.user.businessId, id);
  }
  @Post('manual-adjustment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  manualAdjustment(
    @Req() req: AuthRequest,
    @Body() body: ManualLedgerAdjustmentDto,
  ) {
    return this.ledgerService.manualAdjustment(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Post('collect-payment')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  collectPayment(
    @Req() req: AuthRequest,
    @Body() body: CollectLedgerPaymentDto,
  ) {
    return this.ledgerService.collectPayment(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Post('supplier-payment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  supplierPayment(@Req() req: AuthRequest, @Body() body: SupplierPaymentDto) {
    return this.ledgerService.supplierPayment(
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
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSource,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  CollectLedgerPaymentDto,
  CreateLedgerAccountDto,
  ManualLedgerAdjustmentDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
} from '../dto/ledger.dto';
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}
  private clean(value: unknown, fallback = '') {
    return String(value ?? '').trim() || fallback;
  }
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
    return new Prisma.Decimal(Math.round((value + Number.EPSILON) * 100) / 100);
  }
  private async getUserName(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || 'Softzeno User';
  }
  private normalizeAccountType(value: unknown) {
    const type = this.clean(value);
    if (type === 'Customer') return LedgerAccountType.Customer;
    if (type === 'Supplier') return LedgerAccountType.Supplier;
    if (type === 'Staff') return LedgerAccountType.Staff;
    if (type === 'Owner') return LedgerAccountType.Owner;
    if (type === 'Other') return LedgerAccountType.Other;
    throw new BadRequestException('Invalid ledger account type');
  }
  private normalizeAccountStatus(value: unknown) {
    const status = this.clean(value);
    if (status === 'Active') return LedgerAccountStatus.Active;
    if (status === 'Blocked') return LedgerAccountStatus.Blocked;
    if (status === 'Archived') return LedgerAccountStatus.Archived;
    throw new BadRequestException('Invalid ledger account status');
  }
  private normalizeDirection(value: unknown) {
    const direction = this.clean(value);
    if (direction === 'Debit') return LedgerEntryDirection.Debit;
    if (direction === 'Credit') return LedgerEntryDirection.Credit;
    throw new BadRequestException('Invalid ledger direction');
  }
  private normalizePaymentMethod(value: unknown) {
    const method = this.clean(value);
    if (method === 'Cash') return PaymentMethod.Cash;
    if (method === 'QR') return PaymentMethod.QR;
    if (method === 'Card') return PaymentMethod.Card;
    throw new BadRequestException('Invalid payment method');
  }
  private serializeDecimal(value: unknown) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'object' && 'toString' in value) {
      return (value as { toString: () => string }).toString();
    }
    return String(value);
  }
  private serializeAccount(account: any) {
    return {
      ...account,
      creditLimit: this.serializeDecimal(account.creditLimit),
      openingBalance: this.serializeDecimal(account.openingBalance),
      currentBalance: this.serializeDecimal(account.currentBalance),
    };
  }
  private serializeEntry(entry: any) {
    return {
      ...entry,
      debitAmount: this.serializeDecimal(entry.debitAmount),
      creditAmount: this.serializeDecimal(entry.creditAmount),
      balanceAfter: this.serializeDecimal(entry.balanceAfter),
    };
  }
  private serializePayment(payment: any) {
    if (!payment) return null;
    return {
      ...payment,
      amount: this.serializeDecimal(payment.amount),
      receivedAmount: this.serializeDecimal(payment.receivedAmount),
      changeReturn: this.serializeDecimal(payment.changeReturn),
      refundedAmount: this.serializeDecimal(payment.refundedAmount),
      parts: Array.isArray(payment.parts)
        ? payment.parts.map((part: any) => ({
            ...part,
            amount: this.serializeDecimal(part.amount),
          }))
        : [],
    };
  }
  private async buildAccountCode(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: LedgerAccountType,
  ) {
    const prefix =
      type === LedgerAccountType.Customer
        ? 'CUS'
        : type === LedgerAccountType.Supplier
          ? 'SUP'
          : type === LedgerAccountType.Staff
            ? 'STF'
            : type === LedgerAccountType.Owner
              ? 'OWN'
              : 'OTH';
    const count = await tx.ledgerAccount.count({
      where: { businessId, type },
    });
    return prefix + '-' + String(count + 1).padStart(5, '0');
  }
  private getEntryEffect(direction: LedgerEntryDirection, amount: number) {
    return direction === LedgerEntryDirection.Debit ? amount : -amount;
  }
  private async createLedgerEntry(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      accountId: string;
      direction: LedgerEntryDirection;
      kind: LedgerEntryKind;
      sourceType: LedgerSourceType;
      sourceId?: string;
      sourceReference?: string;
      amount: number;
      paymentReceiptId?: string;
      taxInvoiceId?: string;
      orderId?: string;
      description: string;
      note?: string;
      createdById?: string;
      createdByName?: string;
    },
  ) {
    const account = await tx.ledgerAccount.findFirst({
      where: {
        id: payload.accountId,
        businessId: payload.businessId,
      },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived ledger account cannot be used');
    }
    const currentBalance = this.toNumber(account.currentBalance);
    const nextBalance =
      currentBalance + this.getEntryEffect(payload.direction, payload.amount);
    if (nextBalance < 0) {
      throw new BadRequestException('Ledger balance cannot become negative');
    }
    const updatedAccount = await tx.ledgerAccount.update({
      where: { id: account.id },
      data: {
        currentBalance: this.toDecimal(nextBalance),
      },
    });
    const entry = await tx.ledgerEntry.create({
      data: {
        businessId: payload.businessId,
        accountId: account.id,
        direction: payload.direction,
        kind: payload.kind,
        sourceType: payload.sourceType,
        sourceId: payload.sourceId,
        sourceReference: payload.sourceReference,
        debitAmount:
          payload.direction === LedgerEntryDirection.Debit
            ? this.toDecimal(payload.amount)
            : this.toDecimal(0),
        creditAmount:
          payload.direction === LedgerEntryDirection.Credit
            ? this.toDecimal(payload.amount)
            : this.toDecimal(0),
        balanceAfter: this.toDecimal(nextBalance),
        paymentReceiptId: payload.paymentReceiptId,
        taxInvoiceId: payload.taxInvoiceId,
        orderId: payload.orderId,
        description: payload.description,
        note: payload.note,
        createdById: payload.createdById,
        createdByName: payload.createdByName,
      },
    });
    return {
      account: updatedAccount,
      entry,
    };
  }
  private async updateCashSessionLiveTotals(
    tx: Prisma.TransactionClient,
    businessId: string,
    cashSessionId: string,
  ) {
    const [cashPayments, movements] = await Promise.all([
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId,
          method: { in: [PaymentMethod.Cash, PaymentMethod.Mixed] },
          status: {
            in: [
              PaymentStatus.Completed,
              PaymentStatus.PartiallySettled,
              PaymentStatus.Settled,
            ],
          },
        },
        include: { parts: true },
      }),
      tx.cashMovement.findMany({
        where: {
          businessId,
          cashSessionId,
        },
      }),
    ]);
    const paymentCashIn = cashPayments.reduce((sum, payment) => {
      return (
        sum +
        payment.parts
          .filter((part) => part.method === PaymentMethod.Cash)
          .reduce((partSum, part) => partSum + this.toNumber(part.amount), 0)
      );
    }, 0);
    const movementCashIn = movements
      .filter((movement) => movement.direction === CashMovementDirection.CashIn)
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    const movementCashOut = movements
      .filter((movement) => movement.direction === CashMovementDirection.CashOut)
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    await tx.cashSession.update({
      where: { id: cashSessionId },
      data: {
        expectedCash: this.toDecimal(movementCashIn + paymentCashIn - movementCashOut),
        cashIn: this.toDecimal(movementCashIn + paymentCashIn),
        cashOut: this.toDecimal(movementCashOut),
      },
    });
  }
  async getAccounts(
    businessId: string,
    filters: { type?: string; status?: string; search?: string },
  ) {
    const where: Prisma.LedgerAccountWhereInput = {
      businessId,
    };
    if (filters.type && filters.type !== 'All') {
      where.type = this.normalizeAccountType(filters.type);
    }
    if (filters.status && filters.status !== 'All') {
      where.status = this.normalizeAccountStatus(filters.status);
    }
    const search = this.clean(filters.search);
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { panOrVat: { contains: search, mode: 'insensitive' } },
      ];
    }
    const accounts = await this.prisma.ledgerAccount.findMany({
      where,
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });
    return {
      accounts: accounts.map((account) => this.serializeAccount(account)),
    };
  }
  async createAccount(
    businessId: string,
    userId: string,
    body: CreateLedgerAccountDto,
  ) {
    const name = this.clean(body.name);
    const type = this.normalizeAccountType(body.type);
    const creditLimit = this.parseMoney(body.creditLimit ?? 0, 'Credit limit');
    const openingBalance = this.parseMoney(
      body.openingBalance ?? 0,
      'Opening balance',
    );
    const userName = await this.getUserName(userId);
    if (!name) {
      throw new BadRequestException('Account name is required');
    }
    return this.prisma.$transaction(async (tx) => {
      const code = this.clean(body.code) || (await this.buildAccountCode(tx, businessId, type));
      const existing = await tx.ledgerAccount.findFirst({
        where: { businessId, code },
      });
      if (existing) {
        throw new BadRequestException('Ledger account code already exists');
      }
      const account = await tx.ledgerAccount.create({
        data: {
          businessId,
          type,
          code,
          name,
          phone: this.clean(body.phone) || undefined,
          email: this.clean(body.email) || undefined,
          panOrVat: this.clean(body.panOrVat) || undefined,
          address: this.clean(body.address) || undefined,
          contactPerson: this.clean(body.contactPerson) || undefined,
          creditLimit: this.toDecimal(creditLimit),
          openingBalance: this.toDecimal(openingBalance),
          currentBalance: this.toDecimal(openingBalance),
          notes: this.clean(body.notes) || undefined,
          createdById: userId,
          createdByName: userName,
        },
      });
      if (openingBalance > 0) {
        await tx.ledgerEntry.create({
          data: {
            businessId,
            accountId: account.id,
            direction: LedgerEntryDirection.Debit,
            kind: LedgerEntryKind.OpeningBalance,
            sourceType: LedgerSourceType.Manual,
            debitAmount: this.toDecimal(openingBalance),
            creditAmount: this.toDecimal(0),
            balanceAfter: this.toDecimal(openingBalance),
            description: 'Opening balance',
            createdById: userId,
            createdByName: userName,
          },
        });
      }
      return this.serializeAccount(account);
    });
  }
  async getStatement(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        accountId,
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    return {
      account: this.serializeAccount(account),
      entries: entries.map((entry) => this.serializeEntry(entry)),
    };
  }
  async updateAccount(
    businessId: string,
    accountId: string,
    body: UpdateLedgerAccountDto,
  ) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    const data: Prisma.LedgerAccountUpdateInput = {};
    if (body.name !== undefined) data.name = this.clean(body.name);
    if (body.phone !== undefined) data.phone = this.clean(body.phone) || null;
    if (body.email !== undefined) data.email = this.clean(body.email) || null;
    if (body.panOrVat !== undefined) data.panOrVat = this.clean(body.panOrVat) || null;
    if (body.address !== undefined) data.address = this.clean(body.address) || null;
    if (body.contactPerson !== undefined) {
      data.contactPerson = this.clean(body.contactPerson) || null;
    }
    if (body.creditLimit !== undefined) {
      data.creditLimit = this.toDecimal(this.parseMoney(body.creditLimit, 'Credit limit'));
    }
    if (body.notes !== undefined) data.notes = this.clean(body.notes) || null;
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data,
    });
    return this.serializeAccount(updated);
  }
  async blockAccount(businessId: string, accountId: string, reason?: string) {
    const cleanReason = this.clean(reason);
    if (!cleanReason) {
      throw new BadRequestException('Block reason is required');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: accountId },
      data: {
        status: LedgerAccountStatus.Blocked,
        blockedReason: cleanReason,
      },
    });
    if (updated.businessId !== businessId) {
      throw new NotFoundException('Ledger account not found');
    }
    return this.serializeAccount(updated);
  }
  async unblockAccount(businessId: string, accountId: string) {
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: accountId },
      data: {
        status: LedgerAccountStatus.Active,
        blockedReason: null,
      },
    });
    if (updated.businessId !== businessId) {
      throw new NotFoundException('Ledger account not found');
    }
    return this.serializeAccount(updated);
  }
  async archiveAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (this.toNumber(account.currentBalance) > 0) {
      throw new BadRequestException('Account with outstanding balance cannot be archived');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Archived,
        archivedAt: new Date(),
      },
    });
    return this.serializeAccount(updated);
  }
  async manualAdjustment(
    businessId: string,
    userId: string,
    body: ManualLedgerAdjustmentDto,
  ) {
    const accountId = this.clean(body.accountId);
    const direction = this.normalizeDirection(body.direction);
    const amount = this.parseMoney(body.amount, 'Adjustment amount', {
      allowZero: false,
    });
    const description = this.clean(body.description);
    const note = this.clean(body.note);
    if (!accountId) {
      throw new BadRequestException('Ledger account is required');
    }
    if (!description) {
      throw new BadRequestException('Adjustment description is required');
    }
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId,
        direction,
        kind: LedgerEntryKind.ManualAdjustment,
        sourceType: LedgerSourceType.Manual,
        amount,
        description,
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };
    });
  }
  async collectPayment(
    businessId: string,
    userId: string,
    body: CollectLedgerPaymentDto,
  ) {
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Collection amount', {
      allowZero: false,
    });
    const method = this.normalizePaymentMethod(body.method);
    const referenceNumber = this.clean(body.referenceNumber);
    const provider = this.clean(body.provider);
    const bankName = this.clean(body.bankName);
    const note = this.clean(body.note);
    const userName = await this.getUserName(userId);
    if (!accountId) {
      throw new BadRequestException('Ledger account is required');
    }
    if ((method === PaymentMethod.QR || method === PaymentMethod.Card) && !referenceNumber) {
      throw new BadRequestException('QR/Card collection reference number is required');
    }
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Ledger account not found');
      }
      if (account.type === LedgerAccountType.Supplier) {
        throw new BadRequestException('Use supplier-payment endpoint for supplier accounts');
      }
      if (account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Archived ledger account cannot be used');
      }
      if (amount > this.toNumber(account.currentBalance)) {
        throw new BadRequestException('Collection amount is greater than outstanding balance');
      }
      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: {
                businessId,
                status: CashSessionStatus.Open,
              },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException('Open a cash drawer before cash collection');
      }
      const receiptCount = await tx.paymentReceipt.count({ where: { businessId } });
      const receiptNumber =
        'LED-' + String(receiptCount + 1).padStart(6, '0') + '-' + Date.now();
      const settlementStatus =
        method === PaymentMethod.QR || method === PaymentMethod.Card
          ? PaymentSettlementStatus.Pending
          : PaymentSettlementStatus.NotRequired;
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          accountId: account.id,
          accountName: account.name,
          receiptNumber,
          source: PaymentSource.LedgerCollection,
          sourceReference: account.code,
          method,
          amount: this.toDecimal(amount),
          receivedAmount: this.toDecimal(amount),
          changeReturn: this.toDecimal(0),
          referenceNumber: referenceNumber || undefined,
          provider: provider || undefined,
          bankName: bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus,
          receivedById: userId,
          receivedByName: userName,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: note || undefined,
          parts: {
            create: {
              method,
              amount: this.toDecimal(amount),
              referenceNumber: referenceNumber || undefined,
              provider: provider || undefined,
              bankName: bankName || undefined,
              settlementStatus,
            },
          },
        },
        include: { parts: true },
      });
      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.DueCollection,
        sourceType: LedgerSourceType.PaymentReceipt,
        sourceId: payment.id,
        sourceReference: payment.receiptNumber,
        paymentReceiptId: payment.id,
        amount,
        description: 'Due collection',
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      if (cashSession) {
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
        payment: this.serializePayment(payment),
      };
    });
  }
  async supplierPayment(
    businessId: string,
    userId: string,
    body: SupplierPaymentDto,
  ) {
    const accountId = this.clean(body.accountId);
    const amount = this.parseMoney(body.amount, 'Supplier payment amount', {
      allowZero: false,
    });
    const method = this.normalizePaymentMethod(body.method);
    const referenceNumber = this.clean(body.referenceNumber);
    const provider = this.clean(body.provider);
    const bankName = this.clean(body.bankName);
    const note = this.clean(body.note);
    const userName = await this.getUserName(userId);
    if (!accountId) {
      throw new BadRequestException('Supplier ledger account is required');
    }
    if ((method === PaymentMethod.QR || method === PaymentMethod.Card) && !referenceNumber) {
      throw new BadRequestException('QR/Card supplier payment reference number is required');
    }
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Ledger account not found');
      }
      if (account.type !== LedgerAccountType.Supplier) {
        throw new BadRequestException('Supplier payment requires supplier account');
      }
      if (amount > this.toNumber(account.currentBalance)) {
        throw new BadRequestException('Supplier payment is greater than outstanding balance');
      }
      const cashSession =
        method === PaymentMethod.Cash
          ? await tx.cashSession.findFirst({
              where: {
                businessId,
                status: CashSessionStatus.Open,
              },
              orderBy: { openedAt: 'desc' },
            })
          : null;
      if (method === PaymentMethod.Cash && !cashSession) {
        throw new BadRequestException('Open a cash drawer before cash supplier payment');
      }
      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.SupplierPayment,
        sourceType: LedgerSourceType.Manual,
        amount,
        description: 'Supplier payment',
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      if (cashSession) {
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: cashSession.id,
            direction: CashMovementDirection.CashOut,
            amount: this.toDecimal(amount),
            note: note || 'Supplier payment',
            userId,
            userName,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };
    });
  }
}
`;
const moduleContent = `import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { LedgerController } from './controllers/ledger.controller';
import { LedgerService } from './services/ledger.service';
@Module({
  imports: [PrismaModule],
  controllers: [LedgerController],
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
`;
fs.writeFileSync(controllerFile, controller, "utf8");
fs.writeFileSync(serviceFile, service, "utf8");
fs.writeFileSync(moduleFile, moduleContent, "utf8");
let appModule = fs.readFileSync(appModuleFile, "utf8");
if (!appModule.includes("LedgerModule")) {
  const importLine = "import { LedgerModule } from './modules/ledger/ledger.module';\n";
  const lastImportMatch = [...appModule.matchAll(/^import .*;$/gm)].pop();
  if (!lastImportMatch) {
    throw new Error("Could not find import section in app.module.ts");
  }
  appModule =
    appModule.slice(0, lastImportMatch.index + lastImportMatch[0].length + 1) +
    importLine +
    appModule.slice(lastImportMatch.index + lastImportMatch[0].length + 1);
  appModule = appModule.replace(
    /imports:\s*\[/,
    "imports: [\n    LedgerModule,"
  );
}
fs.writeFileSync(appModuleFile, appModule, "utf8");
console.log("Ledger Phase 1B backend endpoints written.");

