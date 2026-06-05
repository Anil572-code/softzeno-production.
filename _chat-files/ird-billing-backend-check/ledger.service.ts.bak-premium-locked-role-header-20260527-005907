import {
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
  LedgerFollowUpDto,
  LedgerLogsQueryDto,
  ManualLedgerAdjustmentDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
  VoidLedgerEntryDto,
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
  private parseMoney(
    value: unknown,
    label: string,
    options?: { allowZero?: boolean },
  ) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new BadRequestException(`${label} must be a valid number`);
    }
    const rounded = Math.round((parsed + Number.EPSILON) * 100) / 100;
    const allowZero = options?.allowZero ?? true;
    if (rounded < 0 || (!allowZero && rounded <= 0)) {
      throw new BadRequestException(
        allowZero
          ? `${label} cannot be negative`
          : `${label} must be greater than 0`,
      );
    }
    return rounded;
  }
  private toDecimal(value: number) {
    return new Prisma.Decimal(Math.round((value + Number.EPSILON) * 100) / 100);
  }
  private parseOptionalDate(value: unknown, label: string) {
    const cleanValue = this.clean(value);
    if (!cleanValue) return null;
    const parsed = new Date(cleanValue);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} must be a valid date`);
    }
    return parsed;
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
  private getCreditUsage(account: any) {
    const currentBalance = this.toNumber(account.currentBalance);
    const creditLimit = this.toNumber(account.creditLimit);
    if (creditLimit <= 0) {
      return {
        creditUsagePercent: currentBalance > 0 ? 100 : 0,
        availableCredit: null,
        isOverCreditLimit: currentBalance > 0,
      };
    }
    const usage = Math.round((currentBalance / creditLimit) * 10000) / 100;
    const available = Math.round((creditLimit - currentBalance) * 100) / 100;
    return {
      creditUsagePercent: usage,
      availableCredit: available.toFixed(2),
      isOverCreditLimit: currentBalance > creditLimit,
    };
  }
  private getRiskLevel(account: any) {
    const currentBalance = this.toNumber(account.currentBalance);
    const { creditUsagePercent, isOverCreditLimit } = this.getCreditUsage(account);
    const now = Date.now();
    if (account.status === LedgerAccountStatus.Archived) return 'Archived';
    if (account.status === LedgerAccountStatus.Blocked) return 'Blocked';
    if (currentBalance <= 0) return 'Clear';
    if (isOverCreditLimit) return 'High';
    if (account.nextFollowUpDate) {
      const followUpTime = new Date(account.nextFollowUpDate).getTime();
      if (!Number.isNaN(followUpTime) && followUpTime < now) return 'High';
    }
    if (creditUsagePercent >= 90) return 'High';
    if (creditUsagePercent >= 70) return 'Medium';
    return 'Low';
  }
  private serializeAccount(account: any) {
    const credit = this.getCreditUsage(account);
    return {
      ...account,
      creditLimit: this.serializeDecimal(account.creditLimit),
      openingBalance: this.serializeDecimal(account.openingBalance),
      currentBalance: this.serializeDecimal(account.currentBalance),
      creditUsagePercent: credit.creditUsagePercent,
      availableCredit: credit.availableCredit,
      isOverCreditLimit: credit.isOverCreditLimit,
      riskLevel: this.getRiskLevel(account),
    };
  }
  private serializeEntry(entry: any) {
    return {
      ...entry,
      debitAmount: this.serializeDecimal(entry.debitAmount),
      creditAmount: this.serializeDecimal(entry.creditAmount),
      balanceAfter: this.serializeDecimal(entry.balanceAfter),
      allocationsAsSource: Array.isArray(entry.allocationsAsSource)
        ? entry.allocationsAsSource.map((allocation: any) => ({
            ...allocation,
            amount: this.serializeDecimal(allocation.amount),
          }))
        : undefined,
      allocationsAsTarget: Array.isArray(entry.allocationsAsTarget)
        ? entry.allocationsAsTarget.map((allocation: any) => ({
            ...allocation,
            amount: this.serializeDecimal(allocation.amount),
          }))
        : undefined,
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
      paymentMethod?: PaymentMethod;
      handledByName?: string;
      paymentReceiptId?: string;
      taxInvoiceId?: string;
      orderId?: string;
      dueDate?: Date | null;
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
        dueDate: payload.dueDate ?? undefined,
        paymentMethod: payload.paymentMethod,
        handledByName: payload.handledByName,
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
        expectedCash: this.toDecimal(
          movementCashIn + paymentCashIn - movementCashOut,
        ),
        cashIn: this.toDecimal(movementCashIn + paymentCashIn),
        cashOut: this.toDecimal(movementCashOut),
      },
    });
  }
  async getAccounts(
    businessId: string,
    filters: { type?: string; status?: string; search?: string },
  ) {
    const where: Prisma.LedgerAccountWhereInput = { businessId };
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
    const summary = accounts.reduce(
      (acc, account) => {
        const balance = this.toNumber(account.currentBalance);
        acc.outstanding += balance;
        if (
          account.status === LedgerAccountStatus.Blocked &&
          balance > 0
        ) {
          acc.blockedOutstanding += balance;
        }
        if (
          account.nextFollowUpDate &&
          new Date(account.nextFollowUpDate).getTime() < Date.now() &&
          balance > 0
        ) {
          acc.overdueFollowUps += 1;
        }
        return acc;
      },
      {
        outstanding: 0,
        blockedOutstanding: 0,
        overdueFollowUps: 0,
      },
    );
    return {
      summary: {
        outstanding: summary.outstanding.toFixed(2),
        blockedOutstanding: summary.blockedOutstanding.toFixed(2),
        overdueFollowUps: summary.overdueFollowUps,
        accountCount: accounts.length,
      },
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
    const nextFollowUpDate = this.parseOptionalDate(
      body.nextFollowUpDate,
      'Next follow-up date',
    );
    const lastContactedAt = this.parseOptionalDate(
      body.lastContactedAt,
      'Last contacted date',
    );
    const userName = await this.getUserName(userId);
    if (!name) {
      throw new BadRequestException('Account name is required');
    }
    return this.prisma.$transaction(async (tx) => {
      const code =
        this.clean(body.code) || (await this.buildAccountCode(tx, businessId, type));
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
          nextFollowUpDate: nextFollowUpDate || undefined,
          lastContactedAt: lastContactedAt || undefined,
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
            dueDate: nextFollowUpDate || undefined,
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
      include: {
        allocationsAsSource: true,
        allocationsAsTarget: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    return {
      account: this.serializeAccount(account),
      entries: entries.map((entry) => this.serializeEntry(entry)),
      allocationStatus:
        'Prepared. Bill-wise allocation model exists, but automatic allocation is intentionally disabled until POS credit sale creates receivables in the same fiscal transaction.',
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
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account must be restored before editing');
    }
    if ((body as any).type !== undefined) {
      const requestedType = this.normalizeAccountType((body as any).type);
      if (requestedType !== account.type) {
        throw new BadRequestException('Ledger account type cannot be changed after creation');
      }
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
      data.creditLimit = this.toDecimal(
        this.parseMoney(body.creditLimit, 'Credit limit'),
      );
    }
    if (body.notes !== undefined) data.notes = this.clean(body.notes) || null;
    if (body.nextFollowUpDate !== undefined) {
      data.nextFollowUpDate = this.parseOptionalDate(
        body.nextFollowUpDate,
        'Next follow-up date',
      );
    }
    if (body.lastContactedAt !== undefined) {
      data.lastContactedAt = this.parseOptionalDate(
        body.lastContactedAt,
        'Last contacted date',
      );
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data,
    });
    return this.serializeAccount(updated);
  }
  async updateFollowUp(
    businessId: string,
    userId: string,
    accountId: string,
    body: LedgerFollowUpDto,
  ) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account must be restored before follow-up');
    }
    const nextFollowUpDate = this.parseOptionalDate(
      body.nextFollowUpDate,
      'Next follow-up date',
    );
    const contactedAt =
      this.parseOptionalDate(
        body.lastContactedAt ?? body.contactedAt,
        'Last contacted date',
      ) || new Date();
    const note = this.clean(body.note);
    const userName = await this.getUserName(userId);
    const notes =
      note && account.notes
        ? `${account.notes}\n[${new Date().toISOString()}] Follow-up by ${userName}: ${note}`
        : note
          ? `[${new Date().toISOString()}] Follow-up by ${userName}: ${note}`
          : account.notes;
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        nextFollowUpDate: nextFollowUpDate || null,
        lastContactedAt: contactedAt,
        reminderCount: body.incrementReminder
          ? { increment: 1 }
          : account.reminderCount,
        notes,
      },
    });
    return this.serializeAccount(updated);
  }
  async blockAccount(businessId: string, accountId: string, reason?: string) {
    const cleanReason = this.clean(reason);
    if (!cleanReason) {
      throw new BadRequestException('Block reason is required');
    }
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be blocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Blocked,
        blockedReason: cleanReason,
      },
    });
    return this.serializeAccount(updated);
  }
  async unblockAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status === LedgerAccountStatus.Archived) {
      throw new BadRequestException('Archived account cannot be unblocked');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Active,
        blockedReason: null,
      },
    });
    return this.serializeAccount(updated);
  }
  async archiveAccount(businessId: string, accountId: string, reason?: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (this.toNumber(account.currentBalance) > 0) {
      throw new BadRequestException(
        'Account with outstanding balance cannot be archived',
      );
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Archived,
        archivedAt: new Date(),
        archivedReason: this.clean(reason) || undefined,
      },
    });
    return this.serializeAccount(updated);
  }
  async restoreAccount(businessId: string, accountId: string) {
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) {
      throw new NotFoundException('Ledger account not found');
    }
    if (account.status !== LedgerAccountStatus.Archived) {
      throw new BadRequestException('Only archived accounts can be restored');
    }
    const updated = await this.prisma.ledgerAccount.update({
      where: { id: account.id },
      data: {
        status: LedgerAccountStatus.Active,
        archivedAt: null,
        archivedReason: null,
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
    const dueDate = this.parseOptionalDate(body.dueDate, 'Due date');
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
        dueDate,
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
      throw new BadRequestException(
        'QR/Card collection reference number is required',
      );
    }
    if (Array.isArray(body.allocations) && body.allocations.length > 0) {
      throw new BadRequestException(
        'Bill-wise allocation is prepared in database but not enabled yet. It will be enabled after POS credit sale creates receivables inside the fiscal payment transaction.',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.findFirst({
        where: { id: accountId, businessId },
      });
      if (!account) {
        throw new NotFoundException('Ledger account not found');
      }
      if (account.type === LedgerAccountType.Supplier) {
        throw new BadRequestException(
          'Use supplier-payment endpoint for supplier accounts',
        );
      }
      if (account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Archived ledger account cannot be used');
      }
      if (amount > this.toNumber(account.currentBalance)) {
        throw new BadRequestException(
          'Collection amount is greater than outstanding balance',
        );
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
        paymentMethod: method,
        handledByName: userName,
        amount,
        description: 'Due collection',
        note: note || undefined,
        createdById: userId,
        createdByName: userName,
      });
      await tx.ledgerAccount.update({
        where: { id: account.id },
        data: {
          lastContactedAt: new Date(),
          reminderCount: 0,
        },
      });
      if (cashSession) {
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        allocationStatus:
          'Prepared, but not allocated bill-wise yet. No fake bill allocation was created.',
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
      throw new BadRequestException(
        'QR/Card supplier payment reference number is required',
      );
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
      if (account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Archived ledger account cannot be used');
      }
      if (amount > this.toNumber(account.currentBalance)) {
        throw new BadRequestException(
          'Supplier payment is greater than outstanding balance',
        );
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
        throw new BadRequestException(
          'Open a cash drawer before cash supplier payment',
        );
      }
      const voucherCount = await tx.ledgerEntry.count({
        where: {
          businessId,
          kind: LedgerEntryKind.SupplierPayment,
        },
      });
      const voucherNumber =
        'SPV-' +
        new Date().toISOString().slice(0, 10).replace(/-/g, '') +
        '-' +
        String(voucherCount + 1).padStart(5, '0');
      const result = await this.createLedgerEntry(tx, {
        businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Credit,
        kind: LedgerEntryKind.SupplierPayment,
        sourceType: LedgerSourceType.Manual,
        sourceReference: voucherNumber,
        paymentMethod: method,
        handledByName: userName,
        amount,
        description: 'Supplier payment ' + voucherNumber,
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
            source: PaymentSource.SupplierPayment,
            sourceReference: voucherNumber,
            amount: this.toDecimal(amount),
            note: (note || 'Supplier payment') + ' - ' + voucherNumber,
            userId,
            userName,
          },
        });
        await this.updateCashSessionLiveTotals(tx, businessId, cashSession.id);
      }
      return {
        voucherNumber,
        account: this.serializeAccount(result.account),
        entry: this.serializeEntry(result.entry),
      };
    });
  }
  async voidEntry(
    businessId: string,
    userId: string,
    entryId: string,
    body: VoidLedgerEntryDto,
  ) {
    const reason = this.clean(body.reason);
    if (reason.length < 3) {
      throw new BadRequestException('Void reason is required');
    }
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.ledgerEntry.findFirst({
        where: {
          id: entryId,
          businessId,
        },
        include: {
          account: true,
        },
      });
      if (!entry) {
        throw new NotFoundException('Ledger entry not found');
      }
      if (entry.isVoided) {
        throw new BadRequestException('Ledger entry is already voided');
      }
      if (entry.kind === LedgerEntryKind.OpeningBalance) {
        throw new BadRequestException(
          'Opening balance cannot be voided. Use manual adjustment for correction.',
        );
      }
      if (entry.kind === LedgerEntryKind.Void) {
        throw new BadRequestException('Void reversal entry cannot be voided');
      }
      if (entry.account.status === LedgerAccountStatus.Archived) {
        throw new BadRequestException('Restore account before voiding entries');
      }
      const amount =
        entry.direction === LedgerEntryDirection.Debit
          ? this.toNumber(entry.debitAmount)
          : this.toNumber(entry.creditAmount);
      if (amount <= 0) {
        throw new BadRequestException('Ledger entry amount is invalid');
      }
      const reverseDirection =
        entry.direction === LedgerEntryDirection.Debit
          ? LedgerEntryDirection.Credit
          : LedgerEntryDirection.Debit;
      let paymentToVoid: any = null;
      let cashSessionToRecalculate: string | null = null;
      if (entry.paymentReceiptId) {
        paymentToVoid = await tx.paymentReceipt.findFirst({
          where: {
            id: entry.paymentReceiptId,
            businessId,
          },
          include: {
            parts: true,
          },
        });
        if (!paymentToVoid) {
          throw new BadRequestException(
            'Linked payment receipt was not found. Entry cannot be voided safely.',
          );
        }
        if (
          paymentToVoid.status === PaymentStatus.Voided ||
          paymentToVoid.status === PaymentStatus.Refunded
        ) {
          throw new BadRequestException('Linked payment is already voided/refunded');
        }
        if (paymentToVoid.settlementStatus === PaymentSettlementStatus.Settled) {
          throw new BadRequestException(
            'Settled QR/Card payment cannot be voided from ledger. Use refund/reversal workflow.',
          );
        }
        const hasCashPart = paymentToVoid.parts.some(
          (part: any) => part.method === PaymentMethod.Cash,
        );
        if (hasCashPart && paymentToVoid.cashSessionId) {
          const session = await tx.cashSession.findFirst({
            where: {
              id: paymentToVoid.cashSessionId,
              businessId,
            },
          });
          if (!session) {
            throw new BadRequestException(
              'Linked cash session was not found. Entry cannot be voided safely.',
            );
          }
          if (session.status !== CashSessionStatus.Open) {
            throw new BadRequestException(
              'Cash-linked ledger entry cannot be voided after cash drawer is closed.',
            );
          }
          cashSessionToRecalculate = session.id;
        }
      }
      if (
        entry.kind === LedgerEntryKind.SupplierPayment &&
        entry.paymentMethod === PaymentMethod.Cash
      ) {
        const movement = await tx.cashMovement.findFirst({
          where: {
            businessId,
            source: PaymentSource.SupplierPayment,
            sourceReference: entry.sourceReference,
            direction: CashMovementDirection.CashOut,
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!movement?.cashSessionId) {
          throw new BadRequestException(
            'Cash supplier payment movement was not found. Entry cannot be voided safely.',
          );
        }
        const session = await tx.cashSession.findFirst({
          where: {
            id: movement.cashSessionId,
            businessId,
          },
        });
        if (!session) {
          throw new BadRequestException(
            'Linked cash session was not found. Entry cannot be voided safely.',
          );
        }
        if (session.status !== CashSessionStatus.Open) {
          throw new BadRequestException(
            'Cash supplier payment cannot be voided after cash drawer is closed.',
          );
        }
        await tx.cashMovement.create({
          data: {
            businessId,
            cashSessionId: session.id,
            direction: CashMovementDirection.CashIn,
            source: PaymentSource.SupplierPayment,
            sourceReference: 'VOID-' + (entry.sourceReference || entry.id),
            amount: this.toDecimal(amount),
            note: 'Void supplier payment: ' + reason,
            userId,
            userName,
          },
        });
        cashSessionToRecalculate = session.id;
      }
      await tx.ledgerEntry.update({
        where: { id: entry.id },
        data: {
          isVoided: true,
          voidReason: reason,
          voidedAt: new Date(),
          voidedById: userId,
          voidedByName: userName,
        },
      });
      if (paymentToVoid) {
        await tx.paymentReceipt.update({
          where: {
            id: paymentToVoid.id,
          },
          data: {
            status: PaymentStatus.Voided,
            voidReason: reason,
            voidedById: userId,
            voidedAt: new Date(),
          },
        });
      }
      const reversal = await this.createLedgerEntry(tx, {
        businessId,
        accountId: entry.accountId,
        direction: reverseDirection,
        kind: LedgerEntryKind.Void,
        sourceType: LedgerSourceType.Manual,
        sourceId: entry.id,
        sourceReference: 'VOID-' + (entry.sourceReference || entry.id),
        amount,
        paymentMethod: entry.paymentMethod || undefined,
        handledByName: userName,
        description: 'Void reversal for: ' + entry.description,
        note: reason,
        createdById: userId,
        createdByName: userName,
      });
      if (cashSessionToRecalculate) {
        await this.updateCashSessionLiveTotals(
          tx,
          businessId,
          cashSessionToRecalculate,
        );
      }
      return {
        message: 'Ledger entry voided with reversal entry. No entry was deleted.',
        voidedEntryId: entry.id,
        reversalEntry: this.serializeEntry(reversal.entry),
        account: this.serializeAccount(reversal.account),
      };
    });
  }
  async getLogs(businessId: string, query: LedgerLogsQueryDto) {
    const takeRaw = Number(query.take ?? 200);
    const take = Number.isFinite(takeRaw)
      ? Math.min(Math.max(Math.floor(takeRaw), 1), 500)
      : 200;
    const where: Prisma.LedgerEntryWhereInput = {
      businessId,
    };
    if (query.accountId) {
      where.accountId = query.accountId;
    }
    if (query.kind && query.kind !== 'All') {
      where.kind = query.kind as LedgerEntryKind;
    }
    if (query.status === 'Active') {
      where.isVoided = false;
    }
    if (query.status === 'Voided') {
      where.isVoided = true;
    }
    if (query.type && query.type !== 'All') {
      where.account = {
        type: this.normalizeAccountType(query.type),
      };
    }
    const search = this.clean(query.search);
    if (search) {
      where.OR = [
        { description: { contains: search, mode: 'insensitive' } },
        { note: { contains: search, mode: 'insensitive' } },
        { sourceReference: { contains: search, mode: 'insensitive' } },
        { account: { name: { contains: search, mode: 'insensitive' } } },
        { account: { code: { contains: search, mode: 'insensitive' } } },
      ];
    }
    const entries = await this.prisma.ledgerEntry.findMany({
      where,
      include: {
        account: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            status: true,
            currentBalance: true,
            creditLimit: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take,
    });
    return {
      logs: entries.map((entry) => ({
        id: entry.id,
        createdAt: entry.createdAt,
        type: 'LedgerEntry',
        account: this.serializeAccount(entry.account),
        direction: entry.direction,
        kind: entry.kind,
        sourceType: entry.sourceType,
        sourceReference: entry.sourceReference,
        debitAmount: this.serializeDecimal(entry.debitAmount),
        creditAmount: this.serializeDecimal(entry.creditAmount),
        balanceAfter: this.serializeDecimal(entry.balanceAfter),
        paymentMethod: entry.paymentMethod,
        handledByName: entry.handledByName || entry.createdByName,
        description: entry.description,
        note: entry.note,
        isVoided: entry.isVoided,
        voidReason: entry.voidReason,
        voidedAt: entry.voidedAt,
        voidedByName: entry.voidedByName,
      })),
    };
  }
}

