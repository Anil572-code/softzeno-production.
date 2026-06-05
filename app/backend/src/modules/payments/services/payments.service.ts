import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementDirection,
  CashSession,
  CashSessionStatus,
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  OrderStatus,
  PaymentAuditAction,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSource,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { BillingService } from '../../billing/services/billing.service';
import { OrdersService } from '../../orders/services/orders.service';
import { CloseCashSessionDto } from '../dto/close-cash-session.dto';
import { CreateCashMovementDto } from '../dto/create-cash-movement.dto';
import { OpenCashSessionDto } from '../dto/open-cash-session.dto';
import { PayOrderDto, PayOrderPartDto } from '../dto/pay-order.dto';
import { PaymentActionDto } from '../dto/payment-action.dto';
import { SettlePaymentsDto } from '../dto/settle-payments.dto';
import { VoidCashMovementDto } from '../dto/void-cash-movement.dto';
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly billingService: BillingService,
  ) {}

  private toNumber(value: unknown, fallback = 0) {
    const parsed = Number(value ?? fallback);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private parseMoney(value: unknown, label: string, options?: { allowZero?: boolean }) {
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

  private roundMoney(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private toDecimal(value: number) {
    return new Prisma.Decimal(this.roundMoney(value));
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

  private serializePaymentPart(part: any) {
    return {
      ...part,
      amount: part.amount?.toString?.() ?? String(part.amount ?? '0'),
    };
  }

  private serializePayment(payment: any) {
    return {
      ...payment,
      amount: payment.amount?.toString?.() ?? String(payment.amount ?? '0'),
      receivedAmount:
        payment.receivedAmount === null || payment.receivedAmount === undefined
          ? null
          : payment.receivedAmount.toString(),
      changeReturn:
        payment.changeReturn === null || payment.changeReturn === undefined
          ? null
          : payment.changeReturn.toString(),
      refundedAmount:
        payment.refundedAmount === null || payment.refundedAmount === undefined
          ? null
          : payment.refundedAmount.toString(),
      parts: Array.isArray(payment.parts)
        ? payment.parts.map((part: any) => this.serializePaymentPart(part))
        : [],
    };
  }

  private serializeCashSession(
    session:
      | (CashSession & {
          computedExpectedCash?: string;
          computedCashIn?: string;
          computedCashOut?: string;
        })
      | null,
  ) {
    if (!session) return null;
    return {
      ...session,
      openingCash: session.openingCash.toString(),
      expectedCash: session.computedExpectedCash ?? session.expectedCash.toString(),
      countedCash: session.countedCash?.toString() ?? null,
      cashIn: session.computedCashIn ?? session.cashIn.toString(),
      cashOut: session.computedCashOut ?? session.cashOut.toString(),
      difference: session.difference?.toString() ?? null,
      computedExpectedCash: session.computedExpectedCash,
      computedCashIn: session.computedCashIn,
      computedCashOut: session.computedCashOut,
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

  private buildPaymentReceiptNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('');
    const time = [
      String(date.getHours()).padStart(2, '0'),
      String(date.getMinutes()).padStart(2, '0'),
      String(date.getSeconds()).padStart(2, '0'),
    ].join('');
    return 'PAY-' + stamp + '-' + time + '-' + String(count + 1).padStart(5, '0');
  }

  private normalizePaymentMethod(value: unknown): PaymentMethod {
    const method = String(value || '').trim();
    if (!method) {
      throw new BadRequestException('Payment method is required');
    }
    const normalized = method.toLowerCase();
    if (normalized === 'cash') return PaymentMethod.Cash;
    if (normalized === 'qr') return PaymentMethod.QR;
    if (normalized === 'card') return PaymentMethod.Card;
    if (normalized === 'credit') return PaymentMethod.Credit;
    throw new BadRequestException(`Unsupported payment method: ${method}`);
  }

  private getPartSettlementStatus(method: PaymentMethod) {
    if (method === PaymentMethod.QR || method === PaymentMethod.Card) {
      return PaymentSettlementStatus.Pending;
    }
    return PaymentSettlementStatus.NotRequired;
  }

  private getReceiptSettlementStatus(parts: Array<{ method: PaymentMethod }>) {
    const hasDigital = parts.some(
      (part) => part.method === PaymentMethod.QR || part.method === PaymentMethod.Card,
    );
    return hasDigital
      ? PaymentSettlementStatus.Pending
      : PaymentSettlementStatus.NotRequired;
  }

  private getReceiptMethod(parts: Array<{ method: PaymentMethod }>) {
    const uniqueMethods = [...new Set(parts.map((part) => part.method))];
    if (uniqueMethods.length === 1) {
      return uniqueMethods[0];
    }
    return PaymentMethod.Mixed;
  }

  private getOrderItemTotal(item: unknown) {
    const record = item as Record<string, unknown>;
    const totalPrice = this.toNumber(record.totalPrice, NaN);
    if (Number.isFinite(totalPrice)) {
      return totalPrice;
    }
    const quantity = this.toNumber(record.quantity, 0);
    const unitPrice = this.toNumber(record.unitPrice ?? record.price, 0);
    return quantity * unitPrice;
  }

  private isBillableOrderItem(item: unknown): boolean {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    const status = String(record.status || '').toUpperCase();
    return !(
      status.includes('PENDING') ||
      status.includes('DRAFT') ||
      status.includes('UNPLACED') ||
      status.includes('CANCEL') ||
      status.includes('VOID') ||
      status.includes('RETURN') ||
      status.includes('REFUND')
    );
  }
  private calculateOrderPayable(order: { items: unknown[] }) {
    const billableItems = order.items.filter((item) =>
      this.isBillableOrderItem(item),
    );
    const total = billableItems.reduce<number>(
      (sum, item) => sum + this.getOrderItemTotal(item),
      0,
    );
    return this.roundMoney(total);
  }
  private normalizeOrderPaymentParts(parts: PayOrderPartDto[] | undefined) {
    if (!Array.isArray(parts) || parts.length === 0) {
      throw new BadRequestException('At least one payment part is required');
    }
    return parts.map((part, index) => {
      const method = this.normalizePaymentMethod(part.method);
      const amount = this.parseMoney(
        part.amount,
        `Payment part ${index + 1} amount`,
        { allowZero: false },
      );
      const referenceNumber = this.cleanText(part.referenceNumber);
      const provider = this.cleanText(part.provider);
      const bankName = this.cleanText(part.bankName);
      const ledgerAccountId = this.cleanText(
        (part as any).ledgerAccountId ?? (part as any).accountId,
      );
      const note = this.cleanText((part as any).note);
      if ((method === PaymentMethod.QR || method === PaymentMethod.Card) && !referenceNumber) {
        throw new BadRequestException('QR/Card payment reference number is required');
      }
      if (method === PaymentMethod.Credit && !ledgerAccountId) {
        throw new BadRequestException('Credit payment requires a ledger account');
      }
      return {
        method,
        amount,
        referenceNumber,
        provider,
        bankName,
        ledgerAccountId,
        note,
      };
    });
  }

  private applyCashChangeRule(
    parts: Array<{
      method: PaymentMethod;
      amount: number;
      referenceNumber: string;
      provider: string;
      bankName: string;
      ledgerAccountId?: string;
      note?: string;
    }>,
    payableAmount: number,
  ): {
    appliedParts: Array<{
      method: PaymentMethod;
      amount: number;
      referenceNumber: string;
      provider: string;
      bankName: string;
      ledgerAccountId?: string;
      note?: string;
    }>;
    totalReceived: number;
    changeReturn: number;
  } {
    const totalCovered = this.roundMoney(
      parts.reduce((sum, part) => sum + part.amount, 0),
    );
    if (totalCovered < payableAmount) {
      throw new BadRequestException('Payment amount is less than payable total');
    }
    const changeReturn = this.roundMoney(totalCovered - payableAmount);
    const appliedParts = parts.map((part) => ({ ...part }));
    if (changeReturn > 0) {
      const cashPartIndex = appliedParts.findIndex(
        (part) => part.method === PaymentMethod.Cash,
      );
      if (cashPartIndex < 0) {
        throw new BadRequestException('Change return is only allowed for cash payment');
      }
      appliedParts[cashPartIndex].amount = this.roundMoney(
        appliedParts[cashPartIndex].amount - changeReturn,
      );
      if (appliedParts[cashPartIndex].amount <= 0) {
        throw new BadRequestException('Cash amount must be greater than change return');
      }
    }
    const appliedTotal = this.roundMoney(
      appliedParts.reduce((sum, part) => sum + part.amount, 0),
    );
    if (appliedTotal !== payableAmount) {
      throw new BadRequestException('Applied payment total must match payable total');
    }
    const totalReceived = this.roundMoney(
      parts
        .filter((part) => part.method !== PaymentMethod.Credit)
        .reduce((sum, part) => sum + part.amount, 0),
    );
    return {
      appliedParts,
      totalReceived,
      changeReturn,
    };
  }

  private async validateCreditPaymentParts(
    tx: Prisma.TransactionClient,
    businessId: string,
    parts: Array<{
      method: PaymentMethod;
      amount: number;
      ledgerAccountId?: string;
    }>,
  ) {
    const creditParts = parts.filter((part) => part.method === PaymentMethod.Credit);
    if (creditParts.length === 0) {
      return new Map<string, any>();
    }
    const accountIds = [...new Set(creditParts.map((part) => part.ledgerAccountId).filter(Boolean))] as string[];
    const accounts = await tx.ledgerAccount.findMany({
      where: {
        businessId,
        id: {
          in: accountIds,
        },
      },
    });
    const accountMap = new Map(accounts.map((account) => [account.id, account]));
    for (const part of creditParts) {
      const accountId = part.ledgerAccountId || '';
      const account = accountMap.get(accountId);
      if (!account) {
        throw new NotFoundException('Credit ledger account not found');
      }
      if (
        account.type !== LedgerAccountType.Customer &&
        account.type !== LedgerAccountType.Staff
      ) {
        throw new BadRequestException('POS credit is only allowed for customer or staff ledger accounts');
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException('Credit ledger account must be active');
      }
      const currentBalance = this.toNumber(account.currentBalance);
      const creditLimit = this.toNumber(account.creditLimit);
      const nextBalance = this.roundMoney(currentBalance + part.amount);
      if (creditLimit > 0 && nextBalance > creditLimit) {
        throw new BadRequestException(
          `Credit limit exceeded for ${account.name}`,
        );
      }
    }
    return accountMap;
  }

  private async createPosCreditSaleLedgerEntry(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      userId: string;
      userName: string;
      accountId: string;
      amount: number;
      paymentReceiptId: string;
      taxInvoiceId: string;
      invoiceCode: string;
      orderId: string;
      note?: string;
    },
  ) {
    const account = await tx.ledgerAccount.findFirst({
      where: {
        id: payload.accountId,
        businessId: payload.businessId,
      },
    });
    if (!account) {
      throw new NotFoundException('Credit ledger account not found');
    }
    if (
      account.type !== LedgerAccountType.Customer &&
      account.type !== LedgerAccountType.Staff
    ) {
      throw new BadRequestException('POS credit is only allowed for customer or staff ledger accounts');
    }
    if (account.status !== LedgerAccountStatus.Active) {
      throw new BadRequestException('Credit ledger account must be active');
    }
    const currentBalance = this.toNumber(account.currentBalance);
    const creditLimit = this.toNumber(account.creditLimit);
    const nextBalance = this.roundMoney(currentBalance + payload.amount);
    if (creditLimit > 0 && nextBalance > creditLimit) {
      throw new BadRequestException(`Credit limit exceeded for ${account.name}`);
    }
    const updatedAccount = await tx.ledgerAccount.update({
      where: {
        id: account.id,
      },
      data: {
        currentBalance: this.toDecimal(nextBalance),
        lastContactedAt: new Date(),
      },
    });
    const entry = await tx.ledgerEntry.create({
      data: {
        businessId: payload.businessId,
        accountId: account.id,
        direction: LedgerEntryDirection.Debit,
        kind: LedgerEntryKind.CreditSale,
        sourceType: LedgerSourceType.TaxInvoice,
        sourceId: payload.taxInvoiceId,
        sourceReference: payload.invoiceCode,
        debitAmount: this.toDecimal(payload.amount),
        creditAmount: this.toDecimal(0),
        balanceAfter: this.toDecimal(nextBalance),
        paymentMethod: PaymentMethod.Credit,
        handledByName: payload.userName,
        paymentReceiptId: payload.paymentReceiptId,
        taxInvoiceId: payload.taxInvoiceId,
        orderId: payload.orderId,
        description: `POS credit sale ${payload.invoiceCode}`,
        note: payload.note || undefined,
        createdById: payload.userId,
        createdByName: payload.userName,
      },
    });
    return {
      account: updatedAccount,
      entry,
    };
  }

  private async calculateCashSessionExpected(
    tx: Prisma.TransactionClient,
    businessId: string,
    sessionId: string,
  ) {
    const session = await tx.cashSession.findFirst({
      where: {
        id: sessionId,
        businessId,
      },
      select: {
        openingCash: true,
      },
    });
    if (!session) {
      throw new NotFoundException('Cash drawer session not found');
    }
    const [cashPayments, movements] = await Promise.all([
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: sessionId,
          method: {
            in: [PaymentMethod.Cash, PaymentMethod.Mixed],
          },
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
          cashSessionId: sessionId,
        },
        select: {
          direction: true,
          amount: true,
          note: true,
        },
      }),
    ]);
    const openingCash = this.toNumber(session.openingCash);
    const paymentCashIn = cashPayments.reduce((sum, payment) => {
      const cashParts = payment.parts.filter(
        (part) => part.method === PaymentMethod.Cash,
      );
      return (
        sum +
        cashParts.reduce((partSum, part) => partSum + this.toNumber(part.amount), 0)
      );
    }, 0);
    const manualCashIn = movements
      .filter(
        (movement) =>
          movement.direction === CashMovementDirection.CashIn &&
          this.cleanText(movement.note).toLowerCase() !== 'opening cash',
      )
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    const cashOut = movements
      .filter((movement) => movement.direction === CashMovementDirection.CashOut)
      .reduce((sum, movement) => sum + this.toNumber(movement.amount), 0);
    const cashIn = this.roundMoney(paymentCashIn + manualCashIn);
    return {
      openingCash,
      paymentCashIn,
      movementCashIn: manualCashIn,
      movementCashOut: cashOut,
      cashIn,
      cashOut,
      expectedCash: this.roundMoney(openingCash + cashIn - cashOut),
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

  async finalizeBill(
    businessId: string,
    userId: string,
    orderId: string,
    body: Record<string, unknown> = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existingInvoice = await tx.taxInvoice.findFirst({
        where: {
          businessId,
          orderId,
        },
      });
      if (existingInvoice) {
        const billedOrder = await tx.order.findFirstOrThrow({
          where: {
            id: orderId,
            businessId,
          },
          include: {
            table: true,
            items: {
              include: {
                menuItem: {
                  include: {
                    category: true,
                    department: true,
                  },
                },
              },
            },
            productionTickets: {
              include: {
                department: true,
                items: {
                  include: {
                    orderItem: {
                      include: {
                        menuItem: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });
        return {
          order: billedOrder,
          invoice: existingInvoice,
          alreadyFinalized: true,
        };
      }
      const billedOrder = await this.ordersService.billOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
      const invoiceResult =
        await this.billingService.createFinalTaxInvoiceInTransaction(
          tx,
          businessId,
          userId,
          orderId,
          {
            discountPercent: Number(body.discountPercent ?? 0),
            discountAmount: Number(body.discountAmount ?? 0),
          },
        );
      return {
        order: billedOrder,
        invoice: invoiceResult.invoice,
        alreadyFinalized: false,
      };
    });
  }
  async settleBill(
    businessId: string,
    userId: string,
    orderId: string,
    body: PayOrderDto,
  ) {
    const userName = await this.getUserName(userId);
    const normalizedParts = this.normalizeOrderPaymentParts(body.parts);
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          items: true,
          taxInvoice: true,
        },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (order.status !== OrderStatus.BILLED) {
        throw new BadRequestException('Only billed orders can be settled');
      }
      if (!order.taxInvoice) {
        throw new BadRequestException('Final tax invoice not found for this order');
      }
      const existingPayment = await tx.paymentReceipt.findFirst({
        where: {
          businessId,
          orderId,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
      });
      if (existingPayment) {
        throw new BadRequestException('This order already has an active payment');
      }
      const payableAmount = this.roundMoney(Number(order.taxInvoice.grandTotal));
      if (payableAmount <= 0) {
        throw new BadRequestException('Payable amount must be greater than 0');
      }
      const cashPartExists = normalizedParts.some(
        (part) => part.method === PaymentMethod.Cash,
      );
      const cashSession = cashPartExists
        ? await tx.cashSession.findFirst({
            where: {
              businessId,
              status: CashSessionStatus.Open,
            },
            orderBy: { openedAt: 'desc' },
          })
        : null;
      if (cashPartExists && !cashSession) {
        throw new BadRequestException('Open a cash drawer before accepting cash payment');
      }
      const { appliedParts, totalReceived, changeReturn } =
        this.applyCashChangeRule(normalizedParts, payableAmount);
      const receiptCount = await tx.paymentReceipt.count({
        where: { businessId },
      });
      const receiptMethod = this.getReceiptMethod(appliedParts);
      const receiptSettlementStatus = this.getReceiptSettlementStatus(appliedParts);
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          orderId,
          taxInvoiceId: order.taxInvoice.id,
          receiptNumber: this.buildPaymentReceiptNumber(receiptCount),
          source: PaymentSource.PosInvoice,
          sourceReference: String((order as any).orderNumber ?? order.id),
          accountId: undefined,
          accountName: undefined,
          method: receiptMethod,
          amount: this.toDecimal(payableAmount),
          receivedAmount: this.toDecimal(totalReceived),
          changeReturn: this.toDecimal(changeReturn),
          referenceNumber:
            appliedParts.find((part) => part.referenceNumber)?.referenceNumber || undefined,
          provider: appliedParts.find((part) => part.provider)?.provider || undefined,
          bankName: appliedParts.find((part) => part.bankName)?.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus: receiptSettlementStatus,
          receivedById: userId,
          receivedByName: userName,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: this.cleanText(body.note) || undefined,
          parts: {
            create: appliedParts.map((part) => ({
              method: part.method,
              amount: this.toDecimal(part.amount),
              referenceNumber: part.referenceNumber || undefined,
              provider: part.provider || undefined,
              bankName: part.bankName || undefined,
              settlementStatus: this.getPartSettlementStatus(part.method),
            })),
          },
        },
        include: { parts: true },
      });
      if (cashSession) {
        const liveCash = await this.calculateCashSessionExpected(
          tx,
          businessId,
          cashSession.id,
        );
        await tx.cashSession.update({
          where: {
            id: cashSession.id,
          },
          data: {
            expectedCash: this.toDecimal(liveCash.expectedCash),
            cashIn: this.toDecimal(liveCash.cashIn),
            cashOut: this.toDecimal(liveCash.cashOut),
          },
        });
      }
      const settledOrder = await this.ordersService.settleBilledOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
      await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentCreated,
        entityType: 'PaymentReceipt',
        entityId: payment.id,
        afterData: {
          orderId,
          invoiceId: order.taxInvoice.id,
          invoiceCode: order.taxInvoice.invoiceCode,
          receiptNumber: payment.receiptNumber,
          amount: payableAmount,
          totalReceived,
          changeReturn,
          method: receiptMethod,
          settlementStatus: receiptSettlementStatus,
        },
      });
      return {
        payment: this.serializePayment(payment),
        order: settledOrder,
        invoice: order.taxInvoice,
      };
    });
  }
  async payOrder(
    businessId: string,
    userId: string,
    orderId: string,
    body: PayOrderDto,
  ) {
    const userName = await this.getUserName(userId);
    const normalizedParts = this.normalizeOrderPaymentParts(body.parts);
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          id: orderId,
          businessId,
        },
        include: {
          items: true,
        },
      });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (order.status === OrderStatus.COMPLETED) {
        throw new BadRequestException('Order is already completed');
      }
      if (order.status === OrderStatus.CANCELLED) {
        throw new BadRequestException('Cancelled order cannot be paid');
      }
      if (order.items.length === 0) {
        throw new BadRequestException('Order has no items');
      }
      const existingPayment = await tx.paymentReceipt.findFirst({
        where: {
          businessId,
          orderId,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
      });
      if (existingPayment) {
        throw new BadRequestException('This order already has an active payment');
      }
      const payableAmount = this.calculateOrderPayable(order);
      if (payableAmount <= 0) {
        throw new BadRequestException('Payable amount must be greater than 0');
      }
      const creditAccountMap = await this.validateCreditPaymentParts(
        tx,
        businessId,
        normalizedParts,
      );
      const firstCreditPart = normalizedParts.find(
        (part) => part.method === PaymentMethod.Credit,
      );
      const firstCreditAccount = firstCreditPart?.ledgerAccountId
        ? creditAccountMap.get(firstCreditPart.ledgerAccountId)
        : null;
      const cashPartExists = normalizedParts.some(
        (part) => part.method === PaymentMethod.Cash,
      );
      const cashSession = cashPartExists
        ? await tx.cashSession.findFirst({
            where: {
              businessId,
              status: CashSessionStatus.Open,
            },
            orderBy: { openedAt: 'desc' },
          })
        : null;
      if (cashPartExists && !cashSession) {
        throw new BadRequestException('Open a cash drawer before accepting cash payment');
      }


      const { appliedParts, totalReceived, changeReturn } =
        this.applyCashChangeRule(normalizedParts, payableAmount);
      const receiptCount = await tx.paymentReceipt.count({
        where: { businessId },
      });
      const receiptMethod = this.getReceiptMethod(appliedParts);
      const receiptSettlementStatus = this.getReceiptSettlementStatus(appliedParts);
      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          orderId,
          receiptNumber: this.buildPaymentReceiptNumber(receiptCount),
          source: PaymentSource.PosInvoice,
          sourceReference: String((order as any).orderNumber ?? order.id),
          accountId: firstCreditAccount?.id || undefined,
          accountName: firstCreditAccount?.name || undefined,
          method: receiptMethod,
          amount: this.toDecimal(payableAmount),
          receivedAmount: this.toDecimal(totalReceived),
          changeReturn: this.toDecimal(changeReturn),
          referenceNumber:
            appliedParts.find((part) => part.referenceNumber)?.referenceNumber || undefined,
          provider: appliedParts.find((part) => part.provider)?.provider || undefined,
          bankName: appliedParts.find((part) => part.bankName)?.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus: receiptSettlementStatus,
          receivedById: userId,
          receivedByName: userName,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: this.cleanText(body.note) || undefined,
          parts: {
            create: appliedParts.map((part) => ({
              method: part.method,
              amount: this.toDecimal(part.amount),
              referenceNumber: part.referenceNumber || undefined,
              provider: part.provider || undefined,
              bankName: part.bankName || undefined,
              settlementStatus: this.getPartSettlementStatus(part.method),
            })),
          },
        },
        include: { parts: true },
      });
      if (cashSession) {
        const liveCash = await this.calculateCashSessionExpected(
          tx,
          businessId,
          cashSession.id,
        );
        await tx.cashSession.update({
          where: {
            id: cashSession.id,
          },
          data: {
            expectedCash: this.toDecimal(liveCash.expectedCash),
            cashIn: this.toDecimal(liveCash.cashIn),
            cashOut: this.toDecimal(liveCash.cashOut),
          },
        });
      }

      const completedOrder = await this.ordersService.completeOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
      const invoiceResult =
        await this.billingService.createFinalTaxInvoiceInTransaction(
          tx,
          businessId,
          userId,
          orderId,
        );
      const updatedPayment = await tx.paymentReceipt.update({
        where: {
          id: payment.id,
        },
        data: {
          taxInvoiceId: invoiceResult.invoice.id,
        },
        include: {
          parts: true,
        },
      });
            for (const part of appliedParts.filter((row) => row.method === PaymentMethod.Credit)) {
        await this.createPosCreditSaleLedgerEntry(tx, {
          businessId,
          userId,
          userName,
          accountId: part.ledgerAccountId || '',
          amount: part.amount,
          paymentReceiptId: updatedPayment.id,
          taxInvoiceId: invoiceResult.invoice.id,
          invoiceCode: invoiceResult.invoice.invoiceCode,
          orderId,
          note: part.note || this.cleanText(body.note) || undefined,
        });
      }await this.createAuditLog(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentCreated,
        entityType: 'PaymentReceipt',
        entityId: updatedPayment.id,
        afterData: {
          orderId,
          invoiceId: invoiceResult.invoice.id,
          invoiceCode: invoiceResult.invoice.invoiceCode,
          receiptNumber: updatedPayment.receiptNumber,
          amount: payableAmount,
          totalReceived,
          changeReturn,
          method: receiptMethod,
          settlementStatus: receiptSettlementStatus,
        },
      });
      return {
        payment: this.serializePayment(updatedPayment),
        order: completedOrder,
        invoice: invoiceResult.invoice,
      };
    });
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
      return { session: null, payments: [], movements: [] };
    }
    const [payments, movements, expected] = await this.prisma.$transaction(
      async (tx) => {
        const [paymentRows, movementRows, calculation] = await Promise.all([
          tx.paymentReceipt.findMany({
            where: {
              businessId,
              cashSessionId: session.id,
            },
            include: { parts: true },
            orderBy: { receivedAt: 'desc' },
          }),
          tx.cashMovement.findMany({
            where: {
              businessId,
              cashSessionId: session.id,
            },
            orderBy: { createdAt: 'desc' },
            take: 250,
          }),
          this.calculateCashSessionExpected(tx, businessId, session.id),
        ]);
        return [paymentRows, movementRows, calculation] as const;
      },
    );
    return {
      session: this.serializeCashSession({
        ...session,
        expectedCash: this.toDecimal(expected.expectedCash),
        cashIn: this.toDecimal(expected.cashIn),
        cashOut: this.toDecimal(expected.cashOut),
        computedExpectedCash: expected.expectedCash.toFixed(2),
        computedCashIn: expected.cashIn.toFixed(2),
        computedCashOut: expected.cashOut.toFixed(2),
      }),
      payments: payments.map((payment) => this.serializePayment(payment)),
      movements: movements.map((movement) =>
        this.serializeCashMovement(movement),
      ),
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

  private serializeCashMovement(movement: any) {
    return {
      ...movement,
      amount: movement.amount?.toString?.() ?? String(movement.amount ?? '0'),
      createdAt:
        movement.createdAt?.toISOString?.() ?? movement.createdAt ?? null,
      updatedAt:
        movement.updatedAt?.toISOString?.() ?? movement.updatedAt ?? null,
    };
  }

  private normalizeCashMovementDirection(value: unknown): CashMovementDirection {
    const normalized = this.cleanText(value)
      .replace(/[\s_-]/g, '')
      .toLowerCase();
    if (normalized === 'cashin') return CashMovementDirection.CashIn;
    if (normalized === 'cashout') return CashMovementDirection.CashOut;
    throw new BadRequestException(
      'Cash movement direction must be Cash In or Cash Out',
    );
  }

  async getCashSessionMovements(businessId: string, sessionId: string) {
    const session = await this.prisma.cashSession.findFirst({
      where: {
        id: sessionId,
        businessId,
      },
    });
    if (!session) {
      throw new NotFoundException('Cash drawer session not found');
    }
    const movements = await this.prisma.cashMovement.findMany({
      where: {
        businessId,
        cashSessionId: sessionId,
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    return {
      session: this.serializeCashSession(session),
      movements: movements.map((movement) =>
        this.serializeCashMovement(movement),
      ),
    };
  }

  async createCashMovement(
    businessId: string,
    userId: string,
    body: CreateCashMovementDto,
  ) {
    const direction = this.normalizeCashMovementDirection(body.direction);
    const amount = this.parseMoney(body.amount, 'Cash movement amount', {
      allowZero: false,
    });
    const reason = this.cleanText(body.reason);
    const counterpartyName = this.cleanText(body.counterpartyName);
    const referenceNumber = this.cleanText(body.referenceNumber);
    const note = this.cleanText(body.note);
    if (!reason) {
      throw new BadRequestException('Cash movement reason is required');
    }
    if (reason.toLowerCase() === 'other' && !note) {
      throw new BadRequestException('Note is required when reason is Other');
    }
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
        throw new BadRequestException(
          'Open a cash drawer before recording cash movement',
        );
      }
      const noteParts = [
        `Reason: ${reason}`,
        counterpartyName
          ? direction === CashMovementDirection.CashOut
            ? `Paid to: ${counterpartyName}`
            : `Received from: ${counterpartyName}`
          : '',
        referenceNumber ? `Reference: ${referenceNumber}` : '',
        note ? `Note: ${note}` : '',
      ].filter(Boolean);
      const movement = await tx.cashMovement.create({
        data: {
          businessId,
          cashSessionId: session.id,
          direction,
          sourceReference: referenceNumber || undefined,
          amount: this.toDecimal(amount),
          note: noteParts.join(' | '),
          userId,
          userName,
        },
      });
      const liveCash = await this.calculateCashSessionExpected(
        tx,
        businessId,
        session.id,
      );
      const updatedSession = await tx.cashSession.update({
        where: {
          id: session.id,
        },
        data: {
          expectedCash: this.toDecimal(liveCash.expectedCash),
          cashIn: this.toDecimal(liveCash.cashIn),
          cashOut: this.toDecimal(liveCash.cashOut),
        },
      });
      return {
        movement: this.serializeCashMovement(movement),
        session: this.serializeCashSession({
          ...updatedSession,
          computedExpectedCash: liveCash.expectedCash.toFixed(2),
          computedCashIn: liveCash.cashIn.toFixed(2),
          computedCashOut: liveCash.cashOut.toFixed(2),
        }),
      };
    });
  }

  async voidCashMovement(
    businessId: string,
    userId: string,
    movementId: string,
    body: VoidCashMovementDto,
  ) {
    const reason = this.cleanText(body.reason);
    if (!reason) {
      throw new BadRequestException('Void reason is required');
    }
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const original = await tx.cashMovement.findFirst({
        where: {
          id: movementId,
          businessId,
        },
      });
      if (!original) {
        throw new NotFoundException('Cash movement not found');
      }
      if (!original.cashSessionId) {
        throw new BadRequestException(
          'Cash movement is not linked to a cash drawer session',
        );
      }
      const cashSessionId = original.cashSessionId;
      const session = await tx.cashSession.findFirst({
        where: {
          id: cashSessionId,
          businessId,
        },
      });
      if (!session) {
        throw new NotFoundException('Cash drawer session not found');
      }
      if (session.status !== CashSessionStatus.Open) {
        throw new BadRequestException(
          'Only movements in an open cash drawer can be voided',
        );
      }
      const originalNote = this.cleanText(original.note).toLowerCase();
      if (originalNote === 'opening cash') {
        throw new BadRequestException('Opening cash movement cannot be voided');
      }
      if (originalNote.includes('void reversal for movement')) {
        throw new BadRequestException('A void reversal movement cannot be voided');
      }
      const existingReversal = await tx.cashMovement.findFirst({
        where: {
          businessId,
          cashSessionId,
          note: {
            contains: `Void reversal for movement ${original.id}`,
          },
        },
      });
      if (existingReversal) {
        throw new BadRequestException('This cash movement is already voided');
      }
      const reversalDirection =
        original.direction === CashMovementDirection.CashIn
          ? CashMovementDirection.CashOut
          : CashMovementDirection.CashIn;
      const reversal = await tx.cashMovement.create({
        data: {
          businessId,
          cashSessionId,
          direction: reversalDirection,
          sourceReference: original.sourceReference || undefined,
          amount: original.amount,
          note: [
            `Void reversal for movement ${original.id}`,
            `Void reason: ${reason}`,
            `Original direction: ${original.direction}`,
            original.note ? `Original note: ${original.note}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
          userId,
          userName,
        },
      });
      const liveCash = await this.calculateCashSessionExpected(
        tx,
        businessId,
        cashSessionId,
      );
      const updatedSession = await tx.cashSession.update({
        where: {
          id: cashSessionId,
        },
        data: {
          expectedCash: this.toDecimal(liveCash.expectedCash),
          cashIn: this.toDecimal(liveCash.cashIn),
          cashOut: this.toDecimal(liveCash.cashOut),
        },
      });
      return {
        original: this.serializeCashMovement(original),
        reversal: this.serializeCashMovement(reversal),
        session: this.serializeCashSession({
          ...updatedSession,
          computedExpectedCash: liveCash.expectedCash.toFixed(2),
          computedCashIn: liveCash.cashIn.toFixed(2),
          computedCashOut: liveCash.cashOut.toFixed(2),
        }),
      };
    });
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
          cashIn: this.toDecimal(0),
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
      const difference = this.roundMoney(countedCash - calculation.expectedCash);
      const updated = await tx.cashSession.update({
        where: { id: session.id },
        data: {
          status: CashSessionStatus.Closed,
          expectedCash: this.toDecimal(calculation.expectedCash),
          countedCash: this.toDecimal(countedCash),
          cashIn: this.toDecimal(calculation.cashIn),
          cashOut: this.toDecimal(calculation.cashOut),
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
        include: { parts: true },
      });
      if (payments.length !== paymentIds.length) {
        throw new NotFoundException('One or more selected payments were not found');
      }
      const settleableParts = payments.flatMap((payment) =>
        payment.parts
          .filter(
            (part) =>
              (part.method === PaymentMethod.QR || part.method === PaymentMethod.Card) &&
              part.settlementStatus !== PaymentSettlementStatus.Settled,
          )
          .map((part) => ({
            ...part,
            paymentReceiptId: payment.id,
          })),
      );
      if (settleableParts.length === 0) {
        throw new BadRequestException('No unsettled QR/Card payment parts found');
      }
      const blockedPayment = payments.find(
        (payment) =>
          payment.status === PaymentStatus.Voided ||
          payment.status === PaymentStatus.Refunded ||
          payment.status === PaymentStatus.Failed,
      );
      if (blockedPayment) {
        throw new BadRequestException('One or more selected payments cannot be settled');
      }
      const totalAmount = settleableParts.reduce(
        (sum, part) => sum + this.toNumber(part.amount),
        0,
      );
      const batchCount = await tx.paymentSettlementBatch.count({ where: { businessId } });
      const uniqueMethods = [...new Set(settleableParts.map((part) => part.method))];
      const batchMethod = uniqueMethods.length === 1 ? uniqueMethods[0] : PaymentMethod.Mixed;
      const batch = await tx.paymentSettlementBatch.create({
        data: {
          businessId,
          batchNumber: this.buildSettlementBatchNumber(batchCount),
          method: batchMethod,
          bankName: bankName || undefined,
          settlementReference,
          totalAmount: this.toDecimal(totalAmount),
          status: PaymentSettlementStatus.Settled,
          settledById: userId,
          settledByName: userName,
          note: settlementNote || undefined,
        },
      });
      await tx.paymentPart.updateMany({
        where: {
          id: { in: settleableParts.map((part) => part.id) },
        },
        data: {
          settlementStatus: PaymentSettlementStatus.Settled,
          settlementBatchId: batch.id,
          settlementReference,
          settledAt: new Date(),
          settledById: userId,
          settledByName: userName,
          settlementNote: settlementNote || undefined,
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
          settledPartIds: settleableParts.map((part) => part.id),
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
        settledPartIds: settleableParts.map((part) => part.id),
      };
    });
  }

  private async logPaymentAudit(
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
        beforeData: payload.beforeData ?? undefined,
        afterData: payload.afterData ?? undefined,
      },
    });
  }

  private getPaymentCashComponent(payment: {
    method: PaymentMethod;
    amount: Prisma.Decimal | number | string;
    parts?: Array<{
      method: PaymentMethod;
      amount: Prisma.Decimal | number | string;
    }>;
  }) {
    if (Array.isArray(payment.parts) && payment.parts.length > 0) {
      return payment.parts
        .filter((part) => part.method === PaymentMethod.Cash)
        .reduce(
          (sum, part) => sum.plus(new Prisma.Decimal(part.amount)),
          new Prisma.Decimal(0),
        );
    }
    if (payment.method === PaymentMethod.Cash) {
      return new Prisma.Decimal(payment.amount);
    }
    return new Prisma.Decimal(0);
  }

  private validatePaymentActionReason(reason: unknown, label: string) {
    const cleanReason = this.cleanText(reason);
    if (!cleanReason || cleanReason.length < 4) {
      throw new BadRequestException(`${label} reason must be at least 4 characters`);
    }
    return cleanReason;
  }

  async voidPayment(
    businessId: string,
    userId: string,
    paymentId: string,
    body: PaymentActionDto,
  ) {
    const reason = this.validatePaymentActionReason(body?.reason, 'Void');
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentReceipt.findFirst({
        where: {
          id: paymentId,
          businessId,
        },
        include: {
          parts: true,
        },
      });
      if (!payment) {
        throw new NotFoundException('Payment receipt not found');
      }
      if (payment.status === PaymentStatus.Voided) {
        throw new BadRequestException('Payment receipt is already voided');
      }
      if (payment.status === PaymentStatus.Refunded) {
        throw new BadRequestException('Refunded payment cannot be voided');
      }
      if (payment.status === PaymentStatus.Failed) {
        throw new BadRequestException('Failed payment cannot be voided');
      }
      if (payment.settlementStatus === PaymentSettlementStatus.Settled) {
        throw new BadRequestException(
          'Settled QR/Card payments must be refunded, not voided',
        );
      }
      const beforeData = this.serializePayment(payment);
      const updatedPayment = await tx.paymentReceipt.update({
        where: {
          id: payment.id,
        },
        data: {
          status: PaymentStatus.Voided,
          voidReason: reason,
          voidedById: userId,
          voidedAt: new Date(),
          note: payment.note
            ? `${payment.note} | Voided: ${reason}`
            : `Voided: ${reason}`,
        },
        include: {
          parts: true,
        },
      });
      await this.logPaymentAudit(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentVoided,
        entityType: 'PaymentReceipt',
        entityId: payment.id,
        reason,
        beforeData,
        afterData: this.serializePayment(updatedPayment),
      });
      return {
        message: 'Payment receipt voided successfully. Original record was not deleted.',
        payment: this.serializePayment(updatedPayment),
      };
    });
  }

  async refundPayment(
    businessId: string,
    userId: string,
    paymentId: string,
    body: PaymentActionDto,
  ) {
    const reason = this.validatePaymentActionReason(body?.reason, 'Refund');
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentReceipt.findFirst({
        where: {
          id: paymentId,
          businessId,
        },
        include: {
          parts: true,
        },
      });
      if (!payment) {
        throw new NotFoundException('Payment receipt not found');
      }
      if (payment.status === PaymentStatus.Refunded) {
        throw new BadRequestException('Payment receipt is already refunded');
      }
      if (payment.status === PaymentStatus.Voided) {
        throw new BadRequestException('Voided payment cannot be refunded');
      }
      if (payment.status === PaymentStatus.Failed) {
        throw new BadRequestException('Failed payment cannot be refunded');
      }
      if (payment.method === PaymentMethod.Credit) {
        throw new BadRequestException('Credit payment refund must be handled through ledger');
      }
      const requestedAmount =
        body?.amount === undefined || body?.amount === null
          ? new Prisma.Decimal(payment.amount)
          : new Prisma.Decimal(body.amount);
      if (requestedAmount.lessThanOrEqualTo(0)) {
        throw new BadRequestException('Refund amount must be greater than zero');
      }
      if (requestedAmount.greaterThan(new Prisma.Decimal(payment.amount))) {
        throw new BadRequestException('Refund amount cannot exceed payment amount');
      }
      const beforeData = this.serializePayment(payment);
      const updatedPayment = await tx.paymentReceipt.update({
        where: {
          id: payment.id,
        },
        data: {
          status: PaymentStatus.Refunded,
          refundReason: reason,
          refundedById: userId,
          refundedAt: new Date(),
          refundedAmount: requestedAmount,
          note: payment.note
            ? `${payment.note} | Refunded: ${reason}`
            : `Refunded: ${reason}`,
        },
        include: {
          parts: true,
        },
      });
      await this.logPaymentAudit(tx, {
        businessId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentRefunded,
        entityType: 'PaymentReceipt',
        entityId: payment.id,
        reason,
        beforeData,
        afterData: this.serializePayment(updatedPayment),
      });
      return {
        message: 'Payment receipt refunded successfully. Original record was not deleted.',
        payment: this.serializePayment(updatedPayment),
      };
    });
  }

  async getPaymentAuditLogs(businessId: string) {
    const logs = await this.prisma.paymentAuditLog.findMany({
      where: {
        businessId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 250,
    });
    return {
      logs: logs.map((log) => ({
        id: log.id,
        businessId: log.businessId,
        userId: log.userId,
        userName: log.userName,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        reason: log.reason,
        beforeData: log.beforeData,
        afterData: log.afterData,
        createdAt: log.createdAt,
      })),
    };
  }
}
