import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceJournal,
  FinanceJournalStatus,
  FinanceJournalType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_DEFAULT_CURRENCY } from "../constants/finance-foundation.constants";
import { FINANCE_JOURNAL_ACTIONS } from "../constants/finance-journal.constants";
import {
  ApproveFinanceJournalInput,
  CreateFinanceManualJournalInput,
  FinanceJournalActorContext,
  FinanceJournalQuery,
  PostFinanceJournalInput,
  ReplaceFinanceManualJournalInput,
  ReverseFinanceJournalInput,
} from "../contracts/finance-journal.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";
import {
  FinanceJournalValidationService,
  ValidatedFinanceJournalLine,
} from "./finance-journal-validation.service";

const JOURNAL_DETAIL_INCLUDE = {
  accountingPeriod: { select: { id: true, periodKey: true, name: true, status: true } },
  accountingEvent: { select: { id: true, eventId: true, eventType: true, status: true } },
  reversalOfJournal: { select: { id: true, journalNumber: true } },
  reversalJournal: { select: { id: true, journalNumber: true } },
  lines: {
    orderBy: { lineNumber: "asc" as const },
    include: {
      account: { select: { id: true, code: true, name: true, class: true, normalBalance: true } },
      dimensions: {
        include: { dimension: { select: { id: true, type: true, code: true, name: true } } },
      },
    },
  },
} as const;

@Injectable()
export class FinanceJournalAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly validation: FinanceJournalValidationService,
    private readonly sequence: FinanceJournalSequenceService,
  ) {}

  list(businessId: string, query: FinanceJournalQuery = {}) {
    const from = query.fromPostingDate ? this.date(query.fromPostingDate, "fromPostingDate") : undefined;
    const to = query.toPostingDate ? this.date(query.toPostingDate, "toPostingDate") : undefined;
    return this.prisma.financeJournal.findMany({
      where: {
        businessId,
        status: query.status,
        type: query.type,
        accountingPeriodId: query.accountingPeriodId,
        sourceModule: query.sourceModule,
        sourceDocumentId: query.sourceDocumentId,
        postingDate: from || to ? { gte: from, lte: to } : undefined,
      },
      orderBy: [{ postingDate: "desc" }, { createdAt: "desc" }],
      include: {
        accountingPeriod: { select: { periodKey: true, name: true, status: true } },
        _count: { select: { lines: true } },
      },
    });
  }

  async getRequired(businessId: string, journalId: string) {
    const journal = await this.prisma.financeJournal.findFirst({
      where: { id: journalId, businessId },
      include: JOURNAL_DETAIL_INCLUDE,
    });
    if (!journal) throw new NotFoundException("Finance journal not found.");
    return journal;
  }

  async createManual(
    businessId: string,
    input: CreateFinanceManualJournalInput,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournal> {
    const businessDate = this.date(input.businessDate, "businessDate");
    const postingDate = this.date(input.postingDate, "postingDate");
    const description = this.description(input.description);
    const currency = this.currency(input.currency ?? FINANCE_DEFAULT_CURRENCY);

    return this.prisma.$transaction(async (tx) => {
      const period = await this.resolveOpenPeriod(tx, businessId, postingDate);
      const validated = await this.validation.validateLines(tx, businessId, input.lines, true);
      const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const created = await tx.financeJournal.create({
        data: {
          businessId,
          accountingPeriodId: period.id,
          journalNumber: number.journalNumber,
          sequenceNumber: number.sequenceNumber,
          type: FinanceJournalType.MANUAL,
          status: FinanceJournalStatus.DRAFT,
          businessDate,
          postingDate,
          currency,
          description,
          totalDebit: validated.totalDebit,
          totalCredit: validated.totalCredit,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
      await this.createLines(tx, created.id, validated.lines);
      await this.audit(tx, businessId, created.id, FINANCE_JOURNAL_ACTIONS.MANUAL_CREATED, actor, null, {
        journalNumber: created.journalNumber,
        accountingPeriodId: created.accountingPeriodId,
        totalDebit: created.totalDebit.toString(),
        totalCredit: created.totalCredit.toString(),
      });
      return created;
    });
  }

  async replaceManualDraft(
    businessId: string,
    journalId: string,
    input: ReplaceFinanceManualJournalInput,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournal> {
    this.version(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeJournal.findFirst({ where: { id: journalId, businessId } });
      if (!current) throw new NotFoundException("Finance journal not found.");
      if (current.type !== FinanceJournalType.MANUAL || current.status !== FinanceJournalStatus.DRAFT) {
        throw new ConflictException("Only a DRAFT manual Finance journal can be replaced.");
      }
      if (current.version !== input.expectedVersion) {
        throw new ConflictException("Finance journal changed concurrently. Refresh and retry.");
      }

      const postingDate = input.postingDate ? this.date(input.postingDate, "postingDate") : current.postingDate;
      const businessDate = input.businessDate ? this.date(input.businessDate, "businessDate") : current.businessDate;
      const period = await this.resolveOpenPeriod(tx, businessId, postingDate);
      const validated = await this.validation.validateLines(tx, businessId, input.lines, true);
      const before = this.journalSnapshot(current);

      // DRAFT lines have no posted accounting authority yet. Replacement is
      // governed, versioned, and audited; posted lines are never deleted.
      await tx.financeJournalLineDimension.deleteMany({ where: { journalLine: { journalId: current.id } } });
      await tx.financeJournalLine.deleteMany({ where: { journalId: current.id } });
      const changed = await tx.financeJournal.updateMany({
        where: { id: current.id, businessId, status: FinanceJournalStatus.DRAFT, version: input.expectedVersion },
        data: {
          accountingPeriodId: period.id,
          businessDate,
          postingDate,
          description: input.description !== undefined ? this.description(input.description) : current.description,
          totalDebit: validated.totalDebit,
          totalCredit: validated.totalCredit,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance journal changed concurrently. Refresh and retry.");
      await this.createLines(tx, current.id, validated.lines);
      const result = await tx.financeJournal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_JOURNAL_ACTIONS.MANUAL_REPLACED, actor, before, this.journalSnapshot(result));
      return result;
    });
  }

  async approve(
    businessId: string,
    journalId: string,
    input: ApproveFinanceJournalInput,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournal> {
    this.version(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeJournal.findFirst({
        where: { id: journalId, businessId },
        include: { lines: { include: { dimensions: true } } },
      });
      if (!current) throw new NotFoundException("Finance journal not found.");
      if (current.type !== FinanceJournalType.MANUAL || current.status !== FinanceJournalStatus.DRAFT) {
        throw new ConflictException("Only a DRAFT manual Finance journal can be approved.");
      }
      await this.assertPeriodOpen(tx, businessId, current.accountingPeriodId, current.postingDate);
      await this.validatePersisted(tx, businessId, current.lines, true, current.totalDebit, current.totalCredit);
      const approvedAt = new Date();
      const changed = await tx.financeJournal.updateMany({
        where: { id: current.id, businessId, status: FinanceJournalStatus.DRAFT, version: input.expectedVersion },
        data: {
          status: FinanceJournalStatus.APPROVED,
          approvedAt,
          approvedById: actor.actorUserId,
          approvedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance journal changed concurrently. Refresh and retry.");
      const result = await tx.financeJournal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_JOURNAL_ACTIONS.APPROVED, actor, this.journalSnapshot(current), this.journalSnapshot(result));
      return result;
    });
  }

  async postManual(
    businessId: string,
    journalId: string,
    input: PostFinanceJournalInput,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournal> {
    this.version(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeJournal.findFirst({
        where: { id: journalId, businessId },
        include: { lines: { include: { dimensions: true } } },
      });
      if (!current) throw new NotFoundException("Finance journal not found.");
      if (current.type !== FinanceJournalType.MANUAL || current.status !== FinanceJournalStatus.APPROVED) {
        throw new ConflictException("Only an APPROVED manual Finance journal can be posted.");
      }
      await this.assertPeriodOpen(tx, businessId, current.accountingPeriodId, current.postingDate);
      await this.validatePersisted(tx, businessId, current.lines, true, current.totalDebit, current.totalCredit);
      const postedAt = new Date();
      const changed = await tx.financeJournal.updateMany({
        where: { id: current.id, businessId, status: FinanceJournalStatus.APPROVED, version: input.expectedVersion },
        data: {
          status: FinanceJournalStatus.POSTED,
          postedAt,
          postedById: actor.actorUserId,
          postedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance journal changed concurrently. Refresh and retry.");
      const result = await tx.financeJournal.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_JOURNAL_ACTIONS.POSTED, actor, this.journalSnapshot(current), this.journalSnapshot(result));
      return result;
    });
  }

  async reversePosted(
    businessId: string,
    journalId: string,
    input: ReverseFinanceJournalInput,
    actor: FinanceJournalActorContext = {},
  ): Promise<FinanceJournal> {
    this.version(input.expectedVersion);
    const reason = input.reason?.trim() || actor.reason?.trim();
    if (!reason) throw new BadRequestException("Finance journal reversal reason is required.");
    const reversalDate = this.date(input.postingDate, "postingDate");

    return this.prisma.$transaction(async (tx) => {
      const original = await tx.financeJournal.findFirst({
        where: { id: journalId, businessId },
        include: { lines: { orderBy: { lineNumber: "asc" }, include: { dimensions: true } }, reversalJournal: true },
      });
      if (!original) throw new NotFoundException("Finance journal not found.");
      if (original.status !== FinanceJournalStatus.POSTED) {
        throw new ConflictException("Only a POSTED Finance journal can be reversed.");
      }
      if (
        original.type === FinanceJournalType.CLOSING ||
        original.sourceDocumentType === "FISCAL_YEAR_CLOSE"
      ) {
        throw new ConflictException(
          "Fiscal Year closing journals must be reversed through the governed accounting-period reopen workflow.",
        );
      }
      if (
        original.sourceDocumentType === "FIXED_ASSET_DEPRECIATION_RUN" ||
        original.sourceDocumentType === "FIXED_ASSET_DISPOSAL"
      ) {
        throw new ConflictException(
          "Fixed-asset depreciation/disposal journals must be reversed through the governed Fixed Assets lifecycle.",
        );
      }
      if (original.sourceDocumentType === "ACCRUAL_PREPAYMENT_RUN") {
        throw new ConflictException(
          "Accrual/prepayment recognition journals must be reversed through the governed Accruals & Prepayments lifecycle.",
        );
      }
      if (
        original.sourceDocumentType === "WITHHOLDING_TAX_SETTLEMENT" ||
        original.sourceDocumentType === "WITHHOLDING_TAX_SETTLEMENT_REVERSAL"
      ) {
        throw new ConflictException(
          "Withholding/TDS settlement journals must be reversed through the governed Statutory Tax lifecycle.",
        );
      }
      if (original.accountingEventId) {
        throw new ConflictException("AccountingEvent-backed journals must be reversed through a canonical reversal AccountingEvent.");
      }
      if (original.version !== input.expectedVersion) throw new ConflictException("Finance journal changed concurrently. Refresh and retry.");
      if (original.reversalJournal) throw new ConflictException("Finance journal already has a reversal journal.");
      const period = await this.resolveOpenPeriod(tx, businessId, reversalDate);
      const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
      const reversal = await tx.financeJournal.create({
        data: {
          businessId,
          accountingPeriodId: period.id,
          journalNumber: number.journalNumber,
          sequenceNumber: number.sequenceNumber,
          type: FinanceJournalType.REVERSAL,
          status: FinanceJournalStatus.POSTED,
          businessDate: reversalDate,
          postingDate: reversalDate,
          currency: original.currency,
          sourceModule: original.sourceModule,
          sourceDocumentType: original.sourceDocumentType,
          sourceDocumentId: original.sourceDocumentId,
          sourceDocumentNumber: original.sourceDocumentNumber,
          postingRuleKey: original.postingRuleKey ? `${original.postingRuleKey}:REVERSAL` : "MANUAL_REVERSAL@1",
          postingRuleVersion: original.postingRuleVersion ?? 1,
          description: `Reversal of ${original.journalNumber}: ${reason}`,
          totalDebit: original.totalCredit,
          totalCredit: original.totalDebit,
          postedAt: new Date(),
          postedById: actor.actorUserId,
          postedByName: actor.actorName,
          reversalOfJournalId: original.id,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
      for (const line of original.lines) {
        const created = await tx.financeJournalLine.create({
          data: {
            journalId: reversal.id,
            lineNumber: line.lineNumber,
            accountId: line.accountId,
            description: `Reversal: ${line.description}`,
            debitAmount: line.creditAmount,
            creditAmount: line.debitAmount,
            counterpartyKind: line.counterpartyKind,
            counterpartyId: line.counterpartyId,
            counterpartyName: line.counterpartyName,
            sourceLineRef: line.sourceLineRef,
            taxCode: line.taxCode,
            taxRate: line.taxRate,
            taxAmount: line.taxAmount ? line.taxAmount.negated() : null,
            metadata: line.metadata as Prisma.InputJsonValue,
          },
        });
        for (const binding of line.dimensions) {
          await tx.financeJournalLineDimension.create({
            data: {
              journalLineId: created.id,
              dimensionId: binding.dimensionId,
              dimensionType: binding.dimensionType,
            },
          });
        }
      }
      const changed = await tx.financeJournal.updateMany({
        where: { id: original.id, businessId, status: FinanceJournalStatus.POSTED, version: input.expectedVersion },
        data: {
          status: FinanceJournalStatus.REVERSED,
          reversedAt: new Date(),
          reversedById: actor.actorUserId,
          reversedByName: actor.actorName,
          reversalReason: reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance journal changed concurrently during reversal.");
      await this.audit(tx, businessId, original.id, FINANCE_JOURNAL_ACTIONS.REVERSED, { ...actor, reason }, this.journalSnapshot(original), {
        status: FinanceJournalStatus.REVERSED,
        reversalJournalId: reversal.id,
        reversalJournalNumber: reversal.journalNumber,
      });
      await this.audit(tx, businessId, reversal.id, FINANCE_JOURNAL_ACTIONS.POSTED, { ...actor, reason }, null, this.journalSnapshot(reversal));
      return reversal;
    });
  }

  private async resolveOpenPeriod(tx: Prisma.TransactionClient, businessId: string, postingDate: Date) {
    const periods = await tx.financeAccountingPeriod.findMany({
      where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } },
      take: 2,
      include: { fiscalYear: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    });
    if (periods.length !== 1) {
      throw new ConflictException(periods.length === 0
        ? "No Finance accounting period covers the posting date."
        : "Finance accounting period integrity error: posting date matches multiple periods.");
    }
    if (periods[0].status !== "OPEN") {
      throw new ConflictException(`Finance accounting period ${periods[0].periodKey} is ${periods[0].status}; posting is blocked.`);
    }
    return periods[0];
  }

  private async assertPeriodOpen(tx: Prisma.TransactionClient, businessId: string, periodId: string, postingDate: Date) {
    const period = await tx.financeAccountingPeriod.findFirst({ where: { id: periodId, businessId } });
    if (!period) throw new ConflictException("Finance accounting period no longer exists.");
    if (period.status !== "OPEN") throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}; posting is blocked.`);
    if (postingDate < period.startsAt || postingDate > period.endsAt) throw new ConflictException("Finance journal posting date is outside its accounting period.");
  }

  private async validatePersisted(
    tx: Prisma.TransactionClient,
    businessId: string,
    lines: Array<any>,
    manual: boolean,
    expectedDebit: Prisma.Decimal,
    expectedCredit: Prisma.Decimal,
  ) {
    const converted = lines.map((line) => ({
      accountId: line.accountId,
      description: line.description,
      debitAmount: line.debitAmount.toString(),
      creditAmount: line.creditAmount.toString(),
      counterpartyKind: line.counterpartyKind ?? undefined,
      counterpartyId: line.counterpartyId ?? undefined,
      counterpartyName: line.counterpartyName ?? undefined,
      sourceLineRef: line.sourceLineRef ?? undefined,
      taxCode: line.taxCode ?? undefined,
      taxRate: line.taxRate?.toString(),
      taxAmount: line.taxAmount?.toString(),
      metadata: line.metadata as Record<string, unknown> | undefined,
      dimensions: (line.dimensions ?? []).map((d: any) => ({ dimensionId: d.dimensionId })),
    }));
    const checked = await this.validation.validateLines(tx, businessId, converted, manual);
    if (!checked.totalDebit.equals(expectedDebit) || !checked.totalCredit.equals(expectedCredit)) {
      throw new ConflictException("Finance journal persisted totals do not match validated journal lines.");
    }
  }

  private async createLines(tx: Prisma.TransactionClient, journalId: string, lines: ValidatedFinanceJournalLine[]) {
    for (const line of lines) {
      const created = await tx.financeJournalLine.create({
        data: {
          journalId,
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          description: line.description,
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          counterpartyKind: line.counterpartyKind,
          counterpartyId: line.counterpartyId,
          counterpartyName: line.counterpartyName,
          sourceLineRef: line.sourceLineRef,
          taxCode: line.taxCode,
          taxRate: line.taxRate,
          taxAmount: line.taxAmount,
          metadata: line.metadata,
        },
      });
      for (const dimension of line.dimensions) {
        await tx.financeJournalLineDimension.create({
          data: {
            journalLineId: created.id,
            dimensionId: dimension.dimensionId,
            dimensionType: dimension.dimensionType,
          },
        });
      }
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceJournalActorContext,
    beforeState?: unknown,
    afterState?: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_JOURNAL",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason,
        beforeState: beforeState ? this.json(beforeState) : undefined,
        afterState: afterState ? this.json(afterState) : undefined,
      },
    });
  }

  private journalSnapshot(journal: any) {
    return {
      id: journal.id,
      journalNumber: journal.journalNumber,
      type: journal.type,
      status: journal.status,
      accountingPeriodId: journal.accountingPeriodId,
      postingDate: journal.postingDate?.toISOString?.() ?? journal.postingDate,
      totalDebit: journal.totalDebit?.toString?.() ?? journal.totalDebit,
      totalCredit: journal.totalCredit?.toString?.() ?? journal.totalCredit,
      version: journal.version,
    };
  }

  private date(value: string, label: string): Date {
    const text = value?.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BadRequestException(`${label} must use YYYY-MM-DD.`);
    const date = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} is invalid.`);
    return date;
  }
  private description(value: string) {
    const text = value?.trim();
    if (!text) throw new BadRequestException("Finance journal description is required.");
    return text.slice(0, 500);
  }
  private currency(value: string) {
    const text = value?.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(text)) throw new BadRequestException("Finance journal currency must be a 3-letter code.");
    return text;
  }
  private version(value: number) {
    if (!Number.isInteger(value) || value < 1) throw new BadRequestException("Finance journal expectedVersion is required.");
  }
  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value, (_key, nested) => nested instanceof Prisma.Decimal ? nested.toString() : nested)) as Prisma.InputJsonValue;
  }
}
