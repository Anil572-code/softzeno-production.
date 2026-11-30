import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { AccountingEvent, Prisma } from "@prisma/client";
import {
  FINANCE_ACCOUNT_ROLES,
  FinanceAccountRoleKey,
} from "../constants/finance-foundation.constants";
import {
  FINANCE_POSTING_COMPONENT_CODES as C,
  FINANCE_PAYROLL_POSTING_RULE_VERSION,
  FINANCE_POSTING_RULE_KEYS,
  FINANCE_POSTING_RULE_VERSION,
} from "../constants/finance-journal.constants";
import {
  FinancePostingInstruction,
  FinancePostingPlan,
} from "../contracts/finance-journal.contract";

@Injectable()
export class FinancePostingRuleRegistryService {
  resolve(event: AccountingEvent): FinancePostingPlan {
    switch (event.eventType) {
      case "POS_INVOICE_FINALIZED":
        return this.posInvoice(event);
      case "POS_CREDIT_NOTE_FINALIZED":
        return this.posCredit(event, false);
      case "POS_SALES_RETURN_FINALIZED":
        return this.posCredit(event, true);
      case "PAYMENT_SETTLED":
        return this.posPayment(event);
      case "CUSTOMER_COLLECTION_ALLOCATED":
        return this.customerCollection(event, false);
      case "CUSTOMER_COLLECTION_REVERSED":
        return this.customerCollection(event, true);
      case "CUSTOMER_ADVANCE_RECEIVED":
        return this.customerAdvanceReceipt(event, false);
      case "CUSTOMER_ADVANCE_REVERSED":
        return this.customerAdvanceReceipt(event, true);
      case "CUSTOMER_ADVANCE_APPLIED":
        return this.customerAdvanceApplication(event, false);
      case "CUSTOMER_ADVANCE_APPLICATION_REVERSED":
        return this.customerAdvanceApplication(event, true);
      case "AR_WRITE_OFF_POSTED":
        return this.receivableWriteOff(event, false);
      case "AR_WRITE_OFF_REVERSED":
        return this.receivableWriteOff(event, true);
      case "SUPPLIER_BILL_POSTED":
        return this.supplierBill(event);
      case "SUPPLIER_DEBIT_NOTE_POSTED":
        return this.supplierDebitNote(event);
      case "SUPPLIER_PAYMENT_ALLOCATED":
        return this.supplierPayment(event, false);
      case "SUPPLIER_PAYMENT_REVERSED":
        return this.supplierPayment(event, true);
      case "SUPPLIER_ADVANCE_PAID":
        return this.supplierAdvanceReceipt(event, false);
      case "SUPPLIER_ADVANCE_REVERSED":
        return this.supplierAdvanceReceipt(event, true);
      case "SUPPLIER_ADVANCE_APPLIED":
        return this.supplierAdvanceApplication(event, false);
      case "SUPPLIER_ADVANCE_APPLICATION_REVERSED":
        return this.supplierAdvanceApplication(event, true);
      case "PAYMENT_PROCESSOR_SETTLED":
        return this.processorSettlement(event);
      case "PAYMENT_VOIDED":
        return this.paymentAdjustment(event, false);
      case "PAYMENT_REFUNDED":
        return this.paymentAdjustment(event, true);
      case "BANK_DEPOSIT_POSTED":
        return this.bankDeposit(event, false);
      case "BANK_DEPOSIT_REVERSED":
        return this.bankDeposit(event, true);
      case "BANK_WITHDRAWAL_POSTED":
        return this.bankWithdrawal(event, false);
      case "BANK_WITHDRAWAL_REVERSED":
        return this.bankWithdrawal(event, true);
      case "BANK_TRANSFER_POSTED":
        return this.bankTransfer(event, false);
      case "BANK_TRANSFER_REVERSED":
        return this.bankTransfer(event, true);
      case "BANK_CHARGE_POSTED":
        return this.bankCharge(event, false);
      case "BANK_CHARGE_REVERSED":
        return this.bankCharge(event, true);
      case "BANK_INTEREST_POSTED":
        return this.bankInterest(event, false);
      case "BANK_INTEREST_REVERSED":
        return this.bankInterest(event, true);
      case "PAYROLL_PAYMENT_POSTED":
        return this.payrollPayment(event, false);
      case "PAYROLL_PAYMENT_REVERSED":
        return this.payrollPayment(event, true);
      case "PAYROLL_LEDGER_RECOVERY_POSTED":
        return this.payrollLedgerRecovery(event);
      case "INVENTORY_RECEIPT":
        return this.inventoryReceipt(event);
      case "INVENTORY_CONSUMPTION":
        return this.inventoryConsumption(event);
      case "INVENTORY_WASTAGE":
        return this.inventoryWastage(event);
      case "INVENTORY_ADJUSTMENT":
        return this.inventoryAdjustment(event);
      case "PAYROLL_POSTED":
        return this.payrollPosted(event);
      case "MIGRATION_OPENING_BALANCE":
        return this.migrationOpeningBalance(event);
      default:
        throw new ConflictException(`No Finance posting rule is registered for accounting event type ${event.eventType}.`);
    }
  }

  private posInvoice(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const metadata =
      event.metadataSnapshot &&
      !Array.isArray(event.metadataSnapshot) &&
      typeof event.metadataSnapshot === "object"
        ? (event.metadataSnapshot as Record<string, unknown>)
        : {};
    const marketValueCustomerRelief = new Prisma.Decimal(
      String(metadata.marketValueCustomerReliefAmount ?? "0"),
    ).toDecimalPlaces(2);
    const customerPayable = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(event.grossAmount).minus(
        marketValueCustomerRelief,
      ),
    ).toDecimalPlaces(2);
    const suppliedCustomerPayable = new Prisma.Decimal(
      String(metadata.customerPayableAmount ?? customerPayable.toFixed(2)),
    ).toDecimalPlaces(2);

    if (!suppliedCustomerPayable.equals(customerPayable)) {
      throw new BadRequestException(
        `POS invoice customer payable does not reconcile. Fiscal=${new Prisma.Decimal(event.grossAmount).toFixed(2)} MarketValueRelief=${marketValueCustomerRelief.toFixed(2)} Payable=${suppliedCustomerPayable.toFixed(2)} Expected=${customerPayable.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING,
      "DEBIT",
      customerPayable,
      "POS invoice customer receivable clearing",
    );
    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE,
      "DEBIT",
      marketValueCustomerRelief,
      "NC / Complimentary customer relief - market-value fiscal treatment",
    );
    this.addRevenue(lines, components, "CREDIT");
    const outputVat = event.outputVatAmount ?? new Prisma.Decimal(0);
    if (outputVat.greaterThan(0)) {
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE, "CREDIT", outputVat, "Output VAT"));
    }
    const discount = this.amount(components, C.SALES_DISCOUNT);
    if (discount.greaterThan(0)) {
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS, "DEBIT", discount, "Sales discount"));
    }
    this.assertPlanBalanced(lines, event, "POS invoice");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.POS_INVOICE_FINALIZED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `POS invoice ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private posCredit(event: AccountingEvent, salesReturn: boolean): FinancePostingPlan {
    const components = this.components(event);
    const lines: FinancePostingInstruction[] = [
      this.line(
        salesReturn ? FINANCE_ACCOUNT_ROLES.SALES_RETURNS : FINANCE_ACCOUNT_ROLES.SALES_RETURNS,
        "DEBIT",
        this.revenueTotal(components),
        salesReturn ? "Sales return" : "Credit note sales reversal",
      ),
    ];
    const outputVat = event.outputVatAmount ?? new Prisma.Decimal(0);
    if (outputVat.greaterThan(0)) {
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE, "DEBIT", outputVat, "Output VAT reversal"));
    }
    const discount = this.amount(components, C.SALES_DISCOUNT);
    if (discount.greaterThan(0)) {
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS, "CREDIT", discount, "Sales discount reversal"));
    }
    lines.push(this.line(FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING, "CREDIT", event.grossAmount, "POS receivable reduction"));
    this.assertPlanBalanced(lines, event, salesReturn ? "POS sales return" : "POS credit note");
    return {
      postingRuleKey: salesReturn
        ? FINANCE_POSTING_RULE_KEYS.POS_SALES_RETURN_FINALIZED
        : FINANCE_POSTING_RULE_KEYS.POS_CREDIT_NOTE_FINALIZED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${salesReturn ? "POS sales return" : "POS credit note"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private posPayment(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const lines: FinancePostingInstruction[] = [];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", this.amount(components, C.CASH), "Cash settlement");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "DEBIT", this.amount(components, C.QR), "QR clearing");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "DEBIT", this.amount(components, C.CARD), "Card clearing");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING, "DEBIT", this.amount(components, C.DIGITAL_PAYMENT), "Digital Payment clearing");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", this.amount(components, C.BANK), "Direct Bank Transfer received");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING, "DEBIT", this.amount(components, C.CHEQUE), "Cheque received into Cheques in Hand");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, "DEBIT", this.amount(components, C.CREDIT), "Credit receivable");
    lines.push(this.line(FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING, "CREDIT", event.grossAmount, "POS receivable clearing settlement"));
    this.assertPlanBalanced(lines, event, "POS payment settlement");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.POS_PAYMENT_SETTLED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `POS payment settlement ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private customerCollection(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const lines: FinancePostingInstruction[] = [];
    const cash = this.amount(components, C.CASH);
    const qr = this.amount(components, C.QR);
    const card = this.amount(components, C.CARD);
    const discount = this.amount(components, C.SALES_DISCOUNT);

    if (!reversed) {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", cash, "Customer collection - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "DEBIT", qr, "Customer collection - QR clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "DEBIT", card, "Customer collection - card clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS, "DEBIT", discount, "Governed settlement discount");
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, "CREDIT", event.grossAmount, "Customer receivable settled"));
    } else {
      lines.push(this.line(FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, "DEBIT", event.grossAmount, "Customer receivable restored"));
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", cash, "Customer collection reversal - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "CREDIT", qr, "Customer collection reversal - QR clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "CREDIT", card, "Customer collection reversal - card clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.SALES_DISCOUNTS, "CREDIT", discount, "Settlement discount reversal");
    }

    this.assertPlanBalanced(lines, event, reversed ? "customer collection reversal" : "customer collection");
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.CUSTOMER_COLLECTION_REVERSED
        : FINANCE_POSTING_RULE_KEYS.CUSTOMER_COLLECTION_ALLOCATED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Customer collection reversal" : "Customer collection"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private customerAdvanceReceipt(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const cash = this.amount(components, C.CASH);
    const qr = this.amount(components, C.QR);
    const card = this.amount(components, C.CARD);
    const digital = this.amount(components, C.DIGITAL_PAYMENT);
    const cheque = this.amount(components, C.CHEQUE);
    const bank = this.amount(components, C.BANK);
    const received = cash
      .add(qr)
      .add(card)
      .add(digital)
      .add(cheque)
      .add(bank)
      .toDecimalPlaces(2);
    if (!received.equals(event.grossAmount)) {
      throw new BadRequestException(
        `Customer advance payment components must equal event grossAmount. Components=${received.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    if (!reversed) {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", cash, "Customer advance - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "DEBIT", qr, "Customer advance - QR clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "DEBIT", card, "Customer advance - card clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING, "DEBIT", digital, "Customer advance - digital payment clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING, "DEBIT", cheque, "Customer advance - cheque clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", bank, "Customer advance - bank");
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
          "CREDIT",
          event.grossAmount,
          "Customer advance liability recognized",
        ),
      );
    } else {
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
          "DEBIT",
          event.grossAmount,
          "Customer advance liability reversed",
        ),
      );
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", cash, "Customer advance reversal - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "CREDIT", qr, "Customer advance reversal - QR clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "CREDIT", card, "Customer advance reversal - card clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING, "CREDIT", digital, "Customer advance reversal - digital payment clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING, "CREDIT", cheque, "Customer advance reversal - cheque clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", bank, "Customer advance reversal - bank");
    }

    this.assertPlanBalanced(lines, event, reversed ? "customer advance reversal" : "customer advance receipt");
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.CUSTOMER_ADVANCE_REVERSED
        : FINANCE_POSTING_RULE_KEYS.CUSTOMER_ADVANCE_RECEIVED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Customer advance reversal" : "Customer advance received"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private customerAdvanceApplication(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const applied = this.amount(components, C.CUSTOMER_ADVANCE_APPLICATION).toDecimalPlaces(2);
    if (!applied.equals(event.grossAmount)) {
      throw new BadRequestException(
        `Customer advance application component must equal event grossAmount. Component=${applied.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }
    const lines: FinancePostingInstruction[] = reversed
      ? [
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
            "DEBIT",
            event.grossAmount,
            "Receivable restored after advance allocation reversal",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
            "CREDIT",
            event.grossAmount,
            "Customer advance liability restored",
          ),
        ]
      : [
          this.line(
            FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
            "DEBIT",
            event.grossAmount,
            "Customer advance liability applied",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
            "CREDIT",
            event.grossAmount,
            "Customer receivable settled from advance",
          ),
        ];
    this.assertPlanBalanced(
      lines,
      event,
      reversed ? "customer advance application reversal" : "customer advance application",
    );
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.CUSTOMER_ADVANCE_APPLICATION_REVERSED
        : FINANCE_POSTING_RULE_KEYS.CUSTOMER_ADVANCE_APPLIED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Customer advance application reversal" : "Customer advance applied"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private receivableWriteOff(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const writeOff = this.amount(components, C.AR_WRITE_OFF).toDecimalPlaces(2);
    if (!writeOff.equals(event.grossAmount)) {
      throw new BadRequestException(
        `AR write-off component must equal event grossAmount. Component=${writeOff.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }
    const lines: FinancePostingInstruction[] = reversed
      ? [
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
            "DEBIT",
            event.grossAmount,
            "Receivable restored after governed write-off reversal",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
            "CREDIT",
            event.grossAmount,
            "Bad debt expense reversed",
          ),
        ]
      : [
          this.line(
            FINANCE_ACCOUNT_ROLES.BAD_DEBT_EXPENSE,
            "DEBIT",
            event.grossAmount,
            "Governed bad debt expense",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
            "CREDIT",
            event.grossAmount,
            "Customer receivable written off",
          ),
        ];
    this.assertPlanBalanced(
      lines,
      event,
      reversed ? "AR write-off reversal" : "AR write-off",
    );
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.AR_WRITE_OFF_REVERSED
        : FINANCE_POSTING_RULE_KEYS.AR_WRITE_OFF_POSTED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "AR write-off reversal" : "AR write-off"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private supplierBill(event: AccountingEvent): FinancePostingPlan {
    if (event.counterpartyKind !== "SUPPLIER") {
      throw new BadRequestException("Supplier Bill Finance event requires a SUPPLIER counterparty.");
    }

    const components = this.components(event);
    const directInventory = this.amount(components, C.INVENTORY_PURCHASE).toDecimalPlaces(2);
    const grni = this.amount(components, C.GRNI_CLEARING).toDecimalPlaces(2);
    const ppvDebit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_DEBIT).toDecimalPlaces(2);
    const ppvCredit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_CREDIT).toDecimalPlaces(2);
    const operatingExpense = this.amount(components, C.OPERATING_EXPENSE_PURCHASE).toDecimalPlaces(2);
    const capitalAsset = this.amount(components, C.CAPITAL_ASSET_PURCHASE).toDecimalPlaces(2);
    const net = directInventory
      .add(grni)
      .add(ppvDebit)
      .add(operatingExpense)
      .add(capitalAsset)
      .minus(ppvCredit)
      .toDecimalPlaces(2);
    const inputVat = new Prisma.Decimal(event.inputVatAmount ?? 0).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);

    if (event.netAmount && !new Prisma.Decimal(event.netAmount).toDecimalPlaces(2).equals(net)) {
      throw new BadRequestException(
        `Supplier Bill GRNI/PPV economics must equal event netAmount. Economics=${net.toFixed(2)} Net=${new Prisma.Decimal(event.netAmount).toFixed(2)}.`,
      );
    }
    if (!net.add(inputVat).equals(gross)) {
      throw new BadRequestException(
        `Supplier Bill net plus Input VAT must equal grossAmount. Net=${net.toFixed(2)} InputVAT=${inputVat.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "DEBIT", directInventory, "Supplier Bill - direct inventory purchase without GRNI basis");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.GRNI, "DEBIT", grni, "Supplier Bill clears received-not-invoiced liability");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "DEBIT", ppvDebit, "Supplier Bill unfavorable purchase-price variance");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "CREDIT", ppvCredit, "Supplier Bill favorable purchase-price variance");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE, "DEBIT", operatingExpense, "Supplier Bill - general operating purchase expense");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.FIXED_ASSETS, "DEBIT", capitalAsset, "Supplier Bill - capital asset purchase");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE, "DEBIT", inputVat, "Supplier Bill - recoverable Input VAT");
    lines.push(
      this.line(
        FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
        "CREDIT",
        gross,
        "Supplier Bill payable recognized",
      ),
    );

    this.assertPlanBalanced(lines, event, "supplier bill GRNI");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.SUPPLIER_BILL_POSTED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Supplier Bill ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private supplierDebitNote(event: AccountingEvent): FinancePostingPlan {
    if (event.counterpartyKind !== "SUPPLIER") {
      throw new BadRequestException("Supplier Debit Note Finance event requires a SUPPLIER counterparty.");
    }

    const components = this.components(event);
    const legacyInventoryReturn = this.amount(components, C.INVENTORY_PURCHASE_RETURN).toDecimalPlaces(2);
    const returnClearing = this.amount(components, C.INVENTORY_RETURN_COST).toDecimalPlaces(2);
    const ppvDebit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_DEBIT).toDecimalPlaces(2);
    const ppvCredit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_CREDIT).toDecimalPlaces(2);
    const inputVat = new Prisma.Decimal(event.inputVatAmount ?? 0).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const netCredit = new Prisma.Decimal(event.netAmount ?? 0).toDecimalPlaces(2);

    if (returnClearing.gt(0)) {
      const representedNet = returnClearing.add(ppvCredit).minus(ppvDebit).toDecimalPlaces(2);
      if (!representedNet.equals(netCredit)) {
        throw new BadRequestException(
          `Supplier Debit Note return-clearing/PPV economics must equal netAmount. Economics=${representedNet.toFixed(2)} Net=${netCredit.toFixed(2)}.`,
        );
      }
    } else if (!legacyInventoryReturn.equals(netCredit)) {
      throw new BadRequestException(
        `Supplier Debit Note component total must equal event netAmount. Components=${legacyInventoryReturn.toFixed(2)} Net=${netCredit.toFixed(2)}.`,
      );
    }

    if (!netCredit.add(inputVat).equals(gross)) {
      throw new BadRequestException(
        `Supplier Debit Note net plus Input VAT reversal must equal grossAmount. Net=${netCredit.toFixed(2)} InputVAT=${inputVat.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [
      this.line(
        FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
        "DEBIT",
        gross,
        "Supplier Debit Note reduces payable",
      ),
    ];

    if (returnClearing.gt(0)) {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "DEBIT", ppvDebit, "Supplier return unfavorable purchase-price variance");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING, "CREDIT", returnClearing, "Supplier credit clears physical-return receivable");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "CREDIT", ppvCredit, "Supplier return favorable purchase-price variance");
    } else {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", legacyInventoryReturn, "Supplier Debit Note - legacy direct inventory purchase return");
    }
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE, "CREDIT", inputVat, "Supplier Debit Note - Input VAT reversal");

    this.assertPlanBalanced(lines, event, "supplier debit note return clearing");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.SUPPLIER_DEBIT_NOTE_POSTED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Supplier Debit Note ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private supplierAdvanceReceipt(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const cash = this.amount(components, C.CASH);
    const bank = this.amount(components, C.BANK);
    const paid = cash.add(bank).toDecimalPlaces(2);
    if (!paid.equals(event.grossAmount)) {
      throw new BadRequestException(
        `Supplier advance payment components must equal event grossAmount. Components=${paid.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    if (!reversed) {
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
          "DEBIT",
          event.grossAmount,
          "Supplier advance asset recognized",
        ),
      );
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", cash, "Supplier advance - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", bank, "Supplier advance - bank");
    } else {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", cash, "Supplier advance reversal - cash restored");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", bank, "Supplier advance reversal - bank restored");
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
          "CREDIT",
          event.grossAmount,
          "Supplier advance asset reversed",
        ),
      );
    }

    this.assertPlanBalanced(
      lines,
      event,
      reversed ? "supplier advance reversal" : "supplier advance payment",
    );
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.SUPPLIER_ADVANCE_REVERSED
        : FINANCE_POSTING_RULE_KEYS.SUPPLIER_ADVANCE_PAID,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Supplier advance reversal" : "Supplier advance paid"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private supplierAdvanceApplication(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const applied = this.amount(components, C.SUPPLIER_ADVANCE_APPLICATION).toDecimalPlaces(2);
    if (!applied.equals(event.grossAmount)) {
      throw new BadRequestException(
        `Supplier advance application component must equal event grossAmount. Component=${applied.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = reversed
      ? [
          this.line(
            FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
            "DEBIT",
            event.grossAmount,
            "Supplier advance asset restored",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
            "CREDIT",
            event.grossAmount,
            "Supplier payable restored after advance allocation reversal",
          ),
        ]
      : [
          this.line(
            FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
            "DEBIT",
            event.grossAmount,
            "Supplier payable settled from advance",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
            "CREDIT",
            event.grossAmount,
            "Supplier advance asset applied",
          ),
        ];

    this.assertPlanBalanced(
      lines,
      event,
      reversed ? "supplier advance application reversal" : "supplier advance application",
    );

    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.SUPPLIER_ADVANCE_APPLICATION_REVERSED
        : FINANCE_POSTING_RULE_KEYS.SUPPLIER_ADVANCE_APPLIED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Supplier advance application reversal" : "Supplier advance applied"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private supplierPayment(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const components = this.components(event);
    const cash = this.amount(components, C.CASH);
    const bank = this.amount(components, C.BANK);
    const settlementTotal = cash.add(bank).toDecimalPlaces(2);
    if (!settlementTotal.equals(event.grossAmount)) {
      throw new BadRequestException(
        `Supplier payment components must equal event grossAmount. Components=${settlementTotal.toFixed(2)} Gross=${event.grossAmount.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    if (!reversed) {
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
          "DEBIT",
          event.grossAmount,
          "Supplier payable settled",
        ),
      );
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", cash, "Supplier payment - cash");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", bank, "Supplier payment - bank");
    } else {
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", cash, "Supplier payment reversal - cash restored");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", bank, "Supplier payment reversal - bank restored");
      lines.push(
        this.line(
          FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
          "CREDIT",
          event.grossAmount,
          "Supplier payable restored",
        ),
      );
    }

    this.assertPlanBalanced(lines, event, reversed ? "supplier payment reversal" : "supplier payment");
    return {
      postingRuleKey: reversed
        ? FINANCE_POSTING_RULE_KEYS.SUPPLIER_PAYMENT_REVERSED
        : FINANCE_POSTING_RULE_KEYS.SUPPLIER_PAYMENT_ALLOCATED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Supplier payment reversal" : "Supplier payment"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private paymentAdjustment(event: AccountingEvent, refunded: boolean): FinancePostingPlan {
    const components = this.components(event);
    const lines: FinancePostingInstruction[] = [
      this.line(
        FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING,
        "DEBIT",
        event.grossAmount,
        refunded ? "Refund restores POS receivable clearing" : "Void restores POS receivable clearing",
      ),
    ];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", this.amount(components, C.CASH), "Cash returned");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "CREDIT", this.amount(components, C.QR), "QR clearing reversed");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "CREDIT", this.amount(components, C.CARD), "Card clearing reversed");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING, "CREDIT", this.amount(components, C.DIGITAL_PAYMENT), "Digital Payment clearing reversed");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING, "CREDIT", this.amount(components, C.CHEQUE), "Cheque clearing reversed");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, "CREDIT", this.amount(components, C.CREDIT), "Credit receivable reversed");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", this.amount(components, C.BANK), "Settled/direct-bank refund from Bank Control");
    this.assertPlanBalanced(lines, event, refunded ? "Payment refund" : "Payment void");
    return {
      postingRuleKey: refunded
        ? FINANCE_POSTING_RULE_KEYS.PAYMENT_REFUNDED
        : FINANCE_POSTING_RULE_KEYS.PAYMENT_VOIDED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${refunded ? "Payment refund" : "Payment void"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private processorSettlement(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const qr = this.amount(components, C.QR_PROCESSOR_SETTLEMENT);
    const card = this.amount(components, C.CARD_PROCESSOR_SETTLEMENT);
    const digital = this.amount(components, C.DIGITAL_PAYMENT_PROCESSOR_SETTLEMENT);
    const cheque = this.amount(components, C.CHEQUE_CLEARANCE);
    const total = qr.add(card).add(digital).add(cheque);
    if (!total.equals(event.grossAmount)) {
      throw new BadRequestException("Payment clearing components must equal event grossAmount.");
    }
    const lines: FinancePostingInstruction[] = [
      this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", total, "Cleared payment deposited to Bank Control"),
    ];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.QR_CLEARING, "CREDIT", qr, "QR clearing settled");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CARD_CLEARING, "CREDIT", card, "Card clearing settled");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING, "CREDIT", digital, "Digital Payment clearing settled");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING, "CREDIT", cheque, "Cheque cleared from Cheques in Hand");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.PAYMENT_PROCESSOR_SETTLED,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Payment processor settlement ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private bankDeposit(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = reversed
      ? [
          this.line(FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", amount, "Cash restored from reversed bank deposit"),
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", amount, "Bank deposit reversed"),
        ]
      : [
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", amount, "Cash deposited to bank"),
          this.line(FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", amount, "Cash removed from drawer for bank deposit"),
        ];
    this.assertPlanBalanced(lines, event, reversed ? "bank deposit reversal" : "bank deposit");
    return {
      postingRuleKey: reversed ? "F4_BANK_DEPOSIT_REVERSED@1" : "F4_BANK_DEPOSIT_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Bank deposit reversal" : "Bank deposit"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private bankWithdrawal(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = reversed
      ? [
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", amount, "Bank withdrawal reversal restores bank"),
          this.line(FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "CREDIT", amount, "Cash removed after withdrawal reversal"),
        ]
      : [
          this.line(FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, "DEBIT", amount, "Cash received from bank withdrawal"),
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", amount, "Bank withdrawal"),
        ];
    this.assertPlanBalanced(lines, event, reversed ? "bank withdrawal reversal" : "bank withdrawal");
    return {
      postingRuleKey: reversed ? "F4_BANK_WITHDRAWAL_REVERSED@1" : "F4_BANK_WITHDRAWAL_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Bank withdrawal reversal" : "Bank withdrawal"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private bankTransfer(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = [
      this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", amount, reversed ? "Bank transfer reversal - source bank restored" : "Bank transfer - destination bank"),
      this.line(FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", amount, reversed ? "Bank transfer reversal - destination bank reduced" : "Bank transfer - source bank"),
    ];
    this.assertPlanBalanced(lines, event, reversed ? "bank transfer reversal" : "bank transfer");
    return {
      postingRuleKey: reversed ? "F4_BANK_TRANSFER_REVERSED@1" : "F4_BANK_TRANSFER_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Bank transfer reversal" : "Bank transfer"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private bankCharge(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = reversed
      ? [
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", amount, "Bank charge reversal restores bank"),
          this.line(FINANCE_ACCOUNT_ROLES.BANK_CHARGES_EXPENSE, "CREDIT", amount, "Bank charge expense reversed"),
        ]
      : [
          this.line(FINANCE_ACCOUNT_ROLES.BANK_CHARGES_EXPENSE, "DEBIT", amount, "Bank charge expense"),
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", amount, "Bank charge deducted"),
        ];
    this.assertPlanBalanced(lines, event, reversed ? "bank charge reversal" : "bank charge");
    return {
      postingRuleKey: reversed ? "F4_BANK_CHARGE_REVERSED@1" : "F4_BANK_CHARGE_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Bank charge reversal" : "Bank charge"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private bankInterest(event: AccountingEvent, reversed: boolean): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = reversed
      ? [
          this.line(FINANCE_ACCOUNT_ROLES.INTEREST_INCOME, "DEBIT", amount, "Bank interest income reversed"),
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "CREDIT", amount, "Bank interest reversal"),
        ]
      : [
          this.line(FINANCE_ACCOUNT_ROLES.BANK, "DEBIT", amount, "Bank interest received"),
          this.line(FINANCE_ACCOUNT_ROLES.INTEREST_INCOME, "CREDIT", amount, "Bank interest income"),
        ];
    this.assertPlanBalanced(lines, event, reversed ? "bank interest reversal" : "bank interest");
    return {
      postingRuleKey: reversed ? "F4_BANK_INTEREST_REVERSED@1" : "F4_BANK_INTEREST_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${reversed ? "Bank interest reversal" : "Bank interest"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }



  private payrollPayment(
    event: AccountingEvent,
    reversed: boolean,
  ): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);

    const lines = reversed
      ? [
          this.line(
            FINANCE_ACCOUNT_ROLES.BANK,
            "DEBIT",
            amount,
            "Payroll settlement reversal restores Bank",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
            "CREDIT",
            amount,
            "Payroll settlement reversal restores Salary Payable",
          ),
        ]
      : [
          this.line(
            FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
            "DEBIT",
            amount,
            "Salary & Wages Payable settled",
          ),
          this.line(
            FINANCE_ACCOUNT_ROLES.BANK,
            "CREDIT",
            amount,
            "Payroll paid from canonical Bank Account",
          ),
        ];

    this.assertPlanBalanced(
      lines,
      event,
      reversed
        ? "payroll bank settlement reversal"
        : "payroll bank settlement",
    );

    return {
      postingRuleKey: reversed
        ? "C-W3_PAYROLL_BANK_SETTLEMENT_REVERSED@1"
        : "C-W3_PAYROLL_BANK_SETTLEMENT_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${
        reversed
          ? "Payroll bank settlement reversal"
          : "Payroll bank settlement"
      } ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }


  private payrollLedgerRecovery(event: AccountingEvent): FinancePostingPlan {
    const amount = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const lines = [
      this.line(FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE, "DEBIT", amount, "Salary & Wages Payable settled by Employee Balance Recovery"),
      this.line(FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, "CREDIT", amount, "Staff receivable recovered from salary settlement"),
    ];
    this.assertPlanBalanced(lines, event, "payroll ledger recovery");
    return {
      postingRuleKey: "COMP-B3_PAYROLL_LEDGER_RECOVERY_POSTED@1",
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Employee Balance Recovery ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }


  private inventoryReceipt(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const receipt = this.amount(components, C.INVENTORY_RECEIPT_VALUE).toDecimalPlaces(2);
    const replacement = this.amount(components, C.SUPPLIER_REPLACEMENT_VALUE).toDecimalPlaces(2);
    const total = receipt.add(replacement).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);

    if (!total.equals(gross) || !total.gt(0)) {
      throw new BadRequestException(
        `Inventory receipt components must equal grossAmount. Components=${total.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }
    if (receipt.gt(0) && replacement.gt(0)) {
      throw new BadRequestException("Inventory receipt cannot be both a Procurement GRN and a supplier replacement.");
    }

    const lines: FinancePostingInstruction[] = [
      this.line(FINANCE_ACCOUNT_ROLES.INVENTORY, "DEBIT", total, replacement.gt(0) ? "No-charge supplier replacement received" : "Goods received into Inventory"),
      this.line(
        replacement.gt(0) ? FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING : FINANCE_ACCOUNT_ROLES.GRNI,
        "CREDIT",
        total,
        replacement.gt(0) ? "Supplier replacement clears return receivable" : "Goods received not invoiced liability recognized",
      ),
    ];

    this.assertPlanBalanced(lines, event, "inventory receipt");
    return {
      postingRuleKey: replacement.gt(0)
        ? FINANCE_POSTING_RULE_KEYS.INVENTORY_SUPPLIER_REPLACEMENT
        : FINANCE_POSTING_RULE_KEYS.INVENTORY_RECEIPT,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `${replacement.gt(0) ? "Supplier replacement" : "Inventory receipt"} ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private migrationOpeningBalance(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const inventory = this.amount(components, C.MIGRATION_INVENTORY_OPENING).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    if (!inventory.equals(gross) || !inventory.gt(0)) {
      throw new BadRequestException(
        `Inventory migration opening component must equal grossAmount. Inventory=${inventory.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }
    const lines: FinancePostingInstruction[] = [
      this.line(FINANCE_ACCOUNT_ROLES.INVENTORY, "DEBIT", inventory, "Finance cutover Inventory recognized"),
      this.line(FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING, "CREDIT", inventory, "Finance cutover Inventory opening-balance clearing"),
    ];
    this.assertPlanBalanced(lines, event, "inventory migration opening");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.MIGRATION_INVENTORY_OPENING,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Inventory Finance cutover ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private inventoryConsumption(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const food = this.amount(components, C.INVENTORY_COGS_FOOD).toDecimalPlaces(2);
    const beverage = this.amount(components, C.INVENTORY_COGS_BEVERAGE).toDecimalPlaces(2);
    const other = this.amount(components, C.INVENTORY_COGS_OTHER).toDecimalPlaces(2);
    const total = food.add(beverage).add(other).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);

    if (!total.equals(gross)) {
      throw new BadRequestException(
        `Inventory consumption components must equal grossAmount. Components=${total.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.FOOD_COGS, "DEBIT", food, "Food inventory cost of sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BEVERAGE_COGS, "DEBIT", beverage, "Beverage inventory cost of sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.OTHER_COGS, "DEBIT", other, "Other inventory cost of sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", total, "Inventory consumed");

    this.assertPlanBalanced(lines, event, "inventory consumption");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_CONSUMPTION,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Inventory consumption ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private inventoryWastage(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const wastage = this.amount(components, C.INVENTORY_WASTAGE).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);

    if (!wastage.equals(gross)) {
      throw new BadRequestException(
        `Inventory wastage component must equal grossAmount. Wastage=${wastage.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE,
      "DEBIT",
      wastage,
      "Inventory wastage / shrinkage expense",
    );
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", wastage, "Inventory written off");

    this.assertPlanBalanced(lines, event, "inventory wastage");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_WASTAGE,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Inventory wastage ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private inventoryAdjustment(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const returnCost = this.amount(components, C.INVENTORY_RETURN_COST).toDecimalPlaces(2);
    const legacyBill = this.amount(components, C.LEGACY_INVENTORY_BILL_RECLASS).toDecimalPlaces(2);
    const legacyReturn = this.amount(components, C.LEGACY_INVENTORY_RETURN_RECLASS).toDecimalPlaces(2);
    const grni = this.amount(components, C.GRNI_CLEARING).toDecimalPlaces(2);
    const ppvDebit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_DEBIT).toDecimalPlaces(2);
    const ppvCredit = this.amount(components, C.PURCHASE_PRICE_VARIANCE_CREDIT).toDecimalPlaces(2);

    if (returnCost.gt(0) && legacyReturn.equals(0) && legacyBill.equals(0)) {
      const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
      if (!returnCost.equals(gross)) {
        throw new BadRequestException(`Supplier return cost must equal grossAmount. ReturnCost=${returnCost.toFixed(2)} Gross=${gross.toFixed(2)}.`);
      }
      const lines = [
        this.line(FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING, "DEBIT", returnCost, "Physical goods returned to supplier awaiting credit/replacement"),
        this.line(FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", returnCost, "Inventory physically returned to supplier"),
      ];
      this.assertPlanBalanced(lines, event, "supplier physical return");
      return {
        postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_RETURN_TO_SUPPLIER,
        postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
        description: `Inventory supplier return ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
        lines,
      };
    }

    if (legacyBill.gt(0)) {
      const debitTotal = grni.add(ppvDebit).toDecimalPlaces(2);
      const creditTotal = legacyBill.add(ppvCredit).toDecimalPlaces(2);
      if (!debitTotal.equals(creditTotal)) {
        throw new BadRequestException(`Legacy Supplier Bill GRNI reclass is not balanced. Debit=${debitTotal.toFixed(2)} Credit=${creditTotal.toFixed(2)}.`);
      }
      const lines: FinancePostingInstruction[] = [];
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.GRNI, "DEBIT", grni, "Historical Supplier Bill receipt-basis GRNI clearing");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "DEBIT", ppvDebit, "Historical unfavorable Supplier Bill price variance");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", legacyBill, "Remove historical direct Supplier Bill Inventory debit");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "CREDIT", ppvCredit, "Historical favorable Supplier Bill price variance");
      this.assertPlanBalanced(lines, event, "legacy supplier bill GRNI reclass");
      return {
        postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_GRNI_LEGACY_BILL_RECLASS,
        postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
        description: `Historical GRNI Supplier Bill reclass ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
        lines,
      };
    }

    if (legacyReturn.gt(0)) {
      const debitTotal = legacyReturn.add(ppvDebit).toDecimalPlaces(2);
      const creditTotal = returnCost.add(ppvCredit).toDecimalPlaces(2);
      if (!debitTotal.equals(creditTotal)) {
        throw new BadRequestException(`Legacy Supplier Return reclass is not balanced. Debit=${debitTotal.toFixed(2)} Credit=${creditTotal.toFixed(2)}.`);
      }
      const lines: FinancePostingInstruction[] = [];
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "DEBIT", legacyReturn, "Undo historical Supplier Debit Note direct Inventory credit");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "DEBIT", ppvDebit, "Historical supplier-return unfavorable variance");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING, "CREDIT", returnCost, "Historical Supplier Return clears physical-return receivable");
      this.pushIf(lines, FINANCE_ACCOUNT_ROLES.PURCHASE_PRICE_VARIANCE, "CREDIT", ppvCredit, "Historical supplier-return favorable variance");
      this.assertPlanBalanced(lines, event, "legacy supplier return reclass");
      return {
        postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_RETURN_LEGACY_RECLASS,
        postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
        description: `Historical Supplier Return reclass ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
        lines,
      };
    }

    const increase = this.amount(components, C.INVENTORY_ADJUSTMENT_IN).toDecimalPlaces(2);
    const decrease = this.amount(components, C.INVENTORY_ADJUSTMENT_OUT).toDecimalPlaces(2);
    const gross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(2);
    const total = increase.add(decrease).toDecimalPlaces(2);

    if (!total.equals(gross)) {
      throw new BadRequestException(
        `Inventory adjustment components must equal grossAmount. Components=${total.toFixed(2)} Gross=${gross.toFixed(2)}.`,
      );
    }

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "DEBIT", increase, "Inventory adjustment increase");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE, "CREDIT", increase, "Inventory count/adjustment gain");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE, "DEBIT", decrease, "Inventory count/adjustment loss");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.INVENTORY, "CREDIT", decrease, "Inventory adjustment decrease");

    this.assertPlanBalanced(lines, event, "inventory adjustment");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.INVENTORY_ADJUSTMENT,
      postingRuleVersion: FINANCE_POSTING_RULE_VERSION,
      description: `Inventory adjustment ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private payrollPosted(event: AccountingEvent): FinancePostingPlan {
    const components = this.components(event);
    const grossPayroll = this.amount(components, C.GROSS_PAYROLL).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const legacyEmployeeDeductions = this.amount(
      components,
      C.EMPLOYEE_DEDUCTIONS,
    ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const incomeTax = this.amount(
      components,
      C.EMPLOYEE_INCOME_TAX,
    ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const employeeSsf = this.amount(components, C.EMPLOYEE_SSF).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const employeeCit = this.amount(components, C.EMPLOYEE_CIT).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const otherEmployeeDeductions = this.amount(
      components,
      C.OTHER_EMPLOYEE_DEDUCTIONS,
    ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const employerSsf = this.amount(components, C.EMPLOYER_SSF).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const employerCit = this.amount(components, C.EMPLOYER_CIT).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const otherEmployerContributions = this.amount(
      components,
      C.OTHER_EMPLOYER_CONTRIBUTIONS,
    ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const netPayable = this.amount(components, C.NET_PAYABLE).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const eventGross = new Prisma.Decimal(event.grossAmount).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const classifiedEmployeeDeductions = incomeTax
      .add(employeeSsf)
      .add(employeeCit)
      .add(otherEmployeeDeductions)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const usesExplicitClassification =
      classifiedEmployeeDeductions.greaterThan(0) ||
      employerSsf.greaterThan(0) ||
      employerCit.greaterThan(0) ||
      otherEmployerContributions.greaterThan(0);
    if (
      usesExplicitClassification &&
      legacyEmployeeDeductions.greaterThan(0)
    ) {
      throw new BadRequestException(
        "Payroll event cannot mix legacy generic deductions with explicit Finance classification.",
      );
    }
    const employeeDeductions = usesExplicitClassification
      ? classifiedEmployeeDeductions
      : legacyEmployeeDeductions;
    const reconstructedGross = employeeDeductions
      .add(netPayable)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    if (!grossPayroll.equals(eventGross)) {
      throw new BadRequestException(
        `Payroll gross component must equal grossAmount. Component=${grossPayroll.toFixed(2)} Gross=${eventGross.toFixed(2)}.`,
      );
    }
    if (!grossPayroll.equals(reconstructedGross)) {
      throw new BadRequestException(
        `Payroll does not reconcile. Gross=${grossPayroll.toFixed(2)} Deductions=${employeeDeductions.toFixed(2)} Net=${netPayable.toFixed(2)}.`,
      );
    }

    const employerContributions = employerSsf
      .add(employerCit)
      .add(otherEmployerContributions)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const lines: FinancePostingInstruction[] = [];
    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE,
      "DEBIT",
      grossPayroll,
      "Approved gross payroll expense",
    );
    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.PAYROLL_EMPLOYER_CONTRIBUTION_EXPENSE,
      "DEBIT",
      employerContributions,
      "Approved employer payroll contribution expense",
    );

    if (usesExplicitClassification) {
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE,
        "CREDIT",
        incomeTax,
        "Employee income tax withheld",
      );
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE,
        "CREDIT",
        employeeSsf.add(employerSsf),
        "Employee and employer SSF payable",
      );
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE,
        "CREDIT",
        employeeCit.add(employerCit),
        "Employee and employer CIT / retirement-fund payable",
      );
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE,
        "CREDIT",
        otherEmployeeDeductions,
        "Other employee payroll deductions payable",
      );
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE,
        "CREDIT",
        otherEmployerContributions,
        "Other employer payroll contributions payable",
      );
    } else {
      this.pushIf(
        lines,
        FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE,
        "CREDIT",
        legacyEmployeeDeductions,
        "Legacy employee payroll deductions withheld",
      );
    }

    this.pushIf(
      lines,
      FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
      "CREDIT",
      netPayable,
      "Approved net salary and wages payable",
    );

    this.assertPlanBalanced(lines, event, "payroll");
    return {
      postingRuleKey: FINANCE_POSTING_RULE_KEYS.PAYROLL_POSTED,
      postingRuleVersion: FINANCE_PAYROLL_POSTING_RULE_VERSION,
      description: `Payroll ${event.sourceDocumentNumber ?? event.sourceDocumentId}`,
      lines,
    };
  }

  private addRevenue(lines: FinancePostingInstruction[], components: Map<string, Prisma.Decimal>, side: "DEBIT" | "CREDIT") {
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.FOOD_SALES, side, this.amount(components, C.FOOD_SALES), "Food sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.BEVERAGE_SALES, side, this.amount(components, C.BEVERAGE_SALES), "Beverage sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.OTHER_SALES, side, this.amount(components, C.OTHER_SALES), "Other sales");
    this.pushIf(lines, FINANCE_ACCOUNT_ROLES.NON_TAXABLE_SALES, side, this.amount(components, C.NON_TAXABLE_SALES), "Non-taxable sales");
  }

  private revenueTotal(components: Map<string, Prisma.Decimal>): Prisma.Decimal {
    return [C.FOOD_SALES, C.BEVERAGE_SALES, C.OTHER_SALES, C.NON_TAXABLE_SALES]
      .reduce((sum, code) => sum.add(this.amount(components, code)), new Prisma.Decimal(0));
  }

  private components(event: AccountingEvent): Map<string, Prisma.Decimal> {
    if (!Array.isArray(event.components)) throw new BadRequestException("Accounting event components must be an array.");
    const result = new Map<string, Prisma.Decimal>();
    for (const raw of event.components as unknown[]) {
      if (!raw || typeof raw !== "object") throw new BadRequestException("Accounting event component is invalid.");
      const component = raw as Record<string, unknown>;
      const code = String(component.code ?? "").trim().toUpperCase();
      if (!code) throw new BadRequestException("Accounting event component code is required.");
      let amount: Prisma.Decimal;
      try { amount = new Prisma.Decimal(String(component.amount ?? "")); }
      catch { throw new BadRequestException(`Accounting event component ${code} amount is invalid.`); }
      if (amount.isNegative()) throw new BadRequestException(`Accounting event component ${code} amount cannot be negative.`);
      result.set(code, (result.get(code) ?? new Prisma.Decimal(0)).add(amount));
    }
    return result;
  }

  private amount(components: Map<string, Prisma.Decimal>, code: string): Prisma.Decimal {
    return components.get(code) ?? new Prisma.Decimal(0);
  }

  private pushIf(
    lines: FinancePostingInstruction[], role: FinanceAccountRoleKey, side: "DEBIT" | "CREDIT", amount: Prisma.Decimal, description: string,
  ) {
    if (amount.greaterThan(0)) lines.push(this.line(role, side, amount, description));
  }

  private line(
    accountRoleKey: FinanceAccountRoleKey,
    side: "DEBIT" | "CREDIT",
    amount: Prisma.Decimal,
    description: string,
  ): FinancePostingInstruction {
    if (!amount.greaterThan(0)) throw new BadRequestException(`Posting amount for ${description} must be positive.`);
    return { accountRoleKey, side, amount: amount.toString(), description };
  }

  private assertPlanBalanced(lines: FinancePostingInstruction[], event: AccountingEvent, label: string) {
    const debit = lines.filter((line) => line.side === "DEBIT").reduce((sum, line) => sum.add(new Prisma.Decimal(line.amount)), new Prisma.Decimal(0));
    const credit = lines.filter((line) => line.side === "CREDIT").reduce((sum, line) => sum.add(new Prisma.Decimal(line.amount)), new Prisma.Decimal(0));
    if (!debit.equals(credit)) {
      throw new BadRequestException(`${label} posting rule is not balanced. Debit=${debit.toFixed(2)} Credit=${credit.toFixed(2)}.`);
    }
    if (!debit.greaterThan(0) || !event.grossAmount.greaterThan(0)) {
      throw new BadRequestException(`${label} posting amount must be greater than zero.`);
    }
  }
}
