import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceAccountingPeriodStatus,
  FinanceAccrualRunStatus,
  FinanceAccrualScheduleStatus,
  FinanceAccrualScheduleType,
  FinanceJournalStatus,
  FinanceJournalType,
  Prisma,
} from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  FINANCE_ACCRUAL_ACTIONS,
  FINANCE_ACCRUAL_RULES,
  FINANCE_ACCRUAL_SOURCE_TYPES,
} from "../constants/finance-accrual.constants";
import {
  FinanceAccrualActorContext,
  FinanceAccrualReversalInput,
  FinanceAccrualRunInput,
  FinanceAccrualScheduleInput,
  FinanceAccrualScheduleQuery,
  FinanceAccrualVersionInput,
} from "../contracts/finance-accrual.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";

type DimensionBinding = { dimensionId: string; dimensionType: string };
type PlanLine = {
  scheduleId: string;
  scheduleNumber: string;
  type: FinanceAccrualScheduleType;
  name: string;
  totalAmount: Prisma.Decimal;
  recognitionStartDate: Date;
  termMonths: number | null;
  debitAccountId: string;
  debitAccountCode: string;
  debitAccountName: string;
  creditAccountId: string;
  creditAccountCode: string;
  creditAccountName: string;
  openingRecognized: Prisma.Decimal;
  recognitionAmount: Prisma.Decimal;
  closingRecognized: Prisma.Decimal;
  remainingAmount: Prisma.Decimal;
  dimensions: DimensionBinding[];
};
type Plan = {
  period: any;
  lines: PlanLine[];
  totalRecognition: Prisma.Decimal;
  fingerprint: string;
};

const RESERVED = new Set<string>([
  FINANCE_ACCOUNT_ROLES.CASH_ON_HAND,
  FINANCE_ACCOUNT_ROLES.BANK,
  FINANCE_ACCOUNT_ROLES.QR_CLEARING,
  FINANCE_ACCOUNT_ROLES.CARD_CLEARING,
  FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING,
  FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING,
  FINANCE_ACCOUNT_ROLES.POS_RECEIVABLE_CLEARING,
  FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL,
  FINANCE_ACCOUNT_ROLES.INVENTORY,
  FINANCE_ACCOUNT_ROLES.INPUT_VAT_RECOVERABLE,
  FINANCE_ACCOUNT_ROLES.SUPPLIER_ADVANCES,
  FINANCE_ACCOUNT_ROLES.FIXED_ASSETS,
  FINANCE_ACCOUNT_ROLES.ACCUMULATED_DEPRECIATION,
  FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL,
  FINANCE_ACCOUNT_ROLES.OUTPUT_VAT_PAYABLE,
  FINANCE_ACCOUNT_ROLES.CUSTOMER_ADVANCES,
  FINANCE_ACCOUNT_ROLES.OWNER_EQUITY,
  FINANCE_ACCOUNT_ROLES.RETAINED_EARNINGS,
  FINANCE_ACCOUNT_ROLES.OPENING_BALANCE_CLEARING,
  FINANCE_ACCOUNT_ROLES.GRNI,
  FINANCE_ACCOUNT_ROLES.SUPPLIER_RETURN_CLEARING,
  FINANCE_ACCOUNT_ROLES.SALARY_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_WITHHOLDINGS_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_INCOME_TAX_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_SSF_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_CIT_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_DEDUCTIONS_PAYABLE,
  FINANCE_ACCOUNT_ROLES.PAYROLL_OTHER_CONTRIBUTIONS_PAYABLE,
]);

@Injectable()
export class FinanceAccrualAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: FinanceJournalSequenceService,
  ) {}

  async accountOptions(businessId: string) {
    const [accounts, roleMaps, bankAccounts] = await Promise.all([
      this.prisma.financeAccount.findMany({
        where: { businessId, status: FinanceAccountStatus.ACTIVE, isPostingAccount: true },
        select: { id: true, code: true, name: true, class: true },
        orderBy: { code: "asc" },
      }),
      this.prisma.financeAccountRoleMap.findMany({
        where: { businessId, isActive: true },
        select: { accountId: true, roleKey: true },
      }),
      this.prisma.financeBankAccount.findMany({
        where: { businessId, status: "ACTIVE" },
        select: { financeControlAccountId: true },
      }),
    ]);
    const reserved = new Set(bankAccounts.map((x) => x.financeControlAccountId));
    for (const row of roleMaps) if (RESERVED.has(String(row.roleKey))) reserved.add(row.accountId);
    const allowed = accounts.filter((row) => !reserved.has(row.id));
    return {
      reservedControlAccountsExcluded: true,
      assetAccounts: allowed.filter((x) => x.class === FinanceAccountClass.ASSET),
      liabilityAccounts: allowed.filter((x) => x.class === FinanceAccountClass.LIABILITY),
      revenueAccounts: allowed.filter((x) => x.class === FinanceAccountClass.REVENUE),
      expenseAccounts: allowed.filter((x) => x.class === FinanceAccountClass.EXPENSE),
    };
  }

  async sourceLines(businessId: string, assetAccountIdInput: unknown, searchInput?: unknown) {
    const assetAccountId = this.requiredText(assetAccountIdInput, "assetAccountId", 100);
    await this.requireAllowedAccount(this.prisma, businessId, assetAccountId, FinanceAccountClass.ASSET, "Prepayment asset");
    const search = this.optionalText(searchInput, 120);
    const lines = await this.prisma.financeJournalLine.findMany({
      where: {
        accountId: assetAccountId,
        debitAmount: { gt: 0 },
        creditAmount: { equals: 0 },
        journal: {
          businessId,
          status: FinanceJournalStatus.POSTED,
          ...(search ? { OR: [
            { journalNumber: { contains: search, mode: "insensitive" } },
            { sourceDocumentNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ] } : {}),
        },
      },
      include: {
        journal: { select: { id: true, journalNumber: true, postingDate: true, sourceModule: true, sourceDocumentType: true, sourceDocumentId: true, sourceDocumentNumber: true, description: true } },
        dimensions: { select: { dimensionId: true, dimensionType: true } },
      },
      take: 250,
    });
    const ids = lines.map((x) => x.id);
    const allocations = ids.length ? await this.prisma.financeAccrualSchedule.groupBy({
      by: ["sourceJournalLineId"],
      where: { businessId, type: FinanceAccrualScheduleType.PREPAID_EXPENSE, sourceJournalLineId: { in: ids }, status: { not: FinanceAccrualScheduleStatus.CANCELLED } },
      _sum: { totalAmount: true },
    }) : [];
    const allocated = new Map(allocations.map((x) => [String(x.sourceJournalLineId), x._sum.totalAmount ?? this.zero()]));
    return lines.map((line) => {
      const used = allocated.get(line.id) ?? this.zero();
      const available = Prisma.Decimal.max(this.zero(), line.debitAmount.minus(used)).toDecimalPlaces(2);
      return {
        id: line.id,
        journalNumber: line.journal.journalNumber,
        postingDate: line.journal.postingDate.toISOString(),
        sourceDocumentNumber: line.journal.sourceDocumentNumber,
        journalDescription: line.journal.description,
        debitAmount: line.debitAmount.toFixed(2),
        allocatedAmount: used.toFixed(2),
        availableAmount: available.toFixed(2),
      };
    }).filter((x) => new Prisma.Decimal(x.availableAmount).greaterThan(0));
  }

  async list(businessId: string, query: FinanceAccrualScheduleQuery = {}) {
    const schedules = await this.prisma.financeAccrualSchedule.findMany({
      where: {
        businessId,
        status: this.scheduleStatus(query.status),
        type: this.scheduleTypeOptional(query.type),
        ...(query.search?.trim() ? { OR: [
          { scheduleNumber: { contains: query.search.trim(), mode: "insensitive" } },
          { name: { contains: query.search.trim(), mode: "insensitive" } },
          { sourceJournalNumber: { contains: query.search.trim(), mode: "insensitive" } },
        ] } : {}),
      },
      orderBy: [{ status: "asc" }, { recognitionStartDate: "asc" }, { scheduleNumber: "asc" }],
      take: 500,
    });
    const postedRuns = await this.prisma.financeAccrualRun.findMany({ where: { businessId, status: FinanceAccrualRunStatus.POSTED }, select: { id: true, periodEndsAtSnapshot: true, runNumber: true } });
    const lines = postedRuns.length && schedules.length ? await this.prisma.financeAccrualRunLine.findMany({
      where: { businessId, runId: { in: postedRuns.map((x) => x.id) }, scheduleId: { in: schedules.map((x) => x.id) } },
      select: { scheduleId: true, runId: true, recognitionAmount: true },
    }) : [];
    const runMap = new Map(postedRuns.map((x) => [x.id, x]));
    const recognized = new Map<string, Prisma.Decimal>();
    const last = new Map<string, any>();
    for (const line of lines) {
      recognized.set(line.scheduleId, (recognized.get(line.scheduleId) ?? this.zero()).add(line.recognitionAmount));
      const run = runMap.get(line.runId);
      if (run && (!last.get(line.scheduleId) || run.periodEndsAtSnapshot > last.get(line.scheduleId).periodEndsAt)) last.set(line.scheduleId, { periodEndsAt: run.periodEndsAtSnapshot, runNumber: run.runNumber });
    }
    return schedules.map((s) => {
      const done = recognized.get(s.id) ?? this.zero();
      return { ...s, totalAmount: s.totalAmount.toFixed(2), recognizedAmount: done.toFixed(2), remainingAmount: Prisma.Decimal.max(this.zero(), s.totalAmount.minus(done)).toFixed(2), lastRecognitionThrough: last.get(s.id)?.periodEndsAt?.toISOString?.() ?? null, lastRecognitionRunNumber: last.get(s.id)?.runNumber ?? null };
    });
  }

  async createDraft(businessId: string, input: FinanceAccrualScheduleInput, actor: FinanceAccrualActorContext = {}) {
    return this.prisma.$transaction(async (tx) => {
      const prepared = await this.prepareSchedule(tx, businessId, input);
      const id = randomUUID();
      const scheduleNumber = `ACP-${prepared.type.replaceAll("_", "-")}-${id.slice(0, 8).toUpperCase()}`;
      const row = await tx.financeAccrualSchedule.create({ data: { id, businessId, scheduleNumber, ...prepared.data, createdById: actor.actorUserId, createdByName: actor.actorName } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_SCHEDULE", row.id, FINANCE_ACCRUAL_ACTIONS.SCHEDULE_CREATED, actor, null, this.scheduleState(row));
      return row;
    }, this.serializable());
  }

  async replaceDraft(businessId: string, scheduleId: string, input: FinanceAccrualScheduleInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualSchedule.findFirst({ where: { id: scheduleId, businessId } });
      if (!current) throw new NotFoundException("Finance accrual/prepayment schedule not found.");
      if (current.status !== FinanceAccrualScheduleStatus.DRAFT) throw new ConflictException("Only a DRAFT schedule can be edited.");
      if (current.version !== expectedVersion) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      const prepared = await this.prepareSchedule(tx, businessId, input, scheduleId);
      const changed = await tx.financeAccrualSchedule.updateMany({ where: { id: scheduleId, businessId, version: expectedVersion, status: FinanceAccrualScheduleStatus.DRAFT }, data: { ...prepared.data, updatedById: actor.actorUserId, updatedByName: actor.actorName, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      const updated = await tx.financeAccrualSchedule.findUniqueOrThrow({ where: { id: scheduleId } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_SCHEDULE", scheduleId, FINANCE_ACCRUAL_ACTIONS.SCHEDULE_REPLACED, actor, this.scheduleState(current), this.scheduleState(updated));
      return updated;
    }, this.serializable());
  }

  async activate(businessId: string, scheduleId: string, input: FinanceAccrualVersionInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Activation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualSchedule.findFirst({ where: { id: scheduleId, businessId } });
      if (!current) throw new NotFoundException("Finance accrual/prepayment schedule not found.");
      if (current.status === FinanceAccrualScheduleStatus.ACTIVE) return current;
      if (current.status !== FinanceAccrualScheduleStatus.DRAFT) throw new ConflictException("Only a DRAFT schedule can be activated.");
      if (current.version !== expectedVersion) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      this.assertMakerChecker(current.createdById, actor);
      if (current.type === FinanceAccrualScheduleType.PREPAID_EXPENSE && current.sourceJournalLineId) await this.validatePrepaymentSource(tx, businessId, current.creditAccountId, current.sourceJournalLineId, current.totalAmount, current.id);
      const changed = await tx.financeAccrualSchedule.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: FinanceAccrualScheduleStatus.DRAFT }, data: { status: FinanceAccrualScheduleStatus.ACTIVE, activatedAt: new Date(), activatedById: actor.actorUserId, activatedByName: actor.actorName, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      const updated = await tx.financeAccrualSchedule.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_SCHEDULE", current.id, FINANCE_ACCRUAL_ACTIONS.SCHEDULE_ACTIVATED, { ...actor, reason }, this.scheduleState(current), this.scheduleState(updated), { makerChecker: current.createdById !== actor.actorUserId, ownerOverride: current.createdById === actor.actorUserId && String(actor.actorRole ?? "").toUpperCase() === "OWNER" });
      return updated;
    }, this.serializable());
  }

  async cancelSchedule(businessId: string, scheduleId: string, input: FinanceAccrualVersionInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualSchedule.findFirst({ where: { id: scheduleId, businessId } });
      if (!current) throw new NotFoundException("Finance accrual/prepayment schedule not found.");
      if (current.status === FinanceAccrualScheduleStatus.CANCELLED) return current;
      if (current.status !== FinanceAccrualScheduleStatus.DRAFT && current.status !== FinanceAccrualScheduleStatus.ACTIVE) throw new ConflictException("Cancel is available only before authoritative recognition is completed. Posted recognition requires governed reversal.");
      if (current.version !== expectedVersion) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      const postedRunIds = (await tx.financeAccrualRun.findMany({ where: { businessId, status: FinanceAccrualRunStatus.POSTED }, select: { id: true } })).map((x) => x.id);
      if (postedRunIds.length && await tx.financeAccrualRunLine.findFirst({ where: { businessId, scheduleId: current.id, runId: { in: postedRunIds } } })) throw new ConflictException("This schedule already has posted recognition. Reverse dependent recognition first.");
      const changed = await tx.financeAccrualSchedule.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: current.status }, data: { status: FinanceAccrualScheduleStatus.CANCELLED, cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName, cancelReason: reason, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Schedule changed concurrently. Refresh and retry.");
      const updated = await tx.financeAccrualSchedule.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_SCHEDULE", current.id, FINANCE_ACCRUAL_ACTIONS.SCHEDULE_CANCELLED, { ...actor, reason }, this.scheduleState(current), this.scheduleState(updated));
      return updated;
    }, this.serializable());
  }

  async previewRun(businessId: string, input: FinanceAccrualRunInput) {
    const id = this.requiredText(input.accountingPeriodId, "accountingPeriodId", 100);
    return this.planResponse(await this.buildPlan(this.prisma, businessId, id));
  }

  listRuns(businessId: string) {
    return this.prisma.financeAccrualRun.findMany({ where: { businessId }, orderBy: [{ periodEndsAtSnapshot: "desc" }, { revision: "desc" }], take: 250 });
  }

  async createRun(businessId: string, input: FinanceAccrualRunInput, actor: FinanceAccrualActorContext = {}) {
    const periodId = this.requiredText(input.accountingPeriodId, "accountingPeriodId", 100);
    return this.prisma.$transaction(async (tx) => {
      const pending = await tx.financeAccrualRun.findFirst({ where: { businessId, accountingPeriodId: periodId, status: { in: [FinanceAccrualRunStatus.DRAFT, FinanceAccrualRunStatus.APPROVED] } } });
      if (pending) throw new ConflictException(`Pending recognition run ${pending.runNumber} already exists for this period.`);
      const plan = await this.buildPlan(tx, businessId, periodId);
      if (!plan.lines.length) throw new ConflictException("No accrual/prepayment recognition is due through this period.");
      const latest = await tx.financeAccrualRun.findFirst({ where: { businessId, accountingPeriodId: periodId }, orderBy: { revision: "desc" }, select: { revision: true } });
      const revision = (latest?.revision ?? 0) + 1;
      const token = plan.period.periodKey.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
      const runNumber = `APR-${token}-${String(revision).padStart(2, "0")}`;
      const run = await tx.financeAccrualRun.create({ data: { businessId, accountingPeriodId: plan.period.id, fiscalYearId: plan.period.fiscalYearId, periodKeySnapshot: plan.period.periodKey, periodNameSnapshot: plan.period.name, periodStartsAtSnapshot: plan.period.startsAt, periodEndsAtSnapshot: plan.period.endsAt, revision, runNumber, status: FinanceAccrualRunStatus.DRAFT, lineCount: plan.lines.length, totalRecognition: plan.totalRecognition, calculationFingerprint: plan.fingerprint, createdById: actor.actorUserId, createdByName: actor.actorName } });
      for (const line of plan.lines) await tx.financeAccrualRunLine.create({ data: { businessId, runId: run.id, scheduleId: line.scheduleId, scheduleNumberSnapshot: line.scheduleNumber, scheduleTypeSnapshot: line.type, scheduleNameSnapshot: line.name, totalAmountSnapshot: line.totalAmount, recognitionStartDateSnapshot: line.recognitionStartDate, termMonthsSnapshot: line.termMonths, debitAccountId: line.debitAccountId, debitAccountCodeSnapshot: line.debitAccountCode, debitAccountNameSnapshot: line.debitAccountName, creditAccountId: line.creditAccountId, creditAccountCodeSnapshot: line.creditAccountCode, creditAccountNameSnapshot: line.creditAccountName, openingRecognized: line.openingRecognized, recognitionAmount: line.recognitionAmount, closingRecognized: line.closingRecognized, remainingAmount: line.remainingAmount, dimensionSnapshot: line.dimensions as unknown as Prisma.InputJsonValue } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_RUN", run.id, FINANCE_ACCRUAL_ACTIONS.RUN_CREATED, actor, null, this.runState(run));
      return this.runDetail(tx, businessId, run.id);
    }, this.serializable());
  }

  async approveRun(businessId: string, runId: string, input: FinanceAccrualVersionInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.optionalText(input.reason ?? actor.reason, 1000);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Accrual/prepayment run not found.");
      if (current.status === FinanceAccrualRunStatus.APPROVED) return current;
      if (current.status !== FinanceAccrualRunStatus.DRAFT) throw new ConflictException("Only a DRAFT recognition run can be approved.");
      if (current.version !== expectedVersion) throw new ConflictException("Run changed concurrently. Refresh and retry.");
      this.assertMakerChecker(current.createdById, actor);
      const changed = await tx.financeAccrualRun.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: FinanceAccrualRunStatus.DRAFT }, data: { status: FinanceAccrualRunStatus.APPROVED, approvedAt: new Date(), approvedById: actor.actorUserId, approvedByName: actor.actorName, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Run changed concurrently. Refresh and retry.");
      const updated = await tx.financeAccrualRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_RUN", current.id, FINANCE_ACCRUAL_ACTIONS.RUN_APPROVED, { ...actor, reason }, this.runState(current), this.runState(updated));
      return updated;
    }, this.serializable());
  }

  async cancelRun(businessId: string, runId: string, input: FinanceAccrualVersionInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Cancellation reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Accrual/prepayment run not found.");
      if (current.status === FinanceAccrualRunStatus.CANCELLED) return current;
      if (current.status !== FinanceAccrualRunStatus.DRAFT && current.status !== FinanceAccrualRunStatus.APPROVED) throw new ConflictException("Cancel is available only before recognition posting. Posted recognition requires governed reversal.");
      if (current.version !== expectedVersion) throw new ConflictException("Run changed concurrently. Refresh and retry.");
      const changed = await tx.financeAccrualRun.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: current.status }, data: { status: FinanceAccrualRunStatus.CANCELLED, cancelledAt: new Date(), cancelledById: actor.actorUserId, cancelledByName: actor.actorName, cancelReason: reason, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Run changed concurrently. Refresh and retry.");
      const updated = await tx.financeAccrualRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_RUN", current.id, FINANCE_ACCRUAL_ACTIONS.RUN_CANCELLED, { ...actor, reason }, this.runState(current), this.runState(updated));
      return updated;
    }, this.serializable());
  }

  async postRun(businessId: string, runId: string, input: FinanceAccrualVersionInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Posting reason");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Accrual/prepayment run not found.");
      if (current.status === FinanceAccrualRunStatus.POSTED) return current;
      if (current.status !== FinanceAccrualRunStatus.APPROVED) throw new ConflictException("Only an APPROVED recognition run can be posted.");
      if (current.version !== expectedVersion) throw new ConflictException("Run changed concurrently. Refresh and retry.");

      const plan = await this.buildPlan(tx, businessId, current.accountingPeriodId, current.id);
      if (plan.fingerprint !== current.calculationFingerprint) throw new ConflictException("Accrual/prepayment economics changed after run creation. Cancel this run and create a fresh one.");
      const stored = await tx.financeAccrualRunLine.findMany({ where: { businessId, runId: current.id }, orderBy: { scheduleNumberSnapshot: "asc" } });
      if (stored.length !== plan.lines.length) throw new ConflictException("Recognition run line count no longer matches deterministic calculation.");

      const period = await this.openPeriodById(tx, businessId, current.accountingPeriodId);
      const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const journal = await tx.financeJournal.create({
        data: {
          businessId,
          accountingPeriodId: period.id,
          journalNumber: number.journalNumber,
          sequenceNumber: number.sequenceNumber,
          type: FinanceJournalType.AUTOMATIC,
          status: FinanceJournalStatus.POSTED,
          businessDate: period.endsAt,
          postingDate: period.endsAt,
          currency: "NPR",
          sourceModule: "FINANCE",
          sourceDocumentType: FINANCE_ACCRUAL_SOURCE_TYPES.RUN,
          sourceDocumentId: current.id,
          sourceDocumentNumber: current.runNumber,
          postingRuleKey: FINANCE_ACCRUAL_RULES.RECOGNITION,
          postingRuleVersion: 1,
          description: `Accrual and prepayment recognition ${current.runNumber}`,
          totalDebit: current.totalRecognition,
          totalCredit: current.totalRecognition,
          postedAt: new Date(),
          postedById: actor.actorUserId,
          postedByName: actor.actorName,
          createdById: current.createdById,
          createdByName: current.createdByName,
        },
      });

      let n = 1;
      for (const line of stored) {
        const dims = this.dimensionSnapshot(line.dimensionSnapshot);
        await this.createJournalLine(tx, journal.id, n++, line.debitAccountId, `${line.scheduleNumberSnapshot} · ${line.scheduleNameSnapshot}`, line.recognitionAmount, this.zero(), dims, { authority: "C-W4D", runId: current.id, scheduleId: line.scheduleId, scheduleType: line.scheduleTypeSnapshot });
        await this.createJournalLine(tx, journal.id, n++, line.creditAccountId, `${line.scheduleNumberSnapshot} · ${line.scheduleNameSnapshot}`, this.zero(), line.recognitionAmount, dims, { authority: "C-W4D", runId: current.id, scheduleId: line.scheduleId, scheduleType: line.scheduleTypeSnapshot });
      }

      const changed = await tx.financeAccrualRun.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: FinanceAccrualRunStatus.APPROVED }, data: { status: FinanceAccrualRunStatus.POSTED, postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName, postedJournalId: journal.id, postedJournalNumber: journal.journalNumber, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Run changed concurrently. Refresh and retry.");

      for (const line of stored) {
        if (line.remainingAmount.equals(0)) {
          const schedule = await tx.financeAccrualSchedule.findFirst({ where: { id: line.scheduleId, businessId } });
          if (schedule?.status === FinanceAccrualScheduleStatus.ACTIVE) {
            await tx.financeAccrualSchedule.update({ where: { id: schedule.id }, data: { status: FinanceAccrualScheduleStatus.COMPLETED, completedAt: new Date(), version: { increment: 1 } } });
            await this.audit(tx, businessId, "FINANCE_ACCRUAL_SCHEDULE", schedule.id, FINANCE_ACCRUAL_ACTIONS.SCHEDULE_COMPLETED, actor, this.scheduleState(schedule), { ...this.scheduleState(schedule), status: FinanceAccrualScheduleStatus.COMPLETED }, { runId: current.id, journalId: journal.id });
          }
        }
      }

      const updated = await tx.financeAccrualRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_RUN", current.id, FINANCE_ACCRUAL_ACTIONS.RUN_POSTED, { ...actor, reason }, this.runState(current), this.runState(updated), { journalId: journal.id, journalNumber: journal.journalNumber, totalRecognition: current.totalRecognition.toFixed(2), calculationFingerprint: current.calculationFingerprint });
      return updated;
    }, this.serializable());
  }

  async reverseRun(businessId: string, runId: string, input: FinanceAccrualReversalInput, actor: FinanceAccrualActorContext = {}) {
    const expectedVersion = this.requiredVersion(input.expectedVersion);
    const reason = this.reason(input.reason ?? actor.reason, "Reversal reason");
    const postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeAccrualRun.findFirst({ where: { id: runId, businessId } });
      if (!current) throw new NotFoundException("Accrual/prepayment run not found.");
      if (current.status === FinanceAccrualRunStatus.REVERSED) return current;
      if (current.status !== FinanceAccrualRunStatus.POSTED || !current.postedJournalId) throw new ConflictException("Only a POSTED recognition run can be reversed.");
      if (current.version !== expectedVersion) throw new ConflictException("Run changed concurrently. Refresh and retry.");

      const currentLines = await tx.financeAccrualRunLine.findMany({ where: { businessId, runId: current.id }, select: { scheduleId: true } });
      const scheduleIds = currentLines.map((x) => x.scheduleId);
      const later = await tx.financeAccrualRun.findMany({ where: { businessId, status: FinanceAccrualRunStatus.POSTED, OR: [{ periodEndsAtSnapshot: { gt: current.periodEndsAtSnapshot } }, { periodEndsAtSnapshot: current.periodEndsAtSnapshot, revision: { gt: current.revision } }] }, select: { id: true, runNumber: true } });
      if (later.length && scheduleIds.length) {
        const dep = await tx.financeAccrualRunLine.findFirst({ where: { businessId, runId: { in: later.map((x) => x.id) }, scheduleId: { in: scheduleIds } } });
        if (dep) throw new ConflictException(`Reverse later dependent recognition run ${later.find((x) => x.id === dep.runId)?.runNumber ?? dep.runId} first.`);
      }

      const reversal = await this.reverseGeneratedJournal(tx, businessId, current.postedJournalId, postingDate, reason, actor);
      const changed = await tx.financeAccrualRun.updateMany({ where: { id: current.id, businessId, version: expectedVersion, status: FinanceAccrualRunStatus.POSTED }, data: { status: FinanceAccrualRunStatus.REVERSED, reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName, reversalReason: reason, reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException("Run changed concurrently. Refresh and retry.");
      if (scheduleIds.length) await tx.financeAccrualSchedule.updateMany({ where: { businessId, id: { in: scheduleIds }, status: FinanceAccrualScheduleStatus.COMPLETED }, data: { status: FinanceAccrualScheduleStatus.ACTIVE, completedAt: null, version: { increment: 1 } } });
      const updated = await tx.financeAccrualRun.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, "FINANCE_ACCRUAL_RUN", current.id, FINANCE_ACCRUAL_ACTIONS.RUN_REVERSED, { ...actor, reason }, this.runState(current), this.runState(updated), { reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber });
      return updated;
    }, this.serializable());
  }

  async periodCloseReadiness(tx: Prisma.TransactionClient, businessId: string, accountingPeriodId: string) {
    const pendingRunCount = await tx.financeAccrualRun.count({ where: { businessId, accountingPeriodId, status: { in: [FinanceAccrualRunStatus.DRAFT, FinanceAccrualRunStatus.APPROVED] } } });
    const plan = await this.buildPlan(tx, businessId, accountingPeriodId, undefined, true);
    return { dueScheduleCount: plan.lines.length, dueAmount: plan.totalRecognition.toFixed(2), pendingRunCount, fingerprint: plan.fingerprint };
  }

  private async prepareSchedule(tx: Prisma.TransactionClient | PrismaService, businessId: string, input: FinanceAccrualScheduleInput, excludeScheduleId?: string) {
    const type = this.scheduleType(input.type);
    const name = this.requiredText(input.name, "Schedule name", 180);
    const totalAmount = this.money(input.totalAmount, "totalAmount");
    if (!totalAmount.greaterThan(0)) throw new BadRequestException("Schedule total amount must be greater than zero.");
    const recognitionStartDate = this.date(input.recognitionStartDate, "recognitionStartDate");
    const termMonths = type === FinanceAccrualScheduleType.PREPAID_EXPENSE ? this.positiveInt(input.termMonths, "termMonths", 1, 1200) : null;
    const debitClass = type === FinanceAccrualScheduleType.ACCRUED_INCOME ? FinanceAccountClass.ASSET : FinanceAccountClass.EXPENSE;
    const creditClass = type === FinanceAccrualScheduleType.ACCRUED_EXPENSE ? FinanceAccountClass.LIABILITY : type === FinanceAccrualScheduleType.ACCRUED_INCOME ? FinanceAccountClass.REVENUE : FinanceAccountClass.ASSET;
    const debit = await this.requireAllowedAccount(tx, businessId, input.debitAccountId, debitClass, "Debit account");
    const credit = await this.requireAllowedAccount(tx, businessId, input.creditAccountId, creditClass, "Credit account");
    if (debit.id === credit.id) throw new BadRequestException("Debit and credit accounts must be different.");
    const source = type === FinanceAccrualScheduleType.PREPAID_EXPENSE ? await this.validatePrepaymentSource(tx, businessId, credit.id, input.sourceJournalLineId, totalAmount, excludeScheduleId) : null;
    if (source && recognitionStartDate < source.journal.postingDate) throw new BadRequestException("Prepayment recognition cannot start before the linked prepaid-asset GL debit was posted.");
    return {
      type,
      data: {
        type,
        status: FinanceAccrualScheduleStatus.DRAFT,
        name,
        description: this.optionalText(input.description, 1000),
        totalAmount,
        recognitionStartDate,
        termMonths,
        debitAccountId: debit.id,
        debitAccountCodeSnapshot: debit.code,
        debitAccountNameSnapshot: debit.name,
        creditAccountId: credit.id,
        creditAccountCodeSnapshot: credit.code,
        creditAccountNameSnapshot: credit.name,
        sourceJournalId: source?.journal.id,
        sourceJournalLineId: source?.id,
        sourceJournalNumber: source?.journal.journalNumber,
        sourceDocumentType: source?.journal.sourceDocumentType,
        sourceDocumentId: source?.journal.sourceDocumentId,
        sourceDocumentNumber: source?.journal.sourceDocumentNumber,
        dimensionSnapshot: source ? source.dimensions.map((x) => ({ dimensionId: x.dimensionId, dimensionType: String(x.dimensionType) })) as unknown as Prisma.InputJsonValue : undefined,
      },
    };
  }

  private async validatePrepaymentSource(tx: Prisma.TransactionClient | PrismaService, businessId: string, accountId: string, lineIdInput: unknown, amount: Prisma.Decimal, excludeScheduleId?: string) {
    const lineId = this.requiredText(lineIdInput, "sourceJournalLineId", 100);
    const source = await tx.financeJournalLine.findFirst({ where: { id: lineId, accountId, debitAmount: { gt: 0 }, creditAmount: { equals: 0 }, journal: { businessId, status: FinanceJournalStatus.POSTED } }, include: { journal: true, dimensions: true } });
    if (!source) throw new ConflictException("Prepayment must link to an existing POSTED Finance journal line that debits the selected prepaid-asset account.");
    const allocation = await tx.financeAccrualSchedule.aggregate({ where: { businessId, type: FinanceAccrualScheduleType.PREPAID_EXPENSE, sourceJournalLineId: lineId, status: { not: FinanceAccrualScheduleStatus.CANCELLED }, ...(excludeScheduleId ? { id: { not: excludeScheduleId } } : {}) }, _sum: { totalAmount: true } });
    const used = allocation._sum.totalAmount ?? this.zero();
    if (used.add(amount).greaterThan(source.debitAmount)) throw new ConflictException(`Prepayment allocation exceeds linked asset GL debit. Posted=${source.debitAmount.toFixed(2)} AlreadyAllocated=${used.toFixed(2)} Requested=${amount.toFixed(2)}.`);
    return source;
  }

  private async buildPlan(tx: Prisma.TransactionClient | PrismaService, businessId: string, accountingPeriodId: string, excludeRunId?: string, allowPendingRun = false): Promise<Plan> {
    const period = await this.openPeriodById(tx, businessId, accountingPeriodId);
    if (!allowPendingRun) {
      const pending = await tx.financeAccrualRun.findFirst({ where: { businessId, accountingPeriodId, ...(excludeRunId ? { id: { not: excludeRunId } } : {}), status: { in: [FinanceAccrualRunStatus.DRAFT, FinanceAccrualRunStatus.APPROVED] } } });
      if (pending) throw new ConflictException(`Pending recognition run ${pending.runNumber} must be completed or cancelled first.`);
    }
    const laterPosted = await tx.financeAccrualRun.findFirst({ where: { businessId, status: FinanceAccrualRunStatus.POSTED, periodEndsAtSnapshot: { gt: period.endsAt } } });
    if (laterPosted) throw new ConflictException(`Recognition has already been posted through later period ${laterPosted.periodKeySnapshot}. Reverse later recognition first.`);

    const schedules = await tx.financeAccrualSchedule.findMany({ where: { businessId, status: { in: [FinanceAccrualScheduleStatus.ACTIVE, FinanceAccrualScheduleStatus.COMPLETED] }, recognitionStartDate: { lte: period.endsAt } }, orderBy: { scheduleNumber: "asc" } });
    const postedRunIds = (await tx.financeAccrualRun.findMany({ where: { businessId, status: FinanceAccrualRunStatus.POSTED, periodEndsAtSnapshot: { lte: period.endsAt } }, select: { id: true } })).map((x) => x.id);
    const history = postedRunIds.length && schedules.length ? await tx.financeAccrualRunLine.findMany({ where: { businessId, runId: { in: postedRunIds }, scheduleId: { in: schedules.map((x) => x.id) } }, select: { scheduleId: true, recognitionAmount: true } }) : [];
    const recognized = new Map<string, Prisma.Decimal>();
    for (const line of history) recognized.set(line.scheduleId, (recognized.get(line.scheduleId) ?? this.zero()).add(line.recognitionAmount));

    const lines: PlanLine[] = [];
    let totalRecognition = this.zero();
    for (const schedule of schedules) {
      const opening = (recognized.get(schedule.id) ?? this.zero()).toDecimalPlaces(2);
      const cumulative = this.cumulativeEntitlement(schedule.type, schedule.totalAmount, schedule.recognitionStartDate, schedule.termMonths, period.endsAt);
      if (opening.greaterThan(cumulative)) throw new ConflictException(`Posted recognition exceeds deterministic entitlement for ${schedule.scheduleNumber}. Reverse/correct conflicting history first.`);
      const due = cumulative.minus(opening).toDecimalPlaces(2);
      if (!due.greaterThan(0)) continue;
      const closing = opening.add(due).toDecimalPlaces(2);
      const remaining = Prisma.Decimal.max(this.zero(), schedule.totalAmount.minus(closing)).toDecimalPlaces(2);
      lines.push({
        scheduleId: schedule.id,
        scheduleNumber: schedule.scheduleNumber,
        type: schedule.type,
        name: schedule.name,
        totalAmount: schedule.totalAmount,
        recognitionStartDate: schedule.recognitionStartDate,
        termMonths: schedule.termMonths,
        debitAccountId: schedule.debitAccountId,
        debitAccountCode: schedule.debitAccountCodeSnapshot,
        debitAccountName: schedule.debitAccountNameSnapshot,
        creditAccountId: schedule.creditAccountId,
        creditAccountCode: schedule.creditAccountCodeSnapshot,
        creditAccountName: schedule.creditAccountNameSnapshot,
        openingRecognized: opening,
        recognitionAmount: due,
        closingRecognized: closing,
        remainingAmount: remaining,
        dimensions: this.dimensionSnapshot(schedule.dimensionSnapshot),
      });
      totalRecognition = totalRecognition.add(due);
    }
    totalRecognition = totalRecognition.toDecimalPlaces(2);
    const fingerprint = createHash("sha256").update(JSON.stringify({
      periodId: period.id,
      periodKey: period.periodKey,
      periodEndsAt: period.endsAt.toISOString(),
      totalRecognition: totalRecognition.toFixed(2),
      lines: lines.map((x) => ({ scheduleId: x.scheduleId, opening: x.openingRecognized.toFixed(2), due: x.recognitionAmount.toFixed(2), closing: x.closingRecognized.toFixed(2), remaining: x.remainingAmount.toFixed(2), debitAccountId: x.debitAccountId, creditAccountId: x.creditAccountId, dimensions: x.dimensions })),
    })).digest("hex");
    return { period, lines, totalRecognition, fingerprint };
  }

  private cumulativeEntitlement(type: FinanceAccrualScheduleType, total: Prisma.Decimal, start: Date, termMonths: number | null, periodEnd: Date) {
    if (periodEnd < start) return this.zero();
    if (type !== FinanceAccrualScheduleType.PREPAID_EXPENSE) return total.toDecimalPlaces(2);
    if (!termMonths || termMonths < 1) throw new ConflictException("Prepaid expense schedule is missing term months.");
    const elapsed = Math.min(termMonths, this.monthCountInclusive(start, periodEnd));
    if (elapsed >= termMonths) return total.toDecimalPlaces(2);
    return total.mul(elapsed).div(termMonths).toDecimalPlaces(2);
  }

  private async requireAllowedAccount(tx: Prisma.TransactionClient | PrismaService, businessId: string, accountIdInput: unknown, expectedClass: FinanceAccountClass, label: string) {
    const accountId = this.requiredText(accountIdInput, `${label} accountId`, 100);
    const account = await tx.financeAccount.findFirst({ where: { id: accountId, businessId, status: FinanceAccountStatus.ACTIVE, isPostingAccount: true, class: expectedClass }, select: { id: true, code: true, name: true, class: true } });
    if (!account) throw new BadRequestException(`${label} must be an active posting ${expectedClass} Finance account.`);
    const [roles, bank] = await Promise.all([
      tx.financeAccountRoleMap.findMany({ where: { businessId, accountId, isActive: true }, select: { roleKey: true } }),
      tx.financeBankAccount.findFirst({ where: { businessId, financeControlAccountId: accountId, status: "ACTIVE" }, select: { id: true } }),
    ]);
    if (bank || roles.some((x) => RESERVED.has(String(x.roleKey)))) throw new BadRequestException(`${label} cannot use a reserved operational control account. Use a dedicated Finance posting account for accrual/prepayment authority.`);
    return account;
  }

  private async openPeriodById(tx: Prisma.TransactionClient | PrismaService, businessId: string, id: string) {
    const period = await tx.financeAccountingPeriod.findFirst({ where: { id, businessId }, include: { fiscalYear: { select: { id: true, name: true } } } });
    if (!period) throw new NotFoundException("Finance accounting period not found.");
    if (period.status !== FinanceAccountingPeriodStatus.OPEN) throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}. Accrual/prepayment posting requires an OPEN period.`);
    return period;
  }

  private async openPeriodForDate(tx: Prisma.TransactionClient, businessId: string, postingDate: Date) {
    const period = await tx.financeAccountingPeriod.findFirst({ where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } }, include: { fiscalYear: { select: { id: true, name: true } } }, orderBy: { startsAt: "desc" } });
    if (!period) throw new ConflictException("No Finance accounting period covers the reversal posting date.");
    if (period.status !== FinanceAccountingPeriodStatus.OPEN) throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}; reversal requires an OPEN period.`);
    return period;
  }

  private async reverseGeneratedJournal(tx: Prisma.TransactionClient, businessId: string, journalId: string, postingDate: Date, reason: string, actor: FinanceAccrualActorContext) {
    const original = await tx.financeJournal.findFirst({ where: { id: journalId, businessId, status: FinanceJournalStatus.POSTED, sourceDocumentType: FINANCE_ACCRUAL_SOURCE_TYPES.RUN }, include: { lines: { orderBy: { lineNumber: "asc" }, include: { dimensions: true } }, reversalJournal: true } });
    if (!original) throw new ConflictException("Original accrual/prepayment Finance journal is unavailable or no longer POSTED.");
    if (original.reversalJournal) throw new ConflictException("Original accrual/prepayment Finance journal already has a reversal.");
    const period = await this.openPeriodForDate(tx, businessId, postingDate);
    const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
    const reversal = await tx.financeJournal.create({ data: { businessId, accountingPeriodId: period.id, journalNumber: number.journalNumber, sequenceNumber: number.sequenceNumber, type: FinanceJournalType.REVERSAL, status: FinanceJournalStatus.POSTED, businessDate: postingDate, postingDate, currency: original.currency, sourceModule: "FINANCE", sourceDocumentType: FINANCE_ACCRUAL_SOURCE_TYPES.REVERSAL, sourceDocumentId: original.sourceDocumentId, sourceDocumentNumber: original.sourceDocumentNumber, postingRuleKey: FINANCE_ACCRUAL_RULES.REVERSAL, postingRuleVersion: 1, description: `Reversal of ${original.journalNumber}: ${reason}`, totalDebit: original.totalCredit, totalCredit: original.totalDebit, postedAt: new Date(), postedById: actor.actorUserId, postedByName: actor.actorName, reversalOfJournalId: original.id, createdById: actor.actorUserId, createdByName: actor.actorName } });
    for (const src of original.lines) {
      const line = await tx.financeJournalLine.create({ data: { journalId: reversal.id, lineNumber: src.lineNumber, accountId: src.accountId, description: `Reversal: ${src.description}`, debitAmount: src.creditAmount, creditAmount: src.debitAmount, counterpartyKind: src.counterpartyKind, counterpartyId: src.counterpartyId, counterpartyName: src.counterpartyName, sourceLineRef: src.sourceLineRef, taxCode: src.taxCode, taxRate: src.taxRate, taxAmount: src.taxAmount ? src.taxAmount.negated() : null, metadata: src.metadata as Prisma.InputJsonValue } });
      for (const dim of src.dimensions) await tx.financeJournalLineDimension.create({ data: { journalLineId: line.id, dimensionId: dim.dimensionId, dimensionType: dim.dimensionType } });
    }
    const changed = await tx.financeJournal.updateMany({ where: { id: original.id, businessId, status: FinanceJournalStatus.POSTED }, data: { status: FinanceJournalStatus.REVERSED, reversedAt: new Date(), reversedById: actor.actorUserId, reversedByName: actor.actorName, reversalReason: reason, version: { increment: 1 } } });
    if (changed.count !== 1) throw new ConflictException("Original accrual/prepayment journal changed concurrently.");
    return reversal;
  }

  private async createJournalLine(tx: Prisma.TransactionClient, journalId: string, lineNumber: number, accountId: string, description: string, debitAmount: Prisma.Decimal, creditAmount: Prisma.Decimal, dimensions: DimensionBinding[], metadata: Record<string, unknown>) {
    const line = await tx.financeJournalLine.create({ data: { journalId, lineNumber, accountId, description, debitAmount: debitAmount.toDecimalPlaces(2), creditAmount: creditAmount.toDecimalPlaces(2), metadata: metadata as Prisma.InputJsonValue } });
    for (const dim of dimensions) await tx.financeJournalLineDimension.create({ data: { journalLineId: line.id, dimensionId: dim.dimensionId, dimensionType: dim.dimensionType as any } });
    return line;
  }

  private async runDetail(tx: Prisma.TransactionClient | PrismaService, businessId: string, runId: string) {
    const run = await tx.financeAccrualRun.findFirst({ where: { id: runId, businessId } });
    if (!run) throw new NotFoundException("Accrual/prepayment run not found.");
    const lines = await tx.financeAccrualRunLine.findMany({ where: { businessId, runId }, orderBy: { scheduleNumberSnapshot: "asc" } });
    return { ...run, totalRecognition: run.totalRecognition.toFixed(2), lines: lines.map((x) => ({ ...x, totalAmountSnapshot: x.totalAmountSnapshot.toFixed(2), openingRecognized: x.openingRecognized.toFixed(2), recognitionAmount: x.recognitionAmount.toFixed(2), closingRecognized: x.closingRecognized.toFixed(2), remainingAmount: x.remainingAmount.toFixed(2) })) };
  }

  private planResponse(plan: Plan) {
    return { accountingPeriodId: plan.period.id, periodKey: plan.period.periodKey, periodName: plan.period.name, periodStartsAt: plan.period.startsAt.toISOString(), periodEndsAt: plan.period.endsAt.toISOString(), lineCount: plan.lines.length, totalRecognition: plan.totalRecognition.toFixed(2), calculationFingerprint: plan.fingerprint, lines: plan.lines.map((x) => ({ scheduleId: x.scheduleId, scheduleNumber: x.scheduleNumber, type: x.type, name: x.name, totalAmount: x.totalAmount.toFixed(2), openingRecognized: x.openingRecognized.toFixed(2), recognitionAmount: x.recognitionAmount.toFixed(2), closingRecognized: x.closingRecognized.toFixed(2), remainingAmount: x.remainingAmount.toFixed(2) })) };
  }

  private scheduleState(row: any) { return { scheduleNumber: row.scheduleNumber, type: row.type, status: row.status, name: row.name, totalAmount: row.totalAmount?.toFixed ? row.totalAmount.toFixed(2) : String(row.totalAmount), recognitionStartDate: row.recognitionStartDate?.toISOString?.() ?? row.recognitionStartDate, termMonths: row.termMonths, debitAccountId: row.debitAccountId, creditAccountId: row.creditAccountId, sourceJournalLineId: row.sourceJournalLineId, version: row.version }; }
  private runState(row: any) { return { runNumber: row.runNumber, accountingPeriodId: row.accountingPeriodId, periodKey: row.periodKeySnapshot, status: row.status, lineCount: row.lineCount, totalRecognition: row.totalRecognition?.toFixed ? row.totalRecognition.toFixed(2) : String(row.totalRecognition), calculationFingerprint: row.calculationFingerprint, postedJournalId: row.postedJournalId, postedJournalNumber: row.postedJournalNumber, version: row.version }; }

  private async audit(tx: Prisma.TransactionClient, businessId: string, entityType: string, entityId: string, action: string, actor: FinanceAccrualActorContext, beforeState?: unknown, afterState?: unknown, metadata?: unknown) {
    await tx.financeAuditEvent.create({ data: { businessId, entityType, entityId, action, actorUserId: actor.actorUserId, actorName: actor.actorName, reason: actor.reason, beforeState: beforeState == null ? undefined : beforeState as Prisma.InputJsonValue, afterState: afterState == null ? undefined : afterState as Prisma.InputJsonValue, metadata: metadata == null ? undefined : metadata as Prisma.InputJsonValue } });
  }

  private assertMakerChecker(createdById: string | null, actor: FinanceAccrualActorContext) {
    if (createdById && createdById === actor.actorUserId && String(actor.actorRole ?? "").toUpperCase() !== "OWNER") throw new ConflictException("Maker-checker control requires another authorized user to approve this Finance accrual/prepayment action.");
  }

  private dimensionSnapshot(value: Prisma.JsonValue | null | undefined): DimensionBinding[] {
    if (!Array.isArray(value)) return [];
    const rows: DimensionBinding[] = [];
    for (const entry of value) if (entry && typeof entry === "object" && !Array.isArray(entry)) { const row = entry as Record<string, unknown>; const dimensionId = String(row.dimensionId ?? "").trim(); const dimensionType = String(row.dimensionType ?? "").trim(); if (dimensionId && dimensionType) rows.push({ dimensionId, dimensionType }); }
    return rows.sort((a, b) => `${a.dimensionType}:${a.dimensionId}`.localeCompare(`${b.dimensionType}:${b.dimensionId}`));
  }

  private monthCountInclusive(start: Date, end: Date) { if (end < start) return 0; return Math.max(0, (end.getUTCFullYear() * 12 + end.getUTCMonth()) - (start.getUTCFullYear() * 12 + start.getUTCMonth()) + 1); }
  private scheduleType(value: unknown) { const text = this.requiredText(value, "Schedule type", 60).toUpperCase(); if (Object.values(FinanceAccrualScheduleType).includes(text as FinanceAccrualScheduleType)) return text as FinanceAccrualScheduleType; throw new BadRequestException("Schedule type must be ACCRUED_EXPENSE, ACCRUED_INCOME, or PREPAID_EXPENSE."); }
  private scheduleTypeOptional(value?: unknown) { const text = String(value ?? "").trim(); return text ? this.scheduleType(text) : undefined; }
  private scheduleStatus(value?: unknown) { const text = String(value ?? "").trim().toUpperCase(); if (!text) return undefined; if (Object.values(FinanceAccrualScheduleStatus).includes(text as FinanceAccrualScheduleStatus)) return text as FinanceAccrualScheduleStatus; throw new BadRequestException("Invalid accrual/prepayment schedule status."); }
  private money(value: unknown, label: string) { return this.decimal(value, label).toDecimalPlaces(2); }
  private decimal(value: unknown, label: string) { try { const x = new Prisma.Decimal(String(value ?? "").trim()); if (!x.isFinite()) throw new Error(); return x; } catch { throw new BadRequestException(`${label} must be a valid number.`); } }
  private positiveInt(value: unknown, label: string, min: number, max: number) { const x = Number(value); if (!Number.isInteger(x) || x < min || x > max) throw new BadRequestException(`${label} must be an integer between ${min} and ${max}.`); return x; }
  private requiredVersion(value: unknown) { return this.positiveInt(value, "expectedVersion", 1, 1000000000); }
  private date(value: unknown, label: string) { const text = this.requiredText(value, label, 80); const x = new Date(text); if (Number.isNaN(x.getTime())) throw new BadRequestException(`${label} must be a valid date.`); return x; }
  private requiredText(value: unknown, label: string, maxLength: number) { const text = String(value ?? "").trim(); if (!text) throw new BadRequestException(`${label} is required.`); if (text.length > maxLength) throw new BadRequestException(`${label} is too long.`); return text; }
  private optionalText(value: unknown, maxLength: number) { const text = String(value ?? "").trim(); return text ? text.slice(0, maxLength) : undefined; }
  private reason(value: unknown, label: string) { const text = this.requiredText(value, label, 1000); if (text.length < 3) throw new BadRequestException(`${label} must contain at least 3 characters.`); return text; }
  private zero() { return new Prisma.Decimal(0); }
  private serializable() { return { maxWait: 10000, timeout: 60000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const; }
}
