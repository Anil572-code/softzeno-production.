import { Injectable, Logger } from "@nestjs/common";
import {
  AccountingEventStatus,
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceCashFlowClass,
  FinanceNormalBalance,
  FinanceBankMovementType,
  InventoryFinanceHandoffStatus,
  InventoryStockDocumentStatus,
  InventoryStockMovementKind,
  LedgerAccountType,
  LedgerEntryKind,
  LedgerSourceType,
  PaymentMethod,
  PaymentSettlementStatus,
  PaymentSource,
  PaymentStatus,
  PayrollFinanceHandoffStatus,
  Prisma,
  ProcurementFinanceHandoffStatus,
  ProcurementSupplierBillStatus,
  ProcurementSupplierReturnResolution,
  ProcurementSupplierReturnResolutionStatus,
  ProcurementSupplierReturnStatus,
  TaxInvoiceStatus,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  ACCOUNTING_EVENT_SCHEMA_VERSION,
  FINANCE_ACCOUNT_ROLES,
  type FinanceAccountRoleKey,
} from "../constants/finance-foundation.constants";
import { FINANCE_POSTING_COMPONENT_CODES as C } from "../constants/finance-journal.constants";
import { AccountingEventV1 } from "../contracts/accounting-event-v1.contract";
import { AccountingEventGateway } from "./accounting-event-gateway.service";
import { AccountingEventIdentityService } from "./accounting-event-identity.service";
import { AccountingEventLifecycleService } from "./accounting-event-lifecycle.service";
import { FinancePostingService } from "./finance-posting.service";

export type FinanceOperationalBridgeActor = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

export type FinanceOperationalBridgeResult = {
  sourceType: string;
  sourceId: string;
  eventType?: string;
  status:
    | "SKIPPED_NOT_ACTIVATED"
    | "SKIPPED_NOT_APPLICABLE"
    | "RECEIVED"
    | "POSTED"
    | "FAILED";
  eventRecordId?: string;
  journalId?: string;
  message?: string;
};

const FINANCE_PRODUCTION_ENTITY = "FINANCE_PRODUCTION";
const FINANCE_PRODUCTION_ACTION = "FINANCE_PRODUCTION_ACTIVATED";

@Injectable()
export class FinanceOperationalBridgeService {
  private readonly logger = new Logger(FinanceOperationalBridgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: AccountingEventGateway,
    private readonly identity: AccountingEventIdentityService,
    private readonly lifecycle: AccountingEventLifecycleService,
    private readonly posting: FinancePostingService,
  ) {}

  async isActivated(businessId: string) {
    const marker = await this.prisma.financeAuditEvent.findFirst({
      where: {
        businessId,
        entityType: FINANCE_PRODUCTION_ENTITY,
        action: FINANCE_PRODUCTION_ACTION,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, createdAt: true, metadata: true },
    });
    return marker;
  }

  async capturePayrollFinanceHandoff(
    businessId: string,
    payrollRunId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const handoff = await this.prisma.payrollFinanceHandoff.findFirst({
      where: { businessId, payrollRunId },
      include: {
        payrollRun: {
          include: {
            period: true,
          },
        },
      },
    });

    if (
      !handoff ||
      handoff.payrollRun.status !== "APPROVED" ||
      handoff.status === PayrollFinanceHandoffStatus.CANCELLED
    ) {
      return {
        sourceType: "PAYROLL_RUN",
        sourceId: payrollRunId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Approved Payroll Finance handoff was not found or is cancelled.",
      };
    }

    if (handoff.status === PayrollFinanceHandoffStatus.POSTED) {
      const existing = await this.prisma.accountingEvent.findFirst({
        where: {
          businessId,
          eventType: "PAYROLL_POSTED",
          sourceDocumentId: payrollRunId,
          status: AccountingEventStatus.POSTED,
        },
        select: { id: true },
      });
      return {
        sourceType: "PAYROLL_RUN",
        sourceId: payrollRunId,
        eventType: "PAYROLL_POSTED",
        status: "POSTED",
        eventRecordId: existing?.id,
        message: handoff.consumerReference ?? undefined,
      };
    }

    if (!(await this.isActivated(businessId))) {
      return this.skipped("PAYROLL_RUN", payrollRunId);
    }

    const result = await this.safe("PAYROLL_RUN", payrollRunId, async () => {
      const run = handoff.payrollRun;
      const period = run.period;
      const raw = JSON.parse(JSON.stringify(handoff.payload)) as Record<string, any>;

      if (
        handoff.eventType !== "PAYROLL_POSTED" ||
        handoff.sourceModule !== "PAYROLL" ||
        raw.schemaVersion !== "1.1" ||
        raw.eventType !== "PAYROLL_POSTED" ||
        raw.sourceModule !== "PAYROLL" ||
        raw.documentType !== "PAYROLL_RUN" ||
        raw.documentId !== run.id ||
        raw.businessId !== businessId ||
        Number(raw.sourceRevision) !== run.revisionNo
      ) {
        throw new Error(
          "Payroll Finance handoff identity/schema does not match the approved PayrollRun.",
        );
      }

      if (run.currency !== "NPR" || raw.currency !== run.currency) {
        throw new Error(
          `Payroll Finance currently requires NPR. Run=${run.currency} Payload=${String(raw.currency ?? "")}.`,
        );
      }

      const gross = new Prisma.Decimal(run.grossEarningsTotal).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const deductions = new Prisma.Decimal(run.totalDeductions).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const net = new Prisma.Decimal(run.netPayTotal).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const payloadGross = new Prisma.Decimal(
        String(raw.totals?.grossEarnings ?? ""),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const payloadDeductions = new Prisma.Decimal(
        String(raw.totals?.totalDeductions ?? ""),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const payloadNet = new Prisma.Decimal(
        String(raw.totals?.netPayable ?? ""),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const payloadEmployerContributions = new Prisma.Decimal(
        String(raw.totals?.employerContributions ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const breakdown = raw.financeBreakdown ?? {};
      const incomeTax = new Prisma.Decimal(
        String(breakdown.employeeIncomeTax ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const employeeSsf = new Prisma.Decimal(
        String(breakdown.employeeSsf ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const employeeCit = new Prisma.Decimal(
        String(breakdown.employeeCit ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const otherEmployeeDeductions = new Prisma.Decimal(
        String(breakdown.otherEmployeeDeductions ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const employerSsf = new Prisma.Decimal(
        String(breakdown.employerSsf ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const employerCit = new Prisma.Decimal(
        String(breakdown.employerCit ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const otherEmployerContributions = new Prisma.Decimal(
        String(breakdown.otherEmployerContributions ?? "0"),
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const classifiedDeductions = incomeTax
        .add(employeeSsf)
        .add(employeeCit)
        .add(otherEmployeeDeductions)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const employerContributions = employerSsf
        .add(employerCit)
        .add(otherEmployerContributions)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const allAmounts = [
        incomeTax,
        employeeSsf,
        employeeCit,
        otherEmployeeDeductions,
        employerSsf,
        employerCit,
        otherEmployerContributions,
      ];
      if (allAmounts.some((amount) => amount.isNegative())) {
        throw new Error(
          "Payroll Finance classification amounts cannot be negative.",
        );
      }

      if (
        !gross.equals(payloadGross) ||
        !deductions.equals(payloadDeductions) ||
        !net.equals(payloadNet) ||
        !gross.equals(deductions.add(net)) ||
        !deductions.equals(classifiedDeductions) ||
        !payloadEmployerContributions.equals(employerContributions)
      ) {
        throw new Error(
          "Approved PayrollRun totals/classifications do not reconcile to the durable Finance handoff payload.",
        );
      }

      await this.ensurePayrollPostingRoles(businessId, actor);

      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: {
            in: [
              PayrollFinanceHandoffStatus.READY,
              PayrollFinanceHandoffStatus.ACCEPTED,
              PayrollFinanceHandoffStatus.FAILED,
            ],
          },
        },
        data: {
          status: PayrollFinanceHandoffStatus.ACCEPTED,
          lastError: null,
          version: { increment: 1 },
        },
      });

      const event = this.event({
        businessId,
        eventType: "PAYROLL_POSTED",
        sourceModule: "PAYROLL",
        documentType: "PAYROLL_RUN",
        documentId: run.id,
        documentNumber: run.runNumber,
        sourceRevision: run.revisionNo,
        occurredAt: run.approvedAt ?? handoff.readyAt,
        businessDate: this.dateKey(period.periodEnd),
        postingDate: this.dateKey(period.periodEnd),
        outletId: run.outletId ?? undefined,
        grossAmount: gross,
        components: [
          { code: C.GROSS_PAYROLL, amount: gross.toFixed(2) },
          { code: C.EMPLOYEE_INCOME_TAX, amount: incomeTax.toFixed(2) },
          { code: C.EMPLOYEE_SSF, amount: employeeSsf.toFixed(2) },
          { code: C.EMPLOYEE_CIT, amount: employeeCit.toFixed(2) },
          {
            code: C.OTHER_EMPLOYEE_DEDUCTIONS,
            amount: otherEmployeeDeductions.toFixed(2),
          },
          { code: C.EMPLOYER_SSF, amount: employerSsf.toFixed(2) },
          { code: C.EMPLOYER_CIT, amount: employerCit.toFixed(2) },
          {
            code: C.OTHER_EMPLOYER_CONTRIBUTIONS,
            amount: otherEmployerContributions.toFixed(2),
          },
          { code: C.NET_PAYABLE, amount: net.toFixed(2) },
        ],
        metadataSnapshot: {
          authority: "C-W3-B1A",
          payrollPeriodId: period.id,
          payrollPeriodNumber: period.periodNumber,
          payrollPeriodStart: this.dateKey(period.periodStart),
          payrollPeriodEnd: this.dateKey(period.periodEnd),
          payDate: this.dateKey(period.payDate),
          employeeCount: run.employeeCount,
          calculationFingerprint: run.calculationFingerprint ?? undefined,
          handoffId: handoff.id,
          handoffPayloadFingerprint: handoff.payloadFingerprint,
          statutoryClassification:
            "EXPLICIT_APPROVED_COMPONENT_OR_ADJUSTMENT_CLASSIFICATION",
          employerContributions: employerContributions.toFixed(2),
          automaticStatutoryRatesInvented: false,
        },
      });

      if (run.correctionOfRunId) {
        const correctedEvent = await this.prisma.accountingEvent.findFirst({
          where: {
            businessId,
            eventType: "PAYROLL_POSTED",
            sourceDocumentId: run.correctionOfRunId,
            status: AccountingEventStatus.REVERSED,
          },
          select: {
            eventId: true,
          },
        });

        if (!correctedEvent) {
          throw new Error(
            "Payroll correction revision requires the source Payroll AccountingEvent to be REVERSED before the correction can post.",
          );
        }

        event.relationship = {
          correctsEventId: correctedEvent.eventId,
        };
        event.metadataSnapshot = {
          ...event.metadataSnapshot,
          authority: "C-W3-B3",
          correctionOfRunId: run.correctionOfRunId,
          correctsAccountingEventId: correctedEvent.eventId,
        };
      }

      return this.acceptAndPost(event, actor);
    });

    if (result.status === "POSTED") {
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: {
            in: [
              PayrollFinanceHandoffStatus.READY,
              PayrollFinanceHandoffStatus.ACCEPTED,
              PayrollFinanceHandoffStatus.FAILED,
            ],
          },
        },
        data: {
          status: PayrollFinanceHandoffStatus.POSTED,
          consumedAt: new Date(),
          consumerReference: JSON.stringify({
            eventRecordId: result.eventRecordId ?? null,
            journalId: result.journalId ?? null,
          }),
          lastError: null,
          version: { increment: 1 },
        },
      });
    } else if (result.status === "RECEIVED") {
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: { not: PayrollFinanceHandoffStatus.CANCELLED },
        },
        data: {
          status: PayrollFinanceHandoffStatus.ACCEPTED,
          consumerReference: result.eventRecordId ?? null,
          lastError: null,
          version: { increment: 1 },
        },
      });
    } else if (result.status === "FAILED") {
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: { not: PayrollFinanceHandoffStatus.CANCELLED },
        },
        data: {
          status: PayrollFinanceHandoffStatus.FAILED,
          lastError: result.message ?? "Payroll Finance posting failed.",
          version: { increment: 1 },
        },
      });
    }

    return result;
  }

  async reversePayrollFinanceHandoff(
    businessId: string,
    payrollRunId: string,
    postingDateValue: string,
    requestId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const handoff = await this.prisma.payrollFinanceHandoff.findFirst({
      where: {
        businessId,
        payrollRunId,
      },
      include: {
        payrollRun: {
          include: {
            period: true,
          },
        },
      },
    });

    if (!handoff) {
      return {
        sourceType: "PAYROLL_RUN_REVERSAL",
        sourceId: payrollRunId,
        eventType: "PAYROLL_REVERSED",
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Payroll Finance handoff was not found.",
      };
    }

    if (handoff.status === PayrollFinanceHandoffStatus.REVERSED) {
      const original = await this.prisma.accountingEvent.findFirst({
        where: {
          businessId,
          eventType: "PAYROLL_POSTED",
          sourceDocumentId: payrollRunId,
          status: AccountingEventStatus.REVERSED,
        },
        include: {
          reversalEvent: {
            include: {
              journal: true,
            },
          },
        },
      });

      return {
        sourceType: "PAYROLL_RUN_REVERSAL",
        sourceId: payrollRunId,
        eventType: "PAYROLL_REVERSED",
        status: "POSTED",
        eventRecordId: original?.reversalEvent?.id,
        journalId: original?.reversalEvent?.journal?.id,
        message: "Payroll accrual reversal already posted.",
      };
    }

    if (handoff.status !== PayrollFinanceHandoffStatus.POSTED) {
      return {
        sourceType: "PAYROLL_RUN_REVERSAL",
        sourceId: payrollRunId,
        eventType: "PAYROLL_REVERSED",
        status: "SKIPPED_NOT_APPLICABLE",
        message: `Payroll Finance handoff must be POSTED before Finance reversal (current: ${handoff.status}).`,
      };
    }

    const originalEvent = await this.prisma.accountingEvent.findFirst({
      where: {
        businessId,
        eventType: "PAYROLL_POSTED",
        sourceDocumentId: payrollRunId,
      },
      include: {
        journal: true,
        reversalEvent: {
          include: {
            journal: true,
          },
        },
      },
    });

    if (!originalEvent) {
      throw new Error(
        "Posted Payroll Finance handoff is missing its PAYROLL_POSTED AccountingEvent.",
      );
    }

    if (
      originalEvent.status === AccountingEventStatus.REVERSED &&
      originalEvent.reversalEvent?.journal
    ) {
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: PayrollFinanceHandoffStatus.POSTED,
        },
        data: {
          status: PayrollFinanceHandoffStatus.REVERSED,
          consumerReference: JSON.stringify({
            originalEventRecordId: originalEvent.id,
            originalJournalId: originalEvent.journal?.id ?? null,
            reversalEventRecordId: originalEvent.reversalEvent.id,
            reversalJournalId: originalEvent.reversalEvent.journal.id,
          }),
          lastError: null,
          version: { increment: 1 },
        },
      });

      return {
        sourceType: "PAYROLL_RUN_REVERSAL",
        sourceId: payrollRunId,
        eventType: "PAYROLL_REVERSED",
        status: "POSTED",
        eventRecordId: originalEvent.reversalEvent.id,
        journalId: originalEvent.reversalEvent.journal.id,
        message: "Payroll accrual reversal already posted.",
      };
    }

    if (
      originalEvent.status !== AccountingEventStatus.POSTED ||
      !originalEvent.journal
    ) {
      throw new Error(
        `Payroll accrual AccountingEvent must be POSTED before reversal (current: ${originalEvent.status}).`,
      );
    }

    const postingDate = new Date(postingDateValue);
    if (!Number.isFinite(postingDate.getTime())) {
      throw new Error("Payroll Finance reversal postingDate is invalid.");
    }

    const reversalEvent = this.event({
      businessId,
      eventType: "PAYROLL_REVERSED",
      sourceModule: "PAYROLL",
      documentType: "PAYROLL_RUN_REVERSAL",
      documentId: payrollRunId,
      documentNumber: `${handoff.payrollRun.runNumber}-REV`,
      sourceRevision: handoff.payrollRun.revisionNo,
      occurredAt: new Date(),
      businessDate: this.dateKey(originalEvent.businessDate),
      postingDate: this.dateKey(postingDate),
      outletId: handoff.payrollRun.outletId ?? undefined,
      grossAmount: new Prisma.Decimal(originalEvent.grossAmount),
      components: Array.isArray(originalEvent.components)
        ? (originalEvent.components as AccountingEventV1["components"])
        : [],
      metadataSnapshot: {
        authority: "C-W3-B3",
        payrollRunId,
        payrollRunNumber: handoff.payrollRun.runNumber,
        reversalReason: actor.reason ?? "Governed Payroll accrual reversal",
        originalAccountingEventId: originalEvent.eventId,
        originalAccountingEventRecordId: originalEvent.id,
        originalFinanceJournalId: originalEvent.journal.id,
        requestId,
      },
    });

    reversalEvent.relationship = {
      reversesEventId: originalEvent.eventId,
    };

    const result = await this.safe(
      "PAYROLL_RUN_REVERSAL",
      payrollRunId,
      () => this.acceptAndPost(reversalEvent, actor),
    );

    if (result.status === "POSTED") {
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          id: handoff.id,
          businessId,
          status: PayrollFinanceHandoffStatus.POSTED,
        },
        data: {
          status: PayrollFinanceHandoffStatus.REVERSED,
          consumerReference: JSON.stringify({
            originalEventRecordId: originalEvent.id,
            originalJournalId: originalEvent.journal.id,
            reversalEventRecordId: result.eventRecordId ?? null,
            reversalJournalId: result.journalId ?? null,
          }),
          lastError: null,
          version: { increment: 1 },
        },
      });
    }

    return {
      ...result,
      sourceType: "PAYROLL_RUN_REVERSAL",
      sourceId: payrollRunId,
      eventType: "PAYROLL_REVERSED",
    };
  }

  async captureProcurementSupplierBillHandoff(
    businessId: string,
    supplierBillId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const handoff = await this.prisma.procurementFinanceHandoff.findFirst({
      where: {
        businessId,
        supplierBillId,
      },
      include: {
        supplierBill: {
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (!handoff || handoff.supplierBill.status !== ProcurementSupplierBillStatus.APPROVED) {
      return {
        sourceType: "SupplierBill",
        sourceId: supplierBillId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Approved Procurement Supplier Bill Finance handoff was not found.",
      };
    }

    if (handoff.status === ProcurementFinanceHandoffStatus.POSTED) {
      return {
        sourceType: "SupplierBill",
        sourceId: supplierBillId,
        eventType: handoff.eventType,
        status: "POSTED",
        eventRecordId: handoff.acceptedAccountingEventId ?? undefined,
        journalId: handoff.postedJournalId ?? undefined,
      };
    }

    if (!(await this.isActivated(businessId))) {
      return this.skipped("SupplierBill", supplierBillId);
    }

    const raw = JSON.parse(JSON.stringify(handoff.payload)) as AccountingEventV1;
    const result = await this.safe("SupplierBill", supplierBillId, async () => {
      if (
        raw.businessId !== businessId ||
        raw.eventType !== "SUPPLIER_BILL_POSTED" ||
        raw.source?.module !== "PROCUREMENT" ||
        raw.source?.documentType !== "SUPPLIER_BILL" ||
        raw.source?.documentId !== supplierBillId ||
        raw.eventId !== handoff.eventId ||
        raw.idempotencyKey !== handoff.idempotencyKey
      ) {
        throw new Error("Procurement Supplier Bill Finance handoff identity does not match its canonical payload.");
      }

      const transformedComponents: AccountingEventV1["components"] = [];
      for (const component of raw.components) {
        if (component.code !== C.INVENTORY_PURCHASE) {
          transformedComponents.push(component);
          continue;
        }

        const metadata = component.metadata ?? {};
        const purchaseOrderLineId = String(metadata.purchaseOrderLineId ?? "").trim();
        const billedQuantity = new Prisma.Decimal(String(metadata.billedQuantity ?? "0"));
        const billedNet = new Prisma.Decimal(component.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        if (!purchaseOrderLineId || !billedQuantity.gt(0)) {
          throw new Error("Stock Supplier Bill Finance component is missing purchase-order receipt identity.");
        }

        const receiptRows = await this.prisma.$queryRaw<Array<{ receivedQty: Prisma.Decimal; receivedValue: Prisma.Decimal }>>(Prisma.sql`
          SELECT
            COALESCE(SUM(gl."receivedQuantity"),0)::numeric AS "receivedQty",
            COALESCE(SUM(gl."receivedQuantity" * gl."unitCost"),0)::numeric AS "receivedValue"
          FROM "ProcurementGoodsReceiptLine" gl
          JOIN "ProcurementGoodsReceipt" gr ON gr."id" = gl."goodsReceiptId"
          WHERE gl."purchaseOrderLineId" = ${purchaseOrderLineId}
            AND gr."businessId" = ${businessId}
            AND gr."status" = 'POSTED'::"ProcurementGoodsReceiptStatus"
            AND gl."receivedQuantity" > 0
        `);
        const receivedQty = new Prisma.Decimal(receiptRows[0]?.receivedQty ?? 0);
        const receivedValue = new Prisma.Decimal(receiptRows[0]?.receivedValue ?? 0);
        if (receivedQty.lt(billedQuantity) || !receivedQty.gt(0)) {
          throw new Error("Stock Supplier Bill exceeds its posted Goods Receipt basis; Finance GRNI posting is blocked.");
        }
        const weightedReceiptUnitCost = receivedValue.div(receivedQty);
        const receiptBasis = weightedReceiptUnitCost
          .mul(billedQuantity)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

        transformedComponents.push({
          code: C.GRNI_CLEARING,
          amount: receiptBasis.toFixed(2),
          metadata: {
            purchaseOrderLineId,
            billedQuantity: billedQuantity.toString(),
            weightedReceiptUnitCost: weightedReceiptUnitCost.toDecimalPlaces(6).toString(),
            supplierBillNetAmount: billedNet.toFixed(2),
          },
        });

        const difference = billedNet.minus(receiptBasis).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        if (difference.gt(0)) {
          transformedComponents.push({
            code: C.PURCHASE_PRICE_VARIANCE_DEBIT,
            amount: difference.toFixed(2),
            metadata: { purchaseOrderLineId },
          });
        } else if (difference.lt(0)) {
          transformedComponents.push({
            code: C.PURCHASE_PRICE_VARIANCE_CREDIT,
            amount: difference.abs().toFixed(2),
            metadata: { purchaseOrderLineId },
          });
        }
      }
      raw.components = transformedComponents;

      const requiresOperatingExpense = raw.components.some(
        (component) => component.code === C.OPERATING_EXPENSE_PURCHASE,
      );
      if (requiresOperatingExpense) {
        await this.ensureGeneralOperatingExpenseRole(businessId, actor);
      }

      return this.acceptAndPost(raw, actor);
    });

    let eventRecordId = result.eventRecordId;
    let journalId = result.journalId;

    if (result.status === "POSTED" && eventRecordId && !journalId) {
      const posted = await this.prisma.accountingEvent.findFirst({
        where: {
          id: eventRecordId,
          businessId,
        },
        select: {
          journal: {
            select: {
              id: true,
            },
          },
        },
      });
      journalId = posted?.journal?.id ?? undefined;
    }

    if (result.status === "POSTED") {
      await this.prisma.procurementFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.POSTED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          postedJournalId: journalId ?? handoff.postedJournalId,
          failureMessage: null,
        },
      });
    } else if (result.status === "RECEIVED") {
      await this.prisma.procurementFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.ACCEPTED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage: null,
        },
      });
    } else if (result.status === "FAILED") {
      await this.prisma.procurementFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.FAILED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage: result.message?.slice(0, 2000) || "Finance posting failed.",
        },
      });
    }

    return {
      ...result,
      eventRecordId,
      journalId,
    };
  }

  async captureProcurementSupplierReturnHandoff(
    businessId: string,
    supplierReturnId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const handoff = await this.prisma.procurementSupplierReturnFinanceHandoff.findFirst({
      where: {
        businessId,
        supplierReturnId,
      },
      include: {
        supplierReturn: {
          select: {
            id: true,
            status: true,
            resolution: true,
            resolutionStatus: true,
            inventoryDocumentId: true,
          },
        },
      },
    });

    if (
      !handoff ||
      handoff.supplierReturn.status !== ProcurementSupplierReturnStatus.POSTED ||
      handoff.supplierReturn.resolution !== ProcurementSupplierReturnResolution.SUPPLIER_CREDIT ||
      handoff.supplierReturn.resolutionStatus !== ProcurementSupplierReturnResolutionStatus.RESOLVED
    ) {
      return {
        sourceType: "SupplierReturnCredit",
        sourceId: supplierReturnId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Resolved posted Procurement Supplier Return credit handoff was not found.",
      };
    }

    if (handoff.status === ProcurementFinanceHandoffStatus.POSTED) {
      return {
        sourceType: "SupplierReturnCredit",
        sourceId: supplierReturnId,
        eventType: handoff.eventType,
        status: "POSTED",
        eventRecordId: handoff.acceptedAccountingEventId ?? undefined,
        journalId: handoff.postedJournalId ?? undefined,
      };
    }

    if (!(await this.isActivated(businessId))) {
      return this.skipped("SupplierReturnCredit", supplierReturnId);
    }

    const raw = JSON.parse(JSON.stringify(handoff.payload)) as AccountingEventV1;
    const result = await this.safe("SupplierReturnCredit", supplierReturnId, async () => {
      if (
        raw.businessId !== businessId ||
        raw.eventType !== "SUPPLIER_DEBIT_NOTE_POSTED" ||
        raw.source?.module !== "PROCUREMENT" ||
        raw.source?.documentType !== "SUPPLIER_DEBIT_NOTE" ||
        raw.source?.documentId !== supplierReturnId ||
        raw.eventId !== handoff.eventId ||
        raw.idempotencyKey !== handoff.idempotencyKey
      ) {
        throw new Error(
          "Procurement Supplier Return credit Finance handoff identity does not match its canonical payload.",
        );
      }

      const inventoryDocumentId = handoff.supplierReturn.inventoryDocumentId;
      if (!inventoryDocumentId) {
        throw new Error("Resolved Supplier Return credit has no physical Inventory return document.");
      }
      const inventoryDocument = await this.prisma.inventoryStockDocument.findFirst({
        where: { id: inventoryDocumentId, businessId },
        include: { lines: { select: { totalCost: true } } },
      });
      if (!inventoryDocument) {
        throw new Error("Physical Supplier Return Inventory document was not found.");
      }
      const physicalReturnCost = inventoryDocument.lines
        .reduce(
          (sum, line) => sum.add(new Prisma.Decimal(line.totalCost ?? 0).abs()),
          new Prisma.Decimal(0),
        )
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const supplierCreditNet = new Prisma.Decimal(raw.totals.netAmount ?? "0").toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (!physicalReturnCost.gt(0) || !supplierCreditNet.gt(0)) {
        throw new Error("Supplier Return credit requires positive physical-return and supplier-credit values.");
      }
      const transformedComponents: AccountingEventV1["components"] = [
        {
          code: C.INVENTORY_RETURN_COST,
          amount: physicalReturnCost.toFixed(2),
          metadata: { inventoryDocumentId },
        },
      ];
      const difference = supplierCreditNet.minus(physicalReturnCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (difference.gt(0)) {
        transformedComponents.push({ code: C.PURCHASE_PRICE_VARIANCE_CREDIT, amount: difference.toFixed(2) });
      } else if (difference.lt(0)) {
        transformedComponents.push({ code: C.PURCHASE_PRICE_VARIANCE_DEBIT, amount: difference.abs().toFixed(2) });
      }
      raw.components = transformedComponents;

      return this.acceptAndPost(raw, actor);
    });

    let eventRecordId = result.eventRecordId;
    let journalId = result.journalId;

    if (result.status === "POSTED" && eventRecordId && !journalId) {
      const posted = await this.prisma.accountingEvent.findFirst({
        where: {
          id: eventRecordId,
          businessId,
        },
        select: {
          journal: {
            select: {
              id: true,
            },
          },
        },
      });
      journalId = posted?.journal?.id ?? undefined;
    }

    if (result.status === "POSTED") {
      await this.prisma.procurementSupplierReturnFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.POSTED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          postedJournalId: journalId ?? handoff.postedJournalId,
          failureMessage: null,
        },
      });
    } else if (result.status === "RECEIVED") {
      await this.prisma.procurementSupplierReturnFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.ACCEPTED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage: null,
        },
      });
    } else if (result.status === "FAILED") {
      await this.prisma.procurementSupplierReturnFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: ProcurementFinanceHandoffStatus.FAILED,
          acceptedAccountingEventId: eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage: result.message?.slice(0, 2000) || "Finance posting failed.",
        },
      });
    }

    return {
      ...result,
      eventRecordId,
      journalId,
    };
  }


  async captureInventoryStockDocumentHandoff(
    businessId: string,
    inventoryStockDocumentId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const handoff = await this.prisma.inventoryFinanceHandoff.findFirst({
      where: {
        businessId,
        inventoryStockDocumentId,
      },
      include: {
        inventoryStockDocument: {
          include: {
            lines: {
              include: {
                item: {
                  select: {
                    id: true,
                    name: true,
                    section: true,
                    classification: true,
                  },
                },
                postedMovements: {
                  select: {
                    id: true,
                    movementKind: true,
                    totalCost: true,
                  },
                },
              },
              orderBy: {
                lineNo: "asc",
              },
            },
            reversalOfDocument: {
              include: {
                financeHandoff: true,
              },
            },
          },
        },
      },
    });

    if (!handoff) {
      return {
        sourceType: "InventoryStockDocument",
        sourceId: inventoryStockDocumentId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Inventory Finance handoff was not found.",
      };
    }

    if (handoff.status === InventoryFinanceHandoffStatus.POSTED) {
      return {
        sourceType: "InventoryStockDocument",
        sourceId: inventoryStockDocumentId,
        eventType: handoff.eventType,
        status: "POSTED",
        eventRecordId: handoff.acceptedAccountingEventId ?? undefined,
        journalId: handoff.postedJournalId ?? undefined,
      };
    }

    if (!(await this.isActivated(businessId))) {
      return this.skipped("InventoryStockDocument", inventoryStockDocumentId);
    }

    const document = handoff.inventoryStockDocument;
    if (document.status !== InventoryStockDocumentStatus.POSTED) {
      return {
        sourceType: "InventoryStockDocument",
        sourceId: inventoryStockDocumentId,
        eventType: handoff.eventType,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Inventory Finance handoff requires a POSTED Inventory document.",
      };
    }

    const event = await this.inventoryDocumentEvent(
      businessId,
      handoff.eventType,
      document,
    );

    if (!event) {
      return {
        sourceType: "InventoryStockDocument",
        sourceId: inventoryStockDocumentId,
        eventType: handoff.eventType,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Inventory document has no Finance-recognizable monetary effect.",
      };
    }

    if (
      event.components.some(
        (component) => component.code === C.INVENTORY_COGS_OTHER,
      )
    ) {
      await this.ensureInventorySpecialExpenseRole(
        businessId,
        FINANCE_ACCOUNT_ROLES.OTHER_COGS,
        "5300",
        "Other Cost of Sales",
        "5000",
        actor,
      );
    }

    if (
      event.components.some((component) =>
        [
          C.INVENTORY_WASTAGE,
          C.INVENTORY_ADJUSTMENT_IN,
          C.INVENTORY_ADJUSTMENT_OUT,
        ].includes(component.code as any),
      )
    ) {
      await this.ensureInventorySpecialExpenseRole(
        businessId,
        FINANCE_ACCOUNT_ROLES.INVENTORY_ADJUSTMENT_EXPENSE,
        "6470",
        "Inventory Adjustment & Wastage",
        "6000",
        actor,
      );
    }

    await this.prisma.inventoryFinanceHandoff.update({
      where: { id: handoff.id },
      data: {
        eventId: event.eventId,
        idempotencyKey: event.idempotencyKey,
      },
    });

    const result = await this.safe(
      "InventoryStockDocument",
      inventoryStockDocumentId,
      () => this.acceptAndPost(event, actor),
    );

    let eventRecordId = result.eventRecordId;
    let journalId = result.journalId;

    if (result.status === "POSTED" && eventRecordId && !journalId) {
      const posted = await this.prisma.accountingEvent.findFirst({
        where: {
          id: eventRecordId,
          businessId,
        },
        select: {
          journal: {
            select: {
              id: true,
            },
          },
        },
      });
      journalId = posted?.journal?.id ?? undefined;
    }

    if (result.status === "POSTED") {
      await this.prisma.inventoryFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: InventoryFinanceHandoffStatus.POSTED,
          acceptedAccountingEventId:
            eventRecordId ?? handoff.acceptedAccountingEventId,
          postedJournalId: journalId ?? handoff.postedJournalId,
          failureMessage: null,
        },
      });
    } else if (result.status === "RECEIVED") {
      await this.prisma.inventoryFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: InventoryFinanceHandoffStatus.ACCEPTED,
          acceptedAccountingEventId:
            eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage: null,
        },
      });
    } else if (result.status === "FAILED") {
      await this.prisma.inventoryFinanceHandoff.update({
        where: { id: handoff.id },
        data: {
          status: InventoryFinanceHandoffStatus.FAILED,
          acceptedAccountingEventId:
            eventRecordId ?? handoff.acceptedAccountingEventId,
          failureMessage:
            result.message?.slice(0, 2000) ||
            "Inventory Finance posting failed.",
        },
      });
    }

    return {
      ...result,
      eventRecordId,
      journalId,
    };
  }

  async captureTaxInvoice(
    businessId: string,
    invoiceId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("TaxInvoice", invoiceId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("TaxInvoice", invoiceId);
      }
      const invoice = await this.prisma.taxInvoice.findFirst({
        where: { id: invoiceId, businessId },
        include: {
          items: true,
          businessDay: { select: { businessDate: true, outletId: true } },
        },
      });
      if (!invoice || invoice.status !== TaxInvoiceStatus.FINALIZED) {
        return {
          sourceType: "TaxInvoice",
          sourceId: invoiceId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Finalized tax invoice was not found.",
        };
      }
      if (
        new Prisma.Decimal(invoice.grandTotal ?? 0)
          .toDecimalPlaces(2)
          .lessThanOrEqualTo(0)
      ) {
        return {
          sourceType: "TaxInvoice",
          sourceId: invoiceId,
          status: "SKIPPED_NOT_APPLICABLE",
          message:
            "No sales/receivable journal is required because the finalized fiscal total is zero. Canonical inventory consumption and immutable fiscal evidence remain preserved.",
        };
      }
      const event = this.invoiceEvent(invoice);
      return this.acceptAndPost(event, actor);
    });
  }

  async captureCreditNote(
    businessId: string,
    creditNoteId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("CreditNote", creditNoteId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("CreditNote", creditNoteId);
      }
      const document = await this.prisma.creditNote.findFirst({
        where: { id: creditNoteId, businessId, status: "ISSUED" },
        include: {
          items: true,
          businessDay: { select: { businessDate: true, outletId: true } },
        },
      });
      if (!document) {
        return {
          sourceType: "CreditNote",
          sourceId: creditNoteId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Issued credit note was not found.",
        };
      }
      return this.acceptAndPost(
        this.correctionEvent("POS_CREDIT_NOTE_FINALIZED", "CreditNote", document.creditNoteCode, document),
        actor,
      );
    });
  }

  async captureSalesReturn(
    businessId: string,
    salesReturnId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("SalesReturn", salesReturnId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("SalesReturn", salesReturnId);
      }
      const document = await this.prisma.salesReturn.findFirst({
        where: { id: salesReturnId, businessId, status: "ISSUED" },
        include: {
          items: true,
          businessDay: { select: { businessDate: true, outletId: true } },
        },
      });
      if (!document) {
        return {
          sourceType: "SalesReturn",
          sourceId: salesReturnId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Issued sales return was not found.",
        };
      }
      return this.acceptAndPost(
        this.correctionEvent("POS_SALES_RETURN_FINALIZED", "SalesReturn", document.salesReturnCode, document),
        actor,
      );
    });
  }

  // Candidate only. All non-cash allocations admitted by confirmation are bank-settled.
  // The stable refund ID, confirmation date and allocation amounts are used on every retry.
  async captureDurablePosRefund(businessId: string, refundId: string, actor: FinanceOperationalBridgeActor = {}): Promise<FinanceOperationalBridgeResult> {
    return this.safe("DurablePaymentRefund", refundId, async () => {
      if (!(await this.isActivated(businessId))) return this.skipped("DurablePaymentRefund", refundId);
      const refund = await this.prisma.paymentRefund.findFirst({where:{id:refundId,businessId,state:"CONFIRMED"},include:{allocations:true,businessDay:{select:{businessDate:true,businessId:true,outletId:true}},paymentReceipt:{select:{id:true,businessId:true,outletId:true,source:true,taxInvoiceId:true}}}});
      if (!refund || !refund.confirmedAt || refund.currency !== "NPR" || refund.paymentReceipt.source !== PaymentSource.PosInvoice || !refund.paymentReceipt.taxInvoiceId || refund.paymentReceipt.businessId !== businessId || refund.paymentReceipt.outletId !== refund.outletId || refund.businessDay.businessId !== businessId || refund.businessDay.outletId !== refund.outletId) throw new Error("Confirmed scoped POS refund required.");
      const audit = await this.prisma.paymentAuditLog.findMany({where:{businessId,outletId:refund.outletId,entityType:"PaymentRefund",entityId:refund.id,action:"PaymentRefunded"},select:{id:true,afterData:true},take:2});
      const evidence = audit[0]?.afterData as {confirmationMode?:string;confirmedAt?:string;state?:string} | null;
      if (audit.length !== 1 || evidence?.confirmationMode !== "MANUAL_ATTESTATION" || evidence.state !== "CONFIRMED" || evidence.confirmedAt !== refund.confirmedAt.toISOString()) throw new Error("Refund confirmation audit evidence missing or ambiguous.");
      const totals = new Map<string, Prisma.Decimal>();
      let sum = new Prisma.Decimal(0);
      for (const a of refund.allocations) {
        if (!a.confirmedAt || a.confirmedAt.getTime() !== refund.confirmedAt.getTime() || !a.confirmationReference || !a.amount.greaterThan(0) || !a.paymentPartId || !["Cash","QR","Card","DigitalPayment","BankTransfer","Cheque"].includes(a.method) || (a.method === PaymentMethod.Cash) !== Boolean(a.cashSessionId)) throw new Error("Invalid confirmed allocation.");
        const code = a.method === PaymentMethod.Cash ? C.CASH : C.BANK;
        totals.set(code,(totals.get(code) ?? new Prisma.Decimal(0)).add(a.amount)); sum = sum.add(a.amount);
      }
      if (!sum.equals(refund.amount) || !sum.greaterThan(0)) throw new Error("Refund allocations do not reconcile.");
      return this.acceptAndPost(this.event({businessId,eventType:"PAYMENT_REFUNDED",sourceModule:"PAYMENTS",documentType:"DurablePaymentRefund",documentId:refund.id,occurredAt:refund.confirmedAt,businessDate:this.businessDate(refund.businessDay.businessDate,refund.confirmedAt),postingDate:this.dateKey(refund.confirmedAt),outletId:refund.outletId,grossAmount:refund.amount,components:[...totals.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([code,amount])=>({code,amount:amount.toFixed(2)})),metadataSnapshot:{paymentReceiptId:refund.paymentReceipt.id,taxInvoiceId:refund.paymentReceipt.taxInvoiceId,businessDayId:refund.businessDayId,confirmationMode:"MANUAL_ATTESTATION"}}),actor);
    });
  }

  async capturePaymentReceipt(
    businessId: string,
    paymentReceiptId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult[]> {
    const results: FinanceOperationalBridgeResult[] = [];
    const activation = await this.isActivated(businessId);
    if (!activation) {
      return [this.skipped("PaymentReceipt", paymentReceiptId)];
    }

    const payment = await this.prisma.paymentReceipt.findFirst({
      where: { id: paymentReceiptId, businessId },
      include: {
        parts: true,
        businessDay: { select: { businessDate: true } },
      },
    });
    if (
      !payment ||
      (payment.source !== PaymentSource.PosInvoice &&
        payment.source !== PaymentSource.TakeawayAdvance &&
        payment.source !== PaymentSource.LedgerCollection &&
        payment.source !== PaymentSource.SupplierPayment)
    ) {
      return [{
        sourceType: "PaymentReceipt",
        sourceId: paymentReceiptId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Only POS invoice, Take-away advance, Ledger collection, and Supplier payment receipts are bridged by Finance.",
      }];
    }

    if (payment.source === PaymentSource.TakeawayAdvance) {
      const linkedTaxInvoice = payment.taxInvoiceId
        ? await this.prisma.taxInvoice.findFirst({
            where: { id: payment.taxInvoiceId, businessId },
            select: {
              finalizedAt: true,
              businessDay: { select: { businessDate: true } },
            },
          })
        : null;
      const originalAmount = new Prisma.Decimal(payment.amount ?? 0).toDecimalPlaces(2);
      const refundedAmount =
        payment.status === PaymentStatus.Refunded
          ? new Prisma.Decimal(payment.refundedAmount ?? payment.amount ?? 0).toDecimalPlaces(2)
          : payment.status === PaymentStatus.Voided
            ? originalAmount
            : new Prisma.Decimal(0);
      const correctionAt =
        payment.status === PaymentStatus.Voided
          ? payment.voidedAt
          : payment.status === PaymentStatus.Refunded
            ? payment.refundedAt
            : null;
      const invoiceFinalizedAt = linkedTaxInvoice?.finalizedAt ?? null;
      const correctionPrecededInvoice = Boolean(
        correctionAt &&
          invoiceFinalizedAt &&
          new Date(correctionAt).getTime() < new Date(invoiceFinalizedAt).getTime(),
      );
      const effectiveAtInvoice = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        originalAmount.minus(refundedAmount),
      ).toDecimalPlaces(2);
      const applicationAmount = correctionPrecededInvoice
        ? effectiveAtInvoice
        : originalAmount;

      if (originalAmount.greaterThan(0)) {
        results.push(
          await this.safe("TakeawayAdvance", payment.id, async () =>
            this.acceptAndPost(
              this.takeawayAdvanceReceiptEvent(payment, originalAmount, false),
              actor,
            ),
          ),
        );
      }

      if (payment.taxInvoiceId && applicationAmount.greaterThan(0)) {
        results.push(
          await this.safe("TakeawayAdvanceApplication", payment.id, async () =>
            this.acceptAndPost(
              this.takeawayAdvanceApplicationEvent(
                payment,
                applicationAmount,
                false,
                invoiceFinalizedAt,
                linkedTaxInvoice?.businessDay?.businessDate ?? null,
              ),
              actor,
            ),
          ),
        );
      }

      if (refundedAmount.greaterThan(0)) {
        if (payment.taxInvoiceId && !correctionPrecededInvoice) {
          results.push(
            await this.safe(
              "TakeawayAdvanceApplicationReversal",
              payment.id,
              async () =>
                this.acceptAndPost(
                  this.takeawayAdvanceApplicationEvent(
                    payment,
                    refundedAmount,
                    true,
                  ),
                  {
                    ...actor,
                    reason:
                      actor.reason ??
                      payment.refundReason ??
                      payment.voidReason ??
                      "Take-away advance application reversal",
                  },
                ),
            ),
          );
        }
        results.push(
          await this.safe("TakeawayAdvanceReversal", payment.id, async () =>
            this.acceptAndPost(
              this.takeawayAdvanceReceiptEvent(
                payment,
                refundedAmount,
                true,
              ),
              {
                ...actor,
                reason:
                  actor.reason ??
                  payment.refundReason ??
                  payment.voidReason ??
                  "Take-away advance reversal",
              },
            ),
          ),
        );
      }

      return results;
    }

    if (payment.source === PaymentSource.LedgerCollection) {
      const [account, discountEntry, advanceEntry] = await Promise.all([
        payment.accountId
          ? this.prisma.ledgerAccount.findFirst({
              where: { businessId, id: payment.accountId },
              select: {
                id: true,
                type: true,
                name: true,
                panOrVat: true,
                partyIdentity: { select: { sourceEntityId: true } },
              },
            })
          : Promise.resolve(null),
        this.prisma.ledgerEntry.findFirst({
          where: {
            businessId,
            kind: LedgerEntryKind.ManualAdjustment,
            sourceType: LedgerSourceType.PaymentReceipt,
            sourceId: payment.id,
            description: "Collection settlement discount",
          },
          orderBy: { createdAt: "asc" },
          select: { id: true, creditAmount: true, note: true, isVoided: true },
        }),
        this.prisma.ledgerEntry.findFirst({
          where: {
            businessId,
            kind: LedgerEntryKind.ManualAdjustment,
            sourceType: LedgerSourceType.PaymentReceipt,
            sourceId: payment.id,
            description: "Customer advance received",
          },
          orderBy: { createdAt: "asc" },
          select: { id: true, creditAmount: true, isVoided: true },
        }),
      ]);

      if (advanceEntry) {
        if (!account || account.type !== LedgerAccountType.Customer) {
          return [{
            sourceType: "CustomerAdvance",
            sourceId: payment.id,
            status: "FAILED",
            message: "Customer advance is not linked to a valid Customer Ledger account.",
          }];
        }
        results.push(
          await this.safe("CustomerAdvance", payment.id, async () =>
            this.acceptAndPost(
              this.customerAdvanceReceiptEvent(payment, account, false),
              actor,
            ),
          ),
        );
        if (payment.status === PaymentStatus.Voided) {
          results.push(
            await this.safe("CustomerAdvanceVoid", payment.id, async () =>
              this.acceptAndPost(
                this.customerAdvanceReceiptEvent(payment, account, true),
                { ...actor, reason: actor.reason ?? payment.voidReason ?? "Customer advance void" },
              ),
            ),
          );
        }
        return results;
      }

      const discountAmount = new Prisma.Decimal(discountEntry?.creditAmount ?? 0);
      results.push(
        await this.safe("LedgerCollection", payment.id, async () =>
          this.acceptAndPost(
            this.customerCollectionEvent(payment, account, discountAmount, false),
            actor,
          ),
        ),
      );

      if (payment.status === PaymentStatus.Voided) {
        results.push(
          await this.safe("LedgerCollectionVoid", payment.id, async () =>
            this.acceptAndPost(
              this.customerCollectionEvent(payment, account, discountAmount, true),
              { ...actor, reason: actor.reason ?? payment.voidReason ?? "Ledger collection void" },
            ),
          ),
        );
      }
      return results;
    }

    if (payment.source === PaymentSource.SupplierPayment) {
      const account = payment.accountId
        ? await this.prisma.ledgerAccount.findFirst({
            where: { businessId, id: payment.accountId },
            select: {
              id: true,
              type: true,
              name: true,
              panOrVat: true,
              partyIdentity: {
                select: { sourceEntityId: true },
              },
            },
          })
        : null;
      if (!account || account.type !== LedgerAccountType.Supplier) {
        return [{
          sourceType: "SupplierPayment",
          sourceId: payment.id,
          status: "FAILED",
          message: "Supplier payment is not linked to a valid Supplier Ledger account.",
        }];
      }

      const supplierAdvance =
        String(payment.sourceReference ?? "").startsWith("SUPPLIER_ADVANCE:");

      if (supplierAdvance) {
        results.push(
          await this.safe("SupplierAdvance", payment.id, async () => {
            await this.ensureSupplierAdvancesRole(businessId, actor);
            return this.acceptAndPost(
              this.supplierAdvancePaymentEvent(payment, account, false),
              actor,
            );
          }),
        );

        if (payment.status === PaymentStatus.Voided) {
          results.push(
            await this.safe("SupplierAdvanceVoid", payment.id, async () => {
              await this.ensureSupplierAdvancesRole(businessId, actor);
              return this.acceptAndPost(
                this.supplierAdvancePaymentEvent(payment, account, true),
                {
                  ...actor,
                  reason:
                    actor.reason ??
                    payment.voidReason ??
                    "Supplier advance void",
                },
              );
            }),
          );
        }

        return results;
      }

      results.push(
        await this.safe("SupplierPayment", payment.id, async () =>
          this.acceptAndPost(
            this.supplierPaymentEvent(payment, account, false),
            actor,
          ),
        ),
      );

      if (payment.status === PaymentStatus.Voided) {
        results.push(
          await this.safe("SupplierPaymentVoid", payment.id, async () =>
            this.acceptAndPost(
              this.supplierPaymentEvent(payment, account, true),
              { ...actor, reason: actor.reason ?? payment.voidReason ?? "Supplier payment void" },
            ),
          ),
        );
      }
      return results;
    }

    results.push(
      await this.safe("PaymentReceipt", payment.id, async () =>
        this.acceptAndPost(this.paymentSettlementEvent(payment), actor),
      ),
    );

    if (payment.status === PaymentStatus.Voided) {
      results.push(
        await this.safe("PaymentReceiptVoid", payment.id, async () =>
          this.acceptAndPost(
            this.paymentAdjustmentEvent(payment, "PAYMENT_VOIDED", new Prisma.Decimal(payment.amount)),
            { ...actor, reason: actor.reason ?? payment.voidReason ?? "Operational payment void" },
          ),
        ),
      );
    } else if (payment.status === PaymentStatus.Refunded) {
      const refund = new Prisma.Decimal(payment.refundedAmount ?? payment.amount);
      results.push(
        await this.safe("PaymentReceiptRefund", payment.id, async () =>
          this.acceptAndPost(
            this.paymentAdjustmentEvent(payment, "PAYMENT_REFUNDED", refund),
            { ...actor, reason: actor.reason ?? payment.refundReason ?? "Operational payment refund" },
          ),
        ),
      );
    }

    return results;
  }

  async captureCustomerAdvanceApplication(
    businessId: string,
    auditEventId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("CustomerAdvanceApplication", auditEventId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("CustomerAdvanceApplication", auditEventId);
      }
      const audit = await this.prisma.partyLedgerAuditEvent.findFirst({
        where: {
          id: auditEventId,
          businessId,
          action: {
            in: [
              "CUSTOMER_ADVANCE_ALLOCATED",
              "CUSTOMER_ADVANCE_ALLOCATION_REVERSED",
            ],
          },
        },
      });
      if (!audit?.ledgerAccountId) {
        return {
          sourceType: "CustomerAdvanceApplication",
          sourceId: auditEventId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Customer advance allocation audit evidence was not found.",
        };
      }
      const account = await this.prisma.ledgerAccount.findFirst({
        where: {
          id: audit.ledgerAccountId,
          businessId,
          type: LedgerAccountType.Customer,
        },
        include: {
          partyIdentity: {
            select: { sourceEntityId: true },
          },
        },
      });
      if (!account) {
        return {
          sourceType: "CustomerAdvanceApplication",
          sourceId: auditEventId,
          status: "FAILED",
          message: "Customer advance allocation is not linked to a valid Customer Ledger account.",
        };
      }
      const metadata = (audit.metadata ?? {}) as Record<string, unknown>;
      const amount = new Prisma.Decimal(String(metadata.amount ?? "0")).toDecimalPlaces(2);
      if (!amount.greaterThan(0)) {
        return {
          sourceType: "CustomerAdvanceApplication",
          sourceId: auditEventId,
          status: "FAILED",
          message: "Customer advance allocation amount is missing or invalid.",
        };
      }
      const reversed = audit.action === "CUSTOMER_ADVANCE_ALLOCATION_REVERSED";
      return this.acceptAndPost(
        this.customerAdvanceApplicationEvent(
          audit,
          account,
          amount,
          reversed,
        ),
        actor,
      );
    });
  }

  async captureSupplierAdvanceApplication(
    businessId: string,
    auditEventId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("SupplierAdvanceApplication", auditEventId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("SupplierAdvanceApplication", auditEventId);
      }

      const audit = await this.prisma.partyLedgerAuditEvent.findFirst({
        where: {
          id: auditEventId,
          businessId,
          action: {
            in: [
              "SUPPLIER_ADVANCE_ALLOCATED",
              "SUPPLIER_ADVANCE_ALLOCATION_REVERSED",
            ],
          },
        },
      });

      if (!audit?.ledgerAccountId) {
        return {
          sourceType: "SupplierAdvanceApplication",
          sourceId: auditEventId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Supplier advance allocation audit evidence was not found.",
        };
      }

      const account = await this.prisma.ledgerAccount.findFirst({
        where: {
          id: audit.ledgerAccountId,
          businessId,
          type: LedgerAccountType.Supplier,
        },
        include: {
          partyIdentity: {
            select: { sourceEntityId: true },
          },
        },
      });

      if (!account?.partyIdentity?.sourceEntityId) {
        return {
          sourceType: "SupplierAdvanceApplication",
          sourceId: auditEventId,
          status: "FAILED",
          message:
            "Supplier advance allocation is not linked to a canonical Procurement supplier.",
        };
      }

      const metadata = (audit.metadata ?? {}) as Record<string, unknown>;
      const amount = new Prisma.Decimal(
        String(metadata.amount ?? "0"),
      ).toDecimalPlaces(2);

      if (!amount.greaterThan(0)) {
        return {
          sourceType: "SupplierAdvanceApplication",
          sourceId: auditEventId,
          status: "FAILED",
          message: "Supplier advance allocation amount is missing or invalid.",
        };
      }

      await this.ensureSupplierAdvancesRole(businessId, actor);

      const reversed =
        audit.action === "SUPPLIER_ADVANCE_ALLOCATION_REVERSED";

      return this.acceptAndPost(
        this.supplierAdvanceApplicationEvent(
          audit,
          account,
          amount,
          reversed,
        ),
        actor,
      );
    });
  }

  async captureReceivableWriteOff(
    businessId: string,
    auditEventId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("ReceivableWriteOff", auditEventId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("ReceivableWriteOff", auditEventId);
      }
      const audit = await this.prisma.partyLedgerAuditEvent.findFirst({
        where: {
          id: auditEventId,
          businessId,
          action: { in: ["AR_WRITE_OFF_APPROVED", "AR_WRITE_OFF_REVERSED"] },
        },
      });
      if (!audit?.ledgerAccountId) {
        return {
          sourceType: "ReceivableWriteOff",
          sourceId: auditEventId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Governed AR write-off audit evidence was not found.",
        };
      }
      const account = await this.prisma.ledgerAccount.findFirst({
        where: {
          id: audit.ledgerAccountId,
          businessId,
          type: LedgerAccountType.Customer,
        },
        include: {
          partyIdentity: { select: { sourceEntityId: true } },
        },
      });
      if (!account?.partyIdentity?.sourceEntityId) {
        return {
          sourceType: "ReceivableWriteOff",
          sourceId: auditEventId,
          status: "FAILED",
          message: "AR write-off is not linked to a canonical Customer CRM identity.",
        };
      }
      const metadata = (audit.metadata ?? {}) as Record<string, unknown>;
      const amount = new Prisma.Decimal(String(metadata.amount ?? "0")).toDecimalPlaces(2);
      if (!amount.greaterThan(0)) {
        return {
          sourceType: "ReceivableWriteOff",
          sourceId: auditEventId,
          status: "FAILED",
          message: "AR write-off amount is missing or invalid.",
        };
      }
      const reversed = audit.action === "AR_WRITE_OFF_REVERSED";
      return this.acceptAndPost(
        this.receivableWriteOffEvent(audit, account, amount, reversed),
        actor,
      );
    });
  }

  async captureProcessorSettlement(
    businessId: string,
    settlementBatchId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    return this.safe("PaymentSettlementBatch", settlementBatchId, async () => {
      if (!(await this.isActivated(businessId))) {
        return this.skipped("PaymentSettlementBatch", settlementBatchId);
      }
      const batch = await this.prisma.paymentSettlementBatch.findFirst({
        where: { id: settlementBatchId, businessId, status: "Settled" },
      });
      if (!batch) {
        return {
          sourceType: "PaymentSettlementBatch",
          sourceId: settlementBatchId,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Settled payment batch was not found.",
        };
      }

      if (
        batch.method === PaymentMethod.DigitalPayment &&
        !batch.bankAccountId
      ) {
        return {
          sourceType: "PaymentSettlementBatch",
          sourceId: batch.id,
          status: "SKIPPED_NOT_APPLICABLE",
          message:
            "E-Wallet provider reconciliation does not itself represent a bank receipt. Provider payout is reconciled later in Finance Banking.",
        };
      }

      const parts = await this.prisma.paymentPart.findMany({
        where: { settlementBatchId: batch.id },
        select: { method: true, amount: true },
      });
      let qr = new Prisma.Decimal(0);
      let card = new Prisma.Decimal(0);
      let digital = new Prisma.Decimal(0);
      let cheque = new Prisma.Decimal(0);
      for (const part of parts) {
        if (part.method === PaymentMethod.QR) qr = qr.add(part.amount);
        if (part.method === PaymentMethod.Card) card = card.add(part.amount);
        if (part.method === PaymentMethod.DigitalPayment) digital = digital.add(part.amount);
        if (part.method === PaymentMethod.Cheque) cheque = cheque.add(part.amount);
      }
      const total = qr.add(card).add(digital).add(cheque).toDecimalPlaces(2);
      if (!total.greaterThan(0)) {
        return {
          sourceType: "PaymentSettlementBatch",
          sourceId: batch.id,
          status: "SKIPPED_NOT_APPLICABLE",
          message: "Settlement batch has no processor-clearing or cheque-clearance accounting amount.",
        };
      }
      const occurredAt = batch.settledAt ?? batch.createdAt;
      const event = this.event({
        businessId,
        eventType: "PAYMENT_PROCESSOR_SETTLED",
        sourceModule: "PAYMENTS",
        documentType: "PaymentSettlementBatch",
        documentId: batch.id,
        documentNumber: batch.batchNumber,
        occurredAt,
        businessDate: this.dateKey(occurredAt),
        postingDate: this.dateKey(occurredAt),
        grossAmount: total,
        components: [
          ...(qr.greaterThan(0) ? [{ code: C.QR_PROCESSOR_SETTLEMENT, amount: qr.toFixed(2) }] : []),
          ...(card.greaterThan(0) ? [{ code: C.CARD_PROCESSOR_SETTLEMENT, amount: card.toFixed(2) }] : []),
          ...(digital.greaterThan(0) ? [{ code: C.DIGITAL_PAYMENT_PROCESSOR_SETTLEMENT, amount: digital.toFixed(2) }] : []),
          ...(cheque.greaterThan(0) ? [{ code: C.CHEQUE_CLEARANCE, amount: cheque.toFixed(2) }] : []),
        ],
        metadataSnapshot: {
          settlementReference: batch.settlementReference,
          bankName: batch.bankName,
          paymentPartCount: parts.length,
          clearingAuthority: cheque.greaterThan(0) ? "PROCESSOR_AND_OR_CHEQUE_CLEARANCE" : "PROCESSOR_CLEARING",
        },
      });
      return this.acceptAndPost(event, actor);
    });
  }

  async captureCashBankMovement(
    businessId: string,
    bankMovementId: string,
    actor: FinanceOperationalBridgeActor = {},
  ): Promise<FinanceOperationalBridgeResult> {
    const movement = await this.prisma.financeBankMovement.findFirst({
      where: { id: bankMovementId, businessId },
      include: {
        fromBankAccount: true,
        toBankAccount: true,
      },
    });

    if (!movement) {
      return {
        sourceType: "FinanceBankMovement",
        sourceId: bankMovementId,
        status: "SKIPPED_NOT_APPLICABLE",
        message: "Finance bank movement was not found.",
      };
    }

    const reversed = Boolean(movement.reversalOfId);
    const eventType = (() => {
      switch (movement.type) {
        case FinanceBankMovementType.CASH_DEPOSIT:
          return reversed ? "BANK_DEPOSIT_REVERSED" : "BANK_DEPOSIT_POSTED";
        case FinanceBankMovementType.CASH_WITHDRAWAL:
          return reversed ? "BANK_WITHDRAWAL_REVERSED" : "BANK_WITHDRAWAL_POSTED";
        case FinanceBankMovementType.BANK_TRANSFER:
          return reversed ? "BANK_TRANSFER_REVERSED" : "BANK_TRANSFER_POSTED";
        case FinanceBankMovementType.BANK_CHARGE:
          return reversed ? "BANK_CHARGE_REVERSED" : "BANK_CHARGE_POSTED";
        case FinanceBankMovementType.BANK_INTEREST:
          return reversed ? "BANK_INTEREST_REVERSED" : "BANK_INTEREST_POSTED";
        case FinanceBankMovementType.PAYROLL_PAYMENT:
          return reversed ? "PAYROLL_PAYMENT_REVERSED" : "PAYROLL_PAYMENT_POSTED";
        default:
          throw new Error(`Unsupported Finance Bank movement type: ${movement.type}`);
      }
    })();

    const amount = new Prisma.Decimal(movement.amount).toDecimalPlaces(2);

    const event = this.event({
      businessId,
      eventType,
      sourceModule: "CASH_BANK",
      documentType: "FinanceBankMovement",
      documentId: movement.id,
      documentNumber: movement.movementNumber,
      occurredAt: movement.createdAt,
      businessDate: this.dateKey(movement.businessDate),
      postingDate: this.dateKey(movement.postingDate),
      grossAmount: amount,
      components: [
        { code: C.BANK, amount: amount.toFixed(2) },
      ],
      metadataSnapshot: {
        bankMovementType: movement.type,
        reversalOfId: movement.reversalOfId ?? undefined,
        sourceCashMovementId: movement.sourceCashMovementId ?? undefined,
        sourcePayrollRunId: movement.sourcePayrollRunId ?? undefined,
        fromBankAccountId: movement.fromBankAccountId ?? undefined,
        toBankAccountId: movement.toBankAccountId ?? undefined,
        fromBankCode: movement.fromBankAccount?.code ?? undefined,
        toBankCode: movement.toBankAccount?.code ?? undefined,
        referenceNumber: movement.referenceNumber ?? undefined,
        note: movement.note ?? undefined,
        authority: "C-W1-F4E",
      },
    });

    return this.acceptAndPost(event, actor);
  }

  async synchronizeBusiness(
    businessId: string,
    actor: FinanceOperationalBridgeActor = {},
    limit = 250,
  ) {
    const activation = await this.isActivated(businessId);
    if (!activation) {
      return {
        activated: false,
        processed: 0,
        posted: 0,
        received: 0,
        failed: 0,
        skipped: 0,
        message: "Finance production accounting is not activated for this business.",
      };
    }

    const cutoverAt = this.cutoverAtFromMarker(activation) ?? activation.createdAt;
    const take = Math.min(Math.max(Math.floor(limit), 1), 1000);

    const [
      invoices,
      creditNotes,
      salesReturns,
      payments,
      batches,
      advanceApplications,
      supplierAdvanceApplications,
      receivableWriteOffs,
      inventoryHandoffs,
      payrollHandoffs,
    ] = await Promise.all([
      this.prisma.taxInvoice.findMany({
        where: { businessId, status: TaxInvoiceStatus.FINALIZED, finalizedAt: { gte: cutoverAt } },
        orderBy: { finalizedAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.creditNote.findMany({
        where: { businessId, status: "ISSUED", issuedAt: { gte: cutoverAt } },
        orderBy: { issuedAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.salesReturn.findMany({
        where: { businessId, status: "ISSUED", issuedAt: { gte: cutoverAt } },
        orderBy: { issuedAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.paymentReceipt.findMany({
        where: {
          businessId,
          source: { in: [PaymentSource.PosInvoice, PaymentSource.TakeawayAdvance, PaymentSource.LedgerCollection, PaymentSource.SupplierPayment] },
          receivedAt: { gte: cutoverAt },
        },
        orderBy: { receivedAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.paymentSettlementBatch.findMany({
        where: { businessId, status: "Settled", settledAt: { gte: cutoverAt } },
        orderBy: { settledAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          action: {
            in: [
              "CUSTOMER_ADVANCE_ALLOCATED",
              "CUSTOMER_ADVANCE_ALLOCATION_REVERSED",
            ],
          },
          createdAt: { gte: cutoverAt },
        },
        orderBy: { createdAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          action: {
            in: [
              "SUPPLIER_ADVANCE_ALLOCATED",
              "SUPPLIER_ADVANCE_ALLOCATION_REVERSED",
            ],
          },
          createdAt: { gte: cutoverAt },
        },
        orderBy: { createdAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.partyLedgerAuditEvent.findMany({
        where: {
          businessId,
          action: { in: ["AR_WRITE_OFF_APPROVED", "AR_WRITE_OFF_REVERSED"] },
          createdAt: { gte: cutoverAt },
        },
        orderBy: { createdAt: "asc" },
        take,
        select: { id: true },
      }),
      this.prisma.inventoryFinanceHandoff.findMany({
        where: {
          businessId,
          status: {
            in: [
              InventoryFinanceHandoffStatus.READY,
              InventoryFinanceHandoffStatus.ACCEPTED,
              InventoryFinanceHandoffStatus.FAILED,
            ],
          },
          createdAt: { gte: cutoverAt },
        },
        orderBy: { createdAt: "asc" },
        take,
        select: { inventoryStockDocumentId: true },
      }),
      this.prisma.payrollFinanceHandoff.findMany({
        where: {
          businessId,
          status: {
            in: [
              PayrollFinanceHandoffStatus.READY,
              PayrollFinanceHandoffStatus.ACCEPTED,
              PayrollFinanceHandoffStatus.FAILED,
            ],
          },
          readyAt: { gte: cutoverAt },
        },
        orderBy: { readyAt: "asc" },
        take,
        select: { payrollRunId: true },
      }),
    ]);

    const results: FinanceOperationalBridgeResult[] = [];
    for (const row of invoices) results.push(await this.captureTaxInvoice(businessId, row.id, actor));
    for (const row of creditNotes) results.push(await this.captureCreditNote(businessId, row.id, actor));
    for (const row of salesReturns) results.push(await this.captureSalesReturn(businessId, row.id, actor));
    for (const row of payments) results.push(...(await this.capturePaymentReceipt(businessId, row.id, actor)));
    for (const row of batches) results.push(await this.captureProcessorSettlement(businessId, row.id, actor));
    for (const row of advanceApplications) {
      results.push(await this.captureCustomerAdvanceApplication(businessId, row.id, actor));
    }

    for (const row of supplierAdvanceApplications) {
      results.push(
        await this.captureSupplierAdvanceApplication(
          businessId,
          row.id,
          actor,
        ),
      );
    }

    for (const row of receivableWriteOffs) {
      results.push(await this.captureReceivableWriteOff(businessId, row.id, actor));
    }

    for (const row of inventoryHandoffs) {
      results.push(
        await this.captureInventoryStockDocumentHandoff(
          businessId,
          row.inventoryStockDocumentId,
          actor,
        ),
      );
    }
    for (const row of payrollHandoffs) {
      results.push(
        await this.capturePayrollFinanceHandoff(
          businessId,
          row.payrollRunId,
          actor,
        ),
      );
    }

    return {
      activated: true,
      cutoverAt: cutoverAt.toISOString(),
      processed: results.length,
      posted: results.filter((row) => row.status === "POSTED").length,
      received: results.filter((row) => row.status === "RECEIVED").length,
      failed: results.filter((row) => row.status === "FAILED").length,
      skipped: results.filter((row) => row.status.startsWith("SKIPPED")).length,
      results,
    };
  }


  private async inventoryDocumentEvent(
    businessId: string,
    eventType: string,
    document: any,
  ): Promise<AccountingEventV1 | null> {
    if (document.reversalOfDocumentId) {
      const originalHandoff = document.reversalOfDocument?.financeHandoff;
      if (
        !originalHandoff?.eventId ||
        originalHandoff.status !== InventoryFinanceHandoffStatus.POSTED
      ) {
        throw new Error(
          "Original Inventory Finance handoff is not POSTED and cannot be reversed.",
        );
      }

      const originalEvent = await this.prisma.accountingEvent.findFirst({
        where: {
          businessId,
          eventId: originalHandoff.eventId,
        },
        select: {
          eventId: true,
          eventType: true,
          grossAmount: true,
          components: true,
        },
      });

      if (!originalEvent) {
        throw new Error(
          "Original Inventory AccountingEvent was not found for reversal.",
        );
      }

      const reversalEvent = this.event({
        businessId,
        eventType: originalEvent.eventType,
        sourceModule: "INVENTORY",
        documentType: "InventoryStockDocument",
        documentId: document.id,
        documentNumber: document.documentNo,
        sourceRevision: 1,
        occurredAt: document.postedAt ?? document.updatedAt ?? new Date(),
        businessDate: this.dateKey(document.documentDate),
        postingDate: this.dateKey(document.documentDate),
        outletId: document.outletId ?? undefined,
        grossAmount: new Prisma.Decimal(originalEvent.grossAmount),
        components: Array.isArray(originalEvent.components)
          ? (originalEvent.components as AccountingEventV1["components"])
          : [],
        metadataSnapshot: {
          inventoryDocumentType: document.documentType,
          reversalOfDocumentId: document.reversalOfDocumentId,
          originalAccountingEventId: originalEvent.eventId,
          authority: "C-W2-B3",
        },
      });

      reversalEvent.relationship = {
        reversesEventId: originalEvent.eventId,
      };

      return reversalEvent;
    }

    const components: AccountingEventV1["components"] = [];
    let grossAmount = new Prisma.Decimal(0);

    if (eventType === "INVENTORY_RECEIPT") {
      const receiptValue = (document.lines ?? [])
        .reduce(
          (sum: Prisma.Decimal, line: any) => sum.add(new Prisma.Decimal(line.totalCost ?? 0).abs()),
          new Prisma.Decimal(0),
        )
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (receiptValue.gt(0)) {
        components.push({
          code:
            document.referenceType === "PROCUREMENT_SUPPLIER_RETURN_REPLACEMENT"
              ? C.SUPPLIER_REPLACEMENT_VALUE
              : C.INVENTORY_RECEIPT_VALUE,
          amount: receiptValue.toFixed(2),
        });
      }
      grossAmount = receiptValue;
    } else if (
      eventType === "INVENTORY_ADJUSTMENT" &&
      document.documentType === "RETURN_TO_SUPPLIER"
    ) {
      const returnCost = (document.lines ?? [])
        .reduce(
          (sum: Prisma.Decimal, line: any) => sum.add(new Prisma.Decimal(line.totalCost ?? 0).abs()),
          new Prisma.Decimal(0),
        )
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (returnCost.gt(0)) {
        components.push({ code: C.INVENTORY_RETURN_COST, amount: returnCost.toFixed(2) });
      }
      grossAmount = returnCost;
    } else if (eventType === "INVENTORY_CONSUMPTION") {
      let food = new Prisma.Decimal(0);
      let beverage = new Prisma.Decimal(0);
      let other = new Prisma.Decimal(0);

      for (const line of document.lines ?? []) {
        const amount = new Prisma.Decimal(line.totalCost ?? 0).abs();
        const section = String(line.item?.section ?? "General");
        if (section === "Bar") {
          beverage = beverage.add(amount);
        } else if (section === "Kitchen") {
          food = food.add(amount);
        } else {
          other = other.add(amount);
        }
      }

      food = food.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      beverage = beverage.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      other = other.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      if (food.gt(0)) {
        components.push({
          code: C.INVENTORY_COGS_FOOD,
          amount: food.toFixed(2),
        });
      }
      if (beverage.gt(0)) {
        components.push({
          code: C.INVENTORY_COGS_BEVERAGE,
          amount: beverage.toFixed(2),
        });
      }
      if (other.gt(0)) {
        components.push({
          code: C.INVENTORY_COGS_OTHER,
          amount: other.toFixed(2),
        });
      }
      grossAmount = food.add(beverage).add(other).toDecimalPlaces(2);
    } else if (eventType === "INVENTORY_WASTAGE") {
      const wastage = (document.lines ?? [])
        .reduce(
          (sum: Prisma.Decimal, line: any) =>
            sum.add(new Prisma.Decimal(line.totalCost ?? 0).abs()),
          new Prisma.Decimal(0),
        )
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      if (wastage.gt(0)) {
        components.push({
          code: C.INVENTORY_WASTAGE,
          amount: wastage.toFixed(2),
        });
      }
      grossAmount = wastage;
    } else if (eventType === "INVENTORY_ADJUSTMENT") {
      let increase = new Prisma.Decimal(0);
      let decrease = new Prisma.Decimal(0);

      for (const line of document.lines ?? []) {
        const amount = new Prisma.Decimal(line.totalCost ?? 0).abs();
        const kinds = new Set(
          (line.postedMovements ?? [])
            .map((movement: any) => movement.movementKind)
            .filter(Boolean),
        );

        if (
          kinds.has(InventoryStockMovementKind.ADJUSTMENT_IN) ||
          kinds.has(InventoryStockMovementKind.STOCK_COUNT_VARIANCE_IN)
        ) {
          increase = increase.add(amount);
        } else if (
          kinds.has(InventoryStockMovementKind.ADJUSTMENT_OUT) ||
          kinds.has(InventoryStockMovementKind.STOCK_COUNT_VARIANCE_OUT)
        ) {
          decrease = decrease.add(amount);
        }
      }

      increase = increase.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      decrease = decrease.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      if (increase.gt(0)) {
        components.push({
          code: C.INVENTORY_ADJUSTMENT_IN,
          amount: increase.toFixed(2),
        });
      }
      if (decrease.gt(0)) {
        components.push({
          code: C.INVENTORY_ADJUSTMENT_OUT,
          amount: decrease.toFixed(2),
        });
      }
      grossAmount = increase.add(decrease).toDecimalPlaces(2);
    } else {
      return null;
    }

    if (!grossAmount.gt(0) || components.length === 0) {
      return null;
    }

    return this.event({
      businessId,
      eventType,
      sourceModule: "INVENTORY",
      documentType: "InventoryStockDocument",
      documentId: document.id,
      documentNumber: document.documentNo,
      sourceRevision: 1,
      occurredAt: document.postedAt ?? document.updatedAt ?? new Date(),
      businessDate: this.dateKey(document.documentDate),
      postingDate: this.dateKey(document.documentDate),
      outletId: document.outletId ?? undefined,
      grossAmount,
      components,
      metadataSnapshot: {
        inventoryDocumentType: document.documentType,
        referenceType: document.referenceType ?? undefined,
        referenceId: document.referenceId ?? undefined,
        sourceLocationId: document.sourceLocationId ?? undefined,
        destinationLocationId: document.destinationLocationId ?? undefined,
        lineCount: document.lines?.length ?? 0,
        valuationPolicy:
          "Canonical Inventory line totalCost aggregated by economic class; Finance rounds component totals HALF_UP to NPR paisa.",
        authority: "C-W2-B3",
      },
    });
  }

  private async ensureInventorySpecialExpenseRole(
    businessId: string,
    roleKey: string,
    code: string,
    name: string,
    parentCode: string,
    actor: FinanceOperationalBridgeActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
        Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`finance:inventory-role:${roleKey}:${businessId}`})) AS "locked"`,
      );
      if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
        throw new Error(
          `Inventory Finance role ${roleKey} is being configured concurrently. Retry the Inventory Finance handoff.`,
        );
      }

      const existing = await tx.financeAccountRoleMap.findFirst({
        where: {
          businessId,
          roleKey,
          isActive: true,
        },
        include: {
          account: true,
        },
      });

      if (existing) {
        if (
          existing.account.status !== FinanceAccountStatus.ACTIVE ||
          !existing.account.isPostingAccount ||
          existing.account.class !== FinanceAccountClass.EXPENSE ||
          existing.account.normalBalance !== FinanceNormalBalance.DEBIT
        ) {
          throw new Error(
            `Inventory Finance role ${roleKey} is mapped to an invalid account.`,
          );
        }
        return existing;
      }

      const parent = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code: parentCode,
          class: FinanceAccountClass.EXPENSE,
          isPostingAccount: false,
        },
        select: {
          id: true,
        },
      });

      let account = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code,
        },
      });

      if (account) {
        if (
          account.class !== FinanceAccountClass.EXPENSE ||
          account.normalBalance !== FinanceNormalBalance.DEBIT ||
          !account.isPostingAccount
        ) {
          throw new Error(
            `Finance account code ${code} already exists with an incompatible definition. Map ${roleKey} manually before retrying.`,
          );
        }
        if (account.status !== FinanceAccountStatus.ACTIVE) {
          account = await tx.financeAccount.update({
            where: { id: account.id },
            data: {
              status: FinanceAccountStatus.ACTIVE,
              archivedAt: null,
              archivedReason: null,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
        }
      } else {
        account = await tx.financeAccount.create({
          data: {
            businessId,
            code,
            name,
            class: FinanceAccountClass.EXPENSE,
            normalBalance: FinanceNormalBalance.DEBIT,
            cashFlowClass: FinanceCashFlowClass.OPERATING,
            parentId: parent?.id,
            isPostingAccount: true,
            allowManualPosting: false,
            status: FinanceAccountStatus.ACTIVE,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
      }

      const mapping = await tx.financeAccountRoleMap.upsert({
        where: {
          businessId_roleKey: {
            businessId,
            roleKey,
          },
        },
        create: {
          businessId,
          roleKey,
          accountId: account.id,
          isActive: true,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
        update: {
          accountId: account.id,
          isActive: true,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
        include: {
          account: true,
        },
      });

      await tx.financeAuditEvent.create({
        data: {
          businessId,
          entityType: "FINANCE_ACCOUNT_ROLE_MAP",
          entityId: mapping.id,
          action: "INVENTORY_FINANCE_ROLE_PROVISIONED",
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason:
            actor.reason?.trim() ||
            "Provision canonical Inventory Finance posting role",
          afterState: {
            roleKey,
            accountId: account.id,
            accountCode: account.code,
          } as Prisma.InputJsonValue,
        },
      });

      return mapping;
    });
  }

  private async acceptAndPost(
    event: AccountingEventV1,
    actor: FinanceOperationalBridgeActor,
  ): Promise<FinanceOperationalBridgeResult> {
    const accepted = await this.gateway.accept(event, actor);

    let recordId = accepted.recordId;
    let status = accepted.status;
    if (status === AccountingEventStatus.FAILED && (await this.postingReady(event.businessId, event.dates.postingDate, event.dimensions.outletId))) {
      try {
        await this.lifecycle.resetFailedForRetry(
          event.businessId,
          recordId,
          {
            ...actor,
            reason: actor.reason?.trim() || "Operational bridge retry after Finance setup",
          },
        );
        status = AccountingEventStatus.RECEIVED;
      } catch {
        // Another concurrent retry may already have moved the event.
      }
    }

    if (
      (status === AccountingEventStatus.RECEIVED || status === AccountingEventStatus.FAILED) &&
      (await this.postingReady(event.businessId, event.dates.postingDate, event.dimensions.outletId))
    ) {
      try {
        const posted = await this.posting.postAccountingEventWithFailureCapture(
          event.businessId,
          recordId,
          actor,
        );
        return {
          sourceType: event.source.documentType,
          sourceId: event.source.documentId,
          eventType: event.eventType,
          status: "POSTED",
          eventRecordId: recordId,
          journalId: posted.journalId,
        };
      } catch (error) {
        return {
          sourceType: event.source.documentType,
          sourceId: event.source.documentId,
          eventType: event.eventType,
          status: "FAILED",
          eventRecordId: recordId,
          message: this.message(error),
        };
      }
    }

    if (accepted.status === AccountingEventStatus.POSTED || accepted.status === AccountingEventStatus.REVERSED) {
      return {
        sourceType: event.source.documentType,
        sourceId: event.source.documentId,
        eventType: event.eventType,
        status: "POSTED",
        eventRecordId: recordId,
      };
    }

    return {
      sourceType: event.source.documentType,
      sourceId: event.source.documentId,
      eventType: event.eventType,
      status: "RECEIVED",
      eventRecordId: recordId,
      message: "Accounting event captured and awaiting a complete Finance posting setup.",
    };
  }

  private async ensureSupplierAdvancesRole(
    businessId: string,
    actor: FinanceOperationalBridgeActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
        Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`finance:supplier-advances:${businessId}`})) AS "locked"`,
      );

      if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
        throw new Error(
          "Supplier Advances Finance role is being configured concurrently. Retry the supplier advance.",
        );
      }

      const existing = await tx.financeAccountRoleMap.findFirst({
        where: {
          businessId,
          roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
          isActive: true,
        },
        include: {
          account: true,
        },
      });

      if (existing) {
        if (
          existing.account.status !== FinanceAccountStatus.ACTIVE ||
          !existing.account.isPostingAccount ||
          existing.account.class !== FinanceAccountClass.ASSET ||
          existing.account.normalBalance !== FinanceNormalBalance.DEBIT
        ) {
          throw new Error(
            "Supplier Advances Finance role is mapped to an invalid account.",
          );
        }
        return existing;
      }

      const parent = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code: "1100",
          class: FinanceAccountClass.ASSET,
          isPostingAccount: false,
        },
        select: { id: true },
      });

      let account = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code: "1190",
        },
      });

      if (account) {
        if (
          account.class !== FinanceAccountClass.ASSET ||
          account.normalBalance !== FinanceNormalBalance.DEBIT ||
          !account.isPostingAccount
        ) {
          throw new Error(
            "Finance account code 1190 already exists with an incompatible definition. Map SUPPLIER_ADVANCES manually before retrying.",
          );
        }

        if (account.status !== FinanceAccountStatus.ACTIVE) {
          account = await tx.financeAccount.update({
            where: { id: account.id },
            data: {
              status: FinanceAccountStatus.ACTIVE,
              archivedAt: null,
              archivedReason: null,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
        }
      } else {
        account = await tx.financeAccount.create({
          data: {
            businessId,
            code: "1190",
            name: "Supplier Advances",
            class: FinanceAccountClass.ASSET,
            normalBalance: FinanceNormalBalance.DEBIT,
            cashFlowClass: FinanceCashFlowClass.OPERATING,
            parentId: parent?.id,
            isPostingAccount: true,
            allowManualPosting: false,
            description:
              "Unallocated advances and deposits paid to canonical Procurement suppliers.",
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
      }

      const mapping = await tx.financeAccountRoleMap.create({
        data: {
          businessId,
          roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
          accountId: account.id,
          description:
            "Unallocated Supplier advances/deposits current-asset control.",
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
        include: {
          account: true,
        },
      });

      await tx.financeAuditEvent.create({
        data: {
          businessId,
          entityType: "FINANCE_ACCOUNT_ROLE_MAP",
          entityId: mapping.id,
          action: "AP_SUPPLIER_ADVANCES_ROLE_PROVISIONED",
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason:
            actor.reason?.trim() ||
            "Provision canonical Supplier Advances role for AP advance workflow",
          afterState: {
            roleKey: FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
            accountId: account.id,
            accountCode: account.code,
          } as Prisma.InputJsonValue,
        },
      });

      return mapping;
    });
  }

  private async ensureGeneralOperatingExpenseRole(
    businessId: string,
    actor: FinanceOperationalBridgeActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
        Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`finance:general-operating-expense:${businessId}`})) AS "locked"`,
      );
      if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
        throw new Error("General Operating Expense Finance role is being configured concurrently. Retry the Supplier Bill Finance handoff.");
      }

      const existing = await tx.financeAccountRoleMap.findFirst({
        where: {
          businessId,
          roleKey: FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE,
          isActive: true,
        },
        include: {
          account: true,
        },
      });
      if (existing) {
        if (
          existing.account.status !== FinanceAccountStatus.ACTIVE ||
          !existing.account.isPostingAccount ||
          existing.account.class !== FinanceAccountClass.EXPENSE ||
          existing.account.normalBalance !== FinanceNormalBalance.DEBIT
        ) {
          throw new Error("General Operating Expense Finance role is mapped to an invalid account.");
        }
        return existing;
      }

      const parent = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code: "6000",
          class: FinanceAccountClass.EXPENSE,
          isPostingAccount: false,
        },
        select: {
          id: true,
        },
      });

      let account = await tx.financeAccount.findFirst({
        where: {
          businessId,
          code: "6450",
        },
      });

      if (account) {
        if (
          account.class !== FinanceAccountClass.EXPENSE ||
          account.normalBalance !== FinanceNormalBalance.DEBIT ||
          !account.isPostingAccount
        ) {
          throw new Error(
            "Finance account code 6450 already exists with an incompatible definition. Map GENERAL_OPERATING_EXPENSE manually before retrying this Supplier Bill.",
          );
        }
        if (account.status !== FinanceAccountStatus.ACTIVE) {
          account = await tx.financeAccount.update({
            where: { id: account.id },
            data: {
              status: FinanceAccountStatus.ACTIVE,
              archivedAt: null,
              archivedReason: null,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
        }
      } else {
        account = await tx.financeAccount.create({
          data: {
            businessId,
            code: "6450",
            name: "General Operating Expense",
            class: FinanceAccountClass.EXPENSE,
            normalBalance: FinanceNormalBalance.DEBIT,
            cashFlowClass: FinanceCashFlowClass.OPERATING,
            parentId: parent?.id,
            isPostingAccount: true,
            allowManualPosting: true,
            description:
              "Governed general operating purchase expense for non-stock/service Procurement Supplier Bills.",
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });
      }

      const mapping = await tx.financeAccountRoleMap.create({
        data: {
          businessId,
          roleKey: FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE,
          accountId: account.id,
          description:
            "General operating purchase expense for governed non-stock/service procurement.",
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
        include: {
          account: true,
        },
      });

      await tx.financeAuditEvent.create({
        data: {
          businessId,
          entityType: "FINANCE_ACCOUNT_ROLE_MAP",
          entityId: mapping.id,
          action: "AP_GENERAL_OPERATING_EXPENSE_ROLE_PROVISIONED",
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          reason:
            actor.reason?.trim() ||
            "Provision canonical general operating expense role for Procurement Supplier Bill",
          afterState: {
            roleKey: FINANCE_ACCOUNT_ROLES.GENERAL_OPERATING_EXPENSE,
            accountId: account.id,
            accountCode: account.code,
          } as Prisma.InputJsonValue,
        },
      });

      return mapping;
    });
  }

  private async ensurePayrollPostingRoles(
    businessId: string,
    actor: FinanceOperationalBridgeActor,
  ) {
    const definitions: Array<{
      roleKey: FinanceAccountRoleKey;
      code: string;
      name: string;
      accountClass: FinanceAccountClass;
      normalBalance: FinanceNormalBalance;
      parentCode: string;
      description: string;
    }> = [
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE,
        code: "6100",
        name: "Payroll Expense",
        accountClass: FinanceAccountClass.EXPENSE,
        normalBalance: FinanceNormalBalance.DEBIT,
        parentCode: "6000",
        description: "Approved gross payroll expense.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_EMPLOYER_CONTRIBUTION_EXPENSE,
        code: "6110",
        name: "Employer Payroll Contributions Expense",
        accountClass: FinanceAccountClass.EXPENSE,
        normalBalance: FinanceNormalBalance.DEBIT,
        parentCode: "6000",
        description: "Approved explicitly classified employer payroll contribution expense.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
        code: "2150",
        name: "Salary & Wages Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Approved payroll net salary and wage liability pending governed settlement.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE,
        code: "2160",
        name: "Payroll Withholdings Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Legacy/unclassified payroll withholding liability retained for compatibility.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE,
        code: "2161",
        name: "Employee Income Tax Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Employee income tax withheld from approved payroll.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE,
        code: "2162",
        name: "SSF Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Employee and employer SSF amounts from approved payroll.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE,
        code: "2163",
        name: "CIT / Retirement Fund Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Employee and employer CIT/retirement-fund amounts from approved payroll.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE,
        code: "2164",
        name: "Other Payroll Deductions Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Other explicitly classified employee payroll deductions.",
      },
      {
        roleKey: FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE,
        code: "2165",
        name: "Other Employer Contributions Payable",
        accountClass: FinanceAccountClass.LIABILITY,
        normalBalance: FinanceNormalBalance.CREDIT,
        parentCode: "2100",
        description: "Other explicitly classified employer payroll contributions.",
      },
    ];

    return this.prisma.$transaction(async (tx) => {
      const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
        Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext(${`finance:payroll-posting-roles:${businessId}`})) AS "locked"`,
      );
      if (lockRows.length !== 1 || lockRows[0]?.locked !== true) {
        throw new Error(
          "Payroll Finance roles are being configured concurrently. Retry the Payroll Finance handoff.",
        );
      }

      for (const definition of definitions) {
        const existingMapping = await tx.financeAccountRoleMap.findFirst({
          where: {
            businessId,
            roleKey: definition.roleKey,
          },
          include: { account: true },
        });

        if (existingMapping) {
          const account = existingMapping.account;
          if (
            account.class !== definition.accountClass ||
            account.normalBalance !== definition.normalBalance ||
            !account.isPostingAccount
          ) {
            throw new Error(
              `Payroll Finance role ${definition.roleKey} is mapped to an incompatible account.`,
            );
          }
          if (
            !existingMapping.isActive ||
            account.status !== FinanceAccountStatus.ACTIVE
          ) {
            await tx.financeAccount.update({
              where: { id: account.id },
              data: {
                status: FinanceAccountStatus.ACTIVE,
                archivedAt: null,
                archivedReason: null,
                updatedById: actor.actorUserId,
                updatedByName: actor.actorName,
              },
            });
            await tx.financeAccountRoleMap.update({
              where: { id: existingMapping.id },
              data: {
                isActive: true,
                version: { increment: 1 },
                updatedById: actor.actorUserId,
                updatedByName: actor.actorName,
              },
            });
          }
          continue;
        }

        const parent = await tx.financeAccount.findFirst({
          where: {
            businessId,
            code: definition.parentCode,
            isPostingAccount: false,
          },
          select: { id: true },
        });

        let account = await tx.financeAccount.findFirst({
          where: {
            businessId,
            code: definition.code,
          },
        });

        if (account) {
          if (
            account.class !== definition.accountClass ||
            account.normalBalance !== definition.normalBalance ||
            !account.isPostingAccount
          ) {
            throw new Error(
              `Finance account code ${definition.code} exists with an incompatible Payroll definition.`,
            );
          }
          if (account.status !== FinanceAccountStatus.ACTIVE) {
            account = await tx.financeAccount.update({
              where: { id: account.id },
              data: {
                status: FinanceAccountStatus.ACTIVE,
                archivedAt: null,
                archivedReason: null,
                updatedById: actor.actorUserId,
                updatedByName: actor.actorName,
              },
            });
          }
        } else {
          account = await tx.financeAccount.create({
            data: {
              businessId,
              code: definition.code,
              name: definition.name,
              class: definition.accountClass,
              normalBalance: definition.normalBalance,
              cashFlowClass: FinanceCashFlowClass.OPERATING,
              parentId: parent?.id,
              isPostingAccount: true,
              allowManualPosting: definition.roleKey === FINANCE_ACCOUNT_ROLES.PAYROLL_EXPENSE,
              description: definition.description,
              createdById: actor.actorUserId,
              createdByName: actor.actorName,
              updatedById: actor.actorUserId,
              updatedByName: actor.actorName,
            },
          });
        }

        const mapping = await tx.financeAccountRoleMap.create({
          data: {
            businessId,
            roleKey: definition.roleKey,
            accountId: account.id,
            description: definition.description,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
            updatedById: actor.actorUserId,
            updatedByName: actor.actorName,
          },
        });

        await tx.financeAuditEvent.create({
          data: {
            businessId,
            entityType: "FINANCE_ACCOUNT_ROLE_MAP",
            entityId: mapping.id,
            action: "PAYROLL_FINANCE_ROLE_PROVISIONED",
            actorUserId: actor.actorUserId,
            actorName: actor.actorName,
            reason:
              actor.reason?.trim() ||
              "Provision canonical Payroll Finance posting role",
            afterState: {
              roleKey: definition.roleKey,
              accountId: account.id,
              accountCode: account.code,
              authority: "C-W3-B1",
            } as Prisma.InputJsonValue,
          },
        });
      }
    });
  }

  private async postingReady(businessId: string, postingDate: string, outletId?: string) {
    const when = new Date(`${postingDate}T12:00:00.000Z`);
    const [roleCount, periods, outletDimension] = await Promise.all([
      this.prisma.financeAccountRoleMap.count({
        where: { businessId, isActive: true },
      }),
      this.prisma.financeAccountingPeriod.count({
        where: {
          businessId,
          status: "OPEN",
          startsAt: { lte: when },
          endsAt: { gte: when },
        },
      }),
      outletId
        ? this.prisma.financeDimension.count({
            where: {
              businessId,
              type: "OUTLET",
              sourceEntityId: outletId,
              status: "ACTIVE",
            },
          })
        : Promise.resolve(1),
    ]);
    return roleCount >= 32 && periods === 1 && outletDimension === 1;
  }

  private invoiceEvent(invoice: any): AccountingEventV1 {
    const taxable = new Prisma.Decimal(invoice.taxableAmount);
    const nonTaxable = new Prisma.Decimal(invoice.nonTaxableAmount);
    const discount = new Prisma.Decimal(invoice.discountAmount ?? 0);
    const vat = new Prisma.Decimal(invoice.vatAmount ?? 0);
    const gross = new Prisma.Decimal(invoice.grandTotal).toDecimalPlaces(2);
    const customerRelief = new Prisma.Decimal(
      invoice.customerReliefAmount ?? 0,
    ).toDecimalPlaces(2);
    const marketValueCustomerRelief = (invoice.items || [])
      .reduce(
        (sum: Prisma.Decimal, item: any) => {
          const disposition = String(
            item.fiscalDispositionCode ?? '',
          ).toUpperCase();

          if (!disposition.includes('MARKET_VALUE')) {
            return sum;
          }

          return sum.add(
            new Prisma.Decimal(item.customerReliefAmount ?? 0),
          );
        },
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);
    const priceReductionCustomerRelief = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      customerRelief.minus(marketValueCustomerRelief),
    ).toDecimalPlaces(2);
    const expectedCustomerPayable = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      gross.minus(marketValueCustomerRelief),
    ).toDecimalPlaces(2);
    const customerPayable = new Prisma.Decimal(
      invoice.customerPayableAmount ?? expectedCustomerPayable,
    ).toDecimalPlaces(2);

    if (!customerPayable.equals(expectedCustomerPayable)) {
      throw new Error(
        `TaxInvoice Finance handoff customer payable does not reconcile with protected NC / Complimentary treatment. Fiscal=${gross.toFixed(2)} MarketValueRelief=${marketValueCustomerRelief.toFixed(2)} Payable=${customerPayable.toFixed(2)} Expected=${expectedCustomerPayable.toFixed(2)}.`,
      );
    }

    const revenueComponents = this.revenueComponents(taxable, nonTaxable, discount);
    const occurredAt = invoice.finalizedAt;
    return this.event({
      businessId: invoice.businessId,
      eventType: "POS_INVOICE_FINALIZED",
      sourceModule: "POS_BILLING",
      documentType: "TaxInvoice",
      documentId: invoice.id,
      documentNumber: invoice.invoiceCode,
      occurredAt,
      businessDate: this.businessDate(invoice.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(invoice.businessDay?.businessDate, occurredAt),
      outletId: invoice.businessDay?.outletId ?? undefined,
      grossAmount: gross,
      taxableAmount: taxable,
      nonTaxableAmount: nonTaxable,
      outputVatAmount: vat,
      netAmount: taxable.add(nonTaxable),
      components: [
        ...revenueComponents,
        ...(discount.greaterThan(0) ? [{ code: C.SALES_DISCOUNT, amount: discount.toFixed(2) }] : []),
      ],
      counterparty: invoice.customerName
        ? {
            kind: "CUSTOMER" as const,
            nameSnapshot: invoice.customerName,
            panOrVatSnapshot: invoice.customerPanOrVat ?? undefined,
          }
        : undefined,
      metadataSnapshot: {
        fiscalYearId: invoice.fiscalYearId,
        orderId: invoice.orderId,
        itemCount: invoice.items.length,
        fiscalInvoiceStatus: invoice.status,
        customerReliefAmount: customerRelief.toFixed(2),
        customerPayableAmount: customerPayable.toFixed(2),
        marketValueCustomerReliefAmount:
          marketValueCustomerRelief.toFixed(2),
        priceReductionCustomerReliefAmount:
          priceReductionCustomerRelief.toFixed(2),
        fiscalDispositionCode:
          invoice.fiscalDispositionCode ?? null,
        fiscalRuleVersion:
          invoice.fiscalRuleVersion ?? null,
      },
    });
  }

  private correctionEvent(
    eventType: "POS_CREDIT_NOTE_FINALIZED" | "POS_SALES_RETURN_FINALIZED",
    documentType: "CreditNote" | "SalesReturn",
    documentNumber: string,
    document: any,
  ): AccountingEventV1 {
    const taxable = new Prisma.Decimal(document.taxableAmount);
    const nonTaxable = new Prisma.Decimal(document.nonTaxableAmount);
    const discount = new Prisma.Decimal(document.discountAmount ?? 0);
    const vat = new Prisma.Decimal(document.vatAmount ?? 0);
    const gross = new Prisma.Decimal(document.grandTotal);
    const occurredAt = document.issuedAt;
    return this.event({
      businessId: document.businessId,
      eventType,
      sourceModule: "POS_BILLING",
      documentType,
      documentId: document.id,
      documentNumber,
      occurredAt,
      businessDate: this.businessDate(document.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(document.businessDay?.businessDate, occurredAt),
      outletId: document.businessDay?.outletId ?? undefined,
      grossAmount: gross,
      taxableAmount: taxable,
      nonTaxableAmount: nonTaxable,
      outputVatAmount: vat,
      netAmount: taxable.add(nonTaxable),
      components: [
        ...this.revenueComponents(taxable, nonTaxable, discount),
        ...(discount.greaterThan(0) ? [{ code: C.SALES_DISCOUNT, amount: discount.toFixed(2) }] : []),
      ],
      counterparty: document.customerName
        ? {
            kind: "CUSTOMER" as const,
            sourceEntityId: undefined,
            legacyLedgerAccountId: document.ledgerAccountId ?? undefined,
            nameSnapshot: document.customerName,
            panOrVatSnapshot: document.customerPanOrVat ?? undefined,
          }
        : undefined,
      metadataSnapshot: {
        fiscalYearId: document.fiscalYearId,
        sourceInvoiceId: document.taxInvoiceId,
        sourceInvoiceCode: document.sourceInvoiceCode,
        orderId: document.orderId,
        refundAmount: String(document.refundAmount ?? 0),
        creditAdjustmentAmount: String(document.creditAdjustmentAmount ?? 0),
        itemCount: document.items.length,
      },
    });
  }

  private customerCollectionEvent(
    payment: any,
    account: { type: LedgerAccountType; name: string; panOrVat?: string | null } | null,
    discountAmount: Prisma.Decimal,
    reversed: boolean,
  ): AccountingEventV1 {
    const receivedAmount = new Prisma.Decimal(payment.amount).toDecimalPlaces(2);
    const discount = discountAmount.toDecimalPlaces(2);
    const gross = receivedAmount.add(discount).toDecimalPlaces(2);
    const components = this.paymentComponents(payment.parts, receivedAmount, false);
    if (discount.greaterThan(0)) {
      components.push({ code: C.SALES_DISCOUNT, amount: discount.toFixed(2) });
    }
    const occurredAt = reversed
      ? payment.voidedAt ?? new Date()
      : payment.receivedAt;
    const kind =
      account?.type === LedgerAccountType.Staff
        ? "STAFF"
        : account?.type === LedgerAccountType.Owner
          ? "OWNER"
          : account?.type === LedgerAccountType.Other
            ? "OTHER"
            : "CUSTOMER";

    return this.event({
      businessId: payment.businessId,
      eventType: reversed ? "CUSTOMER_COLLECTION_REVERSED" : "CUSTOMER_COLLECTION_ALLOCATED",
      sourceModule: "AR",
      documentType: reversed ? "LedgerCollectionVoid" : "LedgerCollection",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      outletId: payment.outletId ?? undefined,
      grossAmount: gross,
      components,
      counterparty: payment.accountId
        ? {
            kind,
            legacyLedgerAccountId: payment.accountId,
            nameSnapshot: account?.name ?? payment.accountName ?? undefined,
            panOrVatSnapshot: account?.panOrVat ?? undefined,
          }
        : undefined,
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        paymentMethod: payment.method,
        settlementStatus: payment.settlementStatus,
        receivedAmount: receivedAmount.toFixed(2),
        discountAmount: discount.toFixed(2),
        settledReceivableAmount: gross.toFixed(2),
        referenceNumber: payment.referenceNumber,
        provider: payment.provider,
        bankName: payment.bankName,
        cashSessionId: payment.cashSessionId,
        reversed,
        voidReason: reversed ? payment.voidReason : undefined,
      },
    });
  }

  private takeawayAdvanceReceiptEvent(
    payment: any,
    amount: Prisma.Decimal,
    reversed: boolean,
  ): AccountingEventV1 {
    const occurredAt = reversed
      ? payment.voidedAt ?? payment.refundedAt ?? new Date()
      : payment.receivedAt;
    return this.event({
      businessId: payment.businessId,
      eventType: reversed
        ? "CUSTOMER_ADVANCE_REVERSED"
        : "CUSTOMER_ADVANCE_RECEIVED",
      sourceModule: "AR",
      documentType: reversed
        ? "TakeawayAdvanceReversal"
        : "TakeawayAdvanceReceipt",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(
        payment.businessDay?.businessDate,
        occurredAt,
      ),
      postingDate: this.businessDate(
        payment.businessDay?.businessDate,
        occurredAt,
      ),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components: this.paymentComponents(payment.parts, amount, reversed),
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        orderId: payment.orderId,
        taxInvoiceId: payment.taxInvoiceId,
        paymentMethod: payment.method,
        settlementStatus: payment.settlementStatus,
        referenceNumber: payment.referenceNumber,
        provider: payment.provider,
        bankName: payment.bankName,
        cashSessionId: payment.cashSessionId,
        takeawayAdvance: true,
        reversed,
        reversalAmount: reversed ? amount.toFixed(2) : undefined,
        reversalReason: reversed
          ? payment.refundReason ?? payment.voidReason ?? undefined
          : undefined,
      },
    });
  }

  private takeawayAdvanceApplicationEvent(
    payment: any,
    amount: Prisma.Decimal,
    reversed: boolean,
    invoiceFinalizedAt?: Date | null,
    invoiceBusinessDate?: Date | string | null,
  ): AccountingEventV1 {
    const occurredAt = reversed
      ? payment.voidedAt ?? payment.refundedAt ?? new Date()
      : invoiceFinalizedAt ?? payment.receivedAt;
    return this.event({
      businessId: payment.businessId,
      eventType: reversed
        ? "CUSTOMER_ADVANCE_APPLICATION_REVERSED"
        : "CUSTOMER_ADVANCE_APPLIED",
      sourceModule: "AR",
      documentType: reversed
        ? "TakeawayAdvanceApplicationReversal"
        : "TakeawayAdvanceApplication",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(
        reversed
          ? payment.businessDay?.businessDate
          : invoiceBusinessDate ?? payment.businessDay?.businessDate,
        occurredAt,
      ),
      postingDate: this.businessDate(
        reversed
          ? payment.businessDay?.businessDate
          : invoiceBusinessDate ?? payment.businessDay?.businessDate,
        occurredAt,
      ),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components: [
        {
          code: C.CUSTOMER_ADVANCE_APPLICATION,
          amount: amount.toFixed(2),
        },
      ],
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        orderId: payment.orderId,
        taxInvoiceId: payment.taxInvoiceId,
        takeawayAdvance: true,
        reversed,
        amount: amount.toFixed(2),
      },
    });
  }

  private customerAdvanceReceiptEvent(
    payment: any,
    account: {
      id: string;
      type: LedgerAccountType;
      name: string;
      panOrVat?: string | null;
      partyIdentity?: { sourceEntityId: string } | null;
    },
    reversed: boolean,
  ): AccountingEventV1 {
    const amount = new Prisma.Decimal(payment.amount).toDecimalPlaces(2);
    const occurredAt = reversed
      ? payment.voidedAt ?? new Date()
      : payment.receivedAt;
    return this.event({
      businessId: payment.businessId,
      eventType: reversed ? "CUSTOMER_ADVANCE_REVERSED" : "CUSTOMER_ADVANCE_RECEIVED",
      sourceModule: "AR",
      documentType: reversed ? "CustomerAdvanceVoid" : "CustomerAdvanceReceipt",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components: this.paymentComponents(payment.parts, amount, false),
      counterparty: {
        kind: "CUSTOMER",
        sourceEntityId: account.partyIdentity?.sourceEntityId,
        legacyLedgerAccountId: account.id,
        nameSnapshot: account.name,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        paymentMethod: payment.method,
        settlementStatus: payment.settlementStatus,
        referenceNumber: payment.referenceNumber,
        provider: payment.provider,
        bankName: payment.bankName,
        cashSessionId: payment.cashSessionId,
        customerAdvance: true,
        reversed,
        voidReason: reversed ? payment.voidReason : undefined,
      },
    });
  }

  private customerAdvanceApplicationEvent(
    audit: any,
    account: {
      id: string;
      name: string;
      panOrVat?: string | null;
      partyIdentity?: { sourceEntityId: string } | null;
    },
    amount: Prisma.Decimal,
    reversed: boolean,
  ): AccountingEventV1 {
    const metadata = (audit.metadata ?? {}) as Record<string, unknown>;
    return this.event({
      businessId: audit.businessId,
      eventType: reversed
        ? "CUSTOMER_ADVANCE_APPLICATION_REVERSED"
        : "CUSTOMER_ADVANCE_APPLIED",
      sourceModule: "AR",
      documentType: reversed
        ? "CustomerAdvanceApplicationReversal"
        : "CustomerAdvanceApplication",
      documentId: audit.id,
      documentNumber: `ADV-APPLY-${audit.id}`,
      occurredAt: audit.createdAt,
      businessDate: this.dateKey(audit.createdAt),
      postingDate: this.dateKey(audit.createdAt),
      grossAmount: amount,
      components: [
        {
          code: C.CUSTOMER_ADVANCE_APPLICATION,
          amount: amount.toFixed(2),
        },
      ],
      counterparty: {
        kind: "CUSTOMER",
        sourceEntityId: account.partyIdentity?.sourceEntityId,
        legacyLedgerAccountId: account.id,
        nameSnapshot: account.name,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        auditEventId: audit.id,
        originalAuditEventId: metadata.originalAuditEventId ?? undefined,
        sourceAdvanceEntryId: metadata.sourceAdvanceEntryId ?? undefined,
        releaseEntryId: metadata.releaseEntryId ?? undefined,
        applicationEntryId: metadata.applicationEntryId ?? undefined,
        amount: amount.toFixed(2),
        reversed,
        source: "AR_CUSTOMER_ADVANCE",
      },
    });
  }

  private receivableWriteOffEvent(
    audit: any,
    account: {
      id: string;
      name: string;
      panOrVat?: string | null;
      partyIdentity?: { sourceEntityId: string } | null;
    },
    amount: Prisma.Decimal,
    reversed: boolean,
  ): AccountingEventV1 {
    const metadata = (audit.metadata ?? {}) as Record<string, unknown>;
    const requestAuditEventId = String(metadata.requestAuditEventId ?? audit.id);
    return this.event({
      businessId: audit.businessId,
      eventType: reversed ? "AR_WRITE_OFF_REVERSED" : "AR_WRITE_OFF_POSTED",
      sourceModule: "AR",
      documentType: reversed ? "ReceivableWriteOffReversal" : "ReceivableWriteOff",
      documentId: audit.id,
      documentNumber: `AR-WO-${requestAuditEventId}`,
      occurredAt: audit.createdAt,
      businessDate: this.dateKey(audit.createdAt),
      postingDate: this.dateKey(audit.createdAt),
      grossAmount: amount,
      components: [{ code: C.AR_WRITE_OFF, amount: amount.toFixed(2) }],
      counterparty: {
        kind: "CUSTOMER",
        sourceEntityId: account.partyIdentity?.sourceEntityId,
        legacyLedgerAccountId: account.id,
        nameSnapshot: account.name,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        auditEventId: audit.id,
        requestAuditEventId,
        approvalAuditEventId: metadata.approvalAuditEventId ?? undefined,
        writeOffEntryId: metadata.writeOffEntryId ?? undefined,
        reversalEntryId: metadata.reversalEntryId ?? undefined,
        amount: amount.toFixed(2),
        reversed,
        source: "AR_GOVERNED_WRITE_OFF",
      },
    });
  }

  private supplierAdvancePaymentEvent(
    payment: any,
    account: {
      id: string;
      name: string;
      panOrVat?: string | null;
      partyIdentity?: { sourceEntityId: string } | null;
    },
    reversed: boolean,
  ): AccountingEventV1 {
    const amount = new Prisma.Decimal(payment.amount).toDecimalPlaces(2);
    const occurredAt = reversed
      ? payment.voidedAt ?? new Date()
      : payment.receivedAt;

    const sourceParts = Array.isArray(payment.parts) ? payment.parts : [];
    if (sourceParts.length === 0) {
      throw new Error(
        "Supplier advance payment receipt has no payment parts for Finance posting.",
      );
    }

    const componentsMap = new Map<string, Prisma.Decimal>();
    let allocated = new Prisma.Decimal(0);
    const total = sourceParts.reduce(
      (sum: Prisma.Decimal, part: any) =>
        sum.add(new Prisma.Decimal(part.amount)),
      new Prisma.Decimal(0),
    );

    if (!total.greaterThan(0)) {
      throw new Error(
        "Supplier advance payment receipt parts must total more than zero.",
      );
    }

    sourceParts.forEach((part: any, index: number) => {
      const partAmount =
        index === sourceParts.length - 1
          ? amount.sub(allocated)
          : amount
              .mul(new Prisma.Decimal(part.amount))
              .div(total)
              .toDecimalPlaces(2);

      allocated = allocated.add(partAmount);
      if (!partAmount.greaterThan(0)) return;

      const code =
        part.method === PaymentMethod.Cash ? C.CASH : C.BANK;

      componentsMap.set(
        code,
        (componentsMap.get(code) ?? new Prisma.Decimal(0)).add(partAmount),
      );
    });

    const components = Array.from(componentsMap.entries()).map(
      ([code, value]) => ({
        code,
        amount: value.toFixed(2),
      }),
    );

    return this.event({
      businessId: payment.businessId,
      eventType: reversed
        ? "SUPPLIER_ADVANCE_REVERSED"
        : "SUPPLIER_ADVANCE_PAID",
      sourceModule: "AP",
      documentType: reversed
        ? "SupplierAdvanceVoid"
        : "SupplierAdvance",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(
        payment.businessDay?.businessDate,
        occurredAt,
      ),
      postingDate: this.businessDate(
        payment.businessDay?.businessDate,
        occurredAt,
      ),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components,
      counterparty: {
        kind: "SUPPLIER",
        sourceEntityId: account.partyIdentity?.sourceEntityId,
        legacyLedgerAccountId: account.id,
        nameSnapshot: account.name ?? payment.accountName ?? undefined,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        paymentMethod: payment.method,
        settlementStatus: payment.settlementStatus,
        referenceNumber: payment.referenceNumber,
        provider: payment.provider,
        bankName: payment.bankName,
        cashSessionId: payment.cashSessionId,
        outboundPaymentParts: sourceParts.map((part: any) => ({
          method: part.method,
          channel: part.channel ?? undefined,
          referenceNumber: part.referenceNumber ?? undefined,
          bankAccountId: part.bankAccountId ?? undefined,
          bankName: part.bankName ?? undefined,
          chequeDate:
            part.chequeDate instanceof Date
              ? part.chequeDate.toISOString()
              : part.chequeDate ?? undefined,
          chequeBranchName: part.chequeBranchName ?? undefined,
        })),
        outboundAuthority: "SUPPLIER_AP_OUTBOUND_V1",
        supplierAdvance: true,
        reversed,
        voidReason: reversed ? payment.voidReason : undefined,
      },
    });
  }

  private supplierAdvanceApplicationEvent(
    audit: any,
    account: {
      id: string;
      name: string;
      panOrVat?: string | null;
      partyIdentity?: { sourceEntityId: string } | null;
    },
    amount: Prisma.Decimal,
    reversed: boolean,
  ): AccountingEventV1 {
    const metadata = (audit.metadata ?? {}) as Record<string, unknown>;

    return this.event({
      businessId: audit.businessId,
      eventType: reversed
        ? "SUPPLIER_ADVANCE_APPLICATION_REVERSED"
        : "SUPPLIER_ADVANCE_APPLIED",
      sourceModule: "AP",
      documentType: reversed
        ? "SupplierAdvanceApplicationReversal"
        : "SupplierAdvanceApplication",
      documentId: audit.id,
      documentNumber: `SADV-APPLY-${audit.id}`,
      occurredAt: audit.createdAt,
      businessDate: this.dateKey(audit.createdAt),
      postingDate: this.dateKey(audit.createdAt),
      grossAmount: amount,
      components: [
        {
          code: C.SUPPLIER_ADVANCE_APPLICATION,
          amount: amount.toFixed(2),
        },
      ],
      counterparty: {
        kind: "SUPPLIER",
        sourceEntityId: account.partyIdentity?.sourceEntityId,
        legacyLedgerAccountId: account.id,
        nameSnapshot: account.name,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        auditEventId: audit.id,
        originalAuditEventId:
          metadata.originalAuditEventId ?? undefined,
        sourceAdvanceEntryId:
          metadata.sourceAdvanceEntryId ?? undefined,
        releaseEntryId: metadata.releaseEntryId ?? undefined,
        applicationEntryId:
          metadata.applicationEntryId ?? undefined,
        amount: amount.toFixed(2),
        reversed,
        source: "AP_SUPPLIER_ADVANCE",
      },
    });
  }

  private supplierPaymentEvent(
    payment: any,
    account: { type: LedgerAccountType; name: string; panOrVat?: string | null },
    reversed: boolean,
  ): AccountingEventV1 {
    const amount = new Prisma.Decimal(payment.amount).toDecimalPlaces(2);
    const occurredAt = reversed
      ? payment.voidedAt ?? new Date()
      : payment.receivedAt;
    const sourceParts = Array.isArray(payment.parts) ? payment.parts : [];
    if (sourceParts.length === 0) {
      throw new Error("Supplier payment receipt has no payment parts for Finance posting.");
    }
    const componentsMap = new Map<string, Prisma.Decimal>();
    let allocated = new Prisma.Decimal(0);
    const total = sourceParts.reduce(
      (sum: Prisma.Decimal, part: any) => sum.add(new Prisma.Decimal(part.amount)),
      new Prisma.Decimal(0),
    );
    if (!total.greaterThan(0)) {
      throw new Error("Supplier payment receipt payment parts must total more than zero.");
    }
    sourceParts.forEach((part: any, index: number) => {
      const partAmount = index === sourceParts.length - 1
        ? amount.sub(allocated)
        : amount.mul(new Prisma.Decimal(part.amount)).div(total).toDecimalPlaces(2);
      allocated = allocated.add(partAmount);
      if (!partAmount.greaterThan(0)) return;
      const code = part.method === PaymentMethod.Cash ? C.CASH : C.BANK;
      componentsMap.set(
        code,
        (componentsMap.get(code) ?? new Prisma.Decimal(0)).add(partAmount),
      );
    });
    const components = Array.from(componentsMap.entries()).map(([code, value]) => ({
      code,
      amount: value.toFixed(2),
    }));

    return this.event({
      businessId: payment.businessId,
      eventType: reversed ? "SUPPLIER_PAYMENT_REVERSED" : "SUPPLIER_PAYMENT_ALLOCATED",
      sourceModule: "AP",
      documentType: reversed ? "SupplierPaymentVoid" : "SupplierPayment",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components,
      counterparty: {
        kind: "SUPPLIER",
        legacyLedgerAccountId: payment.accountId ?? undefined,
        nameSnapshot: account.name ?? payment.accountName ?? undefined,
        panOrVatSnapshot: account.panOrVat ?? undefined,
      },
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        paymentMethod: payment.method,
        settlementStatus: payment.settlementStatus,
        referenceNumber: payment.referenceNumber,
        provider: payment.provider,
        bankName: payment.bankName,
        cashSessionId: payment.cashSessionId,
        outboundPaymentParts: sourceParts.map((part: any) => ({
          method: part.method,
          channel: part.channel ?? undefined,
          referenceNumber: part.referenceNumber ?? undefined,
          bankAccountId: part.bankAccountId ?? undefined,
          bankName: part.bankName ?? undefined,
          chequeDate:
            part.chequeDate instanceof Date
              ? part.chequeDate.toISOString()
              : part.chequeDate ?? undefined,
          chequeBranchName: part.chequeBranchName ?? undefined,
        })),
        outboundAuthority: "SUPPLIER_AP_OUTBOUND_V1",
        reversed,
        voidReason: reversed ? payment.voidReason : undefined,
      },
    });
  }

  private paymentSettlementEvent(payment: any): AccountingEventV1 {
    const amount = new Prisma.Decimal(payment.amount);
    const components = this.paymentComponents(payment.parts, amount, false);
    const occurredAt = payment.receivedAt;
    return this.event({
      businessId: payment.businessId,
      eventType: "PAYMENT_SETTLED",
      sourceModule: "PAYMENTS",
      documentType: "PaymentReceipt",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      occurredAt,
      businessDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      postingDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components,
      counterparty: payment.accountId
        ? {
            kind: "CUSTOMER" as const,
            legacyLedgerAccountId: payment.accountId,
            nameSnapshot: payment.accountName ?? undefined,
          }
        : undefined,
      metadataSnapshot: {
        orderId: payment.orderId,
        taxInvoiceId: payment.taxInvoiceId,
        paymentMethod: payment.method,
        settlementStatus: this.initialPaymentSettlementStatus(payment.parts),
        cashSessionId: payment.cashSessionId,
      },
    });
  }

  private initialPaymentSettlementStatus(parts: any[]): PaymentSettlementStatus {
    const source = Array.isArray(parts) ? parts : [];
    const hasDigital = source.some(
      (part) =>
        part.method === PaymentMethod.QR ||
        part.method === PaymentMethod.Card ||
        part.method === PaymentMethod.DigitalPayment ||
        part.method === PaymentMethod.Cheque,
    );
    return hasDigital
      ? PaymentSettlementStatus.Pending
      : PaymentSettlementStatus.NotRequired;
  }

  private paymentAdjustmentEvent(
    payment: any,
    eventType: "PAYMENT_VOIDED" | "PAYMENT_REFUNDED",
    adjustmentAmount: Prisma.Decimal,
  ): AccountingEventV1 {
    const amount = adjustmentAmount.toDecimalPlaces(2);
    const occurredAt =
      eventType === "PAYMENT_VOIDED"
        ? payment.voidedAt ?? new Date()
        : payment.refundedAt ?? new Date();
    return this.event({
      businessId: payment.businessId,
      eventType,
      sourceModule: "PAYMENTS",
      documentType: eventType === "PAYMENT_VOIDED" ? "PaymentVoid" : "PaymentRefund",
      documentId: payment.id,
      documentNumber: payment.receiptNumber,
      sourceRevision: 1,
      occurredAt,
      businessDate: this.businessDate(payment.businessDay?.businessDate, occurredAt),
      postingDate: this.dateKey(occurredAt),
      outletId: payment.outletId ?? undefined,
      grossAmount: amount,
      components: this.paymentComponents(payment.parts, amount, true),
      metadataSnapshot: {
        paymentReceiptId: payment.id,
        taxInvoiceId: payment.taxInvoiceId,
        originalAmount: String(payment.amount),
        adjustmentAmount: amount.toFixed(2),
        settlementStatus: payment.settlementStatus,
        reason:
          eventType === "PAYMENT_VOIDED"
            ? payment.voidReason
            : payment.refundReason,
      },
    });
  }

  private paymentComponents(parts: any[], target: Prisma.Decimal, adjustment: boolean) {
    const source = Array.isArray(parts) && parts.length > 0
      ? parts
      : [];
    if (source.length === 0) {
      throw new Error("Payment receipt has no payment parts for Finance posting.");
    }

    const total = source.reduce(
      (sum, row) => sum.add(new Prisma.Decimal(row.amount)),
      new Prisma.Decimal(0),
    );
    if (!total.greaterThan(0)) {
      throw new Error("Payment receipt parts total must be positive.");
    }

    let allocated = new Prisma.Decimal(0);
    const result: Array<{ code: string; amount: string }> = [];
    source.forEach((part, index) => {
      let amount =
        index === source.length - 1
          ? target.sub(allocated)
          : target.mul(new Prisma.Decimal(part.amount)).div(total).toDecimalPlaces(2);
      amount = Prisma.Decimal.max(new Prisma.Decimal(0), amount).toDecimalPlaces(2);
      allocated = allocated.add(amount);
      if (!amount.greaterThan(0)) return;

      let code: string;
      if (part.method === PaymentMethod.Cash) code = C.CASH;
      else if (part.method === PaymentMethod.QR) {
        code = adjustment && String(part.settlementStatus) === "Settled" ? C.BANK : C.QR;
      } else if (part.method === PaymentMethod.Card) {
        code = adjustment && String(part.settlementStatus) === "Settled" ? C.BANK : C.CARD;
      } else if (part.method === PaymentMethod.DigitalPayment) {
        code = adjustment && String(part.settlementStatus) === "Settled" ? C.BANK : C.DIGITAL_PAYMENT;
      } else if (part.method === PaymentMethod.BankTransfer) {
        code = C.BANK;
      } else if (part.method === PaymentMethod.Cheque) {
        code = adjustment && String(part.settlementStatus) === "Settled" ? C.BANK : C.CHEQUE;
      } else if (part.method === PaymentMethod.Credit) code = C.CREDIT;
      else throw new Error(`Unsupported payment method for Finance bridge: ${part.method}`);
      result.push({ code, amount: amount.toFixed(2) });
    });

    const consolidated = new Map<string, Prisma.Decimal>();
    for (const row of result) {
      consolidated.set(
        row.code,
        (consolidated.get(row.code) ?? new Prisma.Decimal(0)).add(row.amount),
      );
    }
    return Array.from(consolidated.entries()).map(([code, value]) => ({
      code,
      amount: value.toFixed(2),
    }));
  }

  private revenueComponents(
    taxable: Prisma.Decimal,
    nonTaxable: Prisma.Decimal,
    discount: Prisma.Decimal,
  ) {
    const net = taxable.add(nonTaxable);
    let nonTaxableDiscount = new Prisma.Decimal(0);
    if (discount.greaterThan(0) && net.greaterThan(0) && nonTaxable.greaterThan(0)) {
      nonTaxableDiscount = discount.mul(nonTaxable).div(net).toDecimalPlaces(2);
    }
    const taxableDiscount = discount.sub(nonTaxableDiscount).toDecimalPlaces(2);
    const rows: Array<{ code: string; amount: string }> = [];
    const taxableRevenue = taxable.add(taxableDiscount).toDecimalPlaces(2);
    const nonTaxableRevenue = nonTaxable.add(nonTaxableDiscount).toDecimalPlaces(2);
    if (taxableRevenue.greaterThan(0)) {
      rows.push({ code: C.OTHER_SALES, amount: taxableRevenue.toFixed(2) });
    }
    if (nonTaxableRevenue.greaterThan(0)) {
      rows.push({ code: C.NON_TAXABLE_SALES, amount: nonTaxableRevenue.toFixed(2) });
    }
    return rows;
  }

  private event(input: {
    businessId: string;
    eventType: string;
    sourceModule: AccountingEventV1["source"]["module"];
    documentType: string;
    documentId: string;
    documentNumber?: string;
    sourceRevision?: number;
    occurredAt: Date;
    businessDate: string;
    postingDate: string;
    outletId?: string;
    grossAmount: Prisma.Decimal;
    netAmount?: Prisma.Decimal;
    taxableAmount?: Prisma.Decimal;
    nonTaxableAmount?: Prisma.Decimal;
    outputVatAmount?: Prisma.Decimal;
    components: AccountingEventV1["components"];
    counterparty?: AccountingEventV1["counterparty"];
    metadataSnapshot: Record<string, unknown>;
  }): AccountingEventV1 {
    const source = {
      module: input.sourceModule,
      documentType: input.documentType,
      documentId: input.documentId,
      documentNumber: input.documentNumber,
      sourceRevision: input.sourceRevision ?? 1,
    };
    const eventId = `AE:${input.eventType}:${input.documentType}:${input.documentId}:${source.sourceRevision}`;
    const idempotencyKey = this.identity.buildIdempotencyKey({
      businessId: input.businessId,
      eventType: input.eventType,
      source,
    });
    return {
      schemaVersion: ACCOUNTING_EVENT_SCHEMA_VERSION,
      eventId,
      businessId: input.businessId,
      idempotencyKey,
      eventType: input.eventType,
      source,
      dates: {
        businessDate: input.businessDate,
        postingDate: input.postingDate,
        occurredAt: input.occurredAt.toISOString(),
      },
      currency: "NPR",
      dimensions: {
        outletId: input.outletId,
      },
      counterparty: input.counterparty,
      totals: {
        netAmount: input.netAmount?.toFixed(2),
        taxableAmount: input.taxableAmount?.toFixed(2),
        nonTaxableAmount: input.nonTaxableAmount?.toFixed(2),
        outputVatAmount: input.outputVatAmount?.toFixed(2),
        grossAmount: input.grossAmount.toFixed(2),
      },
      components: input.components,
      metadataSnapshot: input.metadataSnapshot,
    };
  }

  private cutoverAtFromMarker(marker: { metadata: unknown }) {
    if (!marker.metadata || typeof marker.metadata !== "object") return null;
    const raw = (marker.metadata as Record<string, unknown>).cutoverAt;
    if (!raw) return null;
    const parsed = new Date(String(raw));
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  private businessDate(value: unknown, fallback: Date) {
    if (value instanceof Date && Number.isFinite(value.getTime())) {
      return this.dateKey(value);
    }
    if (value) {
      const parsed = new Date(String(value));
      if (Number.isFinite(parsed.getTime())) return this.dateKey(parsed);
    }
    return this.dateKey(fallback);
  }

  private dateKey(value: Date) {
    return value.toISOString().slice(0, 10);
  }

  private skipped(sourceType: string, sourceId: string): FinanceOperationalBridgeResult {
    return {
      sourceType,
      sourceId,
      status: "SKIPPED_NOT_ACTIVATED",
      message: "Finance production accounting is not activated for this business.",
    };
  }

  private async safe(
    sourceType: string,
    sourceId: string,
    operation: () => Promise<FinanceOperationalBridgeResult>,
  ): Promise<FinanceOperationalBridgeResult> {
    try {
      return await operation();
    } catch (error) {
      const message = this.message(error);
      this.logger.error(`Finance operational bridge failed for ${sourceType}:${sourceId}: ${message}`);
      return {
        sourceType,
        sourceId,
        status: "FAILED",
        message,
      };
    }
  }

  private message(error: unknown) {
    return error instanceof Error ? error.message : String(error ?? "Unknown Finance bridge error");
  }
}
