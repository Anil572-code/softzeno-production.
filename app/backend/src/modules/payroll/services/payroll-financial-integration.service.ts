import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AccountingEventStatus,
  FinanceBankMovementStatus,
  FinanceBankMovementType,
  LedgerAccountStatus,
  LedgerAccountType,
  PartyLedgerIdentityType,
  PayrollEmployeeBalanceMovementStatus,
  PayrollEmployeeBalanceMovementType,
  PayrollLedgerRecoveryStatus,
  PayrollStandaloneSettlementStatus,
  PlatformModuleKey,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { AccountingEventV1 } from '../../finance/contracts/accounting-event-v1.contract';
import { AccountingEventGateway } from '../../finance/services/accounting-event-gateway.service';
import { AccountingEventIdentityService } from '../../finance/services/accounting-event-identity.service';
import { FinancePostingService } from '../../finance/services/finance-posting.service';
import { LedgerService } from '../../ledger/services/ledger.service';
import { PartyLedgerAuthorityService } from '../../ledger/services/party-ledger-authority.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import {
  CreatePayrollLedgerRecoveryDto,
  LinkEmployeeFinancialAccountDto,
  ReversePayrollLedgerRecoveryDto,
  UnlinkEmployeeFinancialAccountDto,
} from '../dto/payroll-financial.dto';

export type PayrollFinancialActor = {
  userId: string;
  role: string;
  businessId: string;
  name?: string;
};

const ACTIVE_RECOVERY_STATUSES = [
  PayrollLedgerRecoveryStatus.PENDING,
  PayrollLedgerRecoveryStatus.POSTED,
  PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
  PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
];

@Injectable()
export class PayrollFinancialIntegrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermission: StaffPermissionService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
    private readonly partyLedger: PartyLedgerAuthorityService,
    private readonly ledger: LedgerService,
    private readonly accountingGateway: AccountingEventGateway,
    private readonly accountingIdentity: AccountingEventIdentityService,
    private readonly financePosting: FinancePostingService,
  ) {}

  private clean(value: unknown, label: string, max = 500) {
    const result = String(value ?? '').trim();
    if (!result) throw new BadRequestException(`${label} is required`);
    return result.slice(0, max);
  }

  private amount(value: unknown) {
    let result: Prisma.Decimal;
    try {
      result = new Prisma.Decimal(String(value ?? '0')).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    } catch {
      throw new BadRequestException('Recovery amount is invalid');
    }
    if (!result.greaterThan(0)) throw new BadRequestException('Recovery amount must be greater than zero');
    return result;
  }

  private date(value: unknown) {
    const result = new Date(String(value ?? ''));
    if (Number.isNaN(result.getTime())) throw new BadRequestException('Posting date is invalid');
    return result;
  }

  private dateKey(value: Date) { return value.toISOString().slice(0, 10); }

  private async lock(tx: Prisma.TransactionClient, key: string) {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
  }

  private async assertModules(actor: PayrollFinancialActor, outletId: string | null | undefined, options: { ledger?: boolean; finance?: boolean } = {}) {
    await this.subscriptionPolicy.assertModuleOperationalAccess(actor.businessId, PlatformModuleKey.STAFF_ROLES, outletId ?? null);
    if (options.ledger) await this.subscriptionPolicy.assertModuleOperationalAccess(actor.businessId, PlatformModuleKey.LEDGER, outletId ?? null);
    if (options.finance) await this.subscriptionPolicy.assertModuleOperationalAccess(actor.businessId, PlatformModuleKey.FINANCE_CORE, outletId ?? null);
  }

  private async requirePermission(actor: PayrollFinancialActor, permission: string, outletId?: string | null) {
    await this.staffPermission.require(actor, permission, actor.businessId, outletId ?? undefined);
  }

  private async employee(actor: PayrollFinancialActor, employeeId: string) {
    const employee = await this.prisma.workforceEmployee.findFirst({ where: { id: employeeId, businessId: actor.businessId } });
    if (!employee) throw new NotFoundException('Workforce employee not found');
    return employee;
  }

  async ledgerCandidates(actor: PayrollFinancialActor, searchValue?: string, employeeId?: string) {
    const employee = employeeId ? await this.employee(actor, employeeId) : null;
    await this.assertModules(actor, employee?.primaryOutletId, { ledger: true });
    await this.requirePermission(actor, 'workforce.financialLink.view', employee?.primaryOutletId);
    const search = String(searchValue ?? '').trim();
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: {
        businessId: actor.businessId,
        type: LedgerAccountType.Staff,
        status: LedgerAccountStatus.Active,
        ...(search ? { OR: [
          { code: { contains: search, mode: 'insensitive' } },
          { name: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ] } : {}),
      },
      include: { partyIdentity: true },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      take: 60,
    });
    return accounts.filter((account) => !account.partyIdentity || (
      employeeId &&
      account.partyIdentity.identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE &&
      account.partyIdentity.sourceEntityId === employeeId
    )).map((account) => ({
      id: account.id,
      code: account.code,
      name: account.name,
      phone: account.phone,
      email: account.email,
      address: account.address,
      status: account.status,
      currentBalance: account.currentBalance.toFixed(2),
      creditLimit: account.creditLimit.toFixed(2),
      linkedEmployeeId: account.partyIdentity?.identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE ? account.partyIdentity.sourceEntityId : null,
      linkVersion: account.partyIdentity?.version ?? null,
    }));
  }

  async employeeFinancialLink(actor: PayrollFinancialActor, employeeId: string) {
    const employee = await this.employee(actor, employeeId);
    await this.assertModules(actor, employee.primaryOutletId, { ledger: true });
    await this.requirePermission(actor, 'workforce.financialLink.view', employee.primaryOutletId);
    const link = await this.prisma.partyLedgerIdentityLink.findFirst({
      where: { businessId: actor.businessId, identityType: PartyLedgerIdentityType.WORKFORCE_EMPLOYEE, sourceEntityId: employee.id },
    });
    const account = link ? await this.prisma.ledgerAccount.findFirst({ where: { id: link.ledgerAccountId, businessId: actor.businessId } }) : null;
    return {
      employee: { id: employee.id, employeeNumber: employee.employeeNumber, fullName: employee.fullName, phone: employee.phone, email: employee.email, status: employee.status },
      link: link ? { id: link.id, ledgerAccountId: link.ledgerAccountId, identityType: link.identityType, sourceEntityId: link.sourceEntityId, version: link.version, linkReason: link.linkReason, linkedByUserId: link.linkedByUserId, linkedByName: link.linkedByName, createdAt: link.createdAt, updatedAt: link.updatedAt } : null,
      account: account ? { id: account.id, code: account.code, name: account.name, phone: account.phone, email: account.email, type: account.type, status: account.status, currentBalance: account.currentBalance.toFixed(2), creditLimit: account.creditLimit.toFixed(2) } : null,
      semantics: { positiveBalanceLabel: 'Employee owes business', employeeRecordMergedWithLedger: false, linkOptional: true },
    };
  }

  async linkEmployee(actor: PayrollFinancialActor, employeeId: string, dto: LinkEmployeeFinancialAccountDto) {
    const employee = await this.employee(actor, employeeId);
    await this.assertModules(actor, employee.primaryOutletId, { ledger: true });
    await this.requirePermission(actor, 'workforce.financialLink.manage', employee.primaryOutletId);
    const reason = this.clean(dto.reason, 'Link reason');
    const account = await this.prisma.ledgerAccount.findFirst({
      where: { id: this.clean(dto.ledgerAccountId, 'Ledger account', 160), businessId: actor.businessId, type: LedgerAccountType.Staff, status: LedgerAccountStatus.Active },
      include: { partyIdentity: true },
    });
    if (!account) throw new NotFoundException('Active Staff Ledger account was not found');
    if (account.partyIdentity && !(account.partyIdentity.identityType === PartyLedgerIdentityType.WORKFORCE_EMPLOYEE && account.partyIdentity.sourceEntityId === employee.id)) {
      throw new ConflictException('This Staff Ledger account is already linked to another canonical identity.');
    }
    const result = await this.partyLedger.linkIdentity(actor.businessId, account.id, {
      identityType: 'WORKFORCE_EMPLOYEE', sourceEntityId: employee.id, reason, expectedVersion: dto.expectedVersion,
    }, { userId: actor.userId, name: actor.name || actor.role });
    await this.prisma.workforceAuditEvent.create({ data: {
      id: randomUUID(), businessId: actor.businessId, entityType: 'EMPLOYEE_FINANCIAL_LINK', entityId: employee.id,
      action: 'WORKFORCE_EMPLOYEE_LEDGER_LINKED', actorUserId: actor.userId, reason,
      nextState: { ledgerAccountId: account.id, ledgerCode: account.code, ledgerName: account.name, canonicalLinkAuthority: 'PartyLedgerIdentityLink' } as Prisma.InputJsonValue,
      metadata: { integrationOptional: true, employeeRecordMergedWithLedger: false } as Prisma.InputJsonValue,
    }});
    return { result, link: await this.employeeFinancialLink(actor, employee.id) };
  }

  async unlinkEmployee(actor: PayrollFinancialActor, employeeId: string, dto: UnlinkEmployeeFinancialAccountDto) {
    const employee = await this.employee(actor, employeeId);
    await this.assertModules(actor, employee.primaryOutletId, { ledger: true });
    await this.requirePermission(actor, 'workforce.financialLink.manage', employee.primaryOutletId);
    const reason = this.clean(dto.reason, 'Unlink reason');
    const current = await this.prisma.partyLedgerIdentityLink.findFirst({ where: { businessId: actor.businessId, identityType: PartyLedgerIdentityType.WORKFORCE_EMPLOYEE, sourceEntityId: employee.id } });
    if (!current) throw new NotFoundException('Employee does not have a linked Staff Ledger account');
    if (current.version !== dto.expectedVersion) throw new ConflictException('Employee financial link changed. Refresh and retry.');
    const inFlight = await this.prisma.payrollEmployeeLedgerRecovery.count({ where: { businessId: actor.businessId, employeeId: employee.id, ledgerAccountId: current.ledgerAccountId, status: { in: [PayrollLedgerRecoveryStatus.PENDING, PayrollLedgerRecoveryStatus.REVERSAL_PENDING, PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED] } } });
    if (inFlight > 0) throw new ConflictException('This link has an in-flight salary recovery. Resolve it before unlinking.');
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, `employee-financial-link:${actor.businessId}:${employee.id}`);
      const deleted = await tx.partyLedgerIdentityLink.deleteMany({ where: { id: current.id, businessId: actor.businessId, version: current.version } });
      if (deleted.count !== 1) throw new ConflictException('Employee financial link changed during unlink. Refresh and retry.');
      await tx.partyLedgerAuditEvent.create({ data: {
        businessId: actor.businessId, ledgerAccountId: current.ledgerAccountId, action: 'CANONICAL_IDENTITY_UNLINKED', actorUserId: actor.userId, actorName: actor.name || actor.role, reason,
        beforeState: { identityType: current.identityType, sourceEntityId: current.sourceEntityId, version: current.version } as Prisma.InputJsonValue,
        afterState: { linked: false, ledgerAccountIndependent: true } as Prisma.InputJsonValue,
        metadata: { historicalFinancialEventsPreserved: true, source: 'STAFF_PAYROLL_COMP_B3' } as Prisma.InputJsonValue,
      }});
      await tx.workforceAuditEvent.create({ data: {
        id: randomUUID(), businessId: actor.businessId, entityType: 'EMPLOYEE_FINANCIAL_LINK', entityId: employee.id,
        action: 'WORKFORCE_EMPLOYEE_LEDGER_UNLINKED', actorUserId: actor.userId, reason,
        previousState: { ledgerAccountId: current.ledgerAccountId, version: current.version } as Prisma.InputJsonValue,
        nextState: { linked: false } as Prisma.InputJsonValue,
        metadata: { ledgerHistoryPreserved: true, payrollHistoryPreserved: true } as Prisma.InputJsonValue,
      }});
    });
    return { employeeId: employee.id, linked: false };
  }

  async listRecoveries(actor: PayrollFinancialActor, payrollRunId: string) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: payrollRunId, businessId: actor.businessId } });
    if (!run) throw new NotFoundException('Payroll run not found');
    // Historical recovery evidence remains readable even after optional
    // Ledger/Finance capabilities are later disabled.
    await this.assertModules(actor, run.outletId);
    await this.requirePermission(actor, 'payroll.employeeBalance.view', run.outletId);
    const rows = await this.prisma.payrollEmployeeLedgerRecovery.findMany({ where: { businessId: actor.businessId, payrollRunId: run.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return rows.map((row) => this.serializeRecovery(row));
  }

  private serializeRecovery(row: any) {
    return {
      id: row.id, recoveryNumber: row.recoveryNumber, payrollRunId: row.payrollRunId, payrollRunEmployeeId: row.payrollRunEmployeeId,
      employeeId: row.employeeId, employeeNumber: row.employeeNumberSnapshot, employeeName: row.employeeNameSnapshot,
      ledgerAccountId: row.ledgerAccountId, ledgerCode: row.ledgerAccountCodeSnapshot, ledgerName: row.ledgerAccountNameSnapshot,
      status: row.status, amount: new Prisma.Decimal(row.amount).toFixed(2), currency: row.currency, postingDate: row.postingDate,
      reason: row.reason, version: row.version, accountingEventId: row.accountingEventId, financeJournalId: row.financeJournalId,
      reversalAccountingEventId: row.reversalAccountingEventId, reversalFinanceJournalId: row.reversalFinanceJournalId,
      failureMessage: row.failureMessage, reversalReason: row.reversalReason, reversedAt: row.reversedAt, createdAt: row.createdAt,
    };
  }

  async createRecovery(actor: PayrollFinancialActor, payrollRunId: string, dto: CreatePayrollLedgerRecoveryDto) {
    const requestedAmount = this.amount(dto.amount);
    const postingDate = this.date(dto.postingDate);
    const reason = this.clean(dto.reason, 'Recovery reason');
    const idempotencyKey = this.clean(dto.idempotencyKey, 'Idempotency key', 120);

    const committed = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, `payroll-ledger-recovery:${actor.businessId}:${payrollRunId}`);
      const existing = await tx.payrollEmployeeLedgerRecovery.findFirst({ where: { businessId: actor.businessId, idempotencyKey } });
      if (existing) {
        if (existing.payrollRunId !== payrollRunId || existing.payrollRunEmployeeId !== dto.payrollRunEmployeeId || !new Prisma.Decimal(existing.amount).equals(requestedAmount)) {
          throw new ConflictException('Salary recovery idempotency key is already used by different evidence.');
        }
        return existing;
      }

      const run = await tx.payrollRun.findFirst({ where: { id: payrollRunId, businessId: actor.businessId } });
      if (!run) throw new NotFoundException('Payroll run not found');
      const outletId = String(run.outletId ?? '').trim();
      if (!outletId) {
        throw new ConflictException(
          'Employee Balance Recovery requires an outlet-owned payroll run.',
        );
      }
      await this.assertModules(actor, outletId, { ledger: true, finance: true });
      await this.requirePermission(actor, 'payroll.employeeBalance.recover', outletId);
      if (String(run.status) !== 'APPROVED') throw new ConflictException(`Employee Balance Recovery requires APPROVED payroll (current: ${run.status}).`);

      const handoff = await tx.payrollFinanceHandoff.findFirst({ where: { businessId: actor.businessId, payrollRunId: run.id }, select: { status: true } });
      if (!handoff || String(handoff.status) !== 'POSTED') throw new ConflictException('Payroll accrual must be POSTED to Finance before Employee Balance Recovery.');

      const [activeBankSettlements, activeStandaloneSettlements] = await Promise.all([
        tx.financeBankMovement.count({ where: {
          businessId: actor.businessId, sourcePayrollRunId: run.id, type: FinanceBankMovementType.PAYROLL_PAYMENT, reversalOfId: null,
          status: { in: [FinanceBankMovementStatus.PENDING, FinanceBankMovementStatus.POSTED] },
        }}),
        tx.payrollStandaloneSettlement.count({ where: {
          businessId: actor.businessId, payrollRunId: run.id, reversalOfId: null,
          status: PayrollStandaloneSettlementStatus.POSTED,
        }}),
      ]);
      if (activeBankSettlements + activeStandaloneSettlements > 0) {
        throw new ConflictException('Employee Balance Recovery must be applied before salary settlement. Reverse active salary settlement first.');
      }

      const activeNativeRecoveries =
        await tx.payrollEmployeeBalanceMovement.count({
          where: {
            businessId: actor.businessId,
            payrollRunId: run.id,
            type:
              PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
            status:
              PayrollEmployeeBalanceMovementStatus.POSTED,
            reversalOfId: null,
          },
        });

      if (activeNativeRecoveries > 0) {
        throw new ConflictException(
          'This payroll already contains native Staff & Payroll Employee Balance Recovery evidence. Reverse or migrate native recovery history before using Ledger recovery.',
        );
      }

      const runEmployee = await tx.payrollRunEmployee.findFirst({ where: { id: dto.payrollRunEmployeeId, businessId: actor.businessId, payrollRunId: run.id } });
      if (!runEmployee) throw new NotFoundException('Payroll employee line was not found in this run');
      const employee = await tx.workforceEmployee.findFirst({ where: { id: runEmployee.employeeId, businessId: actor.businessId } });
      if (!employee) throw new NotFoundException('Workforce employee not found');
      const link = await tx.partyLedgerIdentityLink.findFirst({ where: { businessId: actor.businessId, identityType: PartyLedgerIdentityType.WORKFORCE_EMPLOYEE, sourceEntityId: employee.id } });
      if (!link) throw new ConflictException('Link this employee to an existing active Staff Ledger account before using Employee Balance Recovery.');
      const account = await tx.ledgerAccount.findFirst({ where: { id: link.ledgerAccountId, businessId: actor.businessId, type: LedgerAccountType.Staff, status: LedgerAccountStatus.Active } });
      if (!account) throw new ConflictException('Linked Staff Ledger account is not active.');

      const [runCommitted, employeeCommitted] = await Promise.all([
        tx.payrollEmployeeLedgerRecovery.aggregate({ where: { businessId: actor.businessId, payrollRunId: run.id, status: { in: ACTIVE_RECOVERY_STATUSES } }, _sum: { amount: true } }),
        tx.payrollEmployeeLedgerRecovery.aggregate({ where: { businessId: actor.businessId, payrollRunEmployeeId: runEmployee.id, status: { in: ACTIVE_RECOVERY_STATUSES } }, _sum: { amount: true } }),
      ]);
      const runNet = new Prisma.Decimal(run.netPayTotal).toDecimalPlaces(2);
      const runRecovered = new Prisma.Decimal(runCommitted._sum.amount ?? 0).toDecimalPlaces(2);
      const runAvailable = runNet.minus(runRecovered).toDecimalPlaces(2);
      if (requestedAmount.greaterThan(runAvailable)) throw new ConflictException(`Employee Balance Recovery exceeds remaining Salary Payable. Remaining=${runAvailable.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`);

      const employeeNet = new Prisma.Decimal(runEmployee.netPay).toDecimalPlaces(2);
      const employeeRecovered = new Prisma.Decimal(employeeCommitted._sum.amount ?? 0).toDecimalPlaces(2);
      const employeeAvailable = employeeNet.minus(employeeRecovered).toDecimalPlaces(2);
      if (requestedAmount.greaterThan(employeeAvailable)) throw new ConflictException(`Recovery exceeds this employee's remaining net salary entitlement. Remaining=${employeeAvailable.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`);

      const outletLedgerState = await tx.ledgerAccountOutletState.findUnique({
        where: {
          businessId_outletId_accountId: {
            businessId: actor.businessId,
            outletId,
            accountId: account.id,
          },
        },
        select: { currentBalance: true },
      });
      const ledgerBalance = new Prisma.Decimal(
        outletLedgerState?.currentBalance ?? 0,
      ).toDecimalPlaces(2);
      if (!ledgerBalance.greaterThan(0)) {
        throw new ConflictException(
          'Linked Staff Ledger has no employee receivable in this payroll outlet to recover.',
        );
      }
      if (requestedAmount.greaterThan(ledgerBalance)) {
        throw new ConflictException(
          `Recovery exceeds employee receivable for this payroll outlet. Employee owes outlet=${ledgerBalance.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`,
        );
      }

      const recoveryId = randomUUID();
      const recoveryNumber = `ELR-${this.dateKey(postingDate).replaceAll('-', '')}-${randomUUID().slice(0, 8).toUpperCase()}`;
      const recovery = await tx.payrollEmployeeLedgerRecovery.create({ data: {
        id: recoveryId, businessId: actor.businessId, payrollRunId: run.id, payrollRunEmployeeId: runEmployee.id, employeeId: employee.id,
        ledgerAccountId: account.id, identityLinkIdSnapshot: link.id, identityLinkVersionSnapshot: link.version, recoveryNumber,
        currency: run.currency, amount: requestedAmount, employeeNetPaySnapshot: employeeNet, ledgerBalanceBeforeSnapshot: ledgerBalance,
        runAvailableBeforeSnapshot: runAvailable, postingDate, reason, idempotencyKey,
        employeeNumberSnapshot: runEmployee.employeeNumber, employeeNameSnapshot: runEmployee.employeeName,
        ledgerAccountCodeSnapshot: account.code, ledgerAccountNameSnapshot: account.name, createdByUserId: actor.userId,
      }});
      const ledgerEvidence = await this.ledger.recordPayrollEmployeeRecovery(tx, {
        businessId: actor.businessId,
        outletId,
        accountId: account.id,
        recoveryId: recovery.id,
        recoveryNumber: recovery.recoveryNumber,
        payrollRunNumber: run.runNumber,
        amount: requestedAmount.toNumber(),
        reason,
        actorUserId: actor.userId,
        actorName: actor.name || actor.role,
      });
      await tx.payrollEmployeeLedgerRecovery.update({
        where: { id: recovery.id },
        data: {
          ledgerEntryId: ledgerEvidence.entryId,
          ledgerBalanceBeforeSnapshot: new Prisma.Decimal(ledgerEvidence.balanceBefore),
        },
      });
      await tx.payrollAuditEvent.create({ data: {
        id: randomUUID(), businessId: actor.businessId, entityType: 'PAYROLL_LEDGER_RECOVERY', entityId: recovery.id, action: 'PAYROLL_LEDGER_RECOVERY_PENDING', actorUserId: actor.userId, reason,
        nextState: { recoveryNumber: recovery.recoveryNumber, employeeId: employee.id, ledgerAccountId: account.id, amount: requestedAmount.toFixed(2) } as Prisma.InputJsonValue,
        metadata: { payrollRunId: run.id, payrollRunEmployeeId: runEmployee.id, ledgerEntryId: ledgerEvidence.entryId, ledgerAuthority: 'LEDGER_SERVICE', payrollCalculationChanged: false } as Prisma.InputJsonValue,
      }});
      return { ...recovery, ledgerEntryId: ledgerEvidence.entryId, ledgerBalanceBeforeSnapshot: new Prisma.Decimal(ledgerEvidence.balanceBefore) };
    });

    if (committed.status === PayrollLedgerRecoveryStatus.POSTED) return this.listRecoveries(actor, payrollRunId);
    if (committed.status !== PayrollLedgerRecoveryStatus.PENDING) throw new ConflictException(`Salary recovery is ${committed.status} and cannot be posted again.`);

    try {
      const posted = await this.postRecoveryFinance(actor, committed.id);
      const updated = await this.prisma.payrollEmployeeLedgerRecovery.updateMany({ where: { id: committed.id, businessId: actor.businessId, status: PayrollLedgerRecoveryStatus.PENDING }, data: {
        status: PayrollLedgerRecoveryStatus.POSTED, accountingEventId: posted.accountingEventId, financeJournalId: posted.journalId, failureMessage: null, version: { increment: 1 },
      }});
      if (updated.count !== 1) throw new ConflictException('Salary recovery changed after Finance posting; reconciliation is required.');
      await this.prisma.payrollAuditEvent.create({ data: {
        id: randomUUID(), businessId: actor.businessId, entityType: 'PAYROLL_LEDGER_RECOVERY', entityId: committed.id, action: 'PAYROLL_LEDGER_RECOVERY_POSTED', actorUserId: actor.userId, reason,
        metadata: { payrollRunId, amount: new Prisma.Decimal(committed.amount).toFixed(2), accountingEventId: posted.accountingEventId, financeJournalId: posted.journalId } as Prisma.InputJsonValue,
      }});
    } catch (error) {
      await this.compensateFailedRecovery(actor, committed.id, error instanceof Error ? error.message : String(error));
      throw error;
    }
    return this.listRecoveries(actor, payrollRunId);
  }

  private async postRecoveryFinance(actor: PayrollFinancialActor, recoveryId: string) {
    const recovery = await this.prisma.payrollEmployeeLedgerRecovery.findFirst({ where: { id: recoveryId, businessId: actor.businessId } });
    if (!recovery) throw new NotFoundException('Salary recovery not found');
    const run = await this.prisma.payrollRun.findFirst({ where: { id: recovery.payrollRunId, businessId: actor.businessId } });
    if (!run) throw new NotFoundException('Payroll run not found');
    const source = { module: 'PAYROLL' as const, documentType: 'PAYROLL_LEDGER_RECOVERY', documentId: recovery.id, documentNumber: recovery.recoveryNumber, sourceRevision: 1 };
    const event: AccountingEventV1 = {
      schemaVersion: '1.0', eventId: `PLR:${recovery.id}`, businessId: actor.businessId,
      idempotencyKey: this.accountingIdentity.buildIdempotencyKey({ businessId: actor.businessId, eventType: 'PAYROLL_LEDGER_RECOVERY_POSTED', source }),
      eventType: 'PAYROLL_LEDGER_RECOVERY_POSTED', source,
      dates: { businessDate: this.dateKey(recovery.postingDate), postingDate: this.dateKey(recovery.postingDate), occurredAt: recovery.createdAt.toISOString() },
      currency: recovery.currency, dimensions: { outletId: run.outletId ?? undefined },
      counterparty: { kind: 'STAFF', sourceEntityId: recovery.employeeId, legacyLedgerAccountId: recovery.ledgerAccountId, nameSnapshot: recovery.employeeNameSnapshot },
      totals: { grossAmount: recovery.amount.toFixed(2) }, components: [{ code: 'EMPLOYEE_RECEIVABLE_RECOVERY', amount: recovery.amount.toFixed(2) }],
      metadataSnapshot: { recoveryId: recovery.id, recoveryNumber: recovery.recoveryNumber, payrollRunId: recovery.payrollRunId, payrollRunEmployeeId: recovery.payrollRunEmployeeId, settlementClassification: 'EMPLOYEE_BALANCE_RECOVERY', payrollCalculationChanged: false },
    };
    const accepted = await this.accountingGateway.accept(event, { actorUserId: actor.userId, actorName: actor.name || actor.role, reason: recovery.reason });
    const result = await this.financePosting.postAccountingEventWithFailureCapture(actor.businessId, accepted.recordId, { actorUserId: actor.userId, actorName: actor.name || actor.role, reason: recovery.reason });
    return { accountingEventId: accepted.recordId, journalId: result.journalId };
  }

  private async compensateFailedRecovery(actor: PayrollFinancialActor, recoveryId: string, message: string) {
    const recovery = await this.prisma.payrollEmployeeLedgerRecovery.findFirst({ where: { id: recoveryId, businessId: actor.businessId } });
    if (!recovery || recovery.status !== PayrollLedgerRecoveryStatus.PENDING) return;
    const event = await this.prisma.accountingEvent.findFirst({ where: { businessId: actor.businessId, eventType: 'PAYROLL_LEDGER_RECOVERY_POSTED', sourceDocumentId: recovery.id }, include: { journal: true } });
    if (event?.status === AccountingEventStatus.POSTED && event.journal) {
      await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: { status: PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED, accountingEventId: event.id, financeJournalId: event.journal.id, failureMessage: message.slice(0, 2000), version: { increment: 1 } } });
      return;
    }
    if (!recovery.ledgerEntryId) {
      await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: { status: PayrollLedgerRecoveryStatus.FAILED, failureMessage: message.slice(0, 2000), version: { increment: 1 } } });
      return;
    }
    try {
      const run = await this.prisma.payrollRun.findFirst({
        where: {
          id: recovery.payrollRunId,
          businessId: actor.businessId,
        },
        select: { outletId: true },
      });
      const outletId = String(run?.outletId ?? '').trim();
      if (!outletId) {
        throw new ConflictException(
          'Salary recovery compensation is missing payroll outlet authority.',
        );
      }
      const voided = await this.ledger.voidEntry(
        actor.businessId,
        actor.userId,
        actor.role,
        outletId,
        recovery.ledgerEntryId,
        {
          reason: `Failed salary recovery: ${message.slice(0, 300)}`,
        },
        { trustedIntegration: 'PAYROLL' },
      );
      const reversalId = String((voided as any)?.reversalEntry?.id ?? '') || null;
      await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: { status: PayrollLedgerRecoveryStatus.FAILED, failureCompensationLedgerEntryId: reversalId, failureMessage: message.slice(0, 2000), version: { increment: 1 } } });
    } catch (compensationError) {
      const compensationMessage = compensationError instanceof Error ? compensationError.message : String(compensationError);
      await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: { status: PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED, failureMessage: `${message} | Ledger compensation failed: ${compensationMessage}`.slice(0, 2000), version: { increment: 1 } } });
    }
  }

  async reverseRecovery(actor: PayrollFinancialActor, recoveryId: string, dto: ReversePayrollLedgerRecoveryDto) {
    const reason = this.clean(dto.reason, 'Reversal reason');
    const postingDate = this.date(dto.postingDate);
    const reversalKey = this.clean(dto.idempotencyKey, 'Idempotency key', 120);
    const recovery = await this.prisma.payrollEmployeeLedgerRecovery.findFirst({ where: { id: recoveryId, businessId: actor.businessId } });
    if (!recovery) throw new NotFoundException('Salary recovery not found');
    const run = await this.prisma.payrollRun.findFirst({ where: { id: recovery.payrollRunId, businessId: actor.businessId } });
    if (!run) throw new NotFoundException('Payroll run not found');
    const outletId = String(run.outletId ?? '').trim();
    if (!outletId) {
      throw new ConflictException(
        'Salary recovery reversal is missing payroll outlet authority.',
      );
    }
    // Reversal is an integrity/correction operation for already-posted history.
    // It remains available after Ledger/Finance is disabled.
    await this.assertModules(actor, outletId);
    await this.requirePermission(actor, 'payroll.employeeBalance.reverse', outletId);
    if (recovery.status !== PayrollLedgerRecoveryStatus.POSTED) throw new ConflictException(`Only POSTED Employee Balance Recovery can be reversed (current: ${recovery.status}).`);
    if (recovery.version !== dto.version) throw new ConflictException('Employee Balance Recovery changed. Refresh and retry.');
    if (!recovery.accountingEventId || !recovery.ledgerEntryId) throw new ConflictException('Recovery is missing immutable Finance/Ledger evidence. Reconciliation is required.');

    const claimed = await this.prisma.payrollEmployeeLedgerRecovery.updateMany({ where: { id: recovery.id, businessId: actor.businessId, status: PayrollLedgerRecoveryStatus.POSTED, version: recovery.version }, data: {
      status: PayrollLedgerRecoveryStatus.REVERSAL_PENDING, reversalReason: reason, reversalPostingDate: postingDate, reversalIdempotencyKey: reversalKey, version: { increment: 1 },
    }});
    if (claimed.count !== 1) throw new ConflictException('Employee Balance Recovery changed concurrently. Refresh and retry.');

    try {
      const finance = await this.postRecoveryReversalFinance(actor, recovery.id, postingDate, reason);
      const voided = await this.ledger.voidEntry(
        actor.businessId,
        actor.userId,
        actor.role,
        outletId,
        recovery.ledgerEntryId,
        { reason: `Salary recovery reversal: ${reason}` },
        { trustedIntegration: 'PAYROLL' },
      );
      const reversalLedgerEntryId = String((voided as any)?.reversalEntry?.id ?? '') || null;
      await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: {
        status: PayrollLedgerRecoveryStatus.REVERSED, reversalLedgerEntryId, reversalAccountingEventId: finance.accountingEventId, reversalFinanceJournalId: finance.journalId,
        reversalReason: reason, reversedAt: new Date(), reversedByUserId: actor.userId, failureMessage: null, version: { increment: 1 },
      }});
      await this.prisma.payrollAuditEvent.create({ data: {
        id: randomUUID(), businessId: actor.businessId, entityType: 'PAYROLL_LEDGER_RECOVERY', entityId: recovery.id, action: 'PAYROLL_LEDGER_RECOVERY_REVERSED', actorUserId: actor.userId, reason,
        metadata: { payrollRunId: recovery.payrollRunId, employeeId: recovery.employeeId, ledgerAccountId: recovery.ledgerAccountId, amount: recovery.amount.toFixed(2), reversalAccountingEventId: finance.accountingEventId, reversalFinanceJournalId: finance.journalId, reversalLedgerEntryId } as Prisma.InputJsonValue,
      }});
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const reversalEvent = await this.prisma.accountingEvent.findFirst({ where: { businessId: actor.businessId, eventType: 'PAYROLL_LEDGER_RECOVERY_REVERSED', sourceDocumentId: recovery.id }, include: { journal: true } });
      if (reversalEvent?.status === AccountingEventStatus.POSTED && reversalEvent.journal) {
        await this.prisma.payrollEmployeeLedgerRecovery.update({ where: { id: recovery.id }, data: { status: PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED, reversalAccountingEventId: reversalEvent.id, reversalFinanceJournalId: reversalEvent.journal.id, failureMessage: message.slice(0, 2000), version: { increment: 1 } } });
      } else {
        await this.prisma.payrollEmployeeLedgerRecovery.updateMany({ where: { id: recovery.id, businessId: actor.businessId, status: PayrollLedgerRecoveryStatus.REVERSAL_PENDING }, data: { status: PayrollLedgerRecoveryStatus.POSTED, failureMessage: message.slice(0, 2000), version: { increment: 1 } } });
      }
      throw error;
    }
    return this.listRecoveries(actor, recovery.payrollRunId);
  }

  private async postRecoveryReversalFinance(actor: PayrollFinancialActor, recoveryId: string, postingDate: Date, reason: string) {
    const recovery = await this.prisma.payrollEmployeeLedgerRecovery.findFirst({ where: { id: recoveryId, businessId: actor.businessId } });
    if (!recovery) throw new NotFoundException('Salary recovery not found');
    const original = recovery.accountingEventId ? await this.prisma.accountingEvent.findFirst({ where: { id: recovery.accountingEventId, businessId: actor.businessId } }) : null;
    if (!original || original.status !== AccountingEventStatus.POSTED) throw new ConflictException('Original Employee Balance Recovery Finance event is not POSTED.');
    const run = await this.prisma.payrollRun.findFirst({ where: { id: recovery.payrollRunId, businessId: actor.businessId } });
    if (!run) throw new NotFoundException('Payroll run not found');
    const source = { module: 'PAYROLL' as const, documentType: 'PAYROLL_LEDGER_RECOVERY_REVERSAL', documentId: recovery.id, documentNumber: recovery.recoveryNumber, sourceRevision: 2 };
    const event: AccountingEventV1 = {
      schemaVersion: '1.0', eventId: `PLR-REV:${recovery.id}`, businessId: actor.businessId,
      idempotencyKey: this.accountingIdentity.buildIdempotencyKey({ businessId: actor.businessId, eventType: 'PAYROLL_LEDGER_RECOVERY_REVERSED', source }),
      eventType: 'PAYROLL_LEDGER_RECOVERY_REVERSED', source,
      dates: { businessDate: this.dateKey(postingDate), postingDate: this.dateKey(postingDate), occurredAt: new Date().toISOString() },
      currency: recovery.currency, dimensions: { outletId: run.outletId ?? undefined },
      counterparty: { kind: 'STAFF', sourceEntityId: recovery.employeeId, legacyLedgerAccountId: recovery.ledgerAccountId, nameSnapshot: recovery.employeeNameSnapshot },
      totals: { grossAmount: recovery.amount.toFixed(2) }, components: [{ code: 'EMPLOYEE_RECEIVABLE_RECOVERY', amount: recovery.amount.toFixed(2) }],
      relationship: { reversesEventId: original.eventId },
      metadataSnapshot: { recoveryId: recovery.id, recoveryNumber: recovery.recoveryNumber, originalAccountingEventId: original.id, reversalReason: reason, settlementClassification: 'EMPLOYEE_BALANCE_RECOVERY_REVERSAL' },
    };
    const accepted = await this.accountingGateway.accept(event, { actorUserId: actor.userId, actorName: actor.name || actor.role, reason });
    const result = await this.financePosting.postAccountingEventWithFailureCapture(actor.businessId, accepted.recordId, { actorUserId: actor.userId, actorName: actor.name || actor.role, reason });
    return { accountingEventId: accepted.recordId, journalId: result.journalId };
  }
}
