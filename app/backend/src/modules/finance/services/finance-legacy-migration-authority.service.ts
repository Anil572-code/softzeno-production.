import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceMigrationStatus,
  FinanceOpeningBalanceStatus,
  LedgerAccountType,
  Prisma,
} from "@prisma/client";
import { createHash } from "crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_LEGACY_LEDGER_SOURCE,
  FINANCE_MIGRATION_ACTIONS,
} from "../constants/finance-opening-balance.constants";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  ApproveLegacyLedgerMigrationInput,
  CreateLegacyLedgerMigrationInput,
  FinanceMigrationQuery,
  FinanceOpeningBalanceActorContext,
  LegacyLedgerFinancialSnapshot,
  LegacyLedgerReconciliationSnapshot,
  PostLegacyLedgerMigrationInput,
  ReverseLegacyLedgerMigrationInput,
  ValidateLegacyLedgerMigrationInput,
} from "../contracts/finance-opening-balance.contract";
import { FinanceOpeningBalanceAuthorityService } from "./finance-opening-balance-authority.service";

@Injectable()
export class FinanceLegacyMigrationAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly openingBalances: FinanceOpeningBalanceAuthorityService,
  ) {}

  list(businessId: string, query: FinanceMigrationQuery = {}) {
    return this.prisma.financeMigrationBatch.findMany({
      where: { businessId, status: query.status },
      orderBy: [{ cutoverDate: "desc" }, { createdAt: "desc" }],
      include: {
        openingBalanceBatch: { select: { batchNumber: true, status: true, totalDebit: true, totalCredit: true } },
      },
    });
  }

  async getRequired(businessId: string, migrationId: string) {
    const batch = await this.prisma.financeMigrationBatch.findFirst({
      where: { id: migrationId, businessId },
      include: { openingBalanceBatch: { include: { lines: true, postedJournal: true } } },
    });
    if (!batch) throw new NotFoundException("Finance migration batch not found.");
    return batch;
  }

  async previewLegacyLedgerSnapshot(businessId: string): Promise<LegacyLedgerFinancialSnapshot> {
    return this.prisma.$transaction((tx) => this.buildLegacyLedgerSnapshot(tx, businessId));
  }

  async previewLegacyOutstandingAccounts(businessId: string) {
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: {
        businessId,
        currentBalance: { gt: 0 },
      },
      orderBy: [{ type: "asc" }, { code: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        status: true,
        currentBalance: true,
      },
    });

    return accounts.map((account) => ({
      ...account,
      currentBalance: account.currentBalance.toFixed(2),
    }));
  }

  async previewReconciliation(businessId: string, openingBalanceBatchId: string): Promise<LegacyLedgerReconciliationSnapshot> {
    return this.prisma.$transaction(async (tx) => {
      const source = await this.buildLegacyLedgerSnapshot(tx, businessId);
      return this.buildReconciliation(tx, businessId, openingBalanceBatchId, source);
    });
  }

  async createDraft(
    businessId: string,
    input: CreateLegacyLedgerMigrationInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    const batchNumber = this.requiredText(input.batchNumber, "Migration batch number", 80);
    const cutoverDate = this.date(input.cutoverDate, "cutoverDate");
    return this.prisma.$transaction(async (tx) => {
      const opening = await tx.financeOpeningBalanceBatch.findFirst({ where: { id: input.openingBalanceBatchId, businessId } });
      if (!opening) throw new NotFoundException("Linked Finance opening-balance batch not found.");
      if (opening.status !== FinanceOpeningBalanceStatus.VALIDATED && opening.status !== FinanceOpeningBalanceStatus.APPROVED) {
        throw new ConflictException("Legacy migration requires a VALIDATED or APPROVED opening-balance batch.");
      }
      if (opening.cutoverDate.getTime() !== cutoverDate.getTime()) {
        throw new BadRequestException("Migration cutover date must exactly match the linked opening-balance cutover date.");
      }
      const existing = await tx.financeMigrationBatch.findFirst({ where: { businessId, batchNumber } });
      if (existing) throw new ConflictException("Finance migration batch number already exists.");
      const snapshot = await this.buildLegacyLedgerSnapshot(tx, businessId);
      const created = await tx.financeMigrationBatch.create({
        data: {
          businessId,
          batchNumber,
          status: FinanceMigrationStatus.DRAFT,
          sourceSystem: FINANCE_LEGACY_LEDGER_SOURCE,
          cutoverDate,
          sourceSnapshotHash: snapshot.sourceSnapshotHash,
          sourceRecordCount: snapshot.accountCount + snapshot.entryCount,
          openingBalanceBatchId: opening.id,
          notes: input.notes?.trim() || undefined,
        },
      });
      await this.audit(tx, businessId, created.id, FINANCE_MIGRATION_ACTIONS.CREATED, actor, null, this.snapshot(created), { legacyLedgerSnapshot: snapshot });
      return created;
    });
  }

  async validateMigration(
    businessId: string,
    migrationId: string,
    input: ValidateLegacyLedgerMigrationInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeMigrationBatch.findFirst({ where: { id: migrationId, businessId } });
      if (!current) throw new NotFoundException("Finance migration batch not found.");
      if (current.status !== FinanceMigrationStatus.DRAFT) throw new ConflictException("Only a DRAFT Finance migration batch can be validated.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Finance migration batch changed concurrently.");
      if (!current.openingBalanceBatchId) throw new ConflictException("Finance migration batch has no linked opening-balance batch.");
      const source = await this.buildLegacyLedgerSnapshot(tx, businessId);
      if (source.sourceSnapshotHash !== current.sourceSnapshotHash) {
        throw new ConflictException("Legacy Ledger financial snapshot changed after migration draft creation. Create a fresh migration draft from the current source evidence.");
      }
      const reconciliation = await this.buildReconciliation(tx, businessId, current.openingBalanceBatchId, source);
      if (!reconciliation.canValidate) {
        const problems = [
          reconciliation.missingLegacyAccountIds.length ? `${reconciliation.missingLegacyAccountIds.length} missing legacy balance account(s)` : "",
          reconciliation.duplicateLegacyAccountIds.length ? `${reconciliation.duplicateLegacyAccountIds.length} duplicate legacy account mapping(s)` : "",
          reconciliation.unexpectedLegacyAccountIds.length ? `${reconciliation.unexpectedLegacyAccountIds.length} unexpected legacy account mapping(s)` : "",
          reconciliation.amountMismatchLegacyAccountIds.length ? `${reconciliation.amountMismatchLegacyAccountIds.length} legacy amount mismatch(es)` : "",
          reconciliation.unresolvedAmbiguousLegacyAccountIds.length ? `${reconciliation.unresolvedAmbiguousLegacyAccountIds.length} ambiguous Staff/Owner/Other balance(s) without explicit resolution evidence` : "",
          reconciliation.differenceAmount !== "0.00" ? `reconciliation difference ${reconciliation.differenceAmount}` : "",
        ].filter(Boolean).join(", ");
        throw new ConflictException(`Legacy Ledger migration reconciliation is not clean: ${problems}.`);
      }
      const changed = await tx.financeMigrationBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceMigrationStatus.DRAFT, version: input.expectedVersion },
        data: {
          status: FinanceMigrationStatus.VALIDATED,
          reconciliationSnapshot: this.toJson(reconciliation),
          validationErrors: Prisma.DbNull,
          differenceAmount: new Prisma.Decimal(reconciliation.differenceAmount),
          validatedAt: new Date(),
          validatedById: actor.actorUserId,
          validatedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance migration batch changed concurrently.");
      const result = await tx.financeMigrationBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_MIGRATION_ACTIONS.VALIDATED, actor, this.snapshot(current), this.snapshot(result), { reconciliation });
      return result;
    });
  }

  async approve(
    businessId: string,
    migrationId: string,
    input: ApproveLegacyLedgerMigrationInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeMigrationBatch.findFirst({
        where: { id: migrationId, businessId },
        include: { openingBalanceBatch: true },
      });
      if (!current) throw new NotFoundException("Finance migration batch not found.");
      if (current.status !== FinanceMigrationStatus.VALIDATED) throw new ConflictException("Only a VALIDATED Finance migration batch can be approved.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Finance migration batch changed concurrently.");
      if (!current.openingBalanceBatch || current.openingBalanceBatch.status !== FinanceOpeningBalanceStatus.APPROVED) {
        throw new ConflictException("Approve the linked opening-balance batch before approving the legacy migration.");
      }
      const source = await this.buildLegacyLedgerSnapshot(tx, businessId);
      if (source.sourceSnapshotHash !== current.sourceSnapshotHash) throw new ConflictException("Legacy Ledger financial snapshot changed after validation. Recreate/revalidate the migration.");
      const changed = await tx.financeMigrationBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceMigrationStatus.VALIDATED, version: input.expectedVersion },
        data: {
          status: FinanceMigrationStatus.APPROVED,
          approvedAt: new Date(),
          approvedById: actor.actorUserId,
          approvedByName: actor.actorName,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance migration batch changed concurrently.");
      const result = await tx.financeMigrationBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_MIGRATION_ACTIONS.APPROVED, actor, this.snapshot(current), this.snapshot(result));
      return result;
    });
  }

  async post(
    businessId: string,
    migrationId: string,
    input: PostLegacyLedgerMigrationInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    this.expectedVersion(input.openingBalanceExpectedVersion);
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeMigrationBatch.findFirst({ where: { id: migrationId, businessId } });
      if (!current) throw new NotFoundException("Finance migration batch not found.");
      if (current.status === FinanceMigrationStatus.POSTED) return current;
      if (current.status !== FinanceMigrationStatus.APPROVED) throw new ConflictException("Only an APPROVED Finance migration batch can be posted.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Finance migration batch changed concurrently.");
      if (!current.openingBalanceBatchId) throw new ConflictException("Finance migration batch has no linked opening-balance batch.");
      const source = await this.buildLegacyLedgerSnapshot(tx, businessId);
      if (source.sourceSnapshotHash !== current.sourceSnapshotHash) throw new ConflictException("Legacy Ledger financial snapshot changed before posting. Posting is blocked.");
      const reconciliation = await this.buildReconciliation(tx, businessId, current.openingBalanceBatchId, source);
      if (!reconciliation.canValidate || reconciliation.differenceAmount !== "0.00") throw new ConflictException("Legacy Ledger migration reconciliation changed before posting.");
      const opening = await this.openingBalances.postApprovedInTransaction(
        tx,
        businessId,
        current.openingBalanceBatchId,
        input.openingBalanceExpectedVersion,
        actor,
        current.id,
      );
      const changed = await tx.financeMigrationBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceMigrationStatus.APPROVED, version: input.expectedVersion },
        data: {
          status: FinanceMigrationStatus.POSTED,
          postedAt: new Date(),
          postedById: actor.actorUserId,
          postedByName: actor.actorName,
          reconciliationSnapshot: this.toJson(reconciliation),
          differenceAmount: new Prisma.Decimal(0),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException("Finance migration batch changed concurrently during posting.");
      const result = await tx.financeMigrationBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_MIGRATION_ACTIONS.POSTED, actor, this.snapshot(current), this.snapshot(result), {
        openingBalanceBatchId: opening.id,
        reconciliation,
      });
      return result;
    });
  }

  async reverse(
    businessId: string,
    migrationId: string,
    input: ReverseLegacyLedgerMigrationInput,
    actor: FinanceOpeningBalanceActorContext = {},
  ) {
    this.expectedVersion(input.expectedVersion);
    this.expectedVersion(input.openingBalanceExpectedVersion);
    const reason = this.requiredText(input.reason || actor.reason || "", "Migration reversal reason", 500);
    const postingDate = this.date(input.postingDate, "postingDate");
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.financeMigrationBatch.findFirst({ where: { id: migrationId, businessId } });
      if (!current) throw new NotFoundException("Finance migration batch not found.");
      if (current.status !== FinanceMigrationStatus.POSTED) throw new ConflictException("Only a POSTED Finance migration batch can be reversed.");
      if (current.version !== input.expectedVersion) throw new ConflictException("Finance migration batch changed concurrently.");
      if (!current.openingBalanceBatchId) throw new ConflictException("Finance migration batch has no linked opening-balance batch.");
      const opening = await this.openingBalances.reversePostedInTransaction(
        tx,
        businessId,
        current.openingBalanceBatchId,
        input.openingBalanceExpectedVersion,
        postingDate,
        { ...actor, reason },
        current.id,
      );
      const changed = await tx.financeMigrationBatch.updateMany({
        where: { id: current.id, businessId, status: FinanceMigrationStatus.POSTED, version: input.expectedVersion },
        data: { status: FinanceMigrationStatus.REVERSED, notes: current.notes ? `${current.notes}\nReversal: ${reason}` : `Reversal: ${reason}`, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new ConflictException("Finance migration batch changed concurrently during reversal.");
      const result = await tx.financeMigrationBatch.findUniqueOrThrow({ where: { id: current.id } });
      await this.audit(tx, businessId, current.id, FINANCE_MIGRATION_ACTIONS.REVERSED, { ...actor, reason }, this.snapshot(current), this.snapshot(result), { openingBalanceBatchId: opening.id });
      return result;
    });
  }

  private async buildLegacyLedgerSnapshot(tx: Prisma.TransactionClient, businessId: string): Promise<LegacyLedgerFinancialSnapshot> {
    const accounts = await tx.ledgerAccount.findMany({
      where: { businessId },
      orderBy: { id: "asc" },
      select: { id: true, type: true, status: true, code: true, openingBalance: true, currentBalance: true, updatedAt: true },
    });
    const entryAggregate = await tx.ledgerEntry.aggregate({
      where: { businessId },
      _count: { _all: true },
      _sum: { debitAmount: true, creditAmount: true },
      _max: { createdAt: true },
    });
    const voidedEntryCount = await tx.ledgerEntry.count({ where: { businessId, isVoided: true } });
    const outstanding: Record<LedgerAccountType, Prisma.Decimal> = {
      Customer: new Prisma.Decimal(0), Supplier: new Prisma.Decimal(0), Staff: new Prisma.Decimal(0), Owner: new Prisma.Decimal(0), Other: new Prisma.Decimal(0),
    };
    const positiveCount: Record<LedgerAccountType, number> = { Customer: 0, Supplier: 0, Staff: 0, Owner: 0, Other: 0 };
    for (const account of accounts) {
      const balance = account.currentBalance.greaterThan(0) ? account.currentBalance : new Prisma.Decimal(0);
      outstanding[account.type] = outstanding[account.type].add(balance);
      if (balance.greaterThan(0)) positiveCount[account.type] += 1;
    }
    const financialAccountEvidence = accounts.map((account) => ({
      id: account.id,
      type: account.type,
      status: account.status,
      code: account.code,
      openingBalance: account.openingBalance.toFixed(2),
      currentBalance: account.currentBalance.toFixed(2),
      updatedAt: account.updatedAt.toISOString(),
    }));
    const hashPayload = {
      version: 1,
      businessId,
      accounts: financialAccountEvidence,
      entryCount: entryAggregate._count._all,
      voidedEntryCount,
      totalEntryDebits: (entryAggregate._sum.debitAmount ?? new Prisma.Decimal(0)).toFixed(2),
      totalEntryCredits: (entryAggregate._sum.creditAmount ?? new Prisma.Decimal(0)).toFixed(2),
      latestEntryAt: entryAggregate._max.createdAt?.toISOString() ?? null,
    };
    const sourceSnapshotHash = createHash("sha256").update(JSON.stringify(hashPayload)).digest("hex");
    return {
      generatedAt: new Date().toISOString(),
      accountCount: accounts.length,
      entryCount: entryAggregate._count._all,
      voidedEntryCount,
      totalEntryDebits: (entryAggregate._sum.debitAmount ?? new Prisma.Decimal(0)).toFixed(2),
      totalEntryCredits: (entryAggregate._sum.creditAmount ?? new Prisma.Decimal(0)).toFixed(2),
      latestEntryAt: entryAggregate._max.createdAt?.toISOString(),
      outstandingByType: {
        Customer: outstanding.Customer.toFixed(2), Supplier: outstanding.Supplier.toFixed(2), Staff: outstanding.Staff.toFixed(2), Owner: outstanding.Owner.toFixed(2), Other: outstanding.Other.toFixed(2),
      },
      positiveBalanceAccountCountByType: positiveCount,
      sourceSnapshotHash,
    };
  }

  private async buildReconciliation(
    tx: Prisma.TransactionClient,
    businessId: string,
    openingBalanceBatchId: string,
    source: LegacyLedgerFinancialSnapshot,
  ): Promise<LegacyLedgerReconciliationSnapshot> {
    const opening = await tx.financeOpeningBalanceBatch.findFirst({
      where: { id: openingBalanceBatchId, businessId },
      include: { lines: true },
    });
    if (!opening) throw new NotFoundException("Linked Finance opening-balance batch not found.");
    const outstandingAccounts = await tx.ledgerAccount.findMany({
      where: { businessId, currentBalance: { gt: 0 } },
      select: { id: true, type: true, currentBalance: true },
    });
    const roleMaps = await tx.financeAccountRoleMap.findMany({
      where: { businessId, roleKey: { in: [FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL, FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL] }, isActive: true },
      select: { roleKey: true, accountId: true },
    });
    const arAccountId = roleMaps.find((role) => role.roleKey === FINANCE_ACCOUNT_ROLES.ACCOUNTS_RECEIVABLE_CONTROL)?.accountId;
    const apAccountId = roleMaps.find((role) => role.roleKey === FINANCE_ACCOUNT_ROLES.ACCOUNTS_PAYABLE_CONTROL)?.accountId;
    if (!arAccountId || !apAccountId) throw new ConflictException("Active AR/AP control account role mappings are required before legacy reconciliation.");

    const linked = new Map<string, Array<any>>();
    for (const line of opening.lines) {
      if (!line.legacyLedgerAccountId) continue;
      const list = linked.get(line.legacyLedgerAccountId) ?? [];
      list.push(line);
      linked.set(line.legacyLedgerAccountId, list);
    }
    const requiredIds = new Set(outstandingAccounts.map((a) => a.id));
    const missing = outstandingAccounts.filter((a) => !linked.has(a.id)).map((a) => a.id);
    const duplicates = [...linked.entries()].filter(([id, lines]) => requiredIds.has(id) && lines.length !== 1).map(([id]) => id);
    const unexpected = [...linked.keys()].filter((id) => !requiredIds.has(id));
    const amountMismatch: string[] = [];
    const unresolvedAmbiguous: string[] = [];
    let arTotal = new Prisma.Decimal(0);
    let apTotal = new Prisma.Decimal(0);

    for (const account of outstandingAccounts) {
      const lines = linked.get(account.id) ?? [];
      if (lines.length !== 1) continue;
      const line = lines[0];
      const lineAmount = line.debitAmount.greaterThan(0) ? line.debitAmount : line.creditAmount;
      if (!lineAmount.equals(account.currentBalance)) amountMismatch.push(account.id);
      if (account.type === LedgerAccountType.Customer) {
        if (line.accountId !== arAccountId || !line.debitAmount.equals(account.currentBalance) || !line.creditAmount.equals(0)) amountMismatch.push(account.id);
        arTotal = arTotal.add(line.debitAmount);
      } else if (account.type === LedgerAccountType.Supplier) {
        if (line.accountId !== apAccountId || !line.creditAmount.equals(account.currentBalance) || !line.debitAmount.equals(0)) amountMismatch.push(account.id);
        apTotal = apTotal.add(line.creditAmount);
      } else {
        const metadata = line.metadata as any;
        const resolution = typeof metadata?.legacyMigrationResolution === "string" ? metadata.legacyMigrationResolution.trim() : "";
        if (resolution.length < 10) unresolvedAmbiguous.push(account.id);
      }
    }

    const expectedAr = new Prisma.Decimal(source.outstandingByType.Customer);
    const expectedAp = new Prisma.Decimal(source.outstandingByType.Supplier);
    const uniqueMismatch = [...new Set(amountMismatch)];
    const difference = arTotal.sub(expectedAr).abs().add(apTotal.sub(expectedAp).abs());
    const canValidate =
      (opening.status === FinanceOpeningBalanceStatus.VALIDATED || opening.status === FinanceOpeningBalanceStatus.APPROVED) &&
      opening.totalDebit.equals(opening.totalCredit) &&
      opening.totalDebit.greaterThan(0) &&
      missing.length === 0 && duplicates.length === 0 && unexpected.length === 0 && uniqueMismatch.length === 0 && unresolvedAmbiguous.length === 0 && difference.equals(0);

    return {
      sourceSnapshotHash: source.sourceSnapshotHash,
      sourceRecordCount: source.accountCount + source.entryCount,
      openingBalanceBatchId: opening.id,
      openingBalanceStatus: opening.status,
      openingTotalDebit: opening.totalDebit.toFixed(2),
      openingTotalCredit: opening.totalCredit.toFixed(2),
      legacyOutstandingByType: source.outstandingByType,
      linkedLegacyAccountCount: linked.size,
      requiredLegacyAccountCount: outstandingAccounts.length,
      missingLegacyAccountIds: missing,
      duplicateLegacyAccountIds: duplicates,
      unexpectedLegacyAccountIds: unexpected,
      amountMismatchLegacyAccountIds: uniqueMismatch,
      arControlTotal: arTotal.toFixed(2),
      apControlTotal: apTotal.toFixed(2),
      expectedArControlTotal: expectedAr.toFixed(2),
      expectedApControlTotal: expectedAp.toFixed(2),
      ambiguousLegacyResolutionCount: outstandingAccounts.filter((a) => a.type !== LedgerAccountType.Customer && a.type !== LedgerAccountType.Supplier).length,
      unresolvedAmbiguousLegacyAccountIds: unresolvedAmbiguous,
      differenceAmount: difference.toFixed(2),
      canValidate,
    };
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
      sourceSystem: value.sourceSystem,
      cutoverDate: value.cutoverDate,
      sourceSnapshotHash: value.sourceSnapshotHash,
      sourceRecordCount: value.sourceRecordCount,
      openingBalanceBatchId: value.openingBalanceBatchId,
      differenceAmount: value.differenceAmount?.toString?.() ?? value.differenceAmount,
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
        entityType: "FINANCE_MIGRATION",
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
