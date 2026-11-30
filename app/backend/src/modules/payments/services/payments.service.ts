import { receiptRefundPosition, receiptRefundPositionSelect, receiptRefundPositionSummary } from "../../../common/utils/receipt-refund-position.util";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "crypto";
import {
  BusinessDayStatus,
  CashMovementDirection,
  PlatformModuleKey,
  CustomerReceivablePartyKind,
  CashSession,
  CashSessionStatus,
  FinanceBankAccountStatus,
  FinanceBankMovementType,
  LedgerAccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LedgerEntryKind,
  LedgerSourceType,
  LedgerTaxRegistrationType,
  PartyLedgerIdentityType,
  PosCreditPartyType,
  OrderStatus,
  OutletStatus,
  PaymentAuditAction,
  PaymentChannel,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSource,
  PaymentStatus,
  PrintableDocumentType,
  FiscalInvoicePaymentMode,
  Prisma,
  TerminalStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from "../../../common/utils/pagination.util";
import { calculateCanonicalCashTotals } from "../../../common/utils/cash-authority.util";
import {
  financialCurrencyNumber,
  financialCurrencyToMinorUnits,
  financialMinorUnitsToNumber,
  roundFinancialCurrency,
} from "../../../common/utils/financial-money-authority.util";
import { summarizeCanonicalPayments } from "../../../common/utils/payment-reporting.util";
import { canonicalPaymentSemantics } from "../../../common/utils/canonical-payment-authority.util";
import {
  buildPosSettlementIntent,
  posSettlementIntentMatches,
} from "../../../common/utils/pos-settlement-idempotency.util";
import { BillingService } from "../../billing/services/billing.service";
import { FinanceOperationalBridgeService } from "../../finance/services/finance-operational-bridge.service";
import { FinanceBankMovementAuthorityService } from "../../finance/services/finance-bank-movement-authority.service";
import { CustomerLoyaltyService } from "../../customer-crm/services/customer-loyalty.service";
import { CustomerRewardsProgrammeService } from "../../customer-crm/services/customer-rewards-programme.service";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { OrdersService } from "../../orders/services/orders.service";
import { CashActivityQueryDto } from "../dto/cash-activity-query.dto";
import { CashSessionsQueryDto } from "../dto/cash-sessions-query.dto";
import { CloseCashSessionDto } from "../dto/close-cash-session.dto";
import { CreateCashMovementDto } from "../dto/create-cash-movement.dto";
import { OpenCashSessionDto } from "../dto/open-cash-session.dto";
import { FinalizeAndSettleOrderDto, PayOrderDto, PayOrderPartDto } from "../dto/pay-order.dto";
import { PaymentActionDto } from "../dto/payment-action.dto";
import { reserveDurableRefund, RefundReservationInput } from "./durable-refund-reservation";
import { confirmDurableRefund, RefundConfirmationInput, isDurableRefundCashReference } from "./durable-refund-confirmation";
import { reconcileDurableRefund, RefundReconciliationInput } from "./durable-refund-reconciliation";
import { PaymentAuditQueryDto } from "../dto/payment-audit-query.dto";
import { SettlePaymentsDto } from "../dto/settle-payments.dto";
import { SettlementHistoryQueryDto } from "../dto/settlement-history-query.dto";
import { VoidCashMovementDto } from "../dto/void-cash-movement.dto";
import { PaymentsQueryDto } from "../dto/payments-query.dto";

type CashDenominationLine = {
  key: string;
  label: string;
  denomination: number | null;
  quantity: number | null;
  amount: number;
};

type CashDenominationSnapshot = {
  version: 1;
  capturedAt: string;
  total: string;
  lines: CashDenominationLine[];
};

type FinalizeBillInvoiceOptions = {
  discountPercent?: number;
  discountAmount?: number;
  customerType?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerAddress?: string | null;
  customerPanOrVat?: string | null;
  paymentMode?: string | null;
};

type NormalizedOrderPaymentPart = {
  method: PaymentMethod;
  channel: PaymentChannel | null;
  amount: number;
  referenceNumber: string;
  provider: string;
  acceptanceProfileId: string;
  merchantReference: string;
  terminalReference: string;
  bankName: string;
  bankAccountId: string;
  chequeDate: Date | null;
  chequeBranchName: string;
  ledgerAccountId?: string;
  note?: string;
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly billingService: BillingService,
    private readonly financeBridge: FinanceOperationalBridgeService,
    private readonly financeBankMovements: FinanceBankMovementAuthorityService,
    private readonly customerLoyaltyService: CustomerLoyaltyService,
    private readonly customerRewardsProgrammeService: CustomerRewardsProgrammeService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  private requireWorkContextOutletId(selectedOutletId?: string) {
    const outletId = this.cleanText(selectedOutletId);
    if (!outletId) {
      throw new BadRequestException({
        code: "WORK_CONTEXT_OUTLET_REQUIRED",
        message: "Select an outlet Work Context before using Payments.",
      });
    }
    return outletId;
  }

  private assertRequestedOutletMatchesWorkContext(
    selectedOutletId: string,
    requestedOutletId?: unknown,
  ) {
    const requested = this.cleanText(requestedOutletId);
    if (requested && requested !== selectedOutletId) {
      throw new BadRequestException({
        code: "WORK_CONTEXT_OUTLET_MISMATCH",
        message: "The requested outlet does not match the active Work Context.",
        selectedOutletId,
        requestedOutletId: requested,
      });
    }
  }

  private async resolveActiveWorkContextOutlet(
    db: PrismaService | Prisma.TransactionClient,
    businessId: string,
    selectedOutletId?: string,
  ) {
    const outletId = this.requireWorkContextOutletId(selectedOutletId);
    const outlet = await db.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: OutletStatus.ACTIVE,
      },
    });
    if (!outlet) {
      throw new NotFoundException({
        code: "WORK_CONTEXT_OUTLET_UNAVAILABLE",
        message: "The selected outlet Work Context is unavailable or inactive.",
        outletId,
      });
    }
    return outlet;
  }

  private async assertOrderBelongsToWorkContext(
    db: PrismaService | Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    selectedOutletId: string,
  ) {
    const orderAuthority = await db.order.findFirst({
      where: { id: orderId, businessId },
      select: {
        id: true,
        orderNumber: true,
        businessDayId: true,
        businessDay: {
          select: { outletId: true },
        },
      },
    });
    if (!orderAuthority) {
      throw new NotFoundException("Order not found");
    }
    const orderOutletId = this.cleanText(orderAuthority.businessDay?.outletId);
    if (!orderOutletId) {
      throw new BadRequestException({
        code: "ORDER_OUTLET_AUTHORITY_MISSING",
        message:
          "The order does not have durable outlet ownership through its Business Day and cannot be processed safely.",
        orderId,
      });
    }
    if (orderOutletId !== selectedOutletId) {
      throw new NotFoundException({
        code: "ORDER_NOT_FOUND_IN_WORK_CONTEXT",
        message: "The order was not found in the active outlet Work Context.",
        orderId,
        selectedOutletId,
      });
    }
    return orderAuthority;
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
    let rounded: number;
    try {
      rounded = financialCurrencyNumber(value);
    } catch {
      throw new BadRequestException(`${label} must be a valid number`);
    }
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
    return financialCurrencyNumber(value);
  }

  private parseDenominationSnapshot(
    value: unknown,
    label: string,
  ): { total: number; snapshot: Prisma.InputJsonValue } | null {
    if (value === null || value === undefined || value === "") {
      return null;
    }
    if (typeof value !== "object" || Array.isArray(value)) {
      throw new BadRequestException(
        `${label} denomination evidence must be an object`,
      );
    }

    const record = value as Record<string, unknown>;
    const rawLines = Array.isArray(record.lines) ? record.lines : [];
    if (rawLines.length === 0 || rawLines.length > 32) {
      throw new BadRequestException(
        `${label} denomination evidence must contain 1 to 32 lines`,
      );
    }

    const seenKeys = new Set<string>();
    const lines: CashDenominationLine[] = rawLines.map((entry, index) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new BadRequestException(
          `${label} denomination line ${index + 1} is invalid`,
        );
      }

      const line = entry as Record<string, unknown>;
      const key = this.cleanText(line.key, `line-${index + 1}`).slice(0, 40);
      const lineLabel = this.cleanText(line.label, key).slice(0, 60);
      if (seenKeys.has(key)) {
        throw new BadRequestException(
          `${label} denomination line keys must be unique`,
        );
      }
      seenKeys.add(key);

      const directAmount =
        line.denomination === null ||
        line.denomination === undefined ||
        line.denomination === "";
      if (directAmount) {
        const amount = this.parseMoney(
          line.amount ?? 0,
          `${label} ${lineLabel}`,
          { allowZero: true },
        );
        return {
          key,
          label: lineLabel,
          denomination: null,
          quantity: null,
          amount,
        };
      }

      const denomination = this.parseMoney(
        line.denomination,
        `${label} denomination`,
        { allowZero: false },
      );
      const quantity = Number(line.quantity ?? 0);
      if (
        !Number.isSafeInteger(quantity) ||
        quantity < 0 ||
        quantity > 1_000_000
      ) {
        throw new BadRequestException(
          `${label} quantity for ${lineLabel} must be a non-negative whole number`,
        );
      }
      const amount = this.roundMoney(denomination * quantity);
      return {
        key,
        label: lineLabel,
        denomination,
        quantity,
        amount,
      };
    });

    const total = this.roundMoney(
      lines.reduce((sum, line) => sum + line.amount, 0),
    );
    if (record.total !== undefined && record.total !== null) {
      const suppliedTotal = this.parseMoney(
        record.total,
        `${label} total`,
        { allowZero: true },
      );
      if (Math.abs(suppliedTotal - total) > 0.009) {
        throw new BadRequestException(
          `${label} denomination total does not match its lines`,
        );
      }
    }

    const snapshot: CashDenominationSnapshot = {
      version: 1,
      capturedAt: new Date().toISOString(),
      total: total.toFixed(2),
      lines,
    };

    return {
      total,
      snapshot: this.normalizePrintableJson(snapshot),
    };
  }

  private toMinorUnits(value: number) {
    return financialCurrencyToMinorUnits(value);
  }

  private fromMinorUnits(value: number) {
    return financialMinorUnitsToNumber(value);
  }

  private toDecimal(value: number) {
    return roundFinancialCurrency(value);
  }

  private cleanText(value: unknown, fallback = "") {
    return String(value ?? "").trim() || fallback;
  }

  private parseChequeDate(value: unknown) {
    const text = this.cleanText(value);
    if (!text) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      throw new BadRequestException("Cheque date must use YYYY-MM-DD format");
    }
    const parsed = new Date(`${text}T00:00:00.000Z`);
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== text
    ) {
      throw new BadRequestException("Cheque date must be a valid calendar date");
    }
    return parsed;
  }

  private async getUserName(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || "Softzeno User";
  }

  private serializePaymentPart(part: any) {
    return {
      ...part,
      amount: part.amount?.toString?.() ?? String(part.amount ?? "0"),
    };
  }

  private serializePayment(payment: any) {
    const decimalOrNull = (value: unknown) =>
      value === null || value === undefined
        ? null
        : (value as { toString?: () => string }).toString?.() ??
          String(value);
    return {
      ...payment,
      amount: payment.amount?.toString?.() ?? String(payment.amount ?? "0"),
      receivedAmount: decimalOrNull(payment.receivedAmount),
      changeReturn: decimalOrNull(payment.changeReturn),
      refundedAmount: decimalOrNull(payment.refundedAmount),
      creditLimitSnapshot: decimalOrNull(payment.creditLimitSnapshot),
      creditBalanceBefore: decimalOrNull(payment.creditBalanceBefore),
      creditAvailableBefore: decimalOrNull(payment.creditAvailableBefore),
      creditAppliedAmount: decimalOrNull(payment.creditAppliedAmount),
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
          terminalName?: string | null;
          terminalCode?: string | null;
          terminalType?: string | null;
          businessDate?: Date | string | null;
        })
      | null,
  ) {
    if (!session) return null;
    return {
      ...session,
      openingCash: session.openingCash.toString(),
      expectedCash:
        session.computedExpectedCash ?? session.expectedCash.toString(),
      countedCash: session.countedCash?.toString() ?? null,
      cashIn: session.computedCashIn ?? session.cashIn.toString(),
      cashOut: session.computedCashOut ?? session.cashOut.toString(),
      difference: session.difference?.toString() ?? null,
      computedExpectedCash: session.computedExpectedCash,
      computedCashIn: session.computedCashIn,
      computedCashOut: session.computedCashOut,
    };
  }

  private normalizePrintableJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(
      JSON.stringify(value ?? null, (_key, entry) => {
        if (entry instanceof Prisma.Decimal) {
          return entry.toFixed(2);
        }
        if (entry instanceof Date) {
          return entry.toISOString();
        }
        if (typeof entry === "bigint") {
          return entry.toString();
        }
        return entry;
      }),
    ) as Prisma.InputJsonValue;
  }
  private stableStringify(value: unknown): string {
    if (value === null || typeof value !== "object") {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return (
        "[" + value.map((entry) => this.stableStringify(entry)).join(",") + "]"
      );
    }
    const record = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(record)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) + ":" + this.stableStringify(record[key]),
        )
        .join(",") +
      "}"
    );
  }
  private createContentHash(value: Prisma.InputJsonValue): string {
    return createHash("sha256")
      .update(this.stableStringify(value))
      .digest("hex");
  }
  private async archivePaymentReceiptDocument(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      userId: string;
      order: any;
      invoice: any;
      payment: any;
      userName: string;
    },
  ) {
    const business = await tx.business.findUnique({
      where: {
        id: params.businessId,
      },
      select: {
        id: true,
        name: true,
        legalName: true,
        panOrVat: true,
        address: true,
        phone: true,
      },
    });
    const serializedPayment = this.serializePayment(params.payment);
    const renderData = this.normalizePrintableJson({
      documentType: "PAYMENT_RECEIPT",
      label: "PAYMENT RECEIPT",
      immutable: true,
      receiptNumber: params.payment.receiptNumber,
      receivedAt: params.payment.receivedAt,
      receivedBy: {
        id: params.userId,
        name: params.userName,
      },
      business,
      order: {
        id: params.order.id,
        orderNumber: params.order.orderNumber ?? null,
        tableId: params.order.tableId ?? null,
        status: params.order.status ?? null,
      },
      invoice: {
        id: params.invoice.id,
        invoiceCode: params.invoice.invoiceCode,
        invoiceNumber: params.invoice.invoiceNumber,
        fiscalYearId: params.invoice.fiscalYearId,
        subtotal: params.invoice.subtotal,
        taxableAmount: params.invoice.taxableAmount,
        nonTaxableAmount: params.invoice.nonTaxableAmount,
        vatRate: params.invoice.vatRate,
        vatAmount: params.invoice.vatAmount,
        discountAmount: params.invoice.discountAmount,
        grandTotal: params.invoice.grandTotal,
        status: params.invoice.status,
      },
      payment: serializedPayment,
      note: "This is an immutable payment receipt archive snapshot.",
    });
    const contentHash = this.createContentHash(renderData);
    return tx.printableDocument.create({
      data: {
        businessId: params.businessId,
        orderId: params.order.id,
        taxInvoiceId: params.invoice.id,
        paymentReceiptId: params.payment.id,
        fiscalYearId: params.invoice.fiscalYearId,
        documentType: PrintableDocumentType.PAYMENT_RECEIPT,
        documentNumber: params.payment.receiptNumber,
        printNumber: 1,
        title: "PAYMENT RECEIPT",
        businessSnapshot: this.normalizePrintableJson(business ?? {}),
        customerSnapshot: this.normalizePrintableJson(null),
        itemSnapshot: this.normalizePrintableJson([]),
        totalsSnapshot: this.normalizePrintableJson({
          grandTotal: params.invoice.grandTotal,
          paidAmount: params.payment.amount,
          receivedAmount: params.payment.receivedAmount,
          changeReturn: params.payment.changeReturn,
        }),
        paymentSnapshot: this.normalizePrintableJson(serializedPayment),
        taxSnapshot: this.normalizePrintableJson({
          fiscalYearId: params.invoice.fiscalYearId,
          invoiceCode: params.invoice.invoiceCode,
          invoiceNumber: params.invoice.invoiceNumber,
          status: params.invoice.status,
        }),
        renderData,
        contentHash,
        printedByUserId: params.userId,
        printedAt: params.payment.receivedAt ?? new Date(),
      },
      select: {
        id: true,
        documentType: true,
        documentNumber: true,
        printNumber: true,
        title: true,
        contentHash: true,
        printedAt: true,
        createdAt: true,
      },
    });
  }
  private async createAuditLog(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      outletId: string;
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
        outletId: payload.outletId,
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
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("");
    return "CS-" + stamp + "-" + String(count + 1).padStart(4, "0");
  }

  private buildSettlementBatchNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("");
    return "SET-" + stamp + "-" + String(count + 1).padStart(4, "0");
  }

  private buildPaymentReceiptNumber(count: number) {
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("");
    const time = [
      String(date.getHours()).padStart(2, "0"),
      String(date.getMinutes()).padStart(2, "0"),
      String(date.getSeconds()).padStart(2, "0"),
    ].join("");
    return (
      "PAY-" + stamp + "-" + time + "-" + String(count + 1).padStart(5, "0")
    );
  }

  private paymentMethodLabel(method: PaymentMethod | string) {
    if (method === PaymentMethod.DigitalPayment) return "E-Wallet";
    if (method === PaymentMethod.BankTransfer) return "Bank Transfer";
    if (method === PaymentMethod.QR) return "Legacy QR";
    if (method === PaymentMethod.Credit) return "Credit / Account";
    return String(method);
  }

  private normalizePaymentMethod(value: unknown): PaymentMethod {
    const method = String(value || "").trim();
    if (!method) {
      throw new BadRequestException("Payment method is required");
    }

    const normalized = method
      .toLowerCase()
      .replace(/[\s_-]+/g, "");

    if (normalized === "cash") return PaymentMethod.Cash;
    if (normalized === "qr") return PaymentMethod.QR;
    if (normalized === "card") return PaymentMethod.Card;
    if (normalized === "digitalpayment") {
      return PaymentMethod.DigitalPayment;
    }
    if (normalized === "banktransfer") {
      return PaymentMethod.BankTransfer;
    }
    if (normalized === "cheque" || normalized === "check") {
      return PaymentMethod.Cheque;
    }
    if (normalized === "credit") return PaymentMethod.Credit;

    throw new BadRequestException(`Unsupported payment method: ${this.paymentMethodLabel(method)}`);
  }

  private normalizePaymentChannel(
    value: unknown,
  ): PaymentChannel | null {
    const channel = String(value ?? "").trim();
    if (!channel) return null;

    const normalized = channel
      .toLowerCase()
      .replace(/[\s_-]+/g, "");

    const channelMap: Record<string, PaymentChannel> = {
      cashdrawer: PaymentChannel.CashDrawer,
      cardterminal: PaymentChannel.CardTerminal,
      qr: PaymentChannel.QR,
      wallet: PaymentChannel.Wallet,
      mobilebanking: PaymentChannel.MobileBanking,
      internetbanking: PaymentChannel.InternetBanking,
      connectips: PaymentChannel.ConnectIPS,
      manualbanktransfer: PaymentChannel.ManualBankTransfer,
      cheque: PaymentChannel.Cheque,
      check: PaymentChannel.Cheque,
      otherelectronic: PaymentChannel.OtherElectronic,
      legacy: PaymentChannel.Legacy,
    };

    const resolved = channelMap[normalized];
    if (!resolved) {
      throw new BadRequestException(
        `Unsupported payment channel: ${channel}`,
      );
    }
    return resolved;
  }

  private assertPaymentMethodChannelContract(
    method: PaymentMethod,
    channel: PaymentChannel | null,
    payload: {
      referenceNumber: string;
      acceptanceProfileId: string;
      bankName: string;
      bankAccountId: string;
      chequeDate: Date | null;
      chequeBranchName: string;
    },
  ) {
    const explicitChannel = channel;

    if (
      method === PaymentMethod.Cash &&
      explicitChannel &&
      explicitChannel !== PaymentChannel.CashDrawer
    ) {
      throw new BadRequestException(
        "Cash payment channel must be CashDrawer",
      );
    }

    if (
      method === PaymentMethod.Card &&
      explicitChannel &&
      explicitChannel !== PaymentChannel.CardTerminal
    ) {
      throw new BadRequestException(
        "Card payment channel must be CardTerminal",
      );
    }

    if (method === PaymentMethod.Card && !payload.acceptanceProfileId) {
      throw new BadRequestException(
        "Card payment requires a configured card terminal/acquirer profile",
      );
    }

    if (
      method === PaymentMethod.Credit &&
      explicitChannel
    ) {
      throw new BadRequestException(
        "Credit / Pay Later is a receivable disposition and cannot have a payment channel",
      );
    }

    if (method === PaymentMethod.DigitalPayment) {
      if (explicitChannel !== PaymentChannel.Wallet) {
        throw new BadRequestException(
          "E-Wallet payment channel must be Wallet",
        );
      }
      if (!payload.referenceNumber) {
        throw new BadRequestException(
          "E-Wallet reference number is required",
        );
      }
      if (!payload.acceptanceProfileId) {
        throw new BadRequestException(
          "E-Wallet requires a configured provider profile",
        );
      }
    }

    const bankTransferChannels = new Set<PaymentChannel>([
      PaymentChannel.ManualBankTransfer,
      PaymentChannel.MobileBanking,
      PaymentChannel.InternetBanking,
      PaymentChannel.ConnectIPS,
    ]);

    if (method === PaymentMethod.BankTransfer) {
      if (
        !explicitChannel ||
        !bankTransferChannels.has(explicitChannel)
      ) {
        throw new BadRequestException(
          "Bank Transfer requires a valid bank transfer channel",
        );
      }
      if (!payload.referenceNumber) {
        throw new BadRequestException(
          "Bank Transfer reference number is required",
        );
      }
      if (!payload.bankAccountId) {
        throw new BadRequestException(
          "Bank Transfer requires a canonical Finance bank account",
        );
      }
    }

    if (method === PaymentMethod.Cheque) {
      if (
        explicitChannel &&
        explicitChannel !== PaymentChannel.Cheque
      ) {
        throw new BadRequestException(
          "Cheque payment channel must be Cheque",
        );
      }
      if (!payload.referenceNumber) {
        throw new BadRequestException(
          "Cheque number is required",
        );
      }
      if (!payload.bankName) {
        throw new BadRequestException(
          "Cheque bank name is required",
        );
      }
      if (!payload.chequeBranchName) {
        throw new BadRequestException(
          "Cheque branch name is required",
        );
      }
      if (!payload.chequeDate) {
        throw new BadRequestException(
          "Cheque date is required",
        );
      }
    }
  }

  private assertCanonicalPaymentWriteEnabled(
    method: PaymentMethod,
  ) {
    if (method === PaymentMethod.QR) {
      throw new BadRequestException(
        "QR is retired for new payments. Use E-Wallet for eSewa, Fonepay, Khalti and other wallet/provider receipts.",
      );
    }

    // PAY1-H5: Cash, E-Wallet (stored as DigitalPayment), Card,
    // Bank Transfer, Cheque and Credit remain the canonical write families.
    return method;
  }

  private async assertCanonicalBankTransferAccounts(
    tx: Prisma.TransactionClient,
    businessId: string,
    parts: Array<{ method: PaymentMethod; bankAccountId: string }>,
  ) {
    const bankIds = [
      ...new Set(
        parts
          .filter((part) => part.method === PaymentMethod.BankTransfer)
          .map((part) => this.cleanText(part.bankAccountId))
          .filter(Boolean),
      ),
    ];
    if (bankIds.length === 0) return;

    const bankRole = await tx.financeAccountRoleMap.findFirst({
      where: { businessId, roleKey: "BANK", isActive: true },
      select: { accountId: true },
    });
    if (!bankRole) {
      throw new BadRequestException(
        "Active canonical Finance Bank Control role is required before accepting Bank Transfer.",
      );
    }

    const banks = await tx.financeBankAccount.findMany({
      where: {
        businessId,
        id: { in: bankIds },
        status: FinanceBankAccountStatus.ACTIVE,
      },
      select: { id: true, financeControlAccountId: true },
    });
    if (banks.length !== bankIds.length) {
      throw new BadRequestException(
        "One or more Bank Transfer destinations are not active canonical Finance bank accounts.",
      );
    }
    if (banks.some((bank) => bank.financeControlAccountId !== bankRole.accountId)) {
      throw new BadRequestException(
        "Bank Transfer destination must be linked to the active canonical Finance Bank Control account.",
      );
    }
  }

  private getPartSettlementStatus(method: PaymentMethod) {
    if (
      method === PaymentMethod.QR ||
      method === PaymentMethod.Card ||
      method === PaymentMethod.DigitalPayment ||
      method === PaymentMethod.Cheque
    ) {
      return PaymentSettlementStatus.Pending;
    }
    return PaymentSettlementStatus.NotRequired;
  }

  private getReceiptSettlementStatus(parts: Array<{ method: PaymentMethod }>) {
    const requiresSettlement = parts.some(
      (part) =>
        part.method === PaymentMethod.QR ||
        part.method === PaymentMethod.Card ||
        part.method === PaymentMethod.DigitalPayment ||
        part.method === PaymentMethod.Cheque,
    );
    return requiresSettlement
      ? PaymentSettlementStatus.Pending
      : PaymentSettlementStatus.NotRequired;
  }

  private isStaleFinalizedInvoice(
    finalizedAt: Date | string | null | undefined,
  ) {
    if (!finalizedAt) return false;
    const finalizedTime = new Date(finalizedAt).getTime();
    if (!Number.isFinite(finalizedTime)) return false;
    const staleAfterMs = 24 * 60 * 60 * 1000;
    return Date.now() - finalizedTime > staleAfterMs;
  }
  private isLegacyFinalizedInvoiceCollection(body: PayOrderDto) {
    const record = body as PayOrderDto & {
      legacyFinalizedInvoiceCollection?: unknown;
    };
    if (record.legacyFinalizedInvoiceCollection === true) {
      return true;
    }
    return (
      String(record.legacyFinalizedInvoiceCollection || "").toLowerCase() ===
      "true"
    );
  }
  private isPreviousBusinessDayRecord(params: {
    orderBusinessDayId?: string | null;
    invoiceBusinessDayId?: string | null;
    currentBusinessDayId?: string | null;
    finalizedAt?: Date | string | null;
  }) {
    const recordBusinessDayId =
      this.cleanText(params.orderBusinessDayId) ||
      this.cleanText(params.invoiceBusinessDayId);
    const currentBusinessDayId = this.cleanText(params.currentBusinessDayId);
    if (recordBusinessDayId && currentBusinessDayId) {
      return recordBusinessDayId !== currentBusinessDayId;
    }
    return this.isStaleFinalizedInvoice(params.finalizedAt);
  }

  private assertNotStaleFinalizedInvoiceForPosSettlement(params: {
    invoiceCode?: string | null;
    finalizedAt?: Date | string | null;
    orderNumber?: number | string | null;
    orderBusinessDayId?: string | null;
    invoiceBusinessDayId?: string | null;
    currentBusinessDayId?: string | null;
    action: "finalize" | "settle";
  }) {
    if (!this.isPreviousBusinessDayRecord(params)) {
      return;
    }
    const orderLabel =
      params.orderNumber !== null && params.orderNumber !== undefined
        ? `Order ${params.orderNumber}`
        : "This order";
    const invoiceLabel = params.invoiceCode
      ? `final tax invoice ${params.invoiceCode}`
      : "an old finalized tax invoice";
    const actionLabel =
      params.action === "finalize"
        ? "finalize again"
        : "settle from POS billing";
    throw new BadRequestException(
      `${orderLabel} already has ${invoiceLabel} from a previous business day. Do not ${actionLabel} or create a new POS payment/credit ledger entry for an old invoice. Use invoice reprint/copy, Ledger credit collection, Credit Note, or Sales Return workflow.`,
    );
  }
  private fiscalPaymentModeFromParts(
    parts: Array<{ method: PaymentMethod }>,
  ): FiscalInvoicePaymentMode {
    const uniqueMethods = [...new Set(parts.map((part) => part.method))];
    if (uniqueMethods.length !== 1) return FiscalInvoicePaymentMode.OTHER;
    const method = uniqueMethods[0];
    if (method === PaymentMethod.Cash) return FiscalInvoicePaymentMode.CASH;
    if (method === PaymentMethod.Cheque) return FiscalInvoicePaymentMode.CHEQUE;
    if (method === PaymentMethod.Credit) return FiscalInvoicePaymentMode.CREDIT;
    return FiscalInvoicePaymentMode.OTHER;
  }

  private normalizeRequestedFiscalPaymentMode(value: unknown) {
    const normalized = String(value ?? '')
      .trim()
      .replace(/[\s_-]+/g, ' ')
      .toUpperCase();
    if (normalized === 'CASH') return FiscalInvoicePaymentMode.CASH;
    if (normalized === 'CHEQUE' || normalized === 'CHECK') return FiscalInvoicePaymentMode.CHEQUE;
    if (normalized === 'CREDIT') return FiscalInvoicePaymentMode.CREDIT;
    return FiscalInvoicePaymentMode.OTHER;
  }

  private assertSettlementMatchesFiscalPaymentMode(params: {
    invoiceMode: FiscalInvoicePaymentMode;
    parts: Array<{ method: PaymentMethod }>;
    invoiceCode?: string | null;
  }) {
    const settlementMode = this.fiscalPaymentModeFromParts(params.parts);
    if (params.invoiceMode === settlementMode) return;
    throw new BadRequestException({
      code: 'FISCAL_PAYMENT_MODE_MISMATCH',
      message:
        `Settlement payment mode does not match the immutable payment mode on final tax invoice ${params.invoiceCode || ''}. Use the same fiscal payment mode or issue the invoice with the correct mode before settlement.`,
      invoicePaymentMode: params.invoiceMode,
      settlementPaymentMode: settlementMode,
    });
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
    if (!item || typeof item !== "object") return false;
    const record = item as Record<string, unknown>;
    const status = String(record.status || "").toUpperCase();
    return !(
      status.includes("PENDING") ||
      status.includes("DRAFT") ||
      status.includes("UNPLACED") ||
      status.includes("CANCEL") ||
      status.includes("VOID") ||
      status.includes("RETURN") ||
      status.includes("REFUND")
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
  private normalizeOrderPaymentParts(
    parts: PayOrderPartDto[] | undefined,
  ): NormalizedOrderPaymentPart[] {
    if (!Array.isArray(parts) || parts.length === 0) {
      throw new BadRequestException("At least one payment part is required");
    }

    return parts.map((part, index) => {
      const method = this.normalizePaymentMethod(part.method);
      const requestedChannel = this.normalizePaymentChannel(
        (part as PayOrderPartDto).channel,
      );
      const amount = this.parseMoney(
        part.amount,
        `Payment part ${index + 1} amount`,
        { allowZero: false },
      );
      const referenceNumber = this.cleanText(part.referenceNumber);
      const provider = this.cleanText(part.provider);
      const acceptanceProfileId = this.cleanText(
        (part as PayOrderPartDto).acceptanceProfileId,
      );
      const merchantReference = this.cleanText(
        (part as PayOrderPartDto).merchantReference,
      );
      const terminalReference = this.cleanText(
        (part as PayOrderPartDto).terminalReference,
      );
      const bankName = this.cleanText(part.bankName);
      const bankAccountId = this.cleanText(
        (part as PayOrderPartDto).bankAccountId,
      );
      const chequeDate = this.parseChequeDate(
        (part as PayOrderPartDto).chequeDate,
      );
      const chequeBranchName = this.cleanText(
        (part as PayOrderPartDto).chequeBranchName,
      );
      const ledgerAccountId = this.cleanText(
        (part as any).ledgerAccountId ?? (part as any).accountId,
      );
      const note = this.cleanText((part as any).note);

      this.assertCanonicalPaymentWriteEnabled(method);

      this.assertPaymentMethodChannelContract(
        method,
        requestedChannel,
        {
          referenceNumber,
          acceptanceProfileId,
          bankName,
          bankAccountId,
          chequeDate,
          chequeBranchName,
        },
      );

      if (method === PaymentMethod.Card && !referenceNumber) {
        throw new BadRequestException(
          "Card payment reference number is required",
        );
      }

      if (method === PaymentMethod.Credit && !ledgerAccountId) {
        throw new BadRequestException(
          "Credit payment requires a ledger account",
        );
      }

      const canonical = canonicalPaymentSemantics(
        method,
        requestedChannel,
      );

      return {
        method,
        channel: canonical.channel,
        amount,
        referenceNumber,
        provider,
        acceptanceProfileId,
        merchantReference,
        terminalReference,
        bankName,
        bankAccountId,
        chequeDate,
        chequeBranchName,
        ledgerAccountId,
        note,
      };
    });
  }

  private applyCashChangeRule(
    parts: NormalizedOrderPaymentPart[],
    payableAmount: number,
  ): {
    appliedParts: NormalizedOrderPaymentPart[];
    totalReceived: number;
    changeReturn: number;
  } {
    const payableMinor = this.toMinorUnits(payableAmount);
    const totalCoveredMinor = parts.reduce(
      (sum, part) => sum + this.toMinorUnits(part.amount),
      0,
    );
    if (totalCoveredMinor < payableMinor) {
      const shortage = this.fromMinorUnits(payableMinor - totalCoveredMinor);
      throw new BadRequestException(
        `Payment amount is less than payable total by Rs. ${shortage.toFixed(2)}`,
      );
    }
    const changeReturnMinor = totalCoveredMinor - payableMinor;
    const changeReturn = this.fromMinorUnits(changeReturnMinor);
    const appliedParts = parts.map((part) => ({ ...part }));
    if (changeReturnMinor > 0) {
      const cashPartIndex = appliedParts.findIndex(
        (part) => part.method === PaymentMethod.Cash,
      );
      if (cashPartIndex < 0) {
        throw new BadRequestException(
          "Change return is only allowed for cash payment",
        );
      }
      const adjustedCashMinor =
        this.toMinorUnits(appliedParts[cashPartIndex].amount) -
        changeReturnMinor;
      appliedParts[cashPartIndex].amount =
        this.fromMinorUnits(adjustedCashMinor);
      if (adjustedCashMinor <= 0) {
        throw new BadRequestException(
          "Cash amount must be greater than change return",
        );
      }
    }
    const appliedTotalMinor = appliedParts.reduce(
      (sum, part) => sum + this.toMinorUnits(part.amount),
      0,
    );
    if (appliedTotalMinor !== payableMinor) {
      throw new BadRequestException(
        "Applied payment total must match payable total",
      );
    }
    const totalReceived = this.fromMinorUnits(
      parts
        .filter((part) => part.method !== PaymentMethod.Credit)
        .reduce((sum, part) => sum + this.toMinorUnits(part.amount), 0),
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
    const creditParts = parts.filter(
      (part) => part.method === PaymentMethod.Credit,
    );
    if (creditParts.length === 0) {
      return new Map<string, any>();
    }

    const accountIds = [
      ...new Set(
        creditParts.map((part) => part.ledgerAccountId).filter(Boolean),
      ),
    ] as string[];
    if (accountIds.length !== 1) {
      throw new BadRequestException(
        "A POS credit bill must be linked to exactly one governed Customer, Company, or Staff account.",
      );
    }

    const accountId = accountIds[0];
    await tx.$queryRaw(Prisma.sql`
      SELECT 1::int AS "locked"
      FROM pg_advisory_xact_lock(
        hashtext(${`SOFTZENO:POS_CREDIT_ACCOUNT:${businessId}:${accountId}`})
      )
    `);

    const accounts = await tx.ledgerAccount.findMany({
      where: {
        businessId,
        id: {
          in: accountIds,
        },
      },
    });
    const accountMap = new Map(
      accounts.map((account) => [account.id, account]),
    );

    const links = accounts.length
      ? await tx.partyLedgerIdentityLink.findMany({
          where: {
            businessId,
            ledgerAccountId: { in: accountIds },
          },
          select: {
            ledgerAccountId: true,
            identityType: true,
            sourceEntityId: true,
          },
        })
      : [];
    const linkByAccount = new Map(
      links.map((link) => [link.ledgerAccountId, link]),
    );

    const customerIds = [
      ...new Set(
        links
          .filter(
            (link) =>
              link.identityType === PartyLedgerIdentityType.CUSTOMER,
          )
          .map((link) => link.sourceEntityId),
      ),
    ];
    const staffIds = [
      ...new Set(
        links
          .filter(
            (link) =>
              link.identityType ===
              PartyLedgerIdentityType.WORKFORCE_EMPLOYEE,
          )
          .map((link) => link.sourceEntityId),
      ),
    ];

    const [customers, employees] = await Promise.all([
      customerIds.length
        ? tx.customer.findMany({
            where: {
              businessId,
              id: { in: customerIds },
              status: "ACTIVE",
              mergedIntoCustomerId: null,
            },
            select: {
              id: true,
              panOrVat: true,
            },
          })
        : Promise.resolve([]),
      staffIds.length
        ? tx.workforceEmployee.findMany({
            where: {
              businessId,
              id: { in: staffIds },
              status: "ACTIVE",
            },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);
    const activeCustomerById = new Map(
      customers.map((customer) => [customer.id, customer]),
    );
    const activeEmployeeIds = new Set(
      employees.map((employee) => employee.id),
    );

    for (const part of creditParts) {
      const currentAccountId = part.ledgerAccountId || "";
      const account = accountMap.get(currentAccountId);
      if (!account) {
        throw new NotFoundException("Credit ledger account not found");
      }
      if (
        account.type !== LedgerAccountType.Customer &&
        account.type !== LedgerAccountType.Staff
      ) {
        throw new BadRequestException(
          "POS credit is only allowed for governed Customer, Company, or Staff receivable accounts.",
        );
      }
      if (account.status !== LedgerAccountStatus.Active) {
        throw new BadRequestException("Credit ledger account must be active");
      }

      const link = linkByAccount.get(account.id);
      if (account.type === LedgerAccountType.Customer) {
        if (
          !link ||
          link.identityType !== PartyLedgerIdentityType.CUSTOMER
        ) {
          throw new BadRequestException({
            code: "CUSTOMER_CREDIT_IDENTITY_REQUIRED",
            ledgerAccountId: account.id,
            message:
              "New POS credit is blocked until this receivable account is linked to an active canonical Customer identity.",
          });
        }
        const customer = activeCustomerById.get(link.sourceEntityId);
        if (!customer) {
          throw new BadRequestException({
            code: "CUSTOMER_CREDIT_IDENTITY_INACTIVE",
            ledgerAccountId: account.id,
            message:
              "The linked Customer identity is not active. New POS credit is blocked.",
          });
        }

        const partyKind =
          account.customerReceivablePartyKind ??
          CustomerReceivablePartyKind.INDIVIDUAL;
        if (partyKind === CustomerReceivablePartyKind.COMPANY) {
          const accountPanOrVat = this.cleanText(account.panOrVat)
            .replace(/\s+/g, "")
            .toUpperCase();
          const customerPanOrVat = this.cleanText(customer.panOrVat)
            .replace(/\s+/g, "")
            .toUpperCase();
          if (
            account.taxRegistrationType === LedgerTaxRegistrationType.NONE ||
            !accountPanOrVat ||
            !customerPanOrVat ||
            accountPanOrVat !== customerPanOrVat
          ) {
            throw new BadRequestException({
              code: "COMPANY_CREDIT_TAX_IDENTITY_REQUIRED",
              ledgerAccountId: account.id,
              message:
                "Company credit requires one consistent governed PAN/VAT identity on the receivable account and linked Customer record.",
            });
          }
        }
      } else {
        if (
          !link ||
          link.identityType !==
            PartyLedgerIdentityType.WORKFORCE_EMPLOYEE
        ) {
          throw new BadRequestException({
            code: "STAFF_CREDIT_WORKFORCE_IDENTITY_REQUIRED",
            ledgerAccountId: account.id,
            message:
              "New POS Staff credit requires a canonical Workforce Employee identity. Existing Staff receivables remain administrable in Ledger.",
          });
        }
        if (!activeEmployeeIds.has(link.sourceEntityId)) {
          throw new BadRequestException({
            code: "STAFF_CREDIT_WORKFORCE_IDENTITY_INACTIVE",
            ledgerAccountId: account.id,
            message:
              "The linked Workforce Employee is not active. New POS Staff credit is blocked.",
          });
        }
      }

    }

    const account = accountMap.get(accountId);
    if (!account) {
      throw new NotFoundException("Credit ledger account not found");
    }
    const attemptedCredit = this.roundMoney(
      creditParts.reduce((sum, part) => sum + part.amount, 0),
    );
    const currentBalance = this.toNumber(account.currentBalance);
    const creditLimit = this.toNumber(account.creditLimit);
    const nextBalance = this.roundMoney(
      currentBalance + attemptedCredit,
    );
    if (creditLimit > 0 && nextBalance > creditLimit) {
      throw new BadRequestException({
        code: "POS_CREDIT_LIMIT_EXCEEDED",
        ledgerAccountId: account.id,
        accountName: account.name,
        creditLimit: this.roundMoney(creditLimit),
        currentBalance: this.roundMoney(currentBalance),
        attemptedCredit,
        availableCredit: this.roundMoney(
          Math.max(0, creditLimit - currentBalance),
        ),
        message: `Credit limit exceeded for ${account.name}`,
      });
    }

    return accountMap;
  }

  private async resolvePosCreditPartySnapshot(
    tx: Prisma.TransactionClient,
    businessId: string,
    parts: NormalizedOrderPaymentPart[],
    accountMap: Map<string, any>,
  ) {
    const creditParts = parts.filter(
      (part) => part.method === PaymentMethod.Credit,
    );
    if (creditParts.length === 0) return null;

    const accountId = this.cleanText(creditParts[0].ledgerAccountId);
    const account = accountMap.get(accountId);
    if (!account) {
      throw new NotFoundException("Credit ledger account not found");
    }

    const appliedAmount = this.roundMoney(
      creditParts.reduce((sum, part) => sum + part.amount, 0),
    );
    const link = await tx.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });
    if (!link) {
      throw new BadRequestException(
        "Credit account canonical identity is required.",
      );
    }

    const creditLimit = this.roundMoney(
      this.toNumber(account.creditLimit),
    );
    const balanceBefore = this.roundMoney(
      this.toNumber(account.currentBalance),
    );
    const availableBefore =
      creditLimit > 0
        ? this.roundMoney(Math.max(0, creditLimit - balanceBefore))
        : null;

    if (account.type === LedgerAccountType.Customer) {
      if (link.identityType !== PartyLedgerIdentityType.CUSTOMER) {
        throw new BadRequestException(
          "Customer receivable identity link is invalid.",
        );
      }
      const customer = await tx.customer.findFirst({
        where: {
          id: link.sourceEntityId,
          businessId,
          status: "ACTIVE",
          mergedIntoCustomerId: null,
        },
        select: {
          id: true,
          customerNumber: true,
          displayName: true,
          phone: true,
          panOrVat: true,
          address: true,
        },
      });
      if (!customer) {
        throw new BadRequestException(
          "Linked Customer identity is not active.",
        );
      }

      const company =
        (account.customerReceivablePartyKind ??
          CustomerReceivablePartyKind.INDIVIDUAL) ===
        CustomerReceivablePartyKind.COMPANY;
      const partyType = company
        ? PosCreditPartyType.COMPANY
        : PosCreditPartyType.CUSTOMER;

      return {
        account,
        partyType,
        partyEntityId: customer.id,
        displayName: customer.displayName,
        reference: `CUS-${String(customer.customerNumber).padStart(6, "0")}`,
        panOrVat: this.cleanText(customer.panOrVat) || null,
        creditLimit,
        balanceBefore,
        availableBefore,
        appliedAmount,
        invoiceBuyer: {
          customerType: company ? "BUSINESS" : "INDIVIDUAL",
          customerName: customer.displayName,
          customerPhone: this.cleanText(customer.phone) || undefined,
          customerAddress: this.cleanText(customer.address) || undefined,
          customerPanOrVat:
            this.cleanText(customer.panOrVat) || undefined,
        },
      };
    }

    if (
      account.type === LedgerAccountType.Staff &&
      link.identityType ===
        PartyLedgerIdentityType.WORKFORCE_EMPLOYEE
    ) {
      const employee = await tx.workforceEmployee.findFirst({
        where: {
          id: link.sourceEntityId,
          businessId,
          status: "ACTIVE",
        },
        select: {
          id: true,
          employeeNumber: true,
          fullName: true,
          statutoryPan: true,
        },
      });
      if (!employee) {
        throw new BadRequestException(
          "Linked Workforce Employee is not active.",
        );
      }
      return {
        account,
        partyType: PosCreditPartyType.STAFF,
        partyEntityId: employee.id,
        displayName: employee.fullName,
        reference: employee.employeeNumber,
        panOrVat: this.cleanText(employee.statutoryPan) || null,
        creditLimit,
        balanceBefore,
        availableBefore,
        appliedAmount,
        invoiceBuyer: null,
      };
    }

    throw new BadRequestException(
      "Credit account canonical identity is incompatible with POS credit.",
    );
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
      throw new NotFoundException("Credit ledger account not found");
    }
    if (
      account.type !== LedgerAccountType.Customer &&
      account.type !== LedgerAccountType.Staff
    ) {
      throw new BadRequestException(
        "POS credit is only allowed for governed Customer, Company, or Staff receivable accounts.",
      );
    }
    if (account.status !== LedgerAccountStatus.Active) {
      throw new BadRequestException("Credit ledger account must be active");
    }

    const identity = await tx.partyLedgerIdentityLink.findUnique({
      where: { ledgerAccountId: account.id },
    });

    if (account.type === LedgerAccountType.Customer) {
      if (
        !identity ||
        identity.identityType !== PartyLedgerIdentityType.CUSTOMER
      ) {
        throw new BadRequestException({
          code: "CUSTOMER_CREDIT_IDENTITY_REQUIRED",
          ledgerAccountId: account.id,
          message:
            "New POS credit is blocked until this receivable account is linked to the canonical Customer identity.",
        });
      }
      const activeCustomer = await tx.customer.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId: payload.businessId,
          status: "ACTIVE",
          mergedIntoCustomerId: null,
        },
        select: { id: true, panOrVat: true },
      });
      if (!activeCustomer) {
        throw new BadRequestException({
          code: "CUSTOMER_CREDIT_IDENTITY_INACTIVE",
          ledgerAccountId: account.id,
          message:
            "The linked Customer identity is not active. New POS credit is blocked.",
        });
      }

      const partyKind =
        account.customerReceivablePartyKind ??
        CustomerReceivablePartyKind.INDIVIDUAL;
      if (partyKind === CustomerReceivablePartyKind.COMPANY) {
        const accountPanOrVat = this.cleanText(account.panOrVat)
          .replace(/\s+/g, "")
          .toUpperCase();
        const customerPanOrVat = this.cleanText(activeCustomer.panOrVat)
          .replace(/\s+/g, "")
          .toUpperCase();
        if (
          account.taxRegistrationType === LedgerTaxRegistrationType.NONE ||
          !accountPanOrVat ||
          !customerPanOrVat ||
          accountPanOrVat !== customerPanOrVat
        ) {
          throw new BadRequestException({
            code: "COMPANY_CREDIT_TAX_IDENTITY_REQUIRED",
            ledgerAccountId: account.id,
            message:
              "Company credit requires one consistent governed PAN/VAT identity on the receivable account and linked Customer record.",
          });
        }
      }
    } else {
      if (
        !identity ||
        identity.identityType !==
          PartyLedgerIdentityType.WORKFORCE_EMPLOYEE
      ) {
        throw new BadRequestException({
          code: "STAFF_CREDIT_WORKFORCE_IDENTITY_REQUIRED",
          ledgerAccountId: account.id,
          message:
            "New POS Staff credit requires a canonical Workforce Employee identity.",
        });
      }
      const activeEmployee = await tx.workforceEmployee.findFirst({
        where: {
          id: identity.sourceEntityId,
          businessId: payload.businessId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (!activeEmployee) {
        throw new BadRequestException({
          code: "STAFF_CREDIT_WORKFORCE_IDENTITY_INACTIVE",
          ledgerAccountId: account.id,
          message:
            "The linked Workforce Employee is not active. New POS Staff credit is blocked.",
        });
      }
    }

    const currentBalance = this.toNumber(account.currentBalance);
    const creditLimit = this.toNumber(account.creditLimit);
    const nextBalance = this.roundMoney(currentBalance + payload.amount);
    if (creditLimit > 0 && nextBalance > creditLimit) {
      throw new BadRequestException({
        code: "POS_CREDIT_LIMIT_EXCEEDED",
        ledgerAccountId: account.id,
        accountName: account.name,
        creditLimit: this.roundMoney(creditLimit),
        currentBalance: this.roundMoney(currentBalance),
        attemptedCredit: this.roundMoney(payload.amount),
        availableCredit: this.roundMoney(
          Math.max(0, creditLimit - currentBalance),
        ),
        message: `Credit limit exceeded for ${account.name}`,
      });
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

  private isCashDrawerSupportedForTerminal(terminalType: unknown) {
    const normalized = this.cleanText(terminalType)
      .replace(/[\s-]+/g, "_")
      .toUpperCase();

    return !["KITCHEN_DISPLAY", "MANAGEMENT_STATION"].includes(normalized);
  }

  private assertCashDrawerSupportedForTerminal(
    terminal: { id: string; name?: string | null; terminalType?: unknown },
  ) {
    if (this.isCashDrawerSupportedForTerminal(terminal.terminalType)) return;

    throw new BadRequestException({
      code: "STATION_CASH_NOT_SUPPORTED",
      message: `${terminal.name || "The selected Operational Station"} is cashless and cannot open a cash drawer or accept cash payments. Switch to a cash-capable station or use a non-cash payment method.`,
      terminalId: terminal.id,
      terminalType: this.cleanText(terminal.terminalType) || null,
    });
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
      throw new NotFoundException("Cash drawer session not found");
    }
    const [cashPayments, movements] = await Promise.all([
      tx.paymentReceipt.findMany({
        where: {
          businessId,
          cashSessionId: sessionId,
          method: {
            in: [PaymentMethod.Cash, PaymentMethod.Mixed],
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
    return calculateCanonicalCashTotals({
      openingCash: session.openingCash,
      payments: cashPayments,
      movements,
    });
  }

  private async refreshOpenCashSessionTotals(
    tx: Prisma.TransactionClient,
    businessId: string,
    sessionId: string | null | undefined,
  ) {
    if (!sessionId) return;
    const session = await tx.cashSession.findFirst({
      where: {
        id: sessionId,
        businessId,
        status: CashSessionStatus.Open,
      },
      select: { id: true },
    });
    if (!session) return;
    const calculation = await this.calculateCashSessionExpected(
      tx,
      businessId,
      session.id,
    );
    await tx.cashSession.update({
      where: { id: session.id },
      data: {
        expectedCash: this.toDecimal(calculation.expectedCash),
        cashIn: this.toDecimal(calculation.cashIn),
        cashOut: this.toDecimal(calculation.cashOut),
      },
    });
  }

  // data-softzeno-payments-pagination-service
  private normalizePaymentQueryToken(value: unknown) {
    return String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "");
  }
  private paymentMethodFilter(value: unknown): PaymentMethod | undefined {
    const token = this.normalizePaymentQueryToken(value);
    if (!token || token === "all") {
      return undefined;
    }
    const values: Record<string, PaymentMethod> = {
      cash: PaymentMethod.Cash,
      qr: PaymentMethod.QR,
      card: PaymentMethod.Card,
      digitalpayment: PaymentMethod.DigitalPayment,
      banktransfer: PaymentMethod.BankTransfer,
      cheque: PaymentMethod.Cheque,
      check: PaymentMethod.Cheque,
      credit: PaymentMethod.Credit,
      mixed: PaymentMethod.Mixed,
    };
    const result = values[token];
    if (!result) {
      throw new BadRequestException("Unsupported payment method filter.");
    }
    return result;
  }
  private paymentStatusFilter(value: unknown): PaymentStatus | undefined {
    const token = this.normalizePaymentQueryToken(value);
    if (!token || token === "all") {
      return undefined;
    }
    const values: Record<string, PaymentStatus> = {
      pending: PaymentStatus.Pending,
      completed: PaymentStatus.Completed,
      voided: PaymentStatus.Voided,
      refunded: PaymentStatus.Refunded,
      partiallysettled: PaymentStatus.PartiallySettled,
      settled: PaymentStatus.Settled,
      failed: PaymentStatus.Failed,
    };
    const result = values[token];
    if (!result) {
      throw new BadRequestException("Unsupported payment status filter.");
    }
    return result;
  }
  private paymentSettlementFilter(
    value: unknown,
  ): PaymentSettlementStatus | undefined {
    const token = this.normalizePaymentQueryToken(value);
    if (!token || token === "all") {
      return undefined;
    }
    const values: Record<string, PaymentSettlementStatus> = {
      notrequired: PaymentSettlementStatus.NotRequired,
      pending: PaymentSettlementStatus.Pending,
      processing: PaymentSettlementStatus.Processing,
      partiallysettled: PaymentSettlementStatus.PartiallySettled,
      settled: PaymentSettlementStatus.Settled,
      failed: PaymentSettlementStatus.Failed,
      disputed: PaymentSettlementStatus.Disputed,
    };
    const result = values[token];
    if (!result) {
      throw new BadRequestException("Unsupported settlement status filter.");
    }
    return result;
  }
  private paymentSourceFilter(value: unknown): PaymentSource | undefined {
    const token = this.normalizePaymentQueryToken(value);
    if (!token || token === "all") {
      return undefined;
    }
    const values: Record<string, PaymentSource> = {
      posinvoice: PaymentSource.PosInvoice,
      ledgercollection: PaymentSource.LedgerCollection,
      supplierpayment: PaymentSource.SupplierPayment,
      staffsettlement: PaymentSource.StaffSettlement,
      manual: PaymentSource.Manual,
    };
    const result = values[token];
    if (!result) {
      throw new BadRequestException("Unsupported payment source filter.");
    }
    return result;
  }
  private paymentDateValue(value: unknown, label: string) {
    if (value === undefined || value === null || String(value).trim() === "") {
      return undefined;
    }
    const parsed = new Date(String(value));
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} must be a valid date.`);
    }
    return parsed;
  }
  private buildPaymentWhere(
    businessId: string,
    query: PaymentsQueryDto,
    selectedOutletId?: string,
  ): Prisma.PaymentReceiptWhereInput {
    const where: Prisma.PaymentReceiptWhereInput = {
      businessId,
    };
    const outletId = String(selectedOutletId ?? query.outletId ?? "").trim();
    if (outletId) {
      where.outletId = outletId;
    }
    const businessDayId = String(query.businessDayId ?? "").trim();
    if (businessDayId) {
      where.businessDayId = businessDayId;
    }
    const method = this.paymentMethodFilter(query.method);
    const status = this.paymentStatusFilter(query.status);
    const settlementStatus = this.paymentSettlementFilter(
      query.settlementStatus,
    );
    const source = this.paymentSourceFilter(query.source);
    if (method) {
      where.method = method;
    }
    if (status) {
      where.status = status;
    }
    if (settlementStatus) {
      where.settlementStatus = settlementStatus;
    }
    if (source) {
      where.source = source;
    }
    const from = this.paymentDateValue(query.from, "Payment from date");
    const to = this.paymentDateValue(query.to, "Payment to date");
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException(
        "Payment from date cannot be after the to date.",
      );
    }
    if (from || to) {
      where.receivedAt = {
        ...(from
          ? {
              gte: from,
            }
          : {}),
        ...(to
          ? {
              lte: to,
            }
          : {}),
      };
    }
    const search = String(query.search ?? "").trim();
    if (search) {
      where.OR = [
        {
          id: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          receiptNumber: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          sourceReference: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          accountName: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          creditPartyDisplayName: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          creditPartyReference: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          creditPartyPanOrVat: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          referenceNumber: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          provider: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          bankName: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          terminalId: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          receivedByName: {
            contains: search,
            mode: "insensitive",
          },
        },
        {
          parts: {
            some: {
              OR: [
                { referenceNumber: { contains: search, mode: "insensitive" } },
                { provider: { contains: search, mode: "insensitive" } },
                { acceptanceProfileId: { contains: search, mode: "insensitive" } },
                { merchantReference: { contains: search, mode: "insensitive" } },
                { terminalReference: { contains: search, mode: "insensitive" } },
                { bankName: { contains: search, mode: "insensitive" } },
                { chequeBranchName: { contains: search, mode: "insensitive" } },
              ],
            },
          },
        },
      ];
    }
    return where;
  }
  private paymentGroupSummary<T extends string>(
    rows: Array<
      {
        _count: {
          _all: number;
        };
        _sum: {
          amount: Prisma.Decimal | null;
        };
      } & Record<T, unknown>
    >,
    key: T,
  ) {
    return rows.reduce(
      (result, row) => {
        const label = String(row[key] ?? "Unknown");
        result[label] = {
          count: row._count._all,
          amount: this.toNumber(row._sum.amount),
        };
        return result;
      },
      {} as Record<
        string,
        {
          count: number;
          amount: number;
        }
      >,
    );
  }
  async getPayments(
    businessId: string,
    query: PaymentsQueryDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    this.assertRequestedOutletMatchesWorkContext(
      workContextOutlet.id,
      query.outletId,
    );
    const where = this.buildPaymentWhere(
      businessId,
      query,
      workContextOutlet.id,
    );
    const requestedPagination = parsePagination(query, {
      defaultPageSize: 250,
      maxPageSize: 250,
    });
    return this.prisma.$transaction(async tx => {
    const total = await tx.paymentReceipt.count({
      where,
    });
    const { page, pageSize, skip } = resolvePaginationForTotal(
      requestedPagination,
      total,
      { emptyTotalPages: 1 },
    );
    const [payments, totalRows, statusGroups] = await Promise.all([
      tx.paymentReceipt.findMany({
        where,
        include: {
          parts: true,
          refundTransactions: receiptRefundPositionSelect,
        },
        orderBy: [
          {
            receivedAt: "desc",
          },
          {
            id: "desc",
          },
        ],
        skip,
        take: pageSize,
      }),
      tx.paymentReceipt.findMany({
        where,
        select: {
          id: true, businessId: true, outletId: true, refundedAt: true,
          refundTransactions: receiptRefundPositionSelect,
          method: true,
          status: true,
          source: true,
          settlementStatus: true,
          amount: true,
          receivedAmount: true,
          changeReturn: true,
          refundedAmount: true,
          parts: {
            select: {
              id: true,
              method: true,
              amount: true,
              settlementStatus: true,
            },
          },
        },
      }),
      tx.paymentReceipt.groupBy({
        by: ["status"],
        where,
        _count: {
          _all: true,
        },
        _sum: {
          amount: true,
        },
      }),
    ]);
    const reportingTotals = summarizeCanonicalPayments(totalRows);
    const receivedAmount = totalRows.reduce(
      (sum, row) => sum + this.toNumber(row.receivedAmount),
      0,
    );
    const changeReturn = totalRows.reduce(
      (sum, row) => sum + this.toNumber(row.changeReturn),
      0,
    );
    const items = payments.map(({refundTransactions, ...payment}) => ({...this.serializePayment(payment),...receiptRefundPosition({...payment,refundTransactions})}));
    const lifetimeReceiptPosition = receiptRefundPositionSummary(totalRows);
    const pagination = buildPaginationMeta(
      { page, pageSize, total, itemCount: items.length },
      { emptyTotalPages: 1 },
    );
    return {
      /*
       * Preserve the existing frontend contract
       * until Phase 3B2 is connected.
       */
      payments: items,
      items,
      pagination,
      totals: {
        lifetimeReceiptPosition,
        recordCount: total,
        activeReceiptCount: reportingTotals.receiptCount,
        collectedReceiptCount: reportingTotals.collectedReceiptCount,
        amount: reportingTotals.total,
        outgoingAmount: reportingTotals.outgoing,
        receivedAmount,
        changeReturn,
        refundedAmount: reportingTotals.refunded,
        voidedAmount: reportingTotals.voided,
        byMethod: reportingTotals.byMethod,
        byStatus: this.paymentGroupSummary(statusGroups, "status"),
        bySettlement: reportingTotals.bySettlement,
        bySource: reportingTotals.bySource,
        reporting: {
          totalReceived: reportingTotals.collected,
          cashIn: reportingTotals.cashIn,
          cashOut: reportingTotals.cashOut,
          netCash: reportingTotals.netCash,
          legacyQrTotal: reportingTotals.qr,
          qrTotal: reportingTotals.qr,
          cardTotal: reportingTotals.card,
          digitalPaymentTotal:
            reportingTotals.byMethod[PaymentMethod.DigitalPayment]?.amount ?? 0,
          bankTransferTotal:
            reportingTotals.byMethod[PaymentMethod.BankTransfer]?.amount ?? 0,
          chequeTotal:
            reportingTotals.byMethod[PaymentMethod.Cheque]?.amount ?? 0,
          creditTracked: reportingTotals.creditTracked,
          creditCollected: reportingTotals.creditCollected,
          pendingSettlement: reportingTotals.pendingSettlement,
          supplierPaid: reportingTotals.supplierPaid,
          staffSettled: reportingTotals.staffSettled,
          refundVoidAmount: reportingTotals.refundVoidAmount,
          failedOrDisputedCount: reportingTotals.failedOrDisputedCount,
          paymentCount: reportingTotals.recordCount,
          activeReceiptCount: reportingTotals.receiptCount,
          outgoingAmount: reportingTotals.outgoing,
        },
      },
      filters: {
        search: query.search ?? null,
        method: query.method ?? null,
        status: query.status ?? null,
        settlementStatus: query.settlementStatus ?? null,
        source: query.source ?? null,
        outletId: workContextOutlet.id,
        businessDayId: query.businessDayId ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
    }, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  private paymentReceiptEffectiveAmount(payment: {
    amount?: Prisma.Decimal | number | string | null;
    status?: PaymentStatus | string | null;
    refundedAmount?: Prisma.Decimal | number | string | null;
  }) {
    const amount = Math.max(this.toNumber(payment.amount, 0), 0);
    const status = String(payment.status || '').toUpperCase();
    if (status === 'VOIDED' || status === 'FAILED') return 0;
    if (status === 'REFUNDED') {
      const refunded = Math.max(this.toNumber(payment.refundedAmount, amount), 0);
      return Math.max(amount - refunded, 0);
    }
    return amount;
  }

  private async getTakeawayAdvanceTotal(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    const advances = await tx.paymentReceipt.findMany({
      where: {
        businessId,
        orderId,
        source: PaymentSource.TakeawayAdvance,
      },
      select: {
        id: true,
        amount: true,
        status: true,
        refundedAmount: true,
      },
    });
    const total = advances.reduce(
      (sum, payment) => sum + this.paymentReceiptEffectiveAmount(payment),
      0,
    );
    return {
      advances,
      amount: this.roundMoney(total),
    };
  }

  async getFinalSettlementPreview(
    businessId: string,
    orderId: string,
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    await this.assertOrderBelongsToWorkContext(
      this.prisma,
      businessId,
      orderId,
      workContextOutlet.id,
    );
    const basePreview = await this.billingService.getOrderBillPreview(
      businessId,
      orderId,
    );

    const reservations = await this.prisma.$transaction(async (tx) => {
      const [loyalty, advancedReward] = await Promise.all([
        this.customerLoyaltyService.getReservedRedemptionForOrderInTransaction(
          tx,
          businessId,
          orderId,
        ),
        this.customerRewardsProgrammeService.getReservedEntitlementForOrderInTransaction(
          tx,
          businessId,
          orderId,
        ),
      ]);
      return { loyalty, advancedReward };
    });

    const baseDiscountAmount = this.roundMoney(
      Number(basePreview.totals.discountAmount || 0),
    );
    const loyaltyRedemptionValue = reservations.loyalty
      ? this.roundMoney(Number(reservations.loyalty.monetaryValue || 0))
      : 0;
    const advancedRewardValue = reservations.advancedReward
      ? this.roundMoney(Number(reservations.advancedReward.monetaryValue || 0))
      : 0;
    const reservedRewardDiscountAmount = this.roundMoney(
      loyaltyRedemptionValue + advancedRewardValue,
    );
    const effectiveDiscountAmount = this.roundMoney(
      baseDiscountAmount + reservedRewardDiscountAmount,
    );

    const preview =
      reservedRewardDiscountAmount > 0
        ? await this.billingService.getOrderBillPreview(
            businessId,
            orderId,
            { discountAmount: effectiveDiscountAmount },
          )
        : basePreview;

    const advanceSummary = await this.prisma.$transaction((tx) =>
      this.getTakeawayAdvanceTotal(tx, businessId, orderId),
    );
    const previewCustomerPayable = this.roundMoney(
      Number(
        (preview as any)?.totals?.customerPayableAmount ??
          (preview as any)?.totals?.grandTotal ??
          0,
      ),
    );
    const remainingAfterAdvance = Math.max(
      this.roundMoney(previewCustomerPayable - advanceSummary.amount),
      0,
    );

    return {
      ...preview,
      settlementAdjustments: {
        baseCommercialDiscountAmount: baseDiscountAmount.toFixed(2),
        loyaltyRedemptionAmount: loyaltyRedemptionValue.toFixed(2),
        advancedRewardAmount: advancedRewardValue.toFixed(2),
        reservedRewardDiscountAmount:
          reservedRewardDiscountAmount.toFixed(2),
        effectiveDiscountAmount: effectiveDiscountAmount.toFixed(2),
        takeawayAdvanceCollectedAmount: advanceSummary.amount.toFixed(2),
        remainingAfterAdvanceAmount: remainingAfterAdvance.toFixed(2),
      },
    };
  }

  private async finalizeBillInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    orderId: string,
    body: Record<string, unknown> | FinalizeAndSettleOrderDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      tx,
      businessId,
      selectedOutletId,
    );
    this.assertRequestedOutletMatchesWorkContext(
      workContextOutlet.id,
      body.outletId,
    );
    // Serialize with order cancellation and other lifecycle writers.
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
    await this.assertOrderBelongsToWorkContext(
      tx,
      businessId,
      orderId,
      workContextOutlet.id,
    );
    const activeContext = await this.resolveCashContext(
      tx,
      businessId,
      workContextOutlet.id,
      this.cleanText(body.terminalId),
      true,
    );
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
      if (billedOrder.status === OrderStatus.CANCELLED) {
        throw new BadRequestException("Cancelled orders cannot be finalized");
      }
      this.assertNotStaleFinalizedInvoiceForPosSettlement({
        invoiceCode: existingInvoice.invoiceCode,
        finalizedAt: existingInvoice.finalizedAt,
        orderNumber: billedOrder.orderNumber ?? null,
        orderBusinessDayId: billedOrder.businessDayId,
        invoiceBusinessDayId: existingInvoice.businessDayId,
        currentBusinessDayId: activeContext.businessDay?.id,
        action: "finalize",
      });
      return {
        order: billedOrder,
        invoice: existingInvoice,
        alreadyFinalized: true,
      };
    }
    const activeLoyaltyRedemption =
      await this.customerLoyaltyService.getReservedRedemptionForOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
    const activeAdvancedReward =
      await this.customerRewardsProgrammeService.getReservedEntitlementForOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
    const billedOrder = await this.ordersService.billOrderInTransaction(
      tx,
      businessId,
      orderId,
    );
    const takeawayAdvanceSummary = billedOrder.tableId
      ? { amount: 0, advances: [] as Array<{ id: string }> }
      : await this.getTakeawayAdvanceTotal(tx, businessId, orderId);
    const invoiceOptions: FinalizeBillInvoiceOptions = {};
    if (body.discountPercent !== undefined && body.discountPercent !== null) {
      invoiceOptions.discountPercent = Number(body.discountPercent);
    }
    if (body.discountAmount !== undefined && body.discountAmount !== null) {
      invoiceOptions.discountAmount = Number(body.discountAmount);
    }
    const baseDiscountAmount = this.roundMoney(
      Number(
        invoiceOptions.discountAmount ??
          (billedOrder as { discountAmount?: unknown }).discountAmount ??
          0,
      ) || 0,
    );
    const loyaltyRedemptionValue = activeLoyaltyRedemption
      ? this.roundMoney(Number(activeLoyaltyRedemption.monetaryValue || 0))
      : 0;
    const advancedRewardValue = activeAdvancedReward
      ? this.roundMoney(Number(activeAdvancedReward.monetaryValue || 0))
      : 0;
    if (activeLoyaltyRedemption || activeAdvancedReward) {
      invoiceOptions.discountAmount = this.roundMoney(
        baseDiscountAmount + loyaltyRedemptionValue + advancedRewardValue,
      );
      // Rewards are committed as a monetary fiscal discount. Once reward value is
      // added, clear the percentage input so BillingService has one unambiguous
      // authoritative discount amount instead of silently preferring the old
      // percentage and dropping the reserved reward value.
      invoiceOptions.discountPercent = undefined;
    }
    const cleanInvoiceText = (value: unknown, maxLength: number) => {
      if (value === undefined || value === null) return "";
      return String(value).trim().slice(0, maxLength);
    };
    const requestedCustomerType = cleanInvoiceText(
      body.customerType,
      20,
    ).toUpperCase();
    if (
      requestedCustomerType === "WALK_IN" ||
      requestedCustomerType === "INDIVIDUAL" ||
      requestedCustomerType === "BUSINESS"
    ) {
      invoiceOptions.customerType = requestedCustomerType;
    }
    const customerName = cleanInvoiceText(body.customerName, 160);
    if (customerName) {
      invoiceOptions.customerName = customerName;
    }
    const customerPhone = cleanInvoiceText(body.customerPhone, 40);
    if (customerPhone) {
      invoiceOptions.customerPhone = customerPhone;
    }
    const customerAddress = cleanInvoiceText(body.customerAddress, 220);
    if (customerAddress) {
      invoiceOptions.customerAddress = customerAddress;
    }
    const customerPanOrVat = cleanInvoiceText(
      body.customerPanOrVat,
      20,
    ).replace(/\D/g, "");
    if (customerPanOrVat) {
      invoiceOptions.customerPanOrVat = customerPanOrVat;
    }
    const isAtomicFinalizeAndSettle = Array.isArray(
      (body as { parts?: unknown }).parts,
    );
    const requestedPaymentMode =
      (body as Record<string, unknown>).paymentMode;

    // LANE-A BIR1-R1: a standalone Final Invoice is payment-independent.
    // The invoice is finalized first and the actual tender is chosen later in
    // Settle Bill. Only the atomic finalize-and-settle path may snapshot the
    // known tender family because settlement is committed in the same DB transaction.
    invoiceOptions.paymentMode =
      isAtomicFinalizeAndSettle && requestedPaymentMode !== undefined
        ? this.normalizeRequestedFiscalPaymentMode(requestedPaymentMode)
        : FiscalInvoicePaymentMode.OTHER;
    const invoiceResult =
      await this.billingService.createFinalTaxInvoiceInTransaction(
        tx,
        businessId,
        userId,
        orderId,
        invoiceOptions,
      );

    let finalizedOrder: any = billedOrder;
    if (takeawayAdvanceSummary.amount > 0) {
      const invoicePayable = this.roundMoney(
        Number(
          invoiceResult.invoice.customerPayableAmount ??
            invoiceResult.invoice.grandTotal ??
            0,
        ),
      );
      if (takeawayAdvanceSummary.amount - invoicePayable > 0.009) {
        throw new BadRequestException({
          code: "TAKEAWAY_ADVANCE_EXCEEDS_FINAL_INVOICE",
          message:
            "Collected Take-away advance is greater than the final customer-payable amount. Refund or void the excess advance before finalizing the Tax Invoice; SoftZeno will not create a negative balance or silently convert the excess into another authority.",
          advanceCollectedAmount: takeawayAdvanceSummary.amount,
          finalCustomerPayableAmount: invoicePayable,
          excessAdvanceAmount: this.roundMoney(
            takeawayAdvanceSummary.amount - invoicePayable,
          ),
        });
      }
      await tx.paymentReceipt.updateMany({
        where: {
          businessId,
          orderId,
          source: PaymentSource.TakeawayAdvance,
          taxInvoiceId: null,
        },
        data: { taxInvoiceId: invoiceResult.invoice.id },
      });
      if (invoicePayable > 0 && takeawayAdvanceSummary.amount + 0.009 >= invoicePayable) {
        finalizedOrder = await this.ordersService.settleBilledOrderInTransaction(
          tx,
          businessId,
          orderId,
        );
      }
    }

    let loyaltyRedemption: Record<string, unknown> | null = null;
    if (activeLoyaltyRedemption) {
      const expectedDiscount = this.roundMoney(
        baseDiscountAmount + loyaltyRedemptionValue + advancedRewardValue,
      );
      const actualDiscount = this.roundMoney(
        Number(invoiceResult.invoice.discountAmount || 0),
      );
      if (Math.abs(expectedDiscount - actualDiscount) > 0.009) {
        throw new BadRequestException({
          code: "LOYALTY_REDEMPTION_DISCOUNT_MISMATCH",
          expectedDiscount,
          actualDiscount,
          redemptionValue: loyaltyRedemptionValue,
          message:
            "The reserved loyalty value could not be applied exactly to the fiscal invoice. No final invoice was issued.",
        });
      }

      const committed =
        await this.customerLoyaltyService.commitRedemptionInTransaction(
          tx,
          businessId,
          userId,
          activeLoyaltyRedemption.id,
          invoiceResult.invoice.id,
        );
      loyaltyRedemption = {
        id: activeLoyaltyRedemption.id,
        points: activeLoyaltyRedemption.points,
        monetaryValue: loyaltyRedemptionValue,
        committed: true,
        idempotent: Boolean(
          (committed as { idempotent?: boolean }).idempotent,
        ),
      };
    }

    let advancedRewardRedemption: Record<string, unknown> | null = null;
    if (activeAdvancedReward) {
      const expectedDiscount = this.roundMoney(
        baseDiscountAmount + loyaltyRedemptionValue + advancedRewardValue,
      );
      const actualDiscount = this.roundMoney(
        Number(invoiceResult.invoice.discountAmount || 0),
      );
      if (Math.abs(expectedDiscount - actualDiscount) > 0.009) {
        throw new BadRequestException({
          code: "ADVANCED_REWARD_DISCOUNT_MISMATCH",
          expectedDiscount,
          actualDiscount,
          rewardValue: advancedRewardValue,
          message:
            "The reserved customer reward could not be applied exactly to the fiscal invoice. No final invoice was issued.",
        });
      }

      const committed =
        await this.customerRewardsProgrammeService.commitEntitlementInTransaction(
          tx,
          businessId,
          userId,
          activeAdvancedReward.id,
          invoiceResult.invoice.id,
        );

      advancedRewardRedemption = {
        id: activeAdvancedReward.id,
        benefitType: activeAdvancedReward.benefitType,
        monetaryValue: advancedRewardValue,
        committed: true,
        idempotent: Boolean(
          (committed as { idempotent?: boolean }).idempotent,
        ),
      };
    }

    return {
      order: finalizedOrder,
      invoice: invoiceResult.invoice,
      alreadyFinalized: false,
      loyaltyRedemption,
      advancedRewardRedemption,
    };
  }

  async finalizeBill(
    businessId: string,
    userId: string,
    orderId: string,
    body: Record<string, unknown> = {},
    selectedOutletId?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await this.acquireOutletPostingLock(
        tx,
        businessId,
        selectedOutletId,
        body.outletId,
      );
      return this.finalizeBillInTransaction(
        tx,
        businessId,
        userId,
        orderId,
        body,
        selectedOutletId,
      );
    });
    // softzeno-finance-c9a4-finalized-invoice-bridge
    await this.financeBridge.captureTaxInvoice(
      businessId,
      result.invoice.id,
      {
        actorUserId: userId,
        reason: result.alreadyFinalized
          ? "POS finalized invoice bridge reconciliation"
          : "POS final fiscal invoice committed",
      },
    );

    const takeawayAdvancePayments = await this.prisma.paymentReceipt.findMany({
      where: {
        businessId,
        orderId,
        taxInvoiceId: result.invoice.id,
        source: PaymentSource.TakeawayAdvance,
      },
      select: { id: true },
    });
    for (const advance of takeawayAdvancePayments) {
      await this.financeBridge.capturePaymentReceipt(
        businessId,
        advance.id,
        {
          actorUserId: userId,
          reason: result.alreadyFinalized
            ? "Take-away advance application Finance reconciliation"
            : "Take-away advance applied to final tax invoice",
        },
      );
    }

    return result;
  }

  private buildRequestedSettlementIntent(params: {
    appliedParts: NormalizedOrderPaymentPart[];
    payableAmount: number;
    totalReceived: number;
    changeReturn: number;
    outletId?: string;
    terminalId?: string;
  }) {
    const creditAccountIds = [
      ...new Set(
        params.appliedParts
          .filter((part) => part.method === PaymentMethod.Credit)
          .map((part) => this.cleanText(part.ledgerAccountId))
          .filter(Boolean),
      ),
    ];

    return buildPosSettlementIntent({
      payableMinor: this.toMinorUnits(params.payableAmount),
      totalReceivedMinor: this.toMinorUnits(params.totalReceived),
      changeReturnMinor: this.toMinorUnits(params.changeReturn),
      requestedOutletId: this.cleanText(params.outletId) || null,
      requestedTerminalId: this.cleanText(params.terminalId) || null,
      creditAccountId:
        creditAccountIds.length === 1 ? creditAccountIds[0] : null,
      parts: params.appliedParts.map((part) => ({
        method: part.method,
        channel: part.channel,
        amountMinor: this.toMinorUnits(part.amount),
        referenceNumber: part.referenceNumber || null,
        provider: part.provider || null,
        acceptanceProfileId: part.acceptanceProfileId || null,
        merchantReference: part.merchantReference || null,
        terminalReference: part.terminalReference || null,
        bankName: part.bankName || null,
        bankAccountId: part.bankAccountId || null,
        chequeDate: part.chequeDate ? part.chequeDate.toISOString() : null,
        chequeBranchName: part.chequeBranchName || null,
        ledgerAccountId:
          part.method === PaymentMethod.Credit
            ? this.cleanText(part.ledgerAccountId) || null
            : null,
      })),
    });
  }

  private buildExistingSettlementIntent(payment: any) {
    const existingCreditAccountId =
      this.cleanText(payment.accountId) || null;

    return buildPosSettlementIntent({
      payableMinor: this.toMinorUnits(payment.amount ?? 0),
      totalReceivedMinor: this.toMinorUnits(
        payment.receivedAmount ?? payment.amount ?? 0,
      ),
      changeReturnMinor: this.toMinorUnits(
        payment.changeReturn ?? 0,
      ),
      requestedOutletId: this.cleanText(payment.outletId) || null,
      requestedTerminalId: this.cleanText(payment.terminalId) || null,
      creditAccountId: existingCreditAccountId,
      parts: Array.isArray(payment.parts)
        ? payment.parts.map((part: any) => {
            const method = part.method as PaymentMethod;
            const canonical = canonicalPaymentSemantics(
              method,
              (part.channel as PaymentChannel | null | undefined) ??
                null,
            );
            return {
              method,
              channel: canonical.channel,
              amountMinor: this.toMinorUnits(part.amount ?? 0),
              referenceNumber:
                this.cleanText(part.referenceNumber) || null,
              provider: this.cleanText(part.provider) || null,
              acceptanceProfileId:
                this.cleanText(part.acceptanceProfileId) || null,
              merchantReference:
                this.cleanText(part.merchantReference) || null,
              terminalReference:
                this.cleanText(part.terminalReference) || null,
              bankName: this.cleanText(part.bankName) || null,
              bankAccountId:
                this.cleanText(part.bankAccountId) || null,
              chequeDate: part.chequeDate
                ? new Date(part.chequeDate).toISOString()
                : null,
              chequeBranchName:
                this.cleanText(part.chequeBranchName) || null,
              ledgerAccountId:
                method === PaymentMethod.Credit
                  ? existingCreditAccountId
                  : null,
            };
          })
        : [],
    });
  }

  private async settleBillInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    userName: string,
    orderId: string,
    body: PayOrderDto,
    normalizedParts: NormalizedOrderPaymentPart[],
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      tx,
      businessId,
      selectedOutletId,
    );
    this.assertRequestedOutletMatchesWorkContext(
      workContextOutlet.id,
      body.outletId,
    );
    await this.assertOrderBelongsToWorkContext(
      tx,
      businessId,
      orderId,
      workContextOutlet.id,
    );
    await tx.$queryRaw(Prisma.sql`
      SELECT 1::int AS "locked"
      FROM pg_advisory_xact_lock(
        hashtext(${`SOFTZENO:POS_SETTLEMENT:${businessId}:${orderId}`})
      )
    `);

    // Serialize with order cancellation and other lifecycle writers.
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "Order"
      WHERE "id" = ${orderId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
    await this.assertOrderBelongsToWorkContext(tx, businessId, orderId, workContextOutlet.id);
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
      throw new NotFoundException("Order not found");
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException("Cancelled orders cannot be settled");
    }
    if (!order.taxInvoice) {
      throw new BadRequestException(
        "Final tax invoice not found for this order",
      );
    }
    const takeawayAdvanceSummary = order.tableId
      ? { amount: 0, advances: [] as Array<{ id: string }> }
      : await this.getTakeawayAdvanceTotal(tx, businessId, orderId);
    // LANE-A BIR1-R1: OTHER is the immutable deferred/mixed fiscal family for
    // every standalone POS Final Invoice, not only Take-away. Exact tender
    // authority is preserved on PaymentReceipt / PaymentPart at settlement.
    const isDeferredPaymentInvoice =
      order.taxInvoice.paymentMode === FiscalInvoicePaymentMode.OTHER;
    if (takeawayAdvanceSummary.amount <= 0 && !isDeferredPaymentInvoice) {
      this.assertSettlementMatchesFiscalPaymentMode({
        invoiceMode: order.taxInvoice.paymentMode,
        parts: normalizedParts,
        invoiceCode: order.taxInvoice.invoiceCode,
      });
    }
    const invoicePayableAmount = this.roundMoney(
      Number(
        order.taxInvoice.customerPayableAmount ??
          order.taxInvoice.grandTotal,
      ),
    );
    const payableAmount = this.roundMoney(
      Math.max(invoicePayableAmount - takeawayAdvanceSummary.amount, 0),
    );
    if (payableAmount <= 0) {
      throw new BadRequestException({
        code: takeawayAdvanceSummary.amount > 0
          ? "TAKEAWAY_ALREADY_PAID_BY_ADVANCE"
          : "ZERO_CUSTOMER_PAYABLE_NO_PAYMENT_REQUIRED",
        message: takeawayAdvanceSummary.amount > 0
          ? "This Take-away invoice is already fully covered by collected advance payment. No duplicate settlement is allowed."
          : "This finalized invoice has no customer payment due. No Cash, E-Wallet, Card, Bank Transfer, Cheque or Credit / Account collection should be recorded.",
        invoiceId: order.taxInvoice.id,
        invoiceCode: order.taxInvoice.invoiceCode,
        advanceCollectedAmount: takeawayAdvanceSummary.amount,
      });
    }
    const settlementApplication =
      this.applyCashChangeRule(
        normalizedParts,
        payableAmount,
      );

    await this.assertCanonicalBankTransferAccounts(
      tx,
      businessId,
      settlementApplication.appliedParts,
    );

    const existingPayment = await tx.paymentReceipt.findFirst({
      where: {
        businessId,
        orderId,
        source: PaymentSource.PosInvoice,
        status: {
          notIn: [
            PaymentStatus.Voided,
            PaymentStatus.Refunded,
            PaymentStatus.Failed,
          ],
        },
      },
      include: {
        parts: true,
        printableDocuments: {
          where: {
            documentType: PrintableDocumentType.PAYMENT_RECEIPT,
          },
          orderBy: {
            printNumber: "asc",
          },
          take: 1,
          select: {
            id: true,
            documentType: true,
            documentNumber: true,
            printNumber: true,
            title: true,
            contentHash: true,
            printedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (existingPayment) {
      const requestedIntent = this.buildRequestedSettlementIntent({
        appliedParts: settlementApplication.appliedParts,
        payableAmount,
        totalReceived: settlementApplication.totalReceived,
        changeReturn: settlementApplication.changeReturn,
        outletId: workContextOutlet.id,
        terminalId: body.terminalId,
      });
      const existingIntent =
        this.buildExistingSettlementIntent(existingPayment);

      if (
        !posSettlementIntentMatches(
          existingIntent,
          requestedIntent,
        )
      ) {
        throw new BadRequestException({
          code: "POS_SETTLEMENT_ALREADY_EXISTS_CONFLICT",
          message:
            "This order already has a different active payment settlement. No duplicate payment was created.",
          paymentId: existingPayment.id,
          receiptNumber: existingPayment.receiptNumber,
        });
      }

      const archivedDocument =
        existingPayment.printableDocuments[0];

      if (!archivedDocument) {
        throw new BadRequestException({
          code: "POS_SETTLEMENT_ARCHIVE_EVIDENCE_MISSING",
          message:
            "The existing payment was found but its immutable payment receipt archive is missing. No duplicate payment was created.",
          paymentId: existingPayment.id,
          receiptNumber: existingPayment.receiptNumber,
        });
      }

      return {
        payment: this.serializePayment(existingPayment),
        document: archivedDocument,
        order,
        invoice: order.taxInvoice,
        idempotentReplay: true,
      };
    }

    if (order.status !== OrderStatus.BILLED) {
      throw new BadRequestException("Only billed orders can be settled");
    }

    const paymentContext = await this.resolveCashContext(
      tx,
      businessId,
      workContextOutlet.id,
      body.terminalId,
      true,
    );
    const isLegacyFinalizedInvoiceCollection =
      this.isLegacyFinalizedInvoiceCollection(body);
    const isPreviousBusinessDayInvoice = this.isPreviousBusinessDayRecord({
      orderBusinessDayId: order.businessDayId,
      invoiceBusinessDayId: order.taxInvoice.businessDayId,
      currentBusinessDayId: paymentContext.businessDay?.id,
      finalizedAt: order.taxInvoice.finalizedAt,
    });
    if (isLegacyFinalizedInvoiceCollection) {
      if (!isPreviousBusinessDayInvoice) {
        throw new BadRequestException(
          "Legacy finalized invoice collection is only available for previous Business Day finalized invoices.",
        );
      }
    } else {
      this.assertNotStaleFinalizedInvoiceForPosSettlement({
        invoiceCode: order.taxInvoice.invoiceCode,
        finalizedAt: order.taxInvoice.finalizedAt,
        orderNumber: order.orderNumber ?? null,
        orderBusinessDayId: order.businessDayId,
        invoiceBusinessDayId: order.taxInvoice.businessDayId,
        currentBusinessDayId: paymentContext.businessDay?.id,
        action: "settle",
      });
    }

    const creditAccountMap = await this.validateCreditPaymentParts(
      tx,
      businessId,
      normalizedParts,
    );
    const creditPartySnapshot = await this.resolvePosCreditPartySnapshot(
      tx,
      businessId,
      normalizedParts,
      creditAccountMap,
    );
    const firstCreditPart = normalizedParts.find(
      (part) => part.method === PaymentMethod.Credit,
    );
    const firstCreditAccount = firstCreditPart?.ledgerAccountId
      ? creditAccountMap.get(firstCreditPart.ledgerAccountId)
      : null;
    const hasCashComponent = normalizedParts.some(
      (part) => part.method === PaymentMethod.Cash && part.amount > 0,
    );
    if (hasCashComponent) {
      this.assertCashDrawerSupportedForTerminal(paymentContext.terminal);
    }
    const cashSession = hasCashComponent
      ? await tx.cashSession.findFirst({
          where: {
            businessId,
            outletId: paymentContext.outlet.id,
            terminalId: paymentContext.terminal.id,
            businessDayId: paymentContext.businessDay?.id,
            status: CashSessionStatus.Open,
          },
          orderBy: {
            openedAt: "desc",
          },
        })
      : null;
    if (hasCashComponent && !cashSession) {
      throw new BadRequestException({
        code: "CASH_DRAWER_NOT_OPEN",
        message: `Cash drawer closed for ${paymentContext.terminal.name}. The outlet Business Day is already open. Open this station's drawer before accepting cash, or choose a non-cash payment method.`,
        outletId: paymentContext.outlet.id,
        terminalId: paymentContext.terminal.id,
        businessDayId: paymentContext.businessDay?.id,
      });
    }
    const {
      appliedParts,
      totalReceived,
      changeReturn,
    } = settlementApplication;

    await tx.$queryRaw(Prisma.sql`
      SELECT 1::int AS "locked"
      FROM pg_advisory_xact_lock(
        hashtext(${`SOFTZENO:PAYMENT_RECEIPT_NUMBER:${businessId}`})
      )
    `);

    const receiptCount = await tx.paymentReceipt.count({
      where: {
        businessId,
      },
    });
    const receiptMethod = this.getReceiptMethod(appliedParts);
    const receiptSettlementStatus =
      this.getReceiptSettlementStatus(appliedParts);
    const payment = await tx.paymentReceipt.create({
      data: {
        businessId,
        outletId: paymentContext.outlet.id,
        businessDayId: paymentContext.businessDay?.id,
        terminalId: paymentContext.terminal.id,
        orderId,
        taxInvoiceId: order.taxInvoice.id,
        receiptNumber: this.buildPaymentReceiptNumber(receiptCount),
        source: PaymentSource.PosInvoice,
        sourceReference: String((order as any).orderNumber ?? order.id),
        accountId: firstCreditAccount?.id || undefined,
        accountName: firstCreditAccount?.name || undefined,
        creditPartyType: creditPartySnapshot?.partyType || undefined,
        creditPartyEntityId:
          creditPartySnapshot?.partyEntityId || undefined,
        creditPartyDisplayName:
          creditPartySnapshot?.displayName || undefined,
        creditPartyReference:
          creditPartySnapshot?.reference || undefined,
        creditPartyPanOrVat:
          creditPartySnapshot?.panOrVat || undefined,
        creditLimitSnapshot: creditPartySnapshot
          ? this.toDecimal(creditPartySnapshot.creditLimit)
          : undefined,
        creditBalanceBefore: creditPartySnapshot
          ? this.toDecimal(creditPartySnapshot.balanceBefore)
          : undefined,
        creditAvailableBefore:
          creditPartySnapshot?.availableBefore === null ||
          creditPartySnapshot?.availableBefore === undefined
            ? undefined
            : this.toDecimal(creditPartySnapshot.availableBefore),
        creditAppliedAmount: creditPartySnapshot
          ? this.toDecimal(creditPartySnapshot.appliedAmount)
          : undefined,
        method: receiptMethod,
        amount: this.toDecimal(payableAmount),
        receivedAmount: this.toDecimal(totalReceived),
        changeReturn: this.toDecimal(changeReturn),
        referenceNumber:
          appliedParts.find((part) => part.referenceNumber)
            ?.referenceNumber || undefined,
        provider:
          appliedParts.find((part) => part.provider)?.provider || undefined,
        bankName:
          appliedParts.find((part) => part.bankName)?.bankName || undefined,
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
            channel: part.channel || undefined,
            amount: this.toDecimal(part.amount),
            referenceNumber: part.referenceNumber || undefined,
            provider: part.provider || undefined,
            acceptanceProfileId: part.acceptanceProfileId || undefined,
            merchantReference: part.merchantReference || undefined,
            terminalReference: part.terminalReference || undefined,
            bankName: part.bankName || undefined,
            bankAccountId: part.bankAccountId || undefined,
            chequeDate: part.chequeDate || undefined,
            chequeBranchName: part.chequeBranchName || undefined,
            settlementStatus: this.getPartSettlementStatus(part.method),
          })),
        },
      },
      include: {
        parts: true,
      },
    });
    for (const part of appliedParts.filter(
      (row) => row.method === PaymentMethod.Credit,
    )) {
      await this.createPosCreditSaleLedgerEntry(tx, {
        businessId,
        userId,
        userName,
        accountId: part.ledgerAccountId || "",
        amount: part.amount,
        paymentReceiptId: payment.id,
        taxInvoiceId: order.taxInvoice.id,
        invoiceCode: order.taxInvoice.invoiceCode,
        orderId,
        note: part.note || this.cleanText(body.note) || undefined,
      });
    }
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
    const archivedDocument = await this.archivePaymentReceiptDocument(tx, {
      businessId,
      userId,
      userName,
      order,
      invoice: order.taxInvoice,
      payment,
    });
    const settledOrder =
      await this.ordersService.settleBilledOrderInTransaction(
        tx,
        businessId,
        orderId,
      );
    await this.createAuditLog(tx, {
      businessId,
      outletId: paymentContext.outlet.id,
      userId,
      userName,
      action: PaymentAuditAction.PaymentCreated,
      entityType: "PaymentReceipt",
      entityId: payment.id,
      afterData: {
        orderId,
        invoiceId: order.taxInvoice.id,
        invoiceCode: order.taxInvoice.invoiceCode,
        receiptNumber: payment.receiptNumber,
        documentId: archivedDocument.id,
        amount: payableAmount,
        totalReceived,
        changeReturn,
        method: receiptMethod,
        settlementStatus: receiptSettlementStatus,
        creditAccountId: firstCreditAccount?.id ?? null,
        creditAccountName: firstCreditAccount?.name ?? null,
        creditPartyType: creditPartySnapshot?.partyType ?? null,
        creditPartyEntityId: creditPartySnapshot?.partyEntityId ?? null,
        creditPartyReference: creditPartySnapshot?.reference ?? null,
        creditLimitSnapshot: creditPartySnapshot?.creditLimit ?? null,
        creditBalanceBefore: creditPartySnapshot?.balanceBefore ?? null,
        creditAvailableBefore: creditPartySnapshot?.availableBefore ?? null,
        creditAppliedAmount: creditPartySnapshot?.appliedAmount ?? null,
        legacyFinalizedInvoiceCollection: isLegacyFinalizedInvoiceCollection,
      },
    });
    return {
      payment: this.serializePayment(payment),
      document: archivedDocument,
      order: settledOrder,
      invoice: order.taxInvoice,
      idempotentReplay: false,
    };
  }

  private async completeSettlementPostCommit(
    businessId: string,
    userId: string,
    userName: string,
    result: any,
  ) {
    await this.financeBridge.capturePaymentReceipt(
      businessId,
      result.payment.id,
      {
        actorUserId: userId,
        actorName: userName,
        reason: result.idempotentReplay
          ? "POS settlement idempotent replay reconciliation"
          : "POS settlement committed",
      },
    );

    // CRM-R2: Optional post-settlement CRM enrichment must never be required
    // for an already committed payment. This check runs after finance capture.
    // Existing reserved discounts are reconciled in the atomic invoice path
    // above and MUST NOT be bypassed by this optional-enrichment gate.
    try {
      const settledOutletId = String(
        (result.order as { outletId?: string | null } | null)?.outletId ??
        (result.invoice as { outletId?: string | null } | null)?.outletId ??
        "",
      ).trim();
      await this.subscriptionPolicy.assertModuleOperationalAccess(
        businessId,
        PlatformModuleKey.CUSTOMER_CRM,
        settledOutletId || null,
      );
    } catch {
      return {
        ...result,
        loyalty: {
          attempted: false,
          posted: false,
          reason: "CRM module inactive or unavailable; loyalty earning skipped.",
        },
        rewards: {
          attempted: false,
          evaluated: false,
          reason: "CRM module inactive or unavailable; reward evaluation skipped.",
        },
      };
    }

    let loyalty: Record<string, unknown> = {
      attempted: false,
      posted: false,
      reason: "No active loyalty programme or canonical customer was linked.",
    };

    try {
      const program = await this.customerLoyaltyService.getProgram(
        businessId,
        userId,
      );
      const canonicalCustomerId = String(
        (result.order as { customerId?: string | null } | null)?.customerId || "",
      ).trim();

      if (program.isActive && canonicalCustomerId && result.invoice?.id) {
        const award = await this.customerLoyaltyService.awardInvoice(
          businessId,
          userId,
          result.invoice.id,
        );
        loyalty = {
          ...award,
          attempted: true,
          posted: Boolean((award as { posted?: boolean }).posted),
        };
      } else {
        loyalty = {
          attempted: false,
          posted: false,
          programActive: Boolean(program.isActive),
          customerLinked: Boolean(canonicalCustomerId),
          reason: !program.isActive
            ? "Loyalty programme is disabled."
            : "No canonical customer is linked to this order.",
        };
      }
    } catch (error) {
      loyalty = {
        attempted: true,
        posted: false,
        warning: error instanceof Error ? error.message : "Loyalty posting could not be completed.",
      };
    }

    let rewards: Record<string, unknown> = {
      attempted: false,
      evaluated: false,
      reason: "No canonical customer is linked to this settlement.",
    };

    try {
      const canonicalCustomerId = String(
        (result.order as { customerId?: string | null } | null)?.customerId || "",
      ).trim();

      if (canonicalCustomerId && result.invoice?.id) {
        const evaluated =
          await this.customerRewardsProgrammeService.evaluateSettledInvoice(
            businessId,
            userId,
            result.invoice.id,
          );
        rewards = {
          ...evaluated,
          attempted: true,
        };
      }
    } catch (error) {
      rewards = {
        attempted: true,
        evaluated: false,
        warning:
          error instanceof Error
            ? error.message
            : "Advanced reward evaluation could not be completed.",
      };
    }

    return {
      ...result,
      loyalty,
      rewards,
    };
  }

  async collectTakeawayAdvance(
    businessId: string,
    userId: string,
    orderId: string,
    body: PayOrderDto,
    selectedOutletId?: string,
  ) {
    const userName = await this.getUserName(userId);
    const normalizedParts = this.normalizeOrderPaymentParts(body.parts);
    if (normalizedParts.some((part) => part.method === PaymentMethod.Credit)) {
      throw new BadRequestException({
        code: 'TAKEAWAY_ADVANCE_CREDIT_NOT_ALLOWED',
        message: 'Advance collection must represent money actually received. Credit / Account is not an advance payment.',
      });
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await this.acquireOutletPostingLock(
        tx,
        businessId,
        selectedOutletId,
        body.outletId,
      );
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      this.assertRequestedOutletMatchesWorkContext(
        workContextOutlet.id,
        body.outletId,
      );
      await this.assertOrderBelongsToWorkContext(
        tx,
        businessId,
        orderId,
        workContextOutlet.id,
      );
      await tx.$queryRaw(Prisma.sql`
        SELECT 1::int AS "locked"
        FROM pg_advisory_xact_lock(
          hashtext(${`SOFTZENO:TAKEAWAY_ADVANCE:${businessId}:${orderId}`})
        )
      `);

      // Serialize with order cancellation and other lifecycle writers.
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      await this.assertOrderBelongsToWorkContext(tx, businessId, orderId, workContextOutlet.id);
      const order = await tx.order.findFirst({
        where: { id: orderId, businessId },
        include: {
          taxInvoice: { select: { id: true, finalizedAt: true } },
          items: true,
        },
      });
      if (!order) throw new NotFoundException('Take-away order not found');
      if (order.tableId) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_TABLE_ORDER_INVALID',
          message: 'Advance collection from this workflow is only available for Take-away / Delivery orders.',
        });
      }
      if (order.takeawayArchivedAt) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ALREADY_ARCHIVED',
          message: 'Archived Take-away records cannot accept advance payment.',
        });
      }
      if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.COMPLETED) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_ORDER_CLOSED',
          message: 'Cancelled or Completed orders cannot accept advance payment.',
        });
      }
      if (order.taxInvoice?.finalizedAt) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_AFTER_FINAL_INVOICE_BLOCKED',
          message: 'The final tax invoice already exists. Collect the remaining balance through the normal Settle action instead of Advance.',
        });
      }

      const currentOrderValue = this.roundMoney(
        order.items
          .filter((item) => String(item.status || '').toUpperCase() !== 'CANCELLED')
          .reduce((sum, item) => sum + this.getOrderItemTotal(item), 0),
      );
      if (currentOrderValue <= 0) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_EMPTY_ORDER_BLOCKED',
          message: 'Add at least one order item before collecting an advance.',
        });
      }

      const requestedAmount = this.roundMoney(
        Number(order.takeawayAdvanceDraftAmount ?? 0),
      );
      if (requestedAmount <= 0) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_DRAFT_REQUIRED',
          message: 'Set an Advance Draft amount in Take-away Details before collecting advance payment.',
        });
      }
      const existingAdvance = await this.getTakeawayAdvanceTotal(
        tx,
        businessId,
        orderId,
      );
      const remainingAdvanceCapacity = this.roundMoney(
        Math.max(currentOrderValue - existingAdvance.amount, 0),
      );
      if (requestedAmount - remainingAdvanceCapacity > 0.009) {
        throw new BadRequestException({
          code: 'TAKEAWAY_ADVANCE_EXCEEDS_ORDER_VALUE',
          message: `Advance cannot exceed the remaining order value of Rs. ${remainingAdvanceCapacity.toFixed(2)}.`,
          currentOrderValue,
          alreadyCollectedAdvance: existingAdvance.amount,
          remainingAdvanceCapacity,
        });
      }

      const paymentContext = await this.resolveCashContext(
        tx,
        businessId,
        workContextOutlet.id,
        body.terminalId,
        true,
      );
      const settlementApplication = this.applyCashChangeRule(
        normalizedParts,
        requestedAmount,
      );
      await this.assertCanonicalBankTransferAccounts(
        tx,
        businessId,
        settlementApplication.appliedParts,
      );

      const hasCashComponent = settlementApplication.appliedParts.some(
        (part) => part.method === PaymentMethod.Cash && part.amount > 0,
      );
      if (hasCashComponent) {
        this.assertCashDrawerSupportedForTerminal(paymentContext.terminal);
      }
      const cashSession = hasCashComponent
        ? await tx.cashSession.findFirst({
            where: {
              businessId,
              outletId: paymentContext.outlet.id,
              terminalId: paymentContext.terminal.id,
              businessDayId: paymentContext.businessDay?.id,
              status: CashSessionStatus.Open,
            },
            orderBy: { openedAt: 'desc' },
          })
        : null;
      if (hasCashComponent && !cashSession) {
        throw new BadRequestException({
          code: 'CASH_DRAWER_NOT_OPEN',
          message: `Cash drawer closed for ${paymentContext.terminal.name}. Open this station's drawer before accepting cash, or choose a non-cash payment method.`,
          outletId: paymentContext.outlet.id,
          terminalId: paymentContext.terminal.id,
          businessDayId: paymentContext.businessDay?.id,
        });
      }

      await tx.$queryRaw(Prisma.sql`
        SELECT 1::int AS "locked"
        FROM pg_advisory_xact_lock(
          hashtext(${`SOFTZENO:PAYMENT_RECEIPT_NUMBER:${businessId}`})
        )
      `);
      const receiptCount = await tx.paymentReceipt.count({ where: { businessId } });
      const receiptMethod = this.getReceiptMethod(settlementApplication.appliedParts);
      const receiptSettlementStatus = this.getReceiptSettlementStatus(
        settlementApplication.appliedParts,
      );
      const receivedAmount = settlementApplication.totalReceived;

      const payment = await tx.paymentReceipt.create({
        data: {
          businessId,
          outletId: paymentContext.outlet.id,
          businessDayId: paymentContext.businessDay?.id,
          terminalId: paymentContext.terminal.id,
          orderId,
          receiptNumber: this.buildPaymentReceiptNumber(receiptCount),
          source: PaymentSource.TakeawayAdvance,
          sourceReference: `TAKEAWAY-${String(order.orderNumber ?? order.id)}`,
          method: receiptMethod,
          amount: this.toDecimal(requestedAmount),
          receivedAmount: this.toDecimal(receivedAmount),
          changeReturn: this.toDecimal(settlementApplication.changeReturn),
          referenceNumber:
            settlementApplication.appliedParts.find((part) => part.referenceNumber)?.referenceNumber || undefined,
          provider: settlementApplication.appliedParts.find((part) => part.provider)?.provider || undefined,
          bankName: settlementApplication.appliedParts.find((part) => part.bankName)?.bankName || undefined,
          status: PaymentStatus.Completed,
          settlementStatus: receiptSettlementStatus,
          receivedById: userId,
          receivedByName: userName,
          receivedAt: new Date(),
          cashSessionId: cashSession?.id,
          note: this.cleanText(body.note) || 'Take-away advance payment',
          parts: {
            create: settlementApplication.appliedParts.map((part) => ({
              method: part.method,
              channel: part.channel || undefined,
              amount: this.toDecimal(part.amount),
              referenceNumber: part.referenceNumber || undefined,
              provider: part.provider || undefined,
              acceptanceProfileId: part.acceptanceProfileId || undefined,
              merchantReference: part.merchantReference || undefined,
              terminalReference: part.terminalReference || undefined,
              bankName: part.bankName || undefined,
              bankAccountId: part.bankAccountId || undefined,
              chequeDate: part.chequeDate || undefined,
              chequeBranchName: part.chequeBranchName || undefined,
              settlementStatus: this.getPartSettlementStatus(part.method),
            })),
          },
        },
        include: { parts: true },
      });

      await tx.order.update({
        where: { id: orderId },
        data: { takeawayAdvanceDraftAmount: null },
      });
      await this.refreshOpenCashSessionTotals(
        tx,
        businessId,
        cashSession?.id || null,
      );
      await tx.orderLifecycleLog.create({
        data: {
          businessId,
          orderId,
          action: 'TAKEAWAY_ADVANCE_COLLECTED',
          reason: this.cleanText(body.note) || 'Take-away advance payment collected.',
          performedByUserId: userId || null,
          metadata: {
            paymentReceiptId: payment.id,
            receiptNumber: payment.receiptNumber,
            amount: requestedAmount,
            previousAdvanceCollected: existingAdvance.amount,
            totalAdvanceCollected: this.roundMoney(existingAdvance.amount + requestedAmount),
            currentOrderValue,
            source: 'TAKEAWAY_ADVANCE',
          },
        },
      });
      await this.createAuditLog(tx, {
        businessId,
        outletId: paymentContext.outlet.id,
        userId,
        userName,
        action: PaymentAuditAction.PaymentCreated,
        entityType: 'PaymentReceipt',
        entityId: payment.id,
        afterData: {
          orderId,
          receiptNumber: payment.receiptNumber,
          source: PaymentSource.TakeawayAdvance,
          amount: requestedAmount,
        },
      });

      return {
        payment: this.serializePayment(payment),
        advanceCollectedAmount: this.roundMoney(existingAdvance.amount + requestedAmount),
        currentOrderValue,
      };
    });

    await this.financeBridge.capturePaymentReceipt(
      businessId,
      result.payment.id,
      {
        actorUserId: userId,
        actorName: userName,
        reason: 'Take-away advance payment collected',
      },
    );
    return result;
  }

  async settleBill(
    businessId: string,
    userId: string,
    orderId: string,
    body: PayOrderDto,
    selectedOutletId?: string,
  ) {
    const userName = await this.getUserName(userId);
    const normalizedParts = this.normalizeOrderPaymentParts(body.parts);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.acquireOutletPostingLock(
        tx,
        businessId,
        selectedOutletId,
        body.outletId,
      );
      return this.settleBillInTransaction(
        tx,
        businessId,
        userId,
        userName,
        orderId,
        body,
        normalizedParts,
        selectedOutletId,
      );
    });

    return this.completeSettlementPostCommit(
      businessId,
      userId,
      userName,
      result,
    );
  }

  async finalizeAndSettleBill(
    businessId: string,
    userId: string,
    orderId: string,
    body: FinalizeAndSettleOrderDto,
    selectedOutletId?: string,
  ) {
    const userName = await this.getUserName(userId);
    const normalizedParts = this.normalizeOrderPaymentParts(body.parts);

    const combined = await this.prisma.$transaction(async (tx) => {
      await this.acquireOutletPostingLock(
        tx,
        businessId,
        selectedOutletId,
        body.outletId,
      );
      await tx.$queryRaw(Prisma.sql`
        SELECT 1::int AS "locked"
        FROM pg_advisory_xact_lock(
          hashtext(${`SOFTZENO:POS_SETTLEMENT:${businessId}:${orderId}`})
        )
      `);

      const creditAccountMap = await this.validateCreditPaymentParts(
        tx,
        businessId,
        normalizedParts,
      );
      const creditPartySnapshot = await this.resolvePosCreditPartySnapshot(
        tx,
        businessId,
        normalizedParts,
        creditAccountMap,
      );
      const authoritativeFinalizeBodyCandidate = creditPartySnapshot?.invoiceBuyer
          ? {
              ...body,
              ...creditPartySnapshot.invoiceBuyer,
            }
          : body;
      const authoritativeCustomerType =
        authoritativeFinalizeBodyCandidate.customerType;
      if (
        authoritativeCustomerType !== undefined &&
        authoritativeCustomerType !== "INDIVIDUAL" &&
        authoritativeCustomerType !== "WALK_IN" &&
        authoritativeCustomerType !== "BUSINESS"
      ) {
        throw new Error(
          "PAY1-G3 v1.0.3 authoritative customerType invariant: invalid customerType",
        );
      }
      const authoritativeFinalizeBody: FinalizeAndSettleOrderDto & {
        paymentMode?: FiscalInvoicePaymentMode;
      } = {
        ...authoritativeFinalizeBodyCandidate,
        customerType: authoritativeCustomerType,
        paymentMode: this.fiscalPaymentModeFromParts(normalizedParts),
      };

      const finalized = await this.finalizeBillInTransaction(
        tx,
        businessId,
        userId,
        orderId,
        authoritativeFinalizeBody,
        selectedOutletId,
      );

      const settlement = await this.settleBillInTransaction(
        tx,
        businessId,
        userId,
        userName,
        orderId,
        body,
        normalizedParts,
        selectedOutletId,
      );

      return {
        finalized,
        settlement,
      };
    });

    await this.financeBridge.captureTaxInvoice(
      businessId,
      combined.finalized.invoice.id,
      {
        actorUserId: userId,
        reason: combined.finalized.alreadyFinalized
          ? "POS atomic final settlement invoice bridge reconciliation"
          : "POS atomic final settlement fiscal invoice committed",
      },
    );

    const settlementResult = await this.completeSettlementPostCommit(
      businessId,
      userId,
      userName,
      combined.settlement,
    );

    return {
      ...settlementResult,
      finalization: {
        alreadyFinalized: Boolean(combined.finalized.alreadyFinalized),
        atomic: true,
      },
    };
  }

  async payOrder(
    businessId: string,
    userId: string,
    orderId: string,
    body: PayOrderDto,
    selectedOutletId?: string,
  ) {
    void businessId;
    void userId;
    void orderId;
    void body;
    void selectedOutletId;
    throw new BadRequestException(
      "Legacy payment endpoint is disabled for IRD-safe billing. Use POST /billing/orders/:orderId/finalize-and-settle for new POS sales. Use POST /billing/orders/:orderId/settle only for an already-finalized invoice.",
    );
  }

  // R1.7P3B: synchronize primary POS financial writes with Day Out.
  // Resolve outlet from the authenticated Work Context, not an untrusted body.
  // Lock before any per-order lock; existing service methods validate active
  // outlet and order ownership again inside the same transaction.
  private async acquireOutletPostingLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    selectedOutletId?: string,
    requestedOutletId?: unknown,
  ) {
    const outletId = this.requireWorkContextOutletId(selectedOutletId);
    this.assertRequestedOutletMatchesWorkContext(
      outletId,
      requestedOutletId,
    );
    await this.acquireCashTransactionLock(
      tx,
      `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${outletId}`,
    );
  }

  // Keep this advisory-lock key synchronized with BusinessDaysService.
  // All participating outlet cash/day transitions acquire this lock first.
  private async acquireCashTransactionLock(
    tx: Prisma.TransactionClient,
    lockKey: string,
  ) {
    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired" FROM advisory_lock
    `);
  }

  private async resolveCashContext(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId?: string,
    terminalId?: string,
    requireOpenBusinessDay = false,
  ) {
    const cleanOutletId = this.cleanText(outletId);
    const cleanTerminalId = this.cleanText(terminalId);
    const selectedTerminal = cleanTerminalId
      ? await tx.terminal.findFirst({
          where: {
            id: cleanTerminalId,
            businessId,
            status: TerminalStatus.ACTIVE,
          },
        })
      : null;
    if (cleanTerminalId && !selectedTerminal) {
      throw new NotFoundException({
        code: "TERMINAL_NOT_FOUND",
        message: "The selected terminal was not found or is inactive.",
        terminalId: cleanTerminalId,
      });
    }
    if (
      cleanOutletId &&
      selectedTerminal &&
      selectedTerminal.outletId !== cleanOutletId
    ) {
      throw new BadRequestException({
        code: "TERMINAL_OUTLET_MISMATCH",
        message:
          "The selected terminal does not belong to the selected outlet.",
        outletId: cleanOutletId,
        terminalId: cleanTerminalId,
      });
    }
    const outlet = selectedTerminal
      ? await tx.outlet.findFirst({
          where: {
            id: selectedTerminal.outletId,
            businessId,
            status: OutletStatus.ACTIVE,
          },
        })
      : cleanOutletId
        ? await tx.outlet.findFirst({
            where: {
              id: cleanOutletId,
              businessId,
              status: OutletStatus.ACTIVE,
            },
          })
        : await tx.outlet.findFirst({
            where: {
              businessId,
              status: OutletStatus.ACTIVE,
              isDefault: true,
            },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          });
    const resolvedOutlet =
      outlet ||
      (!cleanOutletId && !selectedTerminal
        ? await tx.outlet.findFirst({
            where: {
              businessId,
              status: OutletStatus.ACTIVE,
            },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          })
        : null);
    if (!resolvedOutlet) {
      throw new NotFoundException({
        code: "OUTLET_NOT_FOUND",
        message: "No active outlet was found for cash drawer operation.",
        outletId: cleanOutletId || undefined,
      });
    }
    const terminal =
      selectedTerminal ||
      (await tx.terminal.findFirst({
        where: {
          businessId,
          outletId: resolvedOutlet.id,
          status: TerminalStatus.ACTIVE,
          isDefault: true,
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      })) ||
      (await tx.terminal.findFirst({
        where: {
          businessId,
          outletId: resolvedOutlet.id,
          status: TerminalStatus.ACTIVE,
        },
        orderBy: [{ createdAt: "asc" }],
      }));
    if (!terminal) {
      throw new NotFoundException({
        code: "TERMINAL_NOT_FOUND",
        message: "No active terminal was found for the selected outlet.",
        outletId: resolvedOutlet.id,
      });
    }
    const businessDay = await tx.businessDay.findFirst({
      where: {
        businessId,
        outletId: resolvedOutlet.id,
        status: BusinessDayStatus.OPEN,
      },
      orderBy: {
        openedAt: "desc",
      },
    });
    if (requireOpenBusinessDay && !businessDay) {
      throw new BadRequestException({
        code: "BUSINESS_DAY_NOT_OPEN",
        message:
          "Complete Day In for this outlet before opening or using the terminal cash session.",
        outletId: resolvedOutlet.id,
        terminalId: terminal.id,
      });
    }
    return {
      outlet: resolvedOutlet,
      terminal,
      businessDay,
    };
  }

  async getCurrentCashSession(
    businessId: string,
    selectedOutletId?: string,
    terminalId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      const context = await this.resolveCashContext(
        tx,
        businessId,
        workContextOutlet.id,
        terminalId,
        false,
      );
      const session = await tx.cashSession.findFirst({
        where: {
          businessId,
          outletId: context.outlet.id,
          terminalId: context.terminal.id,
          status: CashSessionStatus.Open,
        },
        orderBy: { openedAt: "desc" },
      });
      const cashDrawerSupported =
        this.isCashDrawerSupportedForTerminal(context.terminal.terminalType);
      const drawerCapability = {
        supported: cashDrawerSupported,
        terminalType: context.terminal.terminalType,
        message: cashDrawerSupported
          ? "This Operational Station can open a cash drawer when needed."
          : "This Operational Station is cashless. Cash drawer controls are unavailable.",
      };

      if (!session) {
        return {
          outlet: context.outlet,
          terminal: context.terminal,
          businessDay: context.businessDay,
          drawerCapability,
          session: null,
          payments: [],
          movements: [],
        };
      }
      const [payments, movements, expected] = await Promise.all([
        tx.paymentReceipt.findMany({
          where: {
            businessId,
            outletId: context.outlet.id,
            cashSessionId: session.id,
          },
          include: { parts: true },
          orderBy: { receivedAt: "desc" },
        }),
        tx.cashMovement.findMany({
          where: {
            businessId,
            outletId: context.outlet.id,
            cashSessionId: session.id,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.calculateCashSessionExpected(tx, businessId, session.id),
      ]);
      return {
        outlet: context.outlet,
        terminal: context.terminal,
        businessDay: context.businessDay,
        drawerCapability,
        session: this.serializeCashSession({
          ...session,
          expectedCash: this.toDecimal(expected.expectedCash),
          cashIn: this.toDecimal(expected.cashIn),
          cashOut: this.toDecimal(expected.cashOut),
          computedExpectedCash: expected.expectedCash.toFixed(2),
          computedCashIn: expected.cashIn.toFixed(2),
          computedCashOut: expected.cashOut.toFixed(2),
          terminalName:
            session.terminalNameSnapshot || context.terminal.name || null,
          terminalCode:
            session.terminalCodeSnapshot || context.terminal.code || null,
          terminalType:
            session.terminalTypeSnapshot ||
            context.terminal.terminalType ||
            null,
          businessDate:
            session.businessDateSnapshot ||
            context.businessDay?.businessDate ||
            null,
        }),
        payments: payments.map((payment) => this.serializePayment(payment)),
        movements: movements.map((movement) =>
          this.serializeCashMovement(movement),
        ),
      };
    });
  }

  private normalizeCashSessionStatus(value: unknown) {
    const normalized = this.cleanText(value).toLowerCase();
    if (!normalized || normalized === "all") return undefined;
    if (normalized === "open") return CashSessionStatus.Open;
    if (normalized === "closed") return CashSessionStatus.Closed;
    throw new BadRequestException(
      "Cash session status must be Open, Closed, or All",
    );
  }

  private buildCashSessionWhere(
    businessId: string,
    query: CashSessionsQueryDto,
    selectedOutletId: string,
  ): Prisma.CashSessionWhereInput {
    const search = this.cleanText(query.search);
    const operator = this.cleanText(query.operator);
    const status = this.normalizeCashSessionStatus(query.status);
    const openedAt: Prisma.DateTimeFilter = {};
    if (query.from) openedAt.gte = new Date(query.from);
    if (query.to) openedAt.lte = new Date(query.to);

    return {
      businessId,
      outletId: selectedOutletId,
      ...(this.cleanText(query.terminalId)
        ? { terminalId: this.cleanText(query.terminalId) }
        : {}),
      ...(this.cleanText(query.businessDayId)
        ? { businessDayId: this.cleanText(query.businessDayId) }
        : {}),
      ...(status ? { status } : {}),
      ...(Object.keys(openedAt).length > 0 ? { openedAt } : {}),
      ...(operator
        ? {
            OR: [
              { openedByName: { contains: operator, mode: "insensitive" } },
              { closedByName: { contains: operator, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(search
        ? {
            AND: [
              {
                OR: [
                  { sessionNumber: { contains: search, mode: "insensitive" } },
                  { terminalId: { contains: search, mode: "insensitive" } },
                  { openedByName: { contains: search, mode: "insensitive" } },
                  { closedByName: { contains: search, mode: "insensitive" } },
                  { closeNote: { contains: search, mode: "insensitive" } },
                  { id: { contains: search, mode: "insensitive" } },
                ],
              },
            ],
          }
        : {}),
    };
  }

  async getCashSessions(
    businessId: string,
    query: CashSessionsQueryDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    this.assertRequestedOutletMatchesWorkContext(
      workContextOutlet.id,
      query.outletId,
    );
    const where = this.buildCashSessionWhere(
      businessId,
      query,
      workContextOutlet.id,
    );
    const requested = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const [total, aggregate, statusGroups] = await Promise.all([
      this.prisma.cashSession.count({ where }),
      this.prisma.cashSession.aggregate({
        where,
        _sum: {
          openingCash: true,
          expectedCash: true,
          countedCash: true,
          difference: true,
        },
      }),
      this.prisma.cashSession.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
    ]);
    const { page, pageSize, skip } = resolvePaginationForTotal(
      requested,
      total,
      { emptyTotalPages: 1 },
    );
    const sessions = await this.prisma.cashSession.findMany({
      where,
      orderBy: [{ openedAt: "desc" }, { id: "desc" }],
      skip,
      take: pageSize,
    });
    const terminalIds = Array.from(
      new Set(
        sessions
          .map((session) => session.terminalId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const businessDayIds = Array.from(
      new Set(
        sessions
          .map((session) => session.businessDayId)
          .filter((value): value is string => Boolean(value)),
      ),
    );
    const [terminals, businessDays] = await Promise.all([
      terminalIds.length
        ? this.prisma.terminal.findMany({
            where: {
              businessId,
              outletId: workContextOutlet.id,
              id: { in: terminalIds },
            },
            select: {
              id: true,
              name: true,
              code: true,
              terminalType: true,
            },
          })
        : Promise.resolve([]),
      businessDayIds.length
        ? this.prisma.businessDay.findMany({
            where: {
              businessId,
              outletId: workContextOutlet.id,
              id: { in: businessDayIds },
            },
            select: {
              id: true,
              businessDate: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const terminalById = new Map(
      terminals.map((terminal) => [terminal.id, terminal]),
    );
    const businessDayById = new Map(
      businessDays.map((businessDay) => [businessDay.id, businessDay]),
    );
    const items = sessions.map((session) => {
      const terminal = session.terminalId
        ? terminalById.get(session.terminalId)
        : null;
      const businessDay = session.businessDayId
        ? businessDayById.get(session.businessDayId)
        : null;
      return this.serializeCashSession({
        ...session,
        terminalName:
          session.terminalNameSnapshot || terminal?.name || null,
        terminalCode:
          session.terminalCodeSnapshot || terminal?.code || null,
        terminalType:
          session.terminalTypeSnapshot || terminal?.terminalType || null,
        businessDate:
          session.businessDateSnapshot ||
          businessDay?.businessDate ||
          null,
      });
    });
    return {
      sessions: items,
      items,
      pagination: buildPaginationMeta(
        { page, pageSize, total, itemCount: items.length },
        { emptyTotalPages: 1 },
      ),
      totals: {
        recordCount: total,
        openingCash: this.toNumber(aggregate._sum.openingCash),
        expectedCash: this.toNumber(aggregate._sum.expectedCash),
        countedCash: this.toNumber(aggregate._sum.countedCash),
        difference: this.toNumber(aggregate._sum.difference),
        byStatus: (statusGroups as Array<{
          status: CashSessionStatus;
          _count: { _all: number };
        }>).reduce<Record<string, number>>((result, row) => {
          result[String(row.status)] = row._count._all;
          return result;
        }, {}),
      },
      filters: {
        outletId: workContextOutlet.id,
        terminalId: query.terminalId ?? null,
        businessDayId: query.businessDayId ?? null,
        status: query.status ?? null,
        operator: query.operator ?? null,
        search: query.search ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
  }
  private serializeCashMovement(movement: any) {
    return {
      ...movement,
      amount: movement.amount?.toString?.() ?? String(movement.amount ?? "0"),
      createdAt:
        movement.createdAt?.toISOString?.() ?? movement.createdAt ?? null,
      updatedAt:
        movement.updatedAt?.toISOString?.() ?? movement.updatedAt ?? null,
    };
  }

  private normalizeCashMovementDirection(
    value: unknown,
  ): CashMovementDirection {
    const normalized = this.cleanText(value)
      .replace(/[\s_-]/g, "")
      .toLowerCase();
    if (normalized === "cashin") return CashMovementDirection.CashIn;
    if (normalized === "cashout") return CashMovementDirection.CashOut;
    throw new BadRequestException(
      "Cash movement direction must be Cash In or Cash Out",
    );
  }

  async getCashSessionMovements(
    businessId: string,
    sessionId: string,
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    const session = await this.prisma.cashSession.findFirst({
      where: {
        id: sessionId,
        businessId,
        outletId: workContextOutlet.id,
      },
    });
    if (!session) {
      throw new NotFoundException("Cash drawer session not found");
    }
    const [movements, terminal, businessDay] = await Promise.all([
      this.prisma.cashMovement.findMany({
        where: {
          businessId,
          outletId: workContextOutlet.id,
          cashSessionId: sessionId,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
      session.terminalId
        ? this.prisma.terminal.findFirst({
            where: {
              id: session.terminalId,
              businessId,
              outletId: workContextOutlet.id,
            },
            select: {
              id: true,
              name: true,
              code: true,
              terminalType: true,
            },
          })
        : Promise.resolve(null),
      session.businessDayId
        ? this.prisma.businessDay.findFirst({
            where: {
              id: session.businessDayId,
              businessId,
              outletId: workContextOutlet.id,
            },
            select: {
              id: true,
              businessDate: true,
            },
          })
        : Promise.resolve(null),
    ]);
    return {
      session: this.serializeCashSession({
        ...session,
        terminalName:
          session.terminalNameSnapshot || terminal?.name || null,
        terminalCode:
          session.terminalCodeSnapshot || terminal?.code || null,
        terminalType:
          session.terminalTypeSnapshot || terminal?.terminalType || null,
        businessDate:
          session.businessDateSnapshot ||
          businessDay?.businessDate ||
          null,
      }),
      movements: movements.map((movement) =>
        this.serializeCashMovement(movement),
      ),
    };
  }

  async createCashMovement(
    businessId: string,
    userId: string,
    body: CreateCashMovementDto,
    selectedOutletId?: string,
  ) {
    const direction = this.normalizeCashMovementDirection(body.direction);
    const amount = this.parseMoney(body.amount, "Cash movement amount", { allowZero: false });
    const reason = this.cleanText(body.reason);
    const counterpartyName = this.cleanText(body.counterpartyName);
    const referenceNumber = this.cleanText(body.referenceNumber);
    if (isDurableRefundCashReference(referenceNumber)) throw new BadRequestException({code:"REFUND_CASH_REFERENCE_RESERVED",message:"Refund cash references are reserved for the refund workflow."});
    const note = this.cleanText(body.note);
    const cleanCashSessionId = this.cleanText(body.cashSessionId);
    const bankAccountId = this.cleanText(body.bankAccountId);
    const idempotencyKey = this.cleanText(body.idempotencyKey);
    if (!reason) throw new BadRequestException("Cash movement reason is required");
    if (reason.toLowerCase() === "other" && !note) throw new BadRequestException("Note is required when reason is Other");

    const normalizedReason = reason.toLowerCase();
    const bankMovementType =
      normalizedReason === "bank deposit"
        ? FinanceBankMovementType.CASH_DEPOSIT
        : normalizedReason === "bank withdrawal"
          ? FinanceBankMovementType.CASH_WITHDRAWAL
          : null;

    if (bankMovementType) {
      if (!bankAccountId) throw new BadRequestException("Select a canonical Finance Bank Account for this Bank movement");
      if (!idempotencyKey) throw new BadRequestException("Bank movement idempotency key is required");
      if (
        bankMovementType === FinanceBankMovementType.CASH_DEPOSIT &&
        direction !== CashMovementDirection.CashOut
      ) throw new BadRequestException("Bank Deposit must be recorded as Cash Out");
      if (
        bankMovementType === FinanceBankMovementType.CASH_WITHDRAWAL &&
        direction !== CashMovementDirection.CashIn
      ) throw new BadRequestException("Bank Withdrawal must be recorded as Cash In");
      await this.financeBankMovements.assertCashDrawerMovementReady(businessId, bankMovementType, bankAccountId);
    } else if (bankAccountId || idempotencyKey) {
      throw new BadRequestException("Bank Account / idempotency fields are only valid for Bank Deposit or Bank Withdrawal");
    }

    const userName = await this.getUserName(userId);
    const result = await this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      this.assertRequestedOutletMatchesWorkContext(
        workContextOutlet.id,
        body.outletId,
      );
      await this.acquireCashTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${workContextOutlet.id}`,
      );
      const context = await this.resolveCashContext(
        tx,
        businessId,
        workContextOutlet.id,
        body.terminalId,
        true,
      );
      const session = await tx.cashSession.findFirst({
        where: {
          ...(cleanCashSessionId ? { id: cleanCashSessionId } : {}),
          businessId,
          outletId: context.outlet.id,
          terminalId: context.terminal.id,
          businessDayId: context.businessDay?.id,
          status: CashSessionStatus.Open,
        },
        orderBy: { openedAt: "desc" },
      });
      if (!session) throw new BadRequestException("Open a cash drawer for this outlet and terminal before recording cash movement");

      let movement = bankMovementType
        ? await tx.cashMovement.findFirst({
            where: { businessId, financeBankMovementRequestId: idempotencyKey },
          })
        : null;
      if (
        movement &&
        this.cleanText(movement.outletId) !== context.outlet.id
      ) {
        throw new BadRequestException({
          code: "CASH_MOVEMENT_IDEMPOTENCY_OUTLET_MISMATCH",
          message:
            "This cash movement idempotency key belongs to another outlet Work Context.",
        });
      }

      if (!movement) {
        const noteParts = [
          `Reason: ${reason}`,
          counterpartyName
            ? direction === CashMovementDirection.CashOut
              ? `Paid to: ${counterpartyName}`
              : `Received from: ${counterpartyName}`
            : "",
          referenceNumber ? `Reference: ${referenceNumber}` : "",
          note ? `Note: ${note}` : "",
        ].filter(Boolean);
        movement = await tx.cashMovement.create({
          data: {
            businessId,
            outletId: context.outlet.id,
            businessDayId: context.businessDay?.id,
            cashSessionId: session.id,
            direction,
            sourceReference: referenceNumber || undefined,
            amount: this.toDecimal(amount),
            note: noteParts.join(" | "),
            financeBankMovementRequestId: bankMovementType ? idempotencyKey : undefined,
            userId,
            userName,
          },
        });
      }

      const liveCash = await this.calculateCashSessionExpected(tx, businessId, session.id);
      const updatedSession = await tx.cashSession.update({
        where: { id: session.id },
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

    if (!bankMovementType || !bankAccountId || !idempotencyKey) return result;
    const financeBankMovement = await this.financeBankMovements.captureCashDrawerMovement(
      businessId,
      result.movement.id,
      bankAccountId,
      bankMovementType,
      idempotencyKey,
      {
        actorUserId: userId,
        actorName: userName,
        reason: `${reason}${referenceNumber ? ` / ${referenceNumber}` : ""}`,
      },
    );
    return {
      ...result,
      financeBankMovement: {
        id: financeBankMovement.id,
        movementNumber: financeBankMovement.movementNumber,
        status: financeBankMovement.status,
        accountingEventId: financeBankMovement.accountingEventId,
        financeJournalId: financeBankMovement.financeJournalId,
      },
    };
  }
  async voidCashMovement(
    businessId: string,
    userId: string,
    movementId: string,
    body: VoidCashMovementDto,
    selectedOutletId?: string,
  ) {
    const reason = this.cleanText(body.reason);
    if (!reason) throw new BadRequestException("Void reason is required");
    const userName = await this.getUserName(userId);
    const result = await this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      await this.acquireCashTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${workContextOutlet.id}`,
      );
      const original = await tx.cashMovement.findFirst({
        where: {
          id: movementId,
          businessId,
          outletId: workContextOutlet.id,
        },
      });
      if (!original) throw new NotFoundException("Cash movement not found in the active outlet");
      if (isDurableRefundCashReference(original.sourceReference)) throw new BadRequestException({code:"REFUND_CASH_MOVEMENT_PROTECTED",message:"A confirmed refund cash movement cannot be voided independently. Reconcile the refund through its financial workflow."});
      if (!original.cashSessionId) throw new BadRequestException("Cash movement is not linked to a cash drawer session");
      const cashSessionId = original.cashSessionId;
      const session = await tx.cashSession.findFirst({
        where: {
          id: cashSessionId,
          businessId,
          outletId: workContextOutlet.id,
        },
      });
      if (!session) throw new NotFoundException("Cash drawer session not found");
      if (session.status !== CashSessionStatus.Open) throw new BadRequestException("Only movements in an open cash drawer can be voided");
      const originalNote = this.cleanText(original.note).toLowerCase();
      if (["opening cash", "resume opening cash"].includes(originalNote)) throw new BadRequestException("Opening cash audit movements cannot be voided");
      if (originalNote.includes("void reversal for movement")) throw new BadRequestException("A void reversal movement cannot be voided");
      const existingReversal = await tx.cashMovement.findFirst({
        where: {
          businessId,
          outletId: workContextOutlet.id,
          cashSessionId,
          note: { contains: `Void reversal for movement ${original.id}` },
        },
      });
      if (existingReversal) throw new BadRequestException("This cash movement is already voided");
      const reversalDirection =
        original.direction === CashMovementDirection.CashIn
          ? CashMovementDirection.CashOut
          : CashMovementDirection.CashIn;
      const reversal = await tx.cashMovement.create({
        data: {
          businessId,
          outletId: original.outletId ?? undefined,
          businessDayId: original.businessDayId ?? undefined,
          cashSessionId,
          direction: reversalDirection,
          sourceReference: original.sourceReference || undefined,
          amount: original.amount,
          note: [
            `Void reversal for movement ${original.id}`,
            `Void reason: ${reason}`,
            `Original direction: ${original.direction}`,
            original.note ? `Original note: ${original.note}` : "",
          ].filter(Boolean).join(" | "),
          userId,
          userName,
        },
      });
      const liveCash = await this.calculateCashSessionExpected(tx, businessId, cashSessionId);
      const updatedSession = await tx.cashSession.update({
        where: { id: cashSessionId },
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

    const financeBankMovement = await this.financeBankMovements.reverseForCashMovement(
      businessId,
      result.original.id,
      result.reversal.id,
      reason,
      { actorUserId: userId, actorName: userName, reason },
    );
    return financeBankMovement
      ? {
          ...result,
          financeBankMovement: {
            id: financeBankMovement.id,
            movementNumber: financeBankMovement.movementNumber,
            status: financeBankMovement.status,
            accountingEventId: financeBankMovement.accountingEventId,
            financeJournalId: financeBankMovement.financeJournalId,
          },
        }
      : result;
  }

  async openCashSession(
    businessId: string,
    userId: string,
    body: OpenCashSessionDto,
    selectedOutletId?: string,
  ) {
    const openingEvidence = this.parseDenominationSnapshot(
      body.openingDenominations,
      "Opening cash",
    );
    const openingCash = openingEvidence
      ? openingEvidence.total
      : this.parseMoney(body.openingCash, "Opening cash", {
          allowZero: true,
        });
    const userName = await this.getUserName(userId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const workContextOutlet = await this.resolveActiveWorkContextOutlet(
          tx,
          businessId,
          selectedOutletId,
        );
        this.assertRequestedOutletMatchesWorkContext(
          workContextOutlet.id,
          body.outletId,
        );
        await this.acquireCashTransactionLock(
          tx,
          `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${workContextOutlet.id}`,
        );
        const context = await this.resolveCashContext(
          tx,
          businessId,
          workContextOutlet.id,
          body.terminalId,
          true,
        );
        this.assertCashDrawerSupportedForTerminal(context.terminal);

        const existingOpen = await tx.cashSession.findFirst({
          where: {
            businessId,
            outletId: context.outlet.id,
            terminalId: context.terminal.id,
            status: CashSessionStatus.Open,
          },
        });
        if (existingOpen) {
          throw new BadRequestException(
            "A cash drawer session is already open for this outlet and terminal",
          );
        }
        // Session numbers are unique per business, not per outlet/terminal.
        // Serialize number allocation after acquiring the outlet guard.
        await this.acquireCashTransactionLock(
          tx,
          `SOFTZENO:CASH_SESSION_NUMBER:${businessId}`,
        );
        const sessionCount = await tx.cashSession.count({
          where: { businessId },
        });
        const session = await tx.cashSession.create({
          data: {
            businessId,
            outletId: context.outlet.id,
            businessDayId: context.businessDay?.id,
            sessionNumber: this.buildCashSessionNumber(sessionCount),
            status: CashSessionStatus.Open,
            terminalId: context.terminal.id,
            terminalNameSnapshot: context.terminal.name,
            terminalCodeSnapshot: context.terminal.code,
            terminalTypeSnapshot: context.terminal.terminalType,
            businessDateSnapshot: context.businessDay?.businessDate,
            openingCash: this.toDecimal(openingCash),
            openingDenominations: openingEvidence?.snapshot,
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
            outletId: context.outlet.id,
            businessDayId: context.businessDay?.id,
            cashSessionId: session.id,
            direction: CashMovementDirection.CashIn,
            sourceReference: "CASH_SESSION_OPENING",
            amount: this.toDecimal(openingCash),
            note: "Opening cash",
            userId,
            userName,
          },
        });
        await this.createAuditLog(tx, {
          businessId,
          outletId: context.outlet.id,
          userId,
          userName,
          action: PaymentAuditAction.CashSessionOpened,
          entityType: "CashSession",
          entityId: session.id,
          afterData: {
            sessionNumber: session.sessionNumber,
            openingCash,
            openingDenominations: openingEvidence?.snapshot ?? null,
            outletId: context.outlet.id,
            terminalId: context.terminal.id,
            terminalName: context.terminal.name,
            terminalCode: context.terminal.code,
            terminalType: context.terminal.terminalType,
            businessDayId: context.businessDay?.id,
            businessDate: context.businessDay?.businessDate,
          },
        });
        return this.serializeCashSession({
          ...session,
          terminalName: context.terminal.name,
          terminalCode: context.terminal.code,
          terminalType: context.terminal.terminalType,
          businessDate: context.businessDay?.businessDate || null,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new BadRequestException(
          "A cash drawer session is already open for this outlet and terminal",
        );
      }
      throw error;
    }
  }

  async closeCashSession(
    businessId: string,
    userId: string,
    body: CloseCashSessionDto,
    selectedOutletId?: string,
  ) {
    const closingEvidence = this.parseDenominationSnapshot(
      body.closingDenominations,
      "Closing cash",
    );
    const countedCash = closingEvidence
      ? closingEvidence.total
      : this.parseMoney(body.countedCash, "Counted cash", {
          allowZero: true,
        });
    const closeNote = this.cleanText(body.closeNote);
    const varianceReason = this.cleanText(body.varianceReason);
    const varianceAcknowledged =
      body.varianceAcknowledged === true ||
      String(body.varianceAcknowledged ?? "").toLowerCase() === "true";
    const cleanCashSessionId = this.cleanText(body.cashSessionId);
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      this.assertRequestedOutletMatchesWorkContext(
        workContextOutlet.id,
        body.outletId,
      );
      await this.acquireCashTransactionLock(
        tx,
        `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${workContextOutlet.id}`,
      );
      const context = await this.resolveCashContext(
        tx,
        businessId,
        workContextOutlet.id,
        body.terminalId,
        true,
      );
      const session = await tx.cashSession.findFirst({
        where: {
          ...(cleanCashSessionId ? { id: cleanCashSessionId } : {}),
          businessId,
          outletId: context.outlet.id,
          terminalId: context.terminal.id,
          businessDayId: context.businessDay?.id,
          status: CashSessionStatus.Open,
        },
        orderBy: { openedAt: "desc" },
      });
      if (!session) {
        throw new NotFoundException(
          "No open cash drawer session found for this outlet and terminal",
        );
      }
      const pendingRefund = await tx.paymentRefundAllocation.findFirst({
        where: { cashSessionId: session.id, refund: { is: { businessId, outletId: context.outlet.id, state: { in: ["REQUESTED", "NEEDS_RECONCILIATION"] } } } }, select: {id:true},
      });
      if (pendingRefund) throw new BadRequestException({code:"CASH_DRAWER_PENDING_REFUND",message:"Resolve pending refunds before closing this cash drawer."});
      const calculation = await this.calculateCashSessionExpected(
        tx,
        businessId,
        session.id,
      );
      const difference = this.roundMoney(
        countedCash - calculation.expectedCash,
      );
      const hasVariance = Math.abs(difference) > 0.009;
      if (hasVariance && !varianceReason) {
        throw new BadRequestException(
          "A variance reason is required when counted cash differs from expected cash",
        );
      }
      if (hasVariance && !varianceAcknowledged) {
        throw new BadRequestException(
          "Acknowledge the cash variance before closing this drawer",
        );
      }

      const closedAt = new Date();
      // Conditional transition protects against a stale session becoming
      // closed through any code path that does not use the outlet guard.
      const closedCount = await tx.cashSession.updateMany({
        where: {
          id: session.id,
          businessId,
          outletId: context.outlet.id,
          terminalId: context.terminal.id,
          businessDayId: context.businessDay?.id,
          status: CashSessionStatus.Open,
        },
        data: {
          status: CashSessionStatus.Closed,
          expectedCash: this.toDecimal(calculation.expectedCash),
          countedCash: this.toDecimal(countedCash),
          closingDenominations: closingEvidence?.snapshot,
          cashIn: this.toDecimal(calculation.cashIn),
          cashOut: this.toDecimal(calculation.cashOut),
          difference: new Prisma.Decimal(difference),
          varianceReason: hasVariance ? varianceReason : null,
          varianceAcknowledgedAt: hasVariance ? closedAt : null,
          varianceAcknowledgedById: hasVariance ? userId : null,
          varianceAcknowledgedByName: hasVariance ? userName : null,
          closedAt,
          closedById: userId,
          closedByName: userName,
          closeNote: closeNote || undefined,
        },
      });
      if (closedCount.count !== 1) {
        throw new BadRequestException({
          code: "CASH_SESSION_CLOSE_CONFLICT",
          message: "The cash drawer changed during closing. Refresh and retry.",
        });
      }
      const updated = await tx.cashSession.findFirst({
        where: { id: session.id, businessId, outletId: context.outlet.id },
      });
      if (!updated) {
        throw new NotFoundException("The closed cash drawer session could not be found");
      }
      await this.createAuditLog(tx, {
        businessId,
        outletId: context.outlet.id,
        userId,
        userName,
        action: PaymentAuditAction.CashSessionClosed,
        entityType: "CashSession",
        entityId: session.id,
        reason: varianceReason || closeNote || undefined,
        beforeData: {
          status: session.status,
          expectedCash: session.expectedCash.toString(),
          outletId: session.outletId,
          terminalId: session.terminalId,
          businessDayId: session.businessDayId,
        },
        afterData: {
          status: updated.status,
          expectedCash: updated.expectedCash.toString(),
          countedCash: updated.countedCash?.toString(),
          difference: updated.difference?.toString(),
          closingDenominations: closingEvidence?.snapshot ?? null,
          varianceReason: updated.varianceReason,
          varianceAcknowledgedAt: updated.varianceAcknowledgedAt,
          varianceAcknowledgedById: updated.varianceAcknowledgedById,
          varianceAcknowledgedByName: updated.varianceAcknowledgedByName,
          outletId: updated.outletId,
          terminalId: updated.terminalId,
          terminalName:
            updated.terminalNameSnapshot || context.terminal.name,
          terminalCode:
            updated.terminalCodeSnapshot || context.terminal.code,
          businessDayId: updated.businessDayId,
          businessDate:
            updated.businessDateSnapshot ||
            context.businessDay?.businessDate ||
            null,
        },
      });
      return this.serializeCashSession({
        ...updated,
        terminalName:
          updated.terminalNameSnapshot || context.terminal.name || null,
        terminalCode:
          updated.terminalCodeSnapshot || context.terminal.code || null,
        terminalType:
          updated.terminalTypeSnapshot ||
          context.terminal.terminalType ||
          null,
        businessDate:
          updated.businessDateSnapshot ||
          context.businessDay?.businessDate ||
          null,
      });
    });
  }
  async getSettlementBankAccounts(businessId: string) {
    return this.prisma.financeBankAccount.findMany({
      where: {
        businessId,
        status: FinanceBankAccountStatus.ACTIVE,
      },
      select: {
        id: true,
        code: true,
        bankName: true,
        accountName: true,
        accountNumber: true,
        branchName: true,
        accountType: true,
        currency: true,
        financeControlAccountId: true,
        isPrimary: true,
        status: true,
      },
      orderBy: [
        { isPrimary: "desc" },
        { bankName: "asc" },
        { accountName: "asc" },
        { code: "asc" },
      ],
    });
  }

  async markPaymentsSettled(
    businessId: string,
    userId: string,
    body: SettlePaymentsDto,
    selectedOutletId?: string,
  ) {
    const workContextOutletId = this.cleanText(selectedOutletId);
    if (!workContextOutletId) {
      throw new BadRequestException(
        "Selected outlet work context is required for payment settlement",
      );
    }

    const paymentIds = Array.isArray(body.paymentIds)
      ? [...new Set(body.paymentIds.filter(Boolean))]
      : [];
    const settlementReference = this.cleanText(body.settlementReference);
    const bankAccountId = this.cleanText(body.bankAccountId);
    const settlementMethodText = this.cleanText(body.settlementMethod);
    const settlementMethod = settlementMethodText
      ? this.normalizePaymentMethod(settlementMethodText)
      : null;
    const settlementNote = this.cleanText(body.settlementNote);
    const requiresBankAccount =
      settlementMethod !== PaymentMethod.DigitalPayment;

    const supportedSettlementMethods = new Set<PaymentMethod>([
      PaymentMethod.QR,
      PaymentMethod.Card,
      PaymentMethod.DigitalPayment,
      PaymentMethod.Cheque,
    ]);

    if (
      settlementMethod &&
      !supportedSettlementMethods.has(settlementMethod)
    ) {
      throw new BadRequestException(
        "Settlement method must be E-Wallet, Card, Cheque or historical Legacy QR",
      );
    }

    if (paymentIds.length === 0) {
      throw new BadRequestException("Select at least one payment to settle");
    }
    if (!settlementReference) {
      throw new BadRequestException("Settlement reference is required");
    }
    if (requiresBankAccount && !bankAccountId) {
      throw new BadRequestException(
        settlementMethod === PaymentMethod.Card
          ? "Select the Finance bank account that received the card settlement"
          : settlementMethod === PaymentMethod.Cheque
            ? "Select the Finance bank account that received the cleared cheque"
            : "Select a canonical Finance bank account before settling this clearing batch",
      );
    }

    const userName = await this.getUserName(userId);

    const result = await this.prisma.$transaction(async (tx) => {
      const outlet = await tx.outlet.findFirst({
        where: {
          id: workContextOutletId,
          businessId,
          status: OutletStatus.ACTIVE,
        },
        select: { id: true },
      });

      if (!outlet) {
        throw new BadRequestException(
          "Selected outlet is unavailable or inactive",
        );
      }

      const bankAccount = requiresBankAccount
        ? await tx.financeBankAccount.findFirst({
            where: {
              id: bankAccountId,
              businessId,
              status: FinanceBankAccountStatus.ACTIVE,
            },
            include: {
              financeControlAccount: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  status: true,
                  isPostingAccount: true,
                },
              },
            },
          })
        : null;

      if (requiresBankAccount && !bankAccount) {
        throw new BadRequestException(
          "Selected Finance bank account is unavailable or inactive",
        );
      }

      if (bankAccount) {
        const bankRole = await tx.financeAccountRoleMap.findFirst({
          where: {
            businessId,
            roleKey: "BANK",
            isActive: true,
          },
          select: {
            accountId: true,
          },
        });

        if (
          !bankRole ||
          bankRole.accountId !== bankAccount.financeControlAccountId ||
          bankAccount.financeControlAccount.status !== "ACTIVE" ||
          !bankAccount.financeControlAccount.isPostingAccount
        ) {
          throw new BadRequestException(
            "Selected bank account is not linked to the active canonical Finance Bank Control account",
          );
        }
      }

      const payments = await tx.paymentReceipt.findMany({
        where: {
          businessId,
          outletId: workContextOutletId,
          id: { in: paymentIds },
        },
        include: { parts: true },
      });

      if (payments.length !== paymentIds.length) {
        throw new NotFoundException(
          "One or more selected payments were not found in the active outlet",
        );
      }

      const invalidSource = payments.find(
        (payment) =>
          payment.source !== PaymentSource.PosInvoice &&
          payment.source !== PaymentSource.LedgerCollection,
      );

      if (invalidSource) {
        throw new BadRequestException(
          "Processor settlement accepts incoming POS and customer Ledger collections only. Supplier, staff and other outgoing/manual payments are not settlement candidates.",
        );
      }

      const blockedPayment = payments.find(
        (payment) =>
          payment.status !== PaymentStatus.Completed &&
          payment.status !== PaymentStatus.PartiallySettled,
      );

      if (blockedPayment) {
        throw new BadRequestException(
          "One or more selected payments are not in a settleable payment status",
        );
      }

      const settleableParts = payments.flatMap((payment) =>
        payment.parts
          .filter(
            (part) =>
              (part.method === PaymentMethod.QR ||
                part.method === PaymentMethod.Card ||
                part.method === PaymentMethod.DigitalPayment ||
                part.method === PaymentMethod.Cheque) &&
              (!settlementMethod || part.method === settlementMethod) &&
              (part.settlementStatus === PaymentSettlementStatus.Pending ||
                part.settlementStatus ===
                  PaymentSettlementStatus.PartiallySettled),
          )
          .map((part) => ({
            ...part,
            paymentReceiptId: payment.id,
          })),
      );

      if (settleableParts.length === 0) {
        throw new BadRequestException(
          "No pending processor-clearing or cheque-clearance payment parts were found",
        );
      }

      const selectedPaymentIds = new Set(
        settleableParts.map((part) => part.paymentReceiptId),
      );
      if (selectedPaymentIds.size !== paymentIds.length) {
        throw new BadRequestException(
          "One or more selected payments do not contain a pending part for the selected settlement method",
        );
      }

      const totalAmount = settleableParts.reduce(
        (sum, part) => sum.plus(part.amount),
        new Prisma.Decimal(0),
      ).toDecimalPlaces(2);

      await tx.$queryRaw(Prisma.sql`
        SELECT 1::int AS "locked" FROM pg_advisory_xact_lock(hashtext(${`SOFTZENO:PAYMENT_SETTLEMENT_BATCH:${businessId}`}))
      `);

      const batchCount = await tx.paymentSettlementBatch.count({
        where: { businessId },
      });

      const uniqueMethods = [
        ...new Set(settleableParts.map((part) => part.method)),
      ];

      const batchMethod =
        settlementMethod ??
        (uniqueMethods.length === 1 ? uniqueMethods[0] : PaymentMethod.Mixed);

      const batch = await tx.paymentSettlementBatch.create({
        data: {
          businessId,
          outletId: workContextOutletId,
          batchNumber: this.buildSettlementBatchNumber(batchCount),
          method: batchMethod,
          bankAccountId: bankAccount?.id ?? null,
          bankName: bankAccount?.bankName ?? null,
          settlementReference,
          totalAmount,
          status: PaymentSettlementStatus.Settled,
          settledById: userId,
          settledByName: userName,
          note: settlementNote || undefined,
        },
      });

      const settledAt = new Date();

      await tx.paymentPart.updateMany({
        where: {
          id: { in: settleableParts.map((part) => part.id) },
        },
        data: {
          settlementStatus: PaymentSettlementStatus.Settled,
          settlementBatchId: batch.id,
          settlementReference,
          settledAt,
          settledById: userId,
          settledByName: userName,
          settlementNote: settlementNote || undefined,
        },
      });

      const settledPartIdSet = new Set(
        settleableParts.map((part) => part.id),
      );
      const clearingMethods = new Set<PaymentMethod>([
        PaymentMethod.QR,
        PaymentMethod.Card,
        PaymentMethod.DigitalPayment,
        PaymentMethod.Cheque,
      ]);

      for (const payment of payments) {
        const hasRemainingPendingClearingPart = payment.parts.some(
          (part) =>
            clearingMethods.has(part.method) &&
            !settledPartIdSet.has(part.id) &&
            (part.settlementStatus === PaymentSettlementStatus.Pending ||
              part.settlementStatus ===
                PaymentSettlementStatus.PartiallySettled),
        );

        await tx.paymentReceipt.update({
          where: { id: payment.id },
          data: {
            settlementStatus: hasRemainingPendingClearingPart
              ? PaymentSettlementStatus.PartiallySettled
              : PaymentSettlementStatus.Settled,
            status: hasRemainingPendingClearingPart
              ? PaymentStatus.PartiallySettled
              : PaymentStatus.Settled,
            settlementBatchId: batch.id,
            settlementReference,
            bankName: bankAccount?.bankName ?? undefined,
            settledAt,
            settledById: userId,
            settledByName: userName,
            settlementNote: settlementNote || undefined,
          },
        });
      }

      await this.createAuditLog(tx, {
        businessId,
        outletId: workContextOutletId,
        userId,
        userName,
        action: PaymentAuditAction.PaymentSettled,
        entityType: "PaymentSettlementBatch",
        entityId: batch.id,
        reason: settlementNote || undefined,
        afterData: {
          outletId: workContextOutletId,
          paymentIds,
          settledPartIds: settleableParts.map((part) => part.id),
          settlementMethod: batchMethod,
          settlementReference,
          totalAmount: totalAmount.toFixed(2),
          bankAccountId: bankAccount?.id ?? undefined,
          bankAccountCode: bankAccount?.code ?? undefined,
          bankName: bankAccount?.bankName ?? undefined,
          financeControlAccountId:
            bankAccount?.financeControlAccountId ?? undefined,
          reconciliationAuthority:
            batchMethod === PaymentMethod.DigitalPayment
              ? "EWALLET_PROVIDER_RECONCILIATION"
              : "BANK_CLEARING",
        },
      });

      return {
        batch: {
          ...batch,
          totalAmount: batch.totalAmount.toString(),
        },
        bankAccount: bankAccount
          ? {
              id: bankAccount.id,
              code: bankAccount.code,
              bankName: bankAccount.bankName,
              accountName: bankAccount.accountName,
              accountNumber: bankAccount.accountNumber,
              financeControlAccountId:
                bankAccount.financeControlAccountId,
            }
          : null,
        paymentIds,
        settledPartIds: settleableParts.map((part) => part.id),
      };
    });

    if (result.batch.method !== PaymentMethod.DigitalPayment) {
      await this.financeBridge.captureProcessorSettlement(
        businessId,
        result.batch.id,
        {
          actorUserId: userId,
          actorName: userName,
          reason: settlementNote || "Payment clearing settlement committed",
        },
      );
    }

    return {
      ...result,
      financePosting:
        result.batch.method === PaymentMethod.DigitalPayment
          ? {
              status: "DEFERRED_TO_FINANCE_BANK_RECONCILIATION",
              reason:
                "E-Wallet provider reconciliation does not itself represent a bank receipt.",
            }
          : {
              status: "CAPTURED",
            },
    };
  }

  private async logPaymentAudit(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      outletId: string;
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
        outletId: payload.outletId,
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
      throw new BadRequestException(
        `${label} reason must be at least 4 characters`,
      );
    }
    return cleanReason;
  }

  private async voidPosCreditSaleLedgerEntriesForPayment(
    tx: Prisma.TransactionClient,
    payload: {
      businessId: string;
      userId: string;
      userName: string;
      paymentReceiptId: string;
      receiptNumber: string;
      reason: string;
    },
  ) {
    const creditEntries = await tx.ledgerEntry.findMany({
      where: {
        businessId: payload.businessId,
        paymentReceiptId: payload.paymentReceiptId,
        kind: LedgerEntryKind.CreditSale,
        isVoided: false,
      },
      include: {
        allocationsAsTarget: {
          include: {
            sourceEntry: {
              select: {
                id: true,
                kind: true,
                sourceReference: true,
                isVoided: true,
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });
    if (creditEntries.length === 0) {
      return {
        entriesVoided: 0,
        totalReversed: "0.00",
        accounts: [],
      };
    }
    const activeAllocation = creditEntries.find((entry) =>
      (entry.allocationsAsTarget ?? []).some(
        (allocation) => !allocation.sourceEntry?.isVoided,
      ),
    );
    if (activeAllocation) {
      throw new BadRequestException(
        "Credit payment void blocked because it already has active ledger collection allocations. Reverse the ledger collection first, then void this POS credit payment.",
      );
    }
    const now = new Date();
    const accounts: Array<{
      accountId: string;
      beforeBalance: string;
      reversedAmount: string;
      afterBalance: string;
    }> = [];
    let totalReversed = new Prisma.Decimal(0);
    for (const entry of creditEntries) {
      const account = await tx.ledgerAccount.findFirst({
        where: {
          id: entry.accountId,
          businessId: payload.businessId,
        },
      });
      if (!account) {
        throw new NotFoundException(
          "Credit ledger account not found for payment reversal",
        );
      }
      const debitAmount = new Prisma.Decimal(entry.debitAmount ?? 0);
      const creditAmount = new Prisma.Decimal(entry.creditAmount ?? 0);
      const reversalAmount = debitAmount.minus(creditAmount);
      if (reversalAmount.lessThanOrEqualTo(0)) {
        await tx.ledgerEntry.update({
          where: {
            id: entry.id,
          },
          data: {
            isVoided: true,
            voidReason: payload.reason,
            voidedAt: now,
            voidedById: payload.userId,
            voidedByName: payload.userName,
            note: entry.note
              ? `${entry.note} | Voided with payment ${payload.receiptNumber}: ${payload.reason}`
              : `Voided with payment ${payload.receiptNumber}: ${payload.reason}`,
          },
        });
        continue;
      }
      const beforeBalance = new Prisma.Decimal(account.currentBalance ?? 0);
      const afterBalance = beforeBalance.minus(reversalAmount);
      await tx.ledgerAccount.update({
        where: {
          id: account.id,
        },
        data: {
          currentBalance: afterBalance,
          lastContactedAt: now,
        },
      });
      await tx.ledgerEntry.update({
        where: {
          id: entry.id,
        },
        data: {
          isVoided: true,
          voidReason: payload.reason,
          voidedAt: now,
          voidedById: payload.userId,
          voidedByName: payload.userName,
          balanceAfter: afterBalance,
          note: entry.note
            ? `${entry.note} | Voided with payment ${payload.receiptNumber}: ${payload.reason}`
            : `Voided with payment ${payload.receiptNumber}: ${payload.reason}`,
        },
      });
      totalReversed = totalReversed.plus(reversalAmount);
      accounts.push({
        accountId: account.id,
        beforeBalance: beforeBalance.toFixed(2),
        reversedAmount: reversalAmount.toFixed(2),
        afterBalance: afterBalance.toFixed(2),
      });
    }
    return {
      entriesVoided: creditEntries.length,
      totalReversed: totalReversed.toFixed(2),
      accounts,
    };
  }
  private async lockPosSettlementCorrection(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    await tx.$queryRaw`
      SELECT 1::int AS "locked"
      FROM pg_advisory_xact_lock(
        hashtext(${`SOFTZENO:POS_SETTLEMENT:${businessId}:${orderId}`})
      )
    `;
  }

  private async reopenPosOrderForTenderRecollection(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      businessId: string;
      orderId: string | null;
      taxInvoiceId: string | null;
      source: PaymentSource;
    },
  ) {
    if (payment.source !== PaymentSource.PosInvoice) {
      return { reopened: false, reason: "NOT_POS_INVOICE" };
    }
    if (!payment.orderId || !payment.taxInvoiceId) {
      throw new BadRequestException({
        code: "POS_PAYMENT_FISCAL_LINKAGE_REQUIRED",
        message:
          "POS invoice payment correction is blocked because the payment is not linked to both its order and final tax invoice.",
      });
    }

    const remainingActivePayments = await tx.paymentReceipt.count({
      where: {
        businessId: payment.businessId,
        orderId: payment.orderId,
        id: { not: payment.id },
        status: {
          notIn: [
            PaymentStatus.Voided,
            PaymentStatus.Refunded,
            PaymentStatus.Failed,
          ],
        },
      },
    });
    if (remainingActivePayments > 0) {
      return {
        reopened: false,
        reason: "OTHER_ACTIVE_PAYMENT_EXISTS",
        remainingActivePayments,
      };
    }

    const order = await tx.order.findFirst({
      where: {
        id: payment.orderId,
        businessId: payment.businessId,
      },
      select: { id: true, status: true },
    });
    if (!order) {
      throw new NotFoundException(
        "POS order linked to this payment receipt was not found",
      );
    }
    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException({
        code: "POS_PAYMENT_CANCELLED_ORDER_CORRECTION_BLOCKED",
        message:
          "Payment correction is blocked because the linked POS order is cancelled.",
      });
    }
    if (order.status === OrderStatus.BILLED) {
      return { reopened: false, reason: "ALREADY_BILLED" };
    }
    if (
      order.status !== OrderStatus.SETTLED &&
      order.status !== OrderStatus.COMPLETED
    ) {
      throw new BadRequestException({
        code: "POS_PAYMENT_RECOLLECTION_STATE_BLOCKED",
        message: `Tender recollection requires a BILLED, SETTLED, or COMPLETED POS order. Current status: ${order.status}.`,
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.BILLED },
    });
    return {
      reopened: true,
      previousStatus: order.status,
      nextStatus: OrderStatus.BILLED,
    };
  }

  private async posFiscalRefundAllowance(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      businessId: string;
      taxInvoiceId: string | null;
      source: PaymentSource;
    },
  ) {
    if (payment.source !== PaymentSource.PosInvoice &&
        !(payment.source === PaymentSource.TakeawayAdvance && payment.taxInvoiceId)) {
      return new Prisma.Decimal(0);
    }
    if (!payment.taxInvoiceId) {
      throw new BadRequestException({
        code: "POS_PAYMENT_FISCAL_LINKAGE_REQUIRED",
        message:
          "POS invoice refund is blocked because the payment is not linked to a final tax invoice.",
      });
    }

    const [creditNotes, salesReturns] = await Promise.all([
      tx.creditNote.findMany({
        where: {
          businessId: payment.businessId,
          taxInvoiceId: payment.taxInvoiceId,
          status: "ISSUED",
          refundAmount: { gt: 0 },
        },
        select: { refundAmount: true },
      }),
      tx.salesReturn.findMany({
        where: {
          businessId: payment.businessId,
          taxInvoiceId: payment.taxInvoiceId,
          status: "ISSUED",
          refundAmount: { gt: 0 },
        },
        select: { refundAmount: true },
      }),
    ]);

    return [...creditNotes, ...salesReturns].reduce(
      (sum, row) => sum.plus(new Prisma.Decimal(row.refundAmount ?? 0)),
      new Prisma.Decimal(0),
    );
  }

  // Count previously recorded refunds across the invoice, not just this receipt.
  // Only a uniquely audited full tender reversal is excluded. Unknown legacy
  // history is conservatively counted, never treated as fresh refund authority.
  private async posFiscalRefundConsumption(
    tx: Prisma.TransactionClient,
    businessId: string,
    taxInvoiceId: string,
  ) {
    const receipts = await tx.paymentReceipt.findMany({
      where: {
        businessId,
        taxInvoiceId,
        source: { in: [PaymentSource.PosInvoice, PaymentSource.TakeawayAdvance] },
        status: PaymentStatus.Refunded,
      },
      select: { id: true, amount: true, refundedAmount: true },
    });
    if (!receipts.length) return new Prisma.Decimal(0);
    const audits = await tx.paymentAuditLog.findMany({
      where: {
        businessId,
        entityType: "PaymentReceipt",
        entityId: { in: receipts.map((receipt) => receipt.id) },
        action: PaymentAuditAction.PaymentRefunded,
      },
      select: { entityId: true, afterData: true },
    });
    let consumed = new Prisma.Decimal(0);
    for (const receipt of receipts) {
      const original = new Prisma.Decimal(receipt.amount);
      const amount = new Prisma.Decimal(receipt.refundedAmount ?? receipt.amount);
      if (!original.isFinite() || !amount.isFinite() ||
          !original.greaterThan(0) || !amount.greaterThan(0) ||
          amount.greaterThan(original)) {
        throw new BadRequestException({
          code: "POS_REFUND_HISTORY_INVALID",
          message: "Historical refund amount requires reconciliation before another fiscal refund.",
        });
      }
      const evidence = audits.filter((audit) => audit.entityId === receipt.id);
      const data = evidence.length === 1 ? evidence[0].afterData : null;
      const auditedTenderReversal = data !== null && typeof data === "object" &&
        !Array.isArray(data) && data.refundMode === "TENDER_RECOLLECTION" &&
        amount.equals(original);
      if (!auditedTenderReversal) consumed = consumed.plus(amount);
    }
    return consumed;
  }

  async voidPayment(
    businessId: string,
    userId: string,
    paymentId: string,
    body: PaymentActionDto,
    selectedOutletId?: string,
  ) {
    const reason = this.validatePaymentActionReason(body?.reason, "Void");
    const userName = await this.getUserName(userId);
    const result = await this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      const payment = await tx.paymentReceipt.findFirst({
        where: {
          id: paymentId,
          businessId,
          outletId: workContextOutlet.id,
        },
        include: {
          parts: true,
        },
      });
      if (!payment) {
        throw new NotFoundException("Payment receipt not found");
      }
      if (payment.source === PaymentSource.PosInvoice ||
          (payment.source === PaymentSource.TakeawayAdvance && payment.taxInvoiceId)) {
        if (!payment.orderId || !payment.taxInvoiceId) {
          throw new BadRequestException({
            code: "POS_PAYMENT_FISCAL_LINKAGE_REQUIRED",
            message:
              "POS invoice payment void is blocked because the payment is not linked to both its order and final tax invoice.",
          });
        }
        await this.lockPosSettlementCorrection(tx, businessId, payment.orderId);
        const fiscalCorrectionAllowance =
          await this.posFiscalRefundAllowance(tx, payment);
        if (fiscalCorrectionAllowance.greaterThan(0)) {
          throw new BadRequestException({
            code: "POS_TENDER_VOID_BLOCKED_AFTER_FISCAL_CORRECTION",
            message:
              "This POS invoice already has issued fiscal correction refund authority. Do not void its tender receipt; use the governed refund path that matches the issued Credit Note or Sales Return.",
            fiscalCorrectionRefundAuthority:
              fiscalCorrectionAllowance.toFixed(2),
          });
        }
      }
      await this.assertNoDurableRefundActivity(tx, payment);
      if (payment.status === PaymentStatus.Voided) {
        throw new BadRequestException("Payment receipt is already voided");
      }
      if (payment.status === PaymentStatus.Refunded) {
        throw new BadRequestException("Refunded payment cannot be voided");
      }
      if (payment.status === PaymentStatus.Failed) {
        throw new BadRequestException("Failed payment cannot be voided");
      }
      if (payment.settlementStatus === PaymentSettlementStatus.Settled) {
        throw new BadRequestException(
          "Settled processor-clearing or cheque-clearance payments must be refunded, not voided",
        );
      }
      if (payment.source === PaymentSource.PosInvoice ||
          (payment.source === PaymentSource.TakeawayAdvance && payment.taxInvoiceId)) {
        const protectedSettlementStates = new Set<PaymentSettlementStatus>([
          PaymentSettlementStatus.Settled, PaymentSettlementStatus.PartiallySettled,
          PaymentSettlementStatus.Processing, PaymentSettlementStatus.Disputed,
        ]);
        if (payment.status === PaymentStatus.PartiallySettled ||
            payment.status === PaymentStatus.Settled ||
            protectedSettlementStates.has(payment.settlementStatus) ||
            payment.parts.some(part => protectedSettlementStates.has(part.settlementStatus) ||
              Boolean(part.settlementBatchId || part.settledAt)) ||
            payment.settlementBatchId || payment.settledAt) {
          throw new BadRequestException({
            code: 'POS_TENDER_VOID_REQUIRES_RECONCILIATION',
            message: 'A fiscal payment or payment part has clearing or uncertain settlement evidence. Reconcile the actual settlement before recording a correction; a simple void is not permitted.',
          });
        }
      }
      if (payment.source === PaymentSource.LedgerCollection) {
        throw new BadRequestException(
          "Ledger collection payment must be voided from Ledger entry so account balance and bill-wise allocation reverse safely.",
        );
      }
      const hasCreditLedgerPart =
        payment.method === PaymentMethod.Credit ||
        payment.parts.some((part) => part.method === PaymentMethod.Credit);
      const creditLedgerVoidSummary =
        payment.source === PaymentSource.PosInvoice && hasCreditLedgerPart
          ? await this.voidPosCreditSaleLedgerEntriesForPayment(tx, {
              businessId,
              userId,
              userName,
              paymentReceiptId: payment.id,
              receiptNumber: payment.receiptNumber,
              reason,
            })
          : null;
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
      await this.refreshOpenCashSessionTotals(
        tx,
        businessId,
        payment.cashSessionId,
      );
      const linkedOrder = payment.orderId
        ? await tx.order.findFirst({
            where: { id: payment.orderId, businessId },
            select: { id: true, tableId: true, status: true },
          })
        : null;
      const isTakeawayPayment = Boolean(
        linkedOrder &&
          !linkedOrder.tableId &&
          (payment.source === PaymentSource.PosInvoice ||
            payment.source === PaymentSource.TakeawayAdvance),
      );
      const orderRecollection = isTakeawayPayment && payment.orderId
        ? (() => ({ reopened: false, reason: "TAKEAWAY_COMMERCIAL_RECONCILED" }))()
        : payment.source === PaymentSource.PosInvoice
          ? await this.reopenPosOrderForTenderRecollection(tx, payment)
          : { reopened: false, reason: "NOT_POS_INVOICE" };
      if (isTakeawayPayment && payment.orderId) {
        const reconciled = await this.ordersService.reconcileTakeawayCommercialStateInTransaction(
          tx,
          businessId,
          payment.orderId,
          userId,
          `Take-away payment ${payment.receiptNumber} voided: ${reason}`,
        );
        Object.assign(orderRecollection, {
          reopened: Boolean(
            linkedOrder?.status === OrderStatus.COMPLETED &&
              reconciled?.status !== OrderStatus.COMPLETED,
          ),
          previousStatus: linkedOrder?.status ?? null,
          nextStatus: reconciled?.status ?? linkedOrder?.status ?? null,
        });
      }
      await this.logPaymentAudit(tx, {
        businessId,
        outletId: workContextOutlet.id,
        userId,
        userName,
        action: PaymentAuditAction.PaymentVoided,
        entityType: "PaymentReceipt",
        entityId: payment.id,
        reason,
        beforeData,
        afterData: {
          payment: this.serializePayment(updatedPayment),
          creditLedgerVoidSummary,
          orderRecollection,
        },
      });
      return {
        message:
          payment.source === PaymentSource.PosInvoice && orderRecollection.reopened
            ? "Payment receipt voided successfully. The fiscal invoice remains immutable and the POS order was reopened to BILLED for governed tender recollection."
            : "Payment receipt voided successfully. Original record was not deleted.",
        payment: this.serializePayment(updatedPayment),
        creditLedgerVoidSummary,
        orderRecollection,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.financeBridge.capturePaymentReceipt(
      businessId,
      result.payment.id,
      { actorUserId: userId, actorName: userName, reason },
    );
    return result;
  }

  private async assertNoDurableRefundActivity(
    tx: Prisma.TransactionClient,
    payment: { id: string; businessId: string; taxInvoiceId: string | null },
  ) {
    const activity = await tx.paymentRefund.findFirst({
      where: {
        businessId: payment.businessId,
        state: { in: ["REQUESTED", "NEEDS_RECONCILIATION", "CONFIRMED"] },
        OR: [
          { paymentReceiptId: payment.id },
          ...(payment.taxInvoiceId ? [{ paymentReceipt: { is: {
            businessId: payment.businessId, taxInvoiceId: payment.taxInvoiceId,
          } } }] : []),
        ],
      }, select: { id: true },
    });
    if (activity) throw new BadRequestException({
      code: "DURABLE_REFUND_ACTIVITY_EXISTS",
      message: "Use the durable refund workflow or reconcile its existing records before reversing this payment.",
    });
  }

  // Operator balance is advisory; reservation revalidates every limit under locks.
  async durableRefundOperatorContext(businessId: string, paymentId: string, selectedOutletId: string) {
    return this.prisma.$transaction(async tx => {
      const outlet = await this.resolveActiveWorkContextOutlet(tx, businessId, selectedOutletId);
      const payment = await tx.paymentReceipt.findFirst({where:{id:paymentId,businessId,outletId:outlet.id},include:{parts:true}});
      if (!payment || payment.source !== PaymentSource.PosInvoice || !payment.taxInvoiceId || !payment.orderId) throw new NotFoundException('Eligible POS payment not found.');
      const tableOrder = await tx.order.findFirst({where:{id:payment.orderId,businessId,orderOrigin:'POS',tableId:{not:null},fulfillmentType:null,accommodationRoomOrder:{is:null},businessDay:{is:{businessId,outletId:outlet.id}}},select:{id:true}});
      const invoice = await tx.taxInvoice.findFirst({where:{id:payment.taxInvoiceId,businessId,orderId:payment.orderId,status:'FINALIZED',businessDay:{is:{businessId,outletId:outlet.id}}},select:{id:true}});
      if(!invoice) throw new NotFoundException('Finalized invoice not found in this outlet.');
      const active = await tx.paymentRefund.findMany({where:{businessId,paymentReceipt:{is:{businessId,taxInvoiceId:invoice.id}},state:{in:['REQUESTED','NEEDS_RECONCILIATION','CONFIRMED']}},include:{allocations:true},take:1001});
      const history = await tx.paymentRefund.findMany({where:{businessId,outletId:outlet.id,paymentReceiptId:payment.id},include:{allocations:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:101});
      if(active.length>1000||history.length>100||active.some(r=>r.outletId!==outlet.id)) throw new BadRequestException('Refund history requires reconciliation before using this workspace.');
      const sum=(values:Prisma.Decimal[])=>values.reduce((a,b)=>a.add(b),new Prisma.Decimal(0));
      const issued=await this.posFiscalRefundAllowance(tx,payment);
      const legacy=await this.posFiscalRefundConsumption(tx,businessId,invoice.id);
      const invoiceRemaining=issued.sub(legacy).sub(sum(active.map(r=>r.amount)));
      const own=active.filter(r=>r.paymentReceiptId===payment.id);
      const receiptRemaining=payment.amount.sub(sum(own.map(r=>r.amount)));
      const days=await tx.businessDay.findMany({where:{businessId,outletId:outlet.id,status:'OPEN',closedAt:null},select:{id:true},take:2});
      const sessions=days.length===1?await tx.cashSession.findMany({where:{businessId,outletId:outlet.id,businessDayId:days[0].id,status:'Open',closedAt:null},select:{id:true,sessionNumber:true,terminalNameSnapshot:true},orderBy:{sessionNumber:'asc'}}):[];
      const available=(amount:Prisma.Decimal)=>amount.greaterThan(0)?amount.toFixed(2):'0.00';
      const eligible=!!tableOrder&&['Completed','PartiallySettled','Settled'].includes(payment.status)&&!payment.refundedAt&&(!payment.refundedAmount||payment.refundedAmount.equals(0))&&days.length===1;
      return {outletId:outlet.id,paymentId:payment.id,invoiceRemaining:available(invoiceRemaining),receiptRemaining:available(receiptRemaining),eligible,parts:payment.parts.map(p=>({id:p.id,method:p.method,remaining:available(p.amount.sub(sum(own.flatMap(r=>r.allocations.filter(a=>a.paymentPartId===p.id).map(a=>a.amount))))),eligible:p.method==='Cash'?sessions.length>0:['QR','Card','DigitalPayment','BankTransfer','Cheque'].includes(p.method)&&(p.settlementStatus==='Settled'||(p.method==='BankTransfer'&&p.settlementStatus==='NotRequired'))})),sessions,history:history.map(r=>({id:r.id,amount:r.amount.toFixed(2),state:r.state,reason:r.reason,createdAt:r.createdAt,allocations:r.allocations.map(a=>({id:a.id,method:a.method,amount:a.amount.toFixed(2),confirmationReference:a.confirmationReference}))}))};
    }, {isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  // Durable refund reservation: production operator route.
  async reserveDurableRefundCandidate(
    businessId: string, userId: string, paymentId: string,
    body: RefundReservationInput, selectedOutletId?: string,
  ) {
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const outlet = await this.resolveActiveWorkContextOutlet(tx, businessId, selectedOutletId);
      await this.lockDurableRefundOperationalDay(tx, businessId, outlet.id);
      const pending = await tx.paymentRefund.findFirst({where:{businessId,outletId:outlet.id,paymentReceiptId:paymentId,state:{in:['REQUESTED','NEEDS_RECONCILIATION']},requestKey:{not:body.requestKey}},select:{id:true}});
      if(pending) throw new BadRequestException('Resolve the existing pending refund before creating another.');
      return reserveDurableRefund(tx, {
        businessId, outletId: outlet.id, userId, userName, paymentId,
      }, body, {
        lockOrder: (orderId) => this.lockPosSettlementCorrection(tx, businessId, orderId),
        fiscalAllowance: (payment) => this.posFiscalRefundAllowance(tx, payment),
        legacyConsumed: (invoiceId) => this.posFiscalRefundConsumption(tx, businessId, invoiceId),
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // Shared outlet lock followed by
  // row locks detects stale serializable snapshots during Day Out and drawer close.
  private async lockDurableRefundOperationalDay(tx: Prisma.TransactionClient, businessId: string, outletId: string) {
    await this.acquireCashTransactionLock(tx, `SOFTZENO:BUSINESS_DAY_OUTLET:${businessId}:${outletId}`);
    await tx.$queryRaw`SELECT "id" FROM "BusinessDay" WHERE "businessId" = ${businessId} AND "outletId" = ${outletId} AND "status" = 'OPEN' FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "CashSession" WHERE "businessId" = ${businessId} AND "outletId" = ${outletId} AND "status" = 'Open' ORDER BY "id" FOR UPDATE`;
  }

  async confirmDurableRefundCandidate(businessId: string, userId: string, refundId: string, body: RefundConfirmationInput, selectedOutletId?: string) {
    const userName = await this.getUserName(userId);
    const result = await this.prisma.$transaction(async (tx) => {
      const outlet = await this.resolveActiveWorkContextOutlet(tx, businessId, selectedOutletId);
      await this.lockDurableRefundOperationalDay(tx, businessId, outlet.id);
      return confirmDurableRefund(tx, {businessId, outletId: outlet.id, userId, userName, refundId}, body, {
        lockOrder: id => this.lockPosSettlementCorrection(tx, businessId, id),
        refreshCash: id => this.refreshOpenCashSessionTotals(tx, businessId, id),
        expectedCash: async id => (await this.calculateCashSessionExpected(tx, businessId, id)).expectedCash,
        assertFiscalAuthority: async payment => {
          const issued = await this.posFiscalRefundAllowance(tx, payment);
          const legacy = await this.posFiscalRefundConsumption(tx, businessId, payment.taxInvoiceId!);
          const active = await tx.paymentRefund.aggregate({where:{businessId,state:{in:["REQUESTED","NEEDS_RECONCILIATION","CONFIRMED"]},paymentReceipt:{is:{businessId,taxInvoiceId:payment.taxInvoiceId}}},_sum:{amount:true}});
          if (legacy.add(active._sum.amount ?? 0).greaterThan(issued)) throw new BadRequestException({code:"REFUND_CONFIRM_FISCAL_AUTHORITY_CHANGED",message:"Issued correction authority no longer covers the reserved refunds."});
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // A retry of the same confirmed refund can recover Finance without another cash movement.
    const finance = await this.financeBridge.captureDurablePosRefund(businessId, refundId, {actorUserId:userId, actorName:userName});
    return {...result, finance};
  }

  // Staged reconciliation only. No route or operator permission change in P2D.
  async reconcileDurableRefundCandidate(businessId: string, userId: string, refundId: string, body: RefundReconciliationInput, selectedOutletId?: string) {
    const userName = await this.getUserName(userId);
    return this.prisma.$transaction(async (tx) => {
      const outlet = await this.resolveActiveWorkContextOutlet(tx, businessId, selectedOutletId);
      await this.lockDurableRefundOperationalDay(tx, businessId, outlet.id);
      return reconcileDurableRefund(tx, {businessId, outletId: outlet.id, userId, userName, refundId}, body,
        id => this.lockPosSettlementCorrection(tx, businessId, id));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async refundPayment(
    businessId: string,
    userId: string,
    paymentId: string,
    body: PaymentActionDto,
    selectedOutletId?: string,
  ) {
    const reason = this.validatePaymentActionReason(body?.reason, "Refund");
    const userName = await this.getUserName(userId);
    const result = await this.prisma.$transaction(async (tx) => {
      const workContextOutlet = await this.resolveActiveWorkContextOutlet(
        tx,
        businessId,
        selectedOutletId,
      );
      const payment = await tx.paymentReceipt.findFirst({
        where: {
          id: paymentId,
          businessId,
          outletId: workContextOutlet.id,
        },
        include: {
          parts: true,
        },
      });
      if (!payment) {
        throw new NotFoundException("Payment receipt not found");
      }
      if (payment.source === PaymentSource.PosInvoice ||
          (payment.source === PaymentSource.TakeawayAdvance && payment.taxInvoiceId)) {
        if (!payment.orderId || !payment.taxInvoiceId) {
          throw new BadRequestException({
            code: "POS_PAYMENT_FISCAL_LINKAGE_REQUIRED",
            message:
              "POS invoice payment refund is blocked because the payment is not linked to both its order and final tax invoice.",
          });
        }
        await this.lockPosSettlementCorrection(tx, businessId, payment.orderId);
        // The legacy endpoint must not bypass durable refund reservation/confirmation.
        // Explicit takeaway and room-service workflows retain their current authority
        // until their separate durable integration is accepted. Unknown linkage fails closed.
        const order = await tx.order.findFirst({
          where: { id: payment.orderId, businessId },
          select: { orderOrigin: true, tableId: true, fulfillmentType: true,
            accommodationRoomOrder: { select: { id: true } } },
        });
        const takeaway = order?.orderOrigin === 'POS' && order.tableId === null &&
          order.fulfillmentType !== null && order.accommodationRoomOrder === null;
        const roomService = payment.source === PaymentSource.PosInvoice &&
          order?.orderOrigin === 'ROOM_SERVICE' && order.tableId === null &&
          order.fulfillmentType === null && Boolean(order.accommodationRoomOrder);
        if (!takeaway && !roomService) {
          throw new BadRequestException({
            code: 'POS_DURABLE_REFUND_REQUIRED',
            message: 'Table-service POS refunds must use the durable refund workspace. An issued fiscal correction and verified payout are required. For an incorrect tender entry, use the governed payment correction workflow; do not record a legacy refund.',
          });
        }
      }
      await this.assertNoDurableRefundActivity(tx, payment);
      if (payment.status === PaymentStatus.Refunded) {
        throw new BadRequestException("Payment receipt is already refunded");
      }
      if (payment.status === PaymentStatus.Voided) {
        throw new BadRequestException("Voided payment cannot be refunded");
      }
      if (payment.status === PaymentStatus.Failed) {
        throw new BadRequestException("Failed payment cannot be refunded");
      }
      if (payment.source === PaymentSource.LedgerCollection) {
        throw new BadRequestException(
          "Ledger collection payment refund must be handled from Ledger entry reversal workflow.",
        );
      }
      if (payment.method === PaymentMethod.Credit) {
        throw new BadRequestException(
          "Credit payment refund must be handled through ledger",
        );
      }
      const requestedAmount =
        body?.amount === undefined || body?.amount === null
          ? new Prisma.Decimal(payment.amount)
          : new Prisma.Decimal(body.amount);
      if (!requestedAmount.isFinite() || requestedAmount.decimalPlaces() > 2) {
        throw new BadRequestException("Refund amount must be finite and use at most two decimal places");
      }
      if (requestedAmount.lessThanOrEqualTo(0)) {
        throw new BadRequestException(
          "Refund amount must be greater than zero",
        );
      }
      if (requestedAmount.greaterThan(new Prisma.Decimal(payment.amount))) {
        throw new BadRequestException(
          "Refund amount cannot exceed payment amount",
        );
      }

      let fiscalCorrectionAllowance = new Prisma.Decimal(0);
      let fiscalCorrectionConsumed = new Prisma.Decimal(0);
      let fiscalCorrectionRemaining = new Prisma.Decimal(0);
      let refundMode: "NON_POS" | "FISCAL_CORRECTION" | "TENDER_RECOLLECTION" =
        "NON_POS";
      if (payment.source === PaymentSource.PosInvoice ||
          (payment.source === PaymentSource.TakeawayAdvance && payment.taxInvoiceId)) {
        fiscalCorrectionAllowance = await this.posFiscalRefundAllowance(
          tx,
          payment,
        );
        if (fiscalCorrectionAllowance.greaterThan(0)) {
          fiscalCorrectionConsumed = await this.posFiscalRefundConsumption(
            tx, businessId, payment.taxInvoiceId!,
          );
          fiscalCorrectionRemaining = fiscalCorrectionAllowance.minus(fiscalCorrectionConsumed);
          if (!fiscalCorrectionRemaining.greaterThan(0) ||
              requestedAmount.greaterThan(fiscalCorrectionRemaining)) {
            throw new BadRequestException({
              code: "POS_REFUND_AUTHORITY_EXHAUSTED_OR_EXCEEDED",
              message: "Requested refund exceeds the remaining invoice correction authority. Previously recorded refunds are included.",
              requestedRefundAmount: requestedAmount.toFixed(2),
              issuedAuthority: fiscalCorrectionAllowance.toFixed(2),
              consumedAuthority: fiscalCorrectionConsumed.toFixed(2),
              remainingAuthority: Prisma.Decimal.max(0, fiscalCorrectionRemaining).toFixed(2),
            });
          }
          // Preserve the existing single-refund-per-receipt contract. Split and
          // repeated partial refunds require the durable transaction model.
          if (!fiscalCorrectionRemaining.equals(requestedAmount)) {
            throw new BadRequestException({
              code: "POS_REFUND_MUST_MATCH_FISCAL_CORRECTION",
              message:
                "The payment refund must exactly match the remaining issued Credit Note / Sales Return refund authority. This keeps payment, fiscal correction, cash and audit evidence reconcilable as one governed correction.",
              requestedRefundAmount: requestedAmount.toFixed(2),
              fiscalCorrectionRefundAuthority:
                fiscalCorrectionAllowance.toFixed(2),
            });
          }
          refundMode = "FISCAL_CORRECTION";
        } else if (requestedAmount.equals(new Prisma.Decimal(payment.amount))) {
          refundMode = "TENDER_RECOLLECTION";
        } else {
          throw new BadRequestException({
            code: "PARTIAL_POS_REFUND_REQUIRES_FISCAL_CORRECTION",
            message:
              "A partial POS invoice refund requires an issued Credit Note or Sales Return for exactly that refund amount. Without fiscal correction evidence, only a full tender reversal can be used to recollect the unchanged invoice.",
            requestedRefundAmount: requestedAmount.toFixed(2),
            fiscalCorrectionRefundAuthority: fiscalCorrectionAllowance.toFixed(2),
          });
        }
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
      await this.refreshOpenCashSessionTotals(
        tx,
        businessId,
        payment.cashSessionId,
      );
      const linkedOrder = payment.orderId
        ? await tx.order.findFirst({
            where: { id: payment.orderId, businessId },
            select: { id: true, tableId: true, status: true },
          })
        : null;
      const isTakeawayPayment = Boolean(
        linkedOrder &&
          !linkedOrder.tableId &&
          (payment.source === PaymentSource.PosInvoice ||
            payment.source === PaymentSource.TakeawayAdvance),
      );
      const orderRecollection = isTakeawayPayment && payment.orderId
        ? { reopened: false, reason: "TAKEAWAY_COMMERCIAL_RECONCILED" }
        : refundMode === "TENDER_RECOLLECTION"
          ? await this.reopenPosOrderForTenderRecollection(tx, payment)
          : { reopened: false, reason: refundMode };
      if (isTakeawayPayment && payment.orderId) {
        const reconciled = await this.ordersService.reconcileTakeawayCommercialStateInTransaction(
          tx,
          businessId,
          payment.orderId,
          userId,
          `Take-away payment ${payment.receiptNumber} refunded: ${reason}`,
        );
        Object.assign(orderRecollection, {
          reopened: Boolean(
            linkedOrder?.status === OrderStatus.COMPLETED &&
              reconciled?.status !== OrderStatus.COMPLETED,
          ),
          previousStatus: linkedOrder?.status ?? null,
          nextStatus: reconciled?.status ?? linkedOrder?.status ?? null,
        });
      }
      await this.logPaymentAudit(tx, {
        businessId,
        outletId: workContextOutlet.id,
        userId,
        userName,
        action: PaymentAuditAction.PaymentRefunded,
        entityType: "PaymentReceipt",
        entityId: payment.id,
        reason,
        beforeData,
        afterData: {
          payment: this.serializePayment(updatedPayment),
          refundMode,
          fiscalCorrectionRefundAuthority:
            fiscalCorrectionAllowance.toFixed(2),
          fiscalCorrectionRefundConsumedBefore: fiscalCorrectionConsumed.toFixed(2),
          fiscalCorrectionRefundRemainingBefore: fiscalCorrectionRemaining.toFixed(2),
          orderRecollection,
        },
      });
      return {
        message:
          refundMode === "TENDER_RECOLLECTION" && orderRecollection.reopened
            ? "Payment receipt refunded successfully as a full tender reversal. The fiscal invoice remains immutable and the POS order was reopened to BILLED for governed recollection."
            : refundMode === "FISCAL_CORRECTION"
              ? "Payment receipt refund recorded against issued fiscal correction authority. Original records were retained."
              : "Payment receipt refunded successfully. Original record was not deleted.",
        payment: this.serializePayment(updatedPayment),
        refundMode,
        fiscalCorrectionRefundAuthority:
          fiscalCorrectionAllowance.toFixed(2),
        fiscalCorrectionRefundConsumedBefore: fiscalCorrectionConsumed.toFixed(2),
        fiscalCorrectionRefundRemainingBefore: fiscalCorrectionRemaining.toFixed(2),
        orderRecollection,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.financeBridge.capturePaymentReceipt(
      businessId,
      result.payment.id,
      { actorUserId: userId, actorName: userName, reason },
    );
    return result;
  }

  private auditCategoryForAction(action: PaymentAuditAction) {
    if (
      action === PaymentAuditAction.PaymentRefunded ||
      action === PaymentAuditAction.PaymentVoided ||
      action === PaymentAuditAction.RefundReconciliationRequired ||
      action === PaymentAuditAction.RefundFailureConfirmed
    ) {
      return "Refund/Void";
    }
    if (action === PaymentAuditAction.PaymentSettled) return "Settlement";
    if (
      action === PaymentAuditAction.CashSessionOpened ||
      action === PaymentAuditAction.CashSessionClosed
    ) {
      return "Cash Drawer";
    }
    if (action === PaymentAuditAction.ReceiptReprinted) return "Reprint";
    return "Payment";
  }

  private auditActionsForCategory(value: unknown): PaymentAuditAction[] | null {
    const normalized = this.cleanText(value)
      .replace(/[\s_-]+/g, "")
      .toLowerCase();
    if (!normalized || normalized === "all" || normalized === "allactivity") {
      return null;
    }
    if (normalized === "payment" || normalized === "payments") {
      return [PaymentAuditAction.PaymentCreated];
    }
    if (normalized === "settlement") {
      return [PaymentAuditAction.PaymentSettled];
    }
    if (normalized === "cashdrawer") {
      return [
        PaymentAuditAction.CashSessionOpened,
        PaymentAuditAction.CashSessionClosed,
      ];
    }
    if (normalized === "refund/void" || normalized === "refundvoid") {
      return [
        PaymentAuditAction.PaymentRefunded,
        PaymentAuditAction.PaymentVoided,
        PaymentAuditAction.RefundReconciliationRequired,
        PaymentAuditAction.RefundFailureConfirmed,
      ];
    }
    if (normalized === "reprint" || normalized === "reprints") {
      return [PaymentAuditAction.ReceiptReprinted];
    }
    return [];
  }

  private isSensitiveAuditAction(action: PaymentAuditAction) {
    return action !== PaymentAuditAction.PaymentCreated;
  }

  private serializePaymentAuditLog(log: any) {
    return {
      id: log.id,
      businessId: log.businessId,
      outletId: log.outletId,
      userId: log.userId,
      userName: log.userName,
      action: log.action,
      category: this.auditCategoryForAction(log.action),
      sensitive: this.isSensitiveAuditAction(log.action),
      entityType: log.entityType,
      entityId: log.entityId,
      reason: log.reason,
      beforeData: log.beforeData,
      afterData: log.afterData,
      createdAt: log.createdAt,
    };
  }

  private auditSearchMatches(log: any, search: string) {
    if (!search) return true;
    const haystack = [
      log.action,
      this.auditCategoryForAction(log.action),
      log.entityType,
      log.entityId,
      log.reason,
      log.userName,
      log.beforeData,
      log.afterData,
    ]
      .map((value) => {
        if (value === null || value === undefined) return "";
        if (typeof value === "object") {
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        }
        return String(value);
      })
      .join(" ")
      .toLowerCase();
    return haystack.includes(search.toLowerCase());
  }

  async getPaymentAuditLogs(
    businessId: string,
    query: PaymentAuditQueryDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    const requested = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const createdAt: Prisma.DateTimeFilter = {};
    if (query.dateFrom) createdAt.gte = new Date(query.dateFrom);
    if (query.dateTo) createdAt.lte = new Date(query.dateTo);
    const baseWhere: Prisma.PaymentAuditLogWhereInput = {
      businessId,
      outletId: workContextOutlet.id,
      ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
    };
    const search = this.cleanText(query.search);
    const requestedActions = this.auditActionsForCategory(query.category);
    const sensitiveFilter =
      query.sensitive === "true"
        ? true
        : query.sensitive === "false"
          ? false
          : null;

    let baseLogs: any[] | null = null;
    if (search) {
      const searchedLogs = await this.prisma.paymentAuditLog.findMany({
        where: baseWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      baseLogs = searchedLogs.filter((log) =>
        this.auditSearchMatches(log, search),
      );
    }

    const allActions = Object.values(PaymentAuditAction);
    const categoryTotals: Record<string, number> = {
      Payment: 0,
      Settlement: 0,
      "Cash Drawer": 0,
      "Refund/Void": 0,
      Reprint: 0,
    };

    if (baseLogs) {
      for (const log of baseLogs) {
        const category = this.auditCategoryForAction(log.action);
        categoryTotals[category] = (categoryTotals[category] ?? 0) + 1;
      }
    } else {
      const groups = await this.prisma.paymentAuditLog.groupBy({
        by: ["action"],
        where: baseWhere,
        _count: { _all: true },
      });
      for (const action of allActions) {
        const count = groups.find((row) => row.action === action)?._count._all ?? 0;
        const category = this.auditCategoryForAction(action);
        categoryTotals[category] = (categoryTotals[category] ?? 0) + count;
      }
    }

    const sensitiveTotal = baseLogs
      ? baseLogs.filter((log) => this.isSensitiveAuditAction(log.action)).length
      : await this.prisma.paymentAuditLog.count({
          where: {
            ...baseWhere,
            action: { not: PaymentAuditAction.PaymentCreated },
          },
        });

    const matchesRequestedFilter = (log: any) => {
      if (requestedActions && !requestedActions.includes(log.action)) return false;
      if (
        sensitiveFilter !== null &&
        this.isSensitiveAuditAction(log.action) !== sensitiveFilter
      ) {
        return false;
      }
      return true;
    };

    let logs: any[];
    let total: number;
    let page: number;
    let pageSize: number;

    if (baseLogs) {
      const filtered = baseLogs.filter(matchesRequestedFilter);
      total = filtered.length;
      const resolved = resolvePaginationForTotal(requested, total, {
        emptyTotalPages: 1,
      });
      page = resolved.page;
      pageSize = resolved.pageSize;
      logs = filtered.slice(resolved.skip, resolved.skip + pageSize);
    } else {
      const actionFilters: Prisma.PaymentAuditLogWhereInput[] = [];
      if (requestedActions) {
        actionFilters.push({ action: { in: requestedActions } });
      }
      if (sensitiveFilter === true) {
        actionFilters.push({
          action: { not: PaymentAuditAction.PaymentCreated },
        });
      } else if (sensitiveFilter === false) {
        actionFilters.push({ action: PaymentAuditAction.PaymentCreated });
      }
      const filteredWhere: Prisma.PaymentAuditLogWhereInput = {
        ...baseWhere,
        ...(actionFilters.length ? { AND: actionFilters } : {}),
      };
      total = await this.prisma.paymentAuditLog.count({ where: filteredWhere });
      const resolved = resolvePaginationForTotal(requested, total, {
        emptyTotalPages: 1,
      });
      page = resolved.page;
      pageSize = resolved.pageSize;
      logs = await this.prisma.paymentAuditLog.findMany({
        where: filteredWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: resolved.skip,
        take: pageSize,
      });
    }

    const items = logs.map((log) => this.serializePaymentAuditLog(log));
    return {
      logs: items,
      items,
      pagination: buildPaginationMeta(
        { page, pageSize, total, itemCount: items.length },
        { emptyTotalPages: 1 },
      ),
      totals: {
        recordCount: total,
        all: Object.values(categoryTotals).reduce((sum, count) => sum + count, 0),
        sensitive: sensitiveTotal,
        byCategory: categoryTotals,
      },
      filters: {
        outletId: workContextOutlet.id,
        category: query.category ?? null,
        search: query.search ?? null,
        dateFrom: query.dateFrom ?? null,
        dateTo: query.dateTo ?? null,
        sensitive: sensitiveFilter,
      },
    };
  }

  private normalizeCashActivityDirection(value: unknown) {
    const normalized = this.cleanText(value)
      .replace(/[\s_-]+/g, "")
      .toLowerCase();
    if (!normalized || normalized === "all") return undefined;
    if (normalized === "cashin" || normalized === "in") return "CashIn" as const;
    if (normalized === "cashout" || normalized === "out") return "CashOut" as const;
    throw new BadRequestException(
      "Cash activity direction must be CashIn, CashOut, or All",
    );
  }

  private paymentCashAmount(payment: any) {
    if (payment.method === PaymentMethod.Cash) {
      return this.toNumber(payment.amount);
    }
    if (payment.method === PaymentMethod.Mixed) {
      return (payment.parts ?? [])
        .filter((part: any) => part.method === PaymentMethod.Cash)
        .reduce((sum: number, part: any) => sum + this.toNumber(part.amount), 0);
    }
    return 0;
  }

  private paymentCashDirection(payment: any): "CashIn" | "CashOut" | null {
    if (
      payment.status === PaymentStatus.Voided ||
      payment.status === PaymentStatus.Failed
    ) {
      return null;
    }
    if (payment.status === PaymentStatus.Refunded) return "CashOut";
    if (
      payment.source === PaymentSource.SupplierPayment ||
      payment.source === PaymentSource.StaffSettlement
    ) {
      return "CashOut";
    }
    return "CashIn";
  }

  private serializeCashActivityPayment(payment: any, sessionNumber?: string) {
    const cashComponent = this.paymentCashAmount(payment);
    const direction = this.paymentCashDirection(payment);
    const amount =
      payment.status === PaymentStatus.Refunded
        ? Math.min(
            this.toNumber(payment.refundedAmount ?? payment.amount),
            cashComponent,
          )
        : cashComponent;
    return {
      id: `payment:${payment.id}`,
      sourceId: payment.id,
      kind: "payment",
      activityType:
        payment.status === PaymentStatus.Refunded ? "refund" : "payment",
      direction,
      amount: this.roundMoney(amount),
      title:
        payment.status === PaymentStatus.Refunded
          ? "Cash refund"
          : payment.source === PaymentSource.SupplierPayment
            ? "Supplier cash payment"
            : payment.source === PaymentSource.StaffSettlement
              ? "Staff cash settlement"
              : "Cash payment received",
      source: payment.source,
      sourceReference: payment.sourceReference,
      referenceNumber: payment.referenceNumber,
      receiptNumber: payment.receiptNumber,
      status: payment.status,
      operator: payment.receivedByName || "System",
      occurredAt: payment.receivedAt,
      cashSessionId: payment.cashSessionId,
      sessionNumber: sessionNumber ?? null,
      outletId: payment.outletId,
      businessDayId: payment.businessDayId,
      terminalId: payment.terminalId,
      note: payment.refundReason || payment.note || null,
    };
  }

  private serializeCashActivityMovement(
    movement: any,
    session?: { sessionNumber: string; terminalId: string | null },
  ) {
    const note = this.cleanText(movement.note);
    const lower = note.toLowerCase();
    const activityType = lower.includes("void reversal for movement")
      ? "reversal"
      : lower === "opening cash" || lower === "resume opening cash"
        ? "opening"
        : "movement";
    return {
      id: `movement:${movement.id}`,
      sourceId: movement.id,
      kind: "movement",
      activityType,
      direction: movement.direction,
      amount: this.toNumber(movement.amount),
      title:
        activityType === "opening"
          ? lower === "resume opening cash"
            ? "Resume opening cash"
            : "Opening cash"
          : activityType === "reversal"
            ? "Cash movement reversal"
            : movement.direction === CashMovementDirection.CashIn
              ? "Cash In"
              : "Cash Out",
      source: movement.source ?? PaymentSource.Manual,
      sourceReference: movement.sourceReference,
      referenceNumber: movement.sourceReference,
      receiptNumber: null,
      status: activityType === "reversal" ? "Reversal" : "Recorded",
      operator: movement.userName || "System",
      occurredAt: movement.createdAt,
      cashSessionId: movement.cashSessionId,
      sessionNumber: session?.sessionNumber ?? null,
      outletId: movement.outletId,
      businessDayId: movement.businessDayId,
      terminalId: session?.terminalId ?? null,
      note: movement.note,
    };
  }

  async getCashActivity(
    businessId: string,
    query: CashActivityQueryDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    this.assertRequestedOutletMatchesWorkContext(
      workContextOutlet.id,
      query.outletId,
    );
    const requested = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const direction = this.normalizeCashActivityDirection(query.direction);
    const activityType = this.cleanText(query.activityType).toLowerCase();
    const supportedActivityTypes = new Set([
      "",
      "all",
      "movement",
      "opening",
      "reversal",
      "payment",
      "refund",
    ]);
    if (!supportedActivityTypes.has(activityType)) {
      throw new BadRequestException(
        "Cash activity type must be movement, opening, reversal, payment, refund, or all",
      );
    }
    const search = this.cleanText(query.search);
    const operator = this.cleanText(query.operator);
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    const dateFilter = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };

    let allowedSessionIds: string[] | null = null;
    if (this.cleanText(query.terminalId)) {
      const sessions = await this.prisma.cashSession.findMany({
        where: {
          businessId,
          outletId: workContextOutlet.id,
          terminalId: this.cleanText(query.terminalId),
          ...(this.cleanText(query.businessDayId)
            ? { businessDayId: this.cleanText(query.businessDayId) }
            : {}),
        },
        select: { id: true },
      });
      allowedSessionIds = sessions.map((session) => session.id);
    }
    if (this.cleanText(query.cashSessionId)) {
      const requestedSessionId = this.cleanText(query.cashSessionId);
      const requestedSession = await this.prisma.cashSession.findFirst({
        where: {
          id: requestedSessionId,
          businessId,
          outletId: workContextOutlet.id,
        },
        select: { id: true },
      });
      if (!requestedSession) {
        throw new NotFoundException(
          "Cash drawer session not found in the active outlet",
        );
      }
      allowedSessionIds = allowedSessionIds
        ? allowedSessionIds.filter((id) => id === requestedSessionId)
        : [requestedSessionId];
    }

    const includeMovements =
      !activityType ||
      activityType === "all" ||
      ["movement", "opening", "reversal"].includes(activityType);
    const includePayments =
      !activityType ||
      activityType === "all" ||
      ["payment", "refund"].includes(activityType);

    const movementConditions: Prisma.CashMovementWhereInput[] = [];
    if (search) {
      movementConditions.push({
        OR: [
          { note: { contains: search, mode: "insensitive" } },
          { sourceReference: { contains: search, mode: "insensitive" } },
          { userName: { contains: search, mode: "insensitive" } },
          { id: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    if (activityType === "opening") {
      movementConditions.push({
        OR: [
          { note: { equals: "Opening cash", mode: "insensitive" } },
          { note: { equals: "Resume opening cash", mode: "insensitive" } },
        ],
      });
    } else if (activityType === "reversal") {
      movementConditions.push({
        note: { contains: "Void reversal for movement", mode: "insensitive" },
      });
    } else if (activityType === "movement") {
      movementConditions.push({
        NOT: [
          { note: { equals: "Opening cash", mode: "insensitive" } },
          { note: { equals: "Resume opening cash", mode: "insensitive" } },
          { note: { contains: "Void reversal for movement", mode: "insensitive" } },
        ],
      });
    }

    const movementWhere: Prisma.CashMovementWhereInput = {
      businessId,
      outletId: workContextOutlet.id,
      amount: { gt: 0 },
      ...(this.cleanText(query.businessDayId)
        ? { businessDayId: this.cleanText(query.businessDayId) }
        : {}),
      ...(allowedSessionIds ? { cashSessionId: { in: allowedSessionIds } } : {}),
      ...(direction ? { direction } : {}),
      ...(Object.keys(dateFilter).length > 0 ? { createdAt: dateFilter } : {}),
      ...(operator
        ? { userName: { contains: operator, mode: "insensitive" } }
        : {}),
      ...(movementConditions.length ? { AND: movementConditions } : {}),
    };

    const cashComponentWhere: Prisma.PaymentReceiptWhereInput = {
      OR: [
        { method: PaymentMethod.Cash, amount: { gt: 0 } },
        {
          method: PaymentMethod.Mixed,
          parts: {
            some: { method: PaymentMethod.Cash, amount: { gt: 0 } },
          },
        },
      ],
    };
    const paymentDirectionWhere: Prisma.PaymentReceiptWhereInput =
      direction === "CashIn"
        ? {
            status: { notIn: [PaymentStatus.Voided, PaymentStatus.Failed, PaymentStatus.Refunded] },
            source: { notIn: [PaymentSource.SupplierPayment, PaymentSource.StaffSettlement] },
          }
        : direction === "CashOut"
          ? {
              OR: [
                { status: PaymentStatus.Refunded },
                {
                  status: { notIn: [PaymentStatus.Voided, PaymentStatus.Failed] },
                  source: { in: [PaymentSource.SupplierPayment, PaymentSource.StaffSettlement] },
                },
              ],
            }
          : { status: { notIn: [PaymentStatus.Voided, PaymentStatus.Failed] } };
    const paymentWhere: Prisma.PaymentReceiptWhereInput = {
      businessId,
      outletId: workContextOutlet.id,
      AND: [cashComponentWhere, paymentDirectionWhere],
      ...(this.cleanText(query.terminalId)
        ? { terminalId: this.cleanText(query.terminalId) }
        : {}),
      ...(this.cleanText(query.businessDayId)
        ? { businessDayId: this.cleanText(query.businessDayId) }
        : {}),
      ...(this.cleanText(query.cashSessionId)
        ? { cashSessionId: this.cleanText(query.cashSessionId) }
        : {}),
      ...(Object.keys(dateFilter).length > 0 ? { receivedAt: dateFilter } : {}),
      ...(operator
        ? { receivedByName: { contains: operator, mode: "insensitive" } }
        : {}),
      ...(activityType === "refund"
        ? { status: PaymentStatus.Refunded }
        : activityType === "payment"
          ? { status: { not: PaymentStatus.Refunded } }
          : {}),
      ...(search
        ? {
            OR: [
              { receiptNumber: { contains: search, mode: "insensitive" } },
              { sourceReference: { contains: search, mode: "insensitive" } },
              { referenceNumber: { contains: search, mode: "insensitive" } },
              { accountName: { contains: search, mode: "insensitive" } },
              { receivedByName: { contains: search, mode: "insensitive" } },
              { note: { contains: search, mode: "insensitive" } },
              { refundReason: { contains: search, mode: "insensitive" } },
              { id: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [movementTotal, paymentTotal] = await Promise.all([
      includeMovements ? this.prisma.cashMovement.count({ where: movementWhere }) : 0,
      includePayments ? this.prisma.paymentReceipt.count({ where: paymentWhere }) : 0,
    ]);
    const total = movementTotal + paymentTotal;
    const resolved = resolvePaginationForTotal(requested, total, {
      emptyTotalPages: 1,
    });
    const candidateTake = resolved.skip + resolved.pageSize;
    const [movements, payments] = await Promise.all([
      includeMovements
        ? this.prisma.cashMovement.findMany({
            where: movementWhere,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: candidateTake,
          })
        : [],
      includePayments
        ? this.prisma.paymentReceipt.findMany({
            where: paymentWhere,
            include: { parts: true },
            orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
            take: candidateTake,
          })
        : [],
    ]);

    const sessionIds = Array.from(
      new Set(
        [...movements, ...payments]
          .map((record: any) => record.cashSessionId)
          .filter(Boolean),
      ),
    ) as string[];
    const sessionRows = sessionIds.length
      ? await this.prisma.cashSession.findMany({
          where: {
            businessId,
            outletId: workContextOutlet.id,
            id: { in: sessionIds },
          },
          select: { id: true, sessionNumber: true, terminalId: true },
        })
      : [];
    const sessionMap = new Map<
      string,
      { id: string; sessionNumber: string; terminalId: string | null }
    >(sessionRows.map((session) => [session.id, session]));

    const candidates = [
      ...movements.map((movement) =>
        this.serializeCashActivityMovement(
          movement,
          movement.cashSessionId
            ? sessionMap.get(movement.cashSessionId)
            : undefined,
        ),
      ),
      ...payments.map((payment) =>
        this.serializeCashActivityPayment(
          payment,
          payment.cashSessionId
            ? sessionMap.get(payment.cashSessionId)?.sessionNumber
            : undefined,
        ),
      ),
    ]
      .filter((item) => item.direction && item.amount > 0)
      .sort((left, right) => {
        const timeDifference =
          new Date(right.occurredAt).getTime() -
          new Date(left.occurredAt).getTime();
        return timeDifference || right.id.localeCompare(left.id);
      });
    const items = candidates.slice(
      resolved.skip,
      resolved.skip + resolved.pageSize,
    );

    return {
      activities: items,
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: items.length,
        },
        { emptyTotalPages: 1 },
      ),
      totals: {
        recordCount: total,
        movementCount: movementTotal,
        paymentCount: paymentTotal,
      },
      filters: {
        outletId: workContextOutlet.id,
        terminalId: query.terminalId ?? null,
        businessDayId: query.businessDayId ?? null,
        cashSessionId: query.cashSessionId ?? null,
        direction: direction ?? null,
        activityType: query.activityType ?? null,
        operator: query.operator ?? null,
        search: query.search ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
  }

  async getSettlementHistory(
    businessId: string,
    query: SettlementHistoryQueryDto = {},
    selectedOutletId?: string,
  ) {
    const workContextOutlet = await this.resolveActiveWorkContextOutlet(
      this.prisma,
      businessId,
      selectedOutletId,
    );
    const workContextOutletId = workContextOutlet.id;

    const requested = parsePagination(query, {
      defaultPageSize: 25,
      maxPageSize: 250,
    });
    const search = this.cleanText(query.search);
    const methodText = this.cleanText(query.method);
    const statusText = this.cleanText(query.status);
    const method = Object.values(PaymentMethod).find(
      (value) => value.toLowerCase() === methodText.toLowerCase(),
    );
    const status = Object.values(PaymentSettlementStatus).find(
      (value) => value.toLowerCase() === statusText.toLowerCase(),
    );
    if (methodText && methodText.toLowerCase() !== "all" && !method) {
      throw new BadRequestException("Unsupported settlement method filter");
    }
    if (statusText && statusText.toLowerCase() !== "all" && !status) {
      throw new BadRequestException("Unsupported settlement status filter");
    }
    const settledAt: Prisma.DateTimeFilter = {};
    if (query.from) settledAt.gte = new Date(query.from);
    if (query.to) settledAt.lte = new Date(query.to);
    const where: Prisma.PaymentSettlementBatchWhereInput = {
      businessId,
      outletId: workContextOutletId,
      ...(method ? { method } : {}),
      ...(status ? { status } : {}),
      ...(Object.keys(settledAt).length > 0 ? { settledAt } : {}),
      ...(search
        ? {
            OR: [
              { batchNumber: { contains: search, mode: "insensitive" } },
              { settlementReference: { contains: search, mode: "insensitive" } },
              { bankName: { contains: search, mode: "insensitive" } },
              { settledByName: { contains: search, mode: "insensitive" } },
              { note: { contains: search, mode: "insensitive" } },
              { id: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [total, aggregate] = await Promise.all([
      this.prisma.paymentSettlementBatch.count({ where }),
      this.prisma.paymentSettlementBatch.aggregate({
        where,
        _sum: { totalAmount: true },
      }),
    ]);
    const resolved = resolvePaginationForTotal(requested, total, {
      emptyTotalPages: 1,
    });
    const rows = await this.prisma.paymentSettlementBatch.findMany({
      where,
      orderBy: [{ settledAt: "desc" }, { id: "desc" }],
      skip: resolved.skip,
      take: resolved.pageSize,
      include: {
        bankAccount: {
          select: {
            id: true,
            code: true,
            bankName: true,
            accountName: true,
            accountNumber: true,
            branchName: true,
            currency: true,
            status: true,
          },
        },
      },
    });
    const items = rows.map((row) => ({
      ...row,
      totalAmount: row.totalAmount.toString(),
    }));
    return {
      batches: items,
      items,
      pagination: buildPaginationMeta(
        {
          page: resolved.page,
          pageSize: resolved.pageSize,
          total,
          itemCount: items.length,
        },
        { emptyTotalPages: 1 },
      ),
      totals: {
        recordCount: total,
        totalAmount: this.toNumber(aggregate._sum.totalAmount),
      },
      filters: {
        outletId: workContextOutletId,
        method: query.method ?? null,
        status: query.status ?? null,
        search: query.search ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
  }
}
