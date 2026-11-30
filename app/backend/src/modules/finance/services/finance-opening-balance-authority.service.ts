import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceJournalStatus,
  FinanceJournalType,
  FinanceOpeningBalanceStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_OPENING_BALANCE_ACTIONS,
  FINANCE_OPENING_POSTING_RULE_KEY,
  FINANCE_OPENING_REVERSAL_RULE_KEY,
} from "../constants/finance-opening-balance.constants";
import {
  ApproveFinanceOpeningBalanceBatchInput,
  CancelFinanceOpeningBalanceBatchInput,
  CreateFinanceOpeningBalanceBatchInput,
  FinanceOpeningBalanceActorContext,
  FinanceOpeningBalanceLineInput,
  FinanceOpeningBalanceQuery,
  PostFinanceOpeningBalanceBatchInput,
  ReplaceFinanceOpeningBalanceBatchInput,
  ReverseFinanceOpeningBalanceBatchInput,
  ValidateFinanceOpeningBalanceBatchInput,
} from "../contracts/finance-opening-balance.contract";
import { FinanceJournalSequenceService } from "./finance-journal-sequence.service";
import { FinanceJournalValidationService } from "./finance-journal-validation.service";

const OPENING_DETAIL_INCLUDE = {
  fiscalYear: { select: { id: true, name: true } },
  accountingPeriod: { select: { id: true, periodKey: true, name: true, status: true } },
  postedJournal: { select: { id: true, journalNumber: true, status: true, version: true } },
  migrationBatch: { select: { id: true, batchNumber: true, status: true } },
  lines: {
    orderBy: { lineNumber: "asc" as const },
    include: { account: { select: { id: true, code: true, name: true, class: true } } },
  },
} as const;

@Injectable()
export class FinanceOpeningBalanceAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journalValidation: FinanceJournalValidationService,
    private readonly sequence: FinanceJournalSequenceService,
  ) {}

  list(businessId: string, query: FinanceOpeningBalanceQuery = {}) {
    return this.prisma.financeOpeningBalanceBatch.findMany({
      where: {
        businessId,
        status: query.status,
        fiscalYearId: query.fiscalYearId,
        accountingPeriodId: query.accountingPeriodId,
      },
      orderBy: [{ cutoverDate: "desc" }, { createdAt: "desc" }],
      include: {
        fiscalYear: { select: { name: true } },
        accountingPeriod: { select: { periodKey: true, name: true, status: true } },
        postedJournal: { select: { journalNumber: true, status: true } },
        _count: { select: { lines: true } },
      },
    });
  }

  async getRequired(businessId: string, batchId: string) {
    const batch = await this.prisma.financeOpeningBalanceBatch.findFirst({
      where: { id: batchId, businessId },
      include: OPENING_DETAIL_INCLUDE,
    });
    if (!batch) throw new NotFoundException("Finance opening-balance batch not found.");
    return batch;
  }

  async createDraft(
    businessId: string,
    input: CreateFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    const batchNumber = this.requiredText(input.batchNumber, "Opening-balance batch number", 80);
    const sourceDescription = this.requiredText(input.sourceDescription, "Opening-balance source description", 500);
    const cutoverDate = this.date(input.cutoverDate, "cutoverDate");

    return this.prisma.$transaction(async (tx) => {
      const period = await this.assertPeriodAndFiscalYear(
        tx,
        businessId,
        input.accountingPeriodId,
        input.fiscalYearId,
        cutoverDate,
        true,
      );
      const validated = await this.validateInputLines(tx, businessId, input.lines);
      const existing = await tx.financeOpeningBalanceBatch.findFirst({ where: { businessId, batchNumber } });
      if (existing) throw new ConflictException("Finance opening-balance batch number already exists.");
      const batch = await tx.financeOpeningBalanceBatch.create({
        data: {
          businessId,
          fiscalYearId: input.fiscalYearId,
          accountingPeriodId: input.accountingPeriodId,
          batchNumber,
          status: FinanceOpeningBalanceStatus.DRAFT,
          cutoverDate,
          sourceDescription,
          totalDebit: validated.totalDebit,
          totalCredit: validated.totalCredit,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
      await this.createLines(tx, batch.id, validated.lines);
      await this.audit(tx, businessId, batch.id, FINANCE_OPENING_BALANCE_ACTIONS.CREATED, actor, null, {
        batchNumber,
        accountingPeriodId: period.id,
        totalDebit: validated.totalDebit.toString(),
        totalCredit: validated.totalCredit.toString(),
      });
      return batch;
    });
  }

  async replaceDraft(
    businessId: string,
    batchId: string,
    input: ReplaceFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeOpeningBalanceBatch.findFirst({ where: { id: batchId, businessId } });
      if (!current) throw new NotFoundException("Finance opening-balance batch not found.");
      if (current.status !== FinanceOpeningBalanceStatus.DRAFT) {
        throw new ConflictException("Only a DRAFT opening-balance batch can be replaced.");
      }
      if (current.version !== input.expectedVersion) throw new ConflictException("Opening-balance batch changed concurrently.");
      const cutoverDate = input.cutoverDate ? this.date(input.cutoverDate, "cutoverDate") : current.cutoverDate;
      await this.assertPeriodAndFiscalYear(tx, businessId, current.accountingPeriodId, current.fiscalYearId, cutoverDate, true);
      const validated = await this.validateInputLines(tx, businessId, input.lines);
      const before = this.snapshot(current);
      await tx.financeOpeningBalanceLine.deleteMany({ where: { batchId: current.id } });
      const changed = await tx.financeOpeningBalanceBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceOpeningBalanceStatus.DRAFT, version: input.expectedVersion },
        data: {
          cutoverDate,
          sourceDescription: input.sourceDescription !== undefined
            ? this.requiredText(input.sourceDescription, "Opening-balance source description", 500)
            : current.sourceDescription,
          totalDebit: validated.totalDebit,
          totalCredit: validated.totalCredit,
          validationSnapshot: Prisma.DbNull,
          validatedAt: null,
          validatedById: null,
          validatedByName: null,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Opening-balance batch changed concurrently.");
      await this.createLines(tx, current.id, validated.lines);
      const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_OPENING_BALANCE_ACTIONS.REPLACED, actor, before, this.snapshot(result));
      return result;
    });
  }

  async validateBatch(
    businessId: string,
    batchId: string,
    input: ValidateFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeOpeningBalanceBatch.findFirst({
        where: { id: batchId, businessId },
        include: { lines: true },
      });
      if (!current) throw new NotFoundException("Finance opening-balance batch not found.");
      if (current.status !== FinanceOpeningBalanceStatus.DRAFT) throw new ConflictException("Only a DRAFT opening-balance batch can be validated.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Opening-balance batch changed concurrently.");
      await this.assertPeriodAndFiscalYear(tx, businessId, current.accountingPeriodId, current.fiscalYearId, current.cutoverDate, true);
      const persisted = await this.validatePersistedLines(tx, businessId, current.lines);
      if (!persisted.totalDebit.equals(current.totalDebit) || !persisted.totalCredit.equals(current.totalCredit)) {
        throw new ConflictException("Opening-balance persisted totals do not match the validated lines.");
      }
      const legacyIds = current.lines.map((line) => line.legacyLedgerAccountId).filter((id): id is string => Boolean(id));
      const validationSnapshot = {
        version: 1,
        validatedAt: new Date().toISOString(),
        lineCount: current.lines.length,
        totalDebit: current.totalDebit.toString(),
        totalCredit: current.totalCredit.toString(),
        legacyLinkedLineCount: legacyIds.length,
        uniqueLegacyLinkedAccountCount: new Set(legacyIds).size,
        balanced: current.totalDebit.equals(current.totalCredit) && current.totalDebit.greaterThan(0),
      };
      const changed = await tx.financeOpeningBalanceBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceOpeningBalanceStatus.DRAFT, version: input.expectedVersion },
        data: {
          status: FinanceOpeningBalanceStatus.VALIDATED,
          validationSnapshot: this.toJson(validationSnapshot),
          validatedAt: new Date(),
          validatedById: actor.actorUserId,
          validatedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Opening-balance batch changed concurrently.");
      const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_OPENING_BALANCE_ACTIONS.VALIDATED, actor, this.snapshot(current), this.snapshot(result), validationSnapshot);
      return result;
    });
  }

  async approve(
    businessId: string,
    batchId: string,
    input: ApproveFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeOpeningBalanceBatch.findFirst({ where: { id: batchId, businessId } });
      if (!current) throw new NotFoundException("Finance opening-balance batch not found.");
      if (current.status !== FinanceOpeningBalanceStatus.VALIDATED) throw new ConflictException("Only a VALIDATED opening-balance batch can be approved.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Opening-balance batch changed concurrently.");
      await this.assertPeriodAndFiscalYear(tx, businessId, current.accountingPeriodId, current.fiscalYearId, current.cutoverDate, true);
      const changed = await tx.financeOpeningBalanceBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceOpeningBalanceStatus.VALIDATED, version: input.expectedVersion },
        data: {
          status: FinanceOpeningBalanceStatus.APPROVED,
          approvedAt: new Date(),
          approvedById: actor.actorUserId,
          approvedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Opening-balance batch changed concurrently.");
      const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_OPENING_BALANCE_ACTIONS.APPROVED, actor, this.snapshot(current), this.snapshot(result));
      return result;
    });
  }

  async cancel(
    businessId: string,
    batchId: string,
    input: CancelFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    const reason = this.requiredText(
      input.reason || actor.reason || "",
      "Opening-balance cancellation reason",
      500,
    );

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeOpeningBalanceBatch.findFirst({
        where: { id: batchId, businessId },
        include: { migrationBatch: true },
      });
      if (!current) {
        throw new NotFoundException("Finance opening-balance batch not found.");
      }
      if (current.status === FinanceOpeningBalanceStatus.CANCELLED) {
        return current;
      }
      if (current.status === FinanceOpeningBalanceStatus.POSTED || current.status === FinanceOpeningBalanceStatus.REVERSED) {
        throw new ConflictException(
          "Posted or reversed opening balances cannot be cancelled. Use governed reversal after posting.",
        );
      }
      if (current.migrationBatch) {
        throw new ConflictException(
          "Opening-balance batch linked to a legacy migration must be cancelled through the migration authority.",
        );
      }
      if (
        current.status !== FinanceOpeningBalanceStatus.DRAFT &&
        current.status !== FinanceOpeningBalanceStatus.VALIDATED &&
        current.status !== FinanceOpeningBalanceStatus.APPROVED
      ) {
        throw new ConflictException(
          `Opening-balance batch in ${current.status} status cannot be cancelled.`,
        );
      }
      if (current.version !== input.expectedVersion) {
        throw new ConflictException("Opening-balance batch changed concurrently.");
      }

      const changed = await tx.financeOpeningBalanceBatch.updateMany({
        where: {
          id: current.id,
          businessId,
          status: current.status,
          version: input.expectedVersion,
        },
        data: {
          status: FinanceOpeningBalanceStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledById: actor.actorUserId,
          cancelledByName: actor.actorName,
          cancellationReason: reason,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException("Opening-balance batch changed concurrently.");
      }
      const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({
        where: { id: current.id },
      });
      await this.audit(
        tx,
        businessId,
        current.id,
        FINANCE_OPENING_BALANCE_ACTIONS.CANCELLED,
        { ...actor, reason },
        this.snapshot(current),
        this.snapshot(result),
      );
      return result;
    });
  }

  async post(
    businessId: string,
    batchId: string,
    input: PostFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction((tx) => this.postApprovedInTransaction(tx, businessId, batchId, input.expectedVersion, actor));
  }

  async postApprovedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    batchId: string,
    expectedVersion: number,
    actor: FinanceOpeningBalanceActorContext = {},
    authorizedMigrationId?: string,
  ) {
    const current = await tx.financeOpeningBalanceBatch.findFirst({
      where: { id: batchId, businessId },
      include: { lines: true, postedJournal: true, migrationBatch: true },
    });
    if (!current) throw new NotFoundException("Finance opening-balance batch not found.");
    if (current.status === FinanceOpeningBalanceStatus.POSTED && current.postedJournal) return current;
    if (current.migrationBatch && current.migrationBatch.id !== authorizedMigrationId) {
      throw new ConflictException("Opening-balance batch linked to a legacy migration must be posted through FinanceLegacyMigrationAuthorityService.");
    }
    if (current.status !== FinanceOpeningBalanceStatus.APPROVED) throw new ConflictException("Only an APPROVED opening-balance batch can be posted.");
    if (current.version !== expectedVersion) throw new ConflictException("Opening-balance batch changed concurrently.");
    const period = await this.assertPeriodAndFiscalYear(tx, businessId, current.accountingPeriodId, current.fiscalYearId, current.cutoverDate, true);
    const persisted = await this.validatePersistedLines(tx, businessId, current.lines);
    if (!persisted.totalDebit.equals(current.totalDebit) || !persisted.totalCredit.equals(current.totalCredit)) {
      throw new ConflictException("Opening-balance persisted totals changed after approval.");
    }
    const number = await this.sequence.next(tx, businessId, current.fiscalYearId, period.fiscalYear.name);
    const journal = await tx.financeJournal.create({
      data: {
        businessId,
        accountingPeriodId: current.accountingPeriodId,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.OPENING,
        status: FinanceJournalStatus.POSTED,
        businessDate: current.cutoverDate,
        postingDate: current.cutoverDate,
        currency: "NPR",
        sourceModule: "MIGRATION",
        sourceDocumentType: "OPENING_BALANCE",
        sourceDocumentId: current.id,
        sourceDocumentNumber: current.batchNumber,
        postingRuleKey: FINANCE_OPENING_POSTING_RULE_KEY,
        postingRuleVersion: 1,
        description: `Opening balances ${current.batchNumber}: ${current.sourceDescription}`,
        totalDebit: current.totalDebit,
        totalCredit: current.totalCredit,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
      },
    });
    await this.createJournalLinesFromOpening(tx, journal.id, current.lines);
    const changed = await tx.financeOpeningBalanceBatch.updateMany({
      where: { id: current.id, businessId, status: FinanceOpeningBalanceStatus.APPROVED, version: expectedVersion },
      data: {
        status: FinanceOpeningBalanceStatus.POSTED,
        postedAt: new Date(),
        postedById: actor.actorUserId,
        postedByName: actor.actorName,
        postedJournalId: journal.id,
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1) throw new ConflictException("Opening-balance batch changed concurrently during posting.");
    const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({ where: { id: current.id } });
    await this.audit(tx, businessId, current.id, FINANCE_OPENING_BALANCE_ACTIONS.POSTED, actor, this.snapshot(current), {
      ...this.snapshot(result),
      journalId: journal.id,
      journalNumber: journal.journalNumber,
    });
    return result;
  }

  async reverse(
    businessId: string,
    batchId: string,
    input: ReverseFinanceOpeningBalanceBatchInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    const reason = this.requiredText(input.reason || actor.reason || "", "Opening-balance reversal reason", 500);
    const postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction((tx) => this.reversePostedInTransaction(tx, businessId, batchId, input.expectedVersion, postingDate, { ...actor, reason }));
  }

  async reversePostedInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    batchId: string,
    expectedVersion: number,
    postingDate: Date,
    actor: FinanceOpeningBalanceActorContext,
    authorizedMigrationId?: string,
  ) {
    const current = await tx.financeOpeningBalanceBatch.findFirst({
      where: { id: batchId, businessId },
      include: {
        migrationBatch: true,
        postedJournal: { include: { lines: { orderBy: { lineNumber: "asc" }, include: { dimensions: true } }, reversalJournal: true } },
      },
    });
    if (!current) throw new NotFoundException("Finance opening-balance batch not found.");
    if (current.migrationBatch && current.migrationBatch.id !== authorizedMigrationId) {
      throw new ConflictException("Opening-balance batch linked to a legacy migration must be reversed through FinanceLegacyMigrationAuthorityService.");
    }
    if (current.status !== FinanceOpeningBalanceStatus.POSTED || !current.postedJournal) {
      throw new ConflictException("Only a POSTED opening-balance batch can be reversed.");
    }
    if (current.version !== expectedVersion) throw new ConflictException("Opening-balance batch changed concurrently.");
    const original = current.postedJournal;
    if (original.status !== FinanceJournalStatus.POSTED) throw new ConflictException("Opening-balance posted journal is not in POSTED status.");
    if (original.reversalJournal) throw new ConflictException("Opening-balance journal is already reversed.");
    const period = await this.resolveOpenPeriod(tx, businessId, postingDate);
    const number = await this.sequence.next(tx, businessId, period.fiscalYearId, period.fiscalYear.name);
    const reversal = await tx.financeJournal.create({
      data: {
        businessId,
        accountingPeriodId: period.id,
        journalNumber: number.journalNumber,
        sequenceNumber: number.sequenceNumber,
        type: FinanceJournalType.REVERSAL,
        status: FinanceJournalStatus.POSTED,
        businessDate: postingDate,
        postingDate,
        currency: original.currency,
        sourceModule: "MIGRATION",
        sourceDocumentType: "OPENING_BALANCE_REVERSAL",
        sourceDocumentId: current.id,
        sourceDocumentNumber: current.batchNumber,
        postingRuleKey: FINANCE_OPENING_REVERSAL_RULE_KEY,
        postingRuleVersion: 1,
        description: `Reversal of opening balances ${current.batchNumber}: ${actor.reason}`,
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
          data: { journalLineId: created.id, dimensionId: binding.dimensionId, dimensionType: binding.dimensionType },
        });
      }
    }
    const journalChanged = await tx.financeJournal.updateMany({
      where: { id: original.id, businessId, status: FinanceJournalStatus.POSTED, version: original.version },
      data: {
        status: FinanceJournalStatus.REVERSED,
        reversedAt: new Date(),
        reversedById: actor.actorUserId,
        reversedByName: actor.actorName,
        reversalReason: actor.reason,
        version: { increment: 1 },
      },
    });
    if (journalChanged.count !== 1) throw new ConflictException("Opening-balance journal changed concurrently during reversal.");
    const batchChanged = await tx.financeOpeningBalanceBatch.updateMany({
      where: { id: current.id, businessId, status: FinanceOpeningBalanceStatus.POSTED, version: expectedVersion },
      data: { status: FinanceOpeningBalanceStatus.REVERSED, reversalReason: actor.reason, version: { increment: 1 } },
    });
    if (batchChanged.count !== 1) throw new ConflictException("Opening-balance batch changed concurrently during reversal.");
    const result = await tx.financeOpeningBalanceBatch.findUniqueOrThrow({ where: { id: current.id } });
    await this.audit(tx, businessId, current.id, FINANCE_OPENING_BALANCE_ACTIONS.REVERSED, actor, this.snapshot(current), {
      ...this.snapshot(result), reversalJournalId: reversal.id, reversalJournalNumber: reversal.journalNumber,
    });
    return result;
  }

  private async validateInputLines(tx: Prisma.TransactionClient, businessId: string, lines: FinanceOpeningBalanceLineInput[]) {
    const converted = lines.map((line) => ({
      accountId: line.accountId,
      description: line.description,
      debitAmount: line.debitAmount,
      creditAmount: line.creditAmount,
      sourceLineRef: line.sourceReference,
      metadata: line.metadata,
      dimensions: line.dimensions,
    }));
    const validated = await this.journalValidation.validateLines(tx, businessId, converted, false);
    if (validated.lines.length !== lines.length) throw new ConflictException("Opening-balance line validation mismatch.");
    return {
      ...validated,
      lines: validated.lines.map((line, index) => ({
        ...line,
        sourceReference: lines[index].sourceReference?.trim() || undefined,
        legacyLedgerAccountId: lines[index].legacyLedgerAccountId?.trim() || undefined,
        openingMetadata: lines[index].metadata,
      })),
    };
  }

  private async validatePersistedLines(tx: Prisma.TransactionClient, businessId: string, lines: Array<any>) {
    return this.validateInputLines(tx, businessId, lines.map((line) => ({
      accountId: line.accountId,
      description: line.description,
      debitAmount: line.debitAmount.toString(),
      creditAmount: line.creditAmount.toString(),
      sourceReference: line.sourceReference ?? undefined,
      legacyLedgerAccountId: line.legacyLedgerAccountId ?? undefined,
      metadata: line.metadata as Record<string, unknown> | undefined,
      dimensions: this.extractDimensionInputs(line.dimensions),
    })));
  }

  private extractDimensionInputs(value: unknown): Array<{ dimensionId: string }> {
    if (!Array.isArray(value)) return [];
    return value
      .map((item: any) => typeof item === "string" ? { dimensionId: item } : { dimensionId: item?.dimensionId })
      .filter((item) => Boolean(item.dimensionId));
  }

  private async createLines(tx: Prisma.TransactionClient, batchId: string, lines: Array<any>) {
    for (const line of lines) {
      await tx.financeOpeningBalanceLine.create({
        data: {
          batchId,
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          description: line.description,
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          dimensions: line.dimensions.length ? this.toJson(line.dimensions.map((d: any) => ({ dimensionId: d.dimensionId, dimensionType: d.dimensionType }))) : undefined,
          sourceReference: line.sourceReference,
          legacyLedgerAccountId: line.legacyLedgerAccountId,
          metadata: line.openingMetadata ? this.toJson(line.openingMetadata) : undefined,
        },
      });
    }
  }

  private async createJournalLinesFromOpening(tx: Prisma.TransactionClient, journalId: string, lines: Array<any>) {
    for (const line of lines) {
      const created = await tx.financeJournalLine.create({
        data: {
          journalId,
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          description: line.description,
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          sourceLineRef: line.sourceReference,
          metadata: line.metadata as Prisma.InputJsonValue,
        },
      });
      const dimensions = this.extractStoredDimensions(line.dimensions);
      for (const binding of dimensions) {
        await tx.financeJournalLineDimension.create({
          data: { journalLineId: created.id, dimensionId: binding.dimensionId, dimensionType: binding.dimensionType as any },
        });
      }
    }
  }

  private extractStoredDimensions(value: unknown): Array<{ dimensionId: string; dimensionType: string }> {
    if (!Array.isArray(value)) return [];
    return value
      .map((item: any) => ({ dimensionId: item?.dimensionId, dimensionType: item?.dimensionType }))
      .filter((item) => Boolean(item.dimensionId) && Boolean(item.dimensionType));
  }

  private async assertPeriodAndFiscalYear(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountingPeriodId: string,
    fiscalYearId: string,
    cutoverDate: Date,
    requireOpen: boolean,
  ) {
    const period = await tx.financeAccountingPeriod.findFirst({
      where: { id: accountingPeriodId, businessId, fiscalYearId },
      include: { fiscalYear: { select: { id: true, name: true } } },
    });
    if (!period) throw new BadRequestException("Finance accounting period/fiscal year does not belong to the business.");
    if (requireOpen && period.status !== "OPEN") throw new ConflictException(`Finance accounting period ${period.periodKey} is ${period.status}; opening-balance mutation/posting is blocked.`);
    if (cutoverDate < period.startsAt || cutoverDate > period.endsAt) throw new BadRequestException("Opening-balance cutover date must fall inside the selected Finance accounting period.");
    return period;
  }

  private async resolveOpenPeriod(tx: Prisma.TransactionClient, businessId: string, postingDate: Date) {
    const periods = await tx.financeAccountingPeriod.findMany({
      where: { businessId, startsAt: { lte: postingDate }, endsAt: { gte: postingDate } },
      take: 2,
      include: { fiscalYear: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    });
    if (periods.length !== 1) throw new ConflictException(periods.length === 0
      ? "No Finance accounting period covers the opening-balance reversal posting date."
      : "Finance accounting period integrity error: reversal date matches multiple periods.");
    if (periods[0].status !== "OPEN") throw new ConflictException(`Finance accounting period ${periods[0].periodKey} is ${periods[0].status}; reversal posting is blocked.`);
    return periods[0];
  }

  private date(value: string, label: string): Date {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) throw new BadRequestException(`${label} must be a valid date.`);
    return date;
  }

  private requiredText(value: string, label: string, max: number): string {
    const text = value?.trim();
    if (!text) throw new BadRequestException(`${label} is required.`);
    return text.slice(0, max);
  }

  private expectedVersion(value: number) {
    if (!Number.isInteger(value) || value < 1) throw new BadRequestException("expectedVersion must be a positive integer.");
  }

  private snapshot(value: any) {
    return {
      id: value.id,
      batchNumber: value.batchNumber,
      status: value.status,
      cutoverDate: value.cutoverDate,
      totalDebit: value.totalDebit?.toString?.() ?? value.totalDebit,
      totalCredit: value.totalCredit?.toString?.() ?? value.totalCredit,
      postedJournalId: value.postedJournalId,
      version: value.version,
    };
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceOpeningBalanceActorContext,
    beforeState: unknown,
    afterState: unknown,
    metadata?: unknown,
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_OPENING_BALANCE",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason?.trim() || undefined,
        beforeState: beforeState == null ? undefined : this.toJson(beforeState),
        afterState: afterState == null ? undefined : this.toJson(afterState),
        metadata: metadata == null ? undefined : this.toJson(metadata),
      },
    });
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
