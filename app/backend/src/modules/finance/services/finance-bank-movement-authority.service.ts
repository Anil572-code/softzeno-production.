import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  CashMovementDirection,
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceBankAccountStatus,
  FinanceBankMovementStatus,
  FinanceBankMovementType,
  FinanceCashFlowClass,
  PayrollEmployeeBalanceMovementStatus,
  PayrollEmployeeBalanceMovementType,
  PayrollLedgerRecoveryStatus,
  PayrollStandaloneSettlementStatus,
  FinanceNormalBalance,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  FinanceOperationalBridgeActor,
  FinanceOperationalBridgeService,
} from "./finance-operational-bridge.service";

export type FinanceBankMovementActor = FinanceOperationalBridgeActor & {
  actorRole?: string;
};

type DirectMovementInput = {
  type?: unknown;
  bankAccountId?: unknown;
  fromBankAccountId?: unknown;
  toBankAccountId?: unknown;
  amount?: unknown;
  postingDate?: unknown;
  referenceNumber?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
};

export type PayrollPaymentMovementInput = {
  sourcePayrollRunId?: unknown;
  bankAccountId?: unknown;
  amount?: unknown;
  postingDate?: unknown;
  referenceNumber?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
};

@Injectable()
export class FinanceBankMovementAuthorityService {
  private readonly logger = new Logger(FinanceBankMovementAuthorityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bridge: FinanceOperationalBridgeService,
  ) {}

  list(
    businessId: string,
    query: { type?: FinanceBankMovementType; status?: FinanceBankMovementStatus; bankAccountId?: string } = {},
  ) {
    return this.prisma.financeBankMovement.findMany({
      where: {
        businessId,
        type: query.type,
        status: query.status,
        ...(query.bankAccountId
          ? {
              OR: [
                { fromBankAccountId: query.bankAccountId },
                { toBankAccountId: query.bankAccountId },
              ],
            }
          : {}),
      },
      include: {
        fromBankAccount: true,
        toBankAccount: true,
        sourceCashMovement: true,
        reversalMovement: {
          select: { id: true, movementNumber: true, status: true },
        },
        reversalOf: {
          select: { id: true, movementNumber: true, status: true },
        },
      },
      orderBy: [{ postingDate: "desc" }, { createdAt: "desc" }],
    });
  }

  async assertCashDrawerMovementReady(
    businessId: string,
    type: FinanceBankMovementType,
    bankAccountId: string,
  ) {
    if (
      type !== FinanceBankMovementType.CASH_DEPOSIT &&
      type !== FinanceBankMovementType.CASH_WITHDRAWAL
    ) {
      throw new BadRequestException("Cash Drawer bank movement type is invalid.");
    }
    await this.assertFinanceActivated(businessId);
    await this.requireCanonicalBank(businessId, bankAccountId);
    return true;
  }

  async captureCashDrawerMovement(
    businessId: string,
    cashMovementId: string,
    bankAccountId: string,
    type: FinanceBankMovementType,
    idempotencyKey: string,
    actor: FinanceBankMovementActor = {},
  ) {
    await this.assertCashDrawerMovementReady(businessId, type, bankAccountId);
    const cash = await this.prisma.cashMovement.findFirst({
      where: { id: cashMovementId, businessId },
    });
    if (!cash) throw new NotFoundException("Cash movement not found.");
    const expectedDirection =
      type === FinanceBankMovementType.CASH_DEPOSIT
        ? CashMovementDirection.CashOut
        : CashMovementDirection.CashIn;
    if (cash.direction !== expectedDirection) {
      throw new ConflictException("Cash Drawer direction does not match the selected Bank movement.");
    }

    let movement = await this.prisma.financeBankMovement.findFirst({
      where: { businessId, idempotencyKey },
    });
    if (movement) {
      if (movement.sourceCashMovementId !== cash.id || movement.type !== type) {
        throw new ConflictException("Bank movement idempotency key is already used by different evidence.");
      }
      if (movement.status === FinanceBankMovementStatus.POSTED) return movement;
      return this.postExisting(businessId, movement.id, actor);
    }

    movement = await this.withSerializableRetry(
      "captureCashDrawerMovement",
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        const duplicate = await tx.financeBankMovement.findFirst({
          where: { businessId, idempotencyKey },
        });
        if (duplicate) return duplicate;
        const bank = await this.requireCanonicalBankTx(tx, businessId, bankAccountId);
        const movementNumber = await this.nextMovementNumber(tx, businessId);
        return tx.financeBankMovement.create({
          data: {
            businessId,
            movementNumber,
            type,
            idempotencyKey,
            sourceCashMovementId: cash.id,
            fromBankAccountId:
              type === FinanceBankMovementType.CASH_WITHDRAWAL ? bank.id : undefined,
            toBankAccountId:
              type === FinanceBankMovementType.CASH_DEPOSIT ? bank.id : undefined,
            amount: new Prisma.Decimal(cash.amount).toDecimalPlaces(2),
            referenceNumber: cash.sourceReference ?? undefined,
            note: cash.note ?? undefined,
            businessDate: cash.createdAt,
            postingDate: cash.createdAt,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
          },
        });
      },
    );
    return this.postExisting(businessId, movement.id, actor);
  }

  async createDirect(
    businessId: string,
    input: DirectMovementInput,
    actor: FinanceBankMovementActor = {},
  ) {
    await this.assertFinanceActivated(businessId);
    const type = this.directType(input.type);
    const amount = this.money(input.amount, "Bank movement amount");
    const idempotencyKey = this.requiredText(input.idempotencyKey, "Idempotency key", 120);
    const referenceNumber = this.optionalText(input.referenceNumber, 120);
    const note = this.optionalText(input.note, 500);
    const postingDate = this.date(input.postingDate);

    const existing = await this.prisma.financeBankMovement.findFirst({
      where: { businessId, idempotencyKey },
    });
    if (existing) {
      if (existing.type !== type || !new Prisma.Decimal(existing.amount).equals(amount)) {
        throw new ConflictException("Bank movement idempotency key is already used by different evidence.");
      }
      if (existing.status === FinanceBankMovementStatus.POSTED) return existing;
      return this.postExisting(businessId, existing.id, actor);
    }

    const created = await this.withSerializableRetry(
      "createDirect",
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        const duplicate = await tx.financeBankMovement.findFirst({
          where: { businessId, idempotencyKey },
        });
        if (duplicate) return duplicate;

        const movementNumber = await this.nextMovementNumber(tx, businessId);
        let fromBankAccountId: string | undefined;
        let toBankAccountId: string | undefined;

        if (type === FinanceBankMovementType.BANK_TRANSFER) {
          const fromId = this.requiredText(input.fromBankAccountId, "Source Bank Account", 80);
          const toId = this.requiredText(input.toBankAccountId, "Destination Bank Account", 80);
          if (fromId === toId) throw new BadRequestException("Source and destination Bank Accounts must be different.");
          const from = await this.requireCanonicalBankTx(tx, businessId, fromId);
          const to = await this.requireCanonicalBankTx(tx, businessId, toId);
          if (from.currency !== to.currency) throw new BadRequestException("Bank transfer currency must match.");
          fromBankAccountId = from.id;
          toBankAccountId = to.id;
        } else {
          const bankId = this.requiredText(input.bankAccountId, "Bank Account", 80);
          const bank = await this.requireCanonicalBankTx(tx, businessId, bankId);
          if (type === FinanceBankMovementType.BANK_CHARGE) {
            fromBankAccountId = bank.id;
            await this.ensureSpecialRole(tx, businessId, "BANK_CHARGES_EXPENSE", "6460", "Bank Charges Expense", FinanceAccountClass.EXPENSE, FinanceNormalBalance.DEBIT, "6000", actor);
          } else {
            toBankAccountId = bank.id;
            await this.ensureSpecialRole(tx, businessId, "INTEREST_INCOME", "4310", "Bank Interest Income", FinanceAccountClass.REVENUE, FinanceNormalBalance.CREDIT, "4000", actor);
          }
        }

        return tx.financeBankMovement.create({
          data: {
            businessId,
            movementNumber,
            type,
            idempotencyKey,
            fromBankAccountId,
            toBankAccountId,
            amount,
            referenceNumber: referenceNumber ?? undefined,
            note: note ?? undefined,
            businessDate: postingDate,
            postingDate,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
          },
        });
      },
    );

    return this.postExisting(businessId, created.id, actor);
  }

  async createPayrollPayment(
    businessId: string,
    input: PayrollPaymentMovementInput,
    actor: FinanceBankMovementActor = {},
  ) {
    await this.assertFinanceActivated(businessId);

    const sourcePayrollRunId = this.requiredText(
      input.sourcePayrollRunId,
      "Payroll Run",
      80,
    );
    const bankAccountId = this.requiredText(
      input.bankAccountId,
      "Bank Account",
      80,
    );
    const amount = this.money(input.amount, "Payroll settlement amount");
    const idempotencyKey = this.requiredText(
      input.idempotencyKey,
      "Idempotency key",
      120,
    );
    const referenceNumber = this.requiredText(
      input.referenceNumber,
      "Bank payment reference",
      120,
    );
    const note = this.optionalText(input.note, 500);
    const postingDate = this.date(input.postingDate);

    const existing = await this.prisma.financeBankMovement.findFirst({
      where: { businessId, idempotencyKey },
    });

    if (existing) {
      if (
        existing.type !== FinanceBankMovementType.PAYROLL_PAYMENT ||
        existing.sourcePayrollRunId !== sourcePayrollRunId ||
        existing.fromBankAccountId !== bankAccountId ||
        !new Prisma.Decimal(existing.amount).equals(amount)
      ) {
        throw new ConflictException(
          "Payroll settlement idempotency key is already used by different evidence.",
        );
      }

      if (existing.status === FinanceBankMovementStatus.POSTED) {
        return existing;
      }

      if (existing.status === FinanceBankMovementStatus.REVERSED) {
        throw new ConflictException(
          "The idempotent Payroll settlement was already reversed.",
        );
      }

      await this.withSerializableRetry(
        "retryPayrollPayment",
        async (tx) => {
          await this.lockBusiness(tx, businessId);
          await this.assertPayrollPaymentCapacityTx(
            tx,
            businessId,
            sourcePayrollRunId,
            bankAccountId,
            amount,
            existing.id,
          );
          await tx.financeBankMovement.update({
            where: { id: existing.id },
            data: {
              status: FinanceBankMovementStatus.PENDING,
              failureCode: null,
              failureMessage: null,
            },
          });
        },
      );

      return this.postExisting(businessId, existing.id, actor);
    }

    const created = await this.withSerializableRetry(
      "createPayrollPayment",
      async (tx) => {
        await this.lockBusiness(tx, businessId);

        const duplicate = await tx.financeBankMovement.findFirst({
          where: { businessId, idempotencyKey },
        });
        if (duplicate) {
          return duplicate;
        }

        await this.assertPayrollPaymentCapacityTx(
          tx,
          businessId,
          sourcePayrollRunId,
          bankAccountId,
          amount,
        );

        const movementNumber = await this.nextMovementNumber(tx, businessId);

        return tx.financeBankMovement.create({
          data: {
            businessId,
            movementNumber,
            type: FinanceBankMovementType.PAYROLL_PAYMENT,
            idempotencyKey,
            sourcePayrollRunId,
            fromBankAccountId: bankAccountId,
            amount,
            referenceNumber,
            note: note ?? undefined,
            businessDate: postingDate,
            postingDate,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
          },
        });
      },
    );

    return this.postExisting(businessId, created.id, actor);
  }

  private async assertPayrollPaymentCapacityTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    payrollRunId: string,
    bankAccountId: string,
    amount: Prisma.Decimal,
    excludeMovementId?: string,
  ) {
    const run = await tx.payrollRun.findFirst({
      where: {
        id: payrollRunId,
        businessId,
      },
      select: {
        id: true,
        runNumber: true,
        status: true,
        currency: true,
        netPayTotal: true,
      },
    });

    if (!run) {
      throw new NotFoundException("Payroll run not found.");
    }

    if (String(run.status) !== "APPROVED") {
      throw new ConflictException(
        `Payroll settlement requires APPROVED payroll (current: ${run.status}).`,
      );
    }

    const handoff = await tx.payrollFinanceHandoff.findFirst({
      where: {
        businessId,
        payrollRunId,
      },
      select: {
        status: true,
      },
    });

    if (!handoff || String(handoff.status) !== "POSTED") {
      throw new ConflictException(
        "Payroll accrual must be POSTED to Finance before salary settlement.",
      );
    }

    const bank = await this.requireCanonicalBankTx(
      tx,
      businessId,
      bankAccountId,
    );

    if (String(bank.currency).toUpperCase() !== String(run.currency).toUpperCase()) {
      throw new BadRequestException(
        "Payroll and settlement Bank Account currencies must match.",
      );
    }

    const [
      committed,
      standaloneCommitted,
      ledgerRecoveries,
      nativeRecoveries,
    ] = await Promise.all([
      tx.financeBankMovement.aggregate({
        where: {
          businessId,
          sourcePayrollRunId: payrollRunId,
          type: FinanceBankMovementType.PAYROLL_PAYMENT,
          reversalOfId: null,
          status: {
            in: [
              FinanceBankMovementStatus.PENDING,
              FinanceBankMovementStatus.POSTED,
            ],
          },
          ...(excludeMovementId
            ? {
                id: {
                  not: excludeMovementId,
                },
              }
            : {}),
        },
        _sum: { amount: true },
      }),
      tx.payrollStandaloneSettlement.aggregate({
        where: { businessId, payrollRunId, reversalOfId: null, status: PayrollStandaloneSettlementStatus.POSTED },
        _sum: { amount: true },
      }),
      tx.payrollEmployeeLedgerRecovery.aggregate({
        where: {
          businessId,
          payrollRunId,
          status: {
            in: [
              PayrollLedgerRecoveryStatus.PENDING,
              PayrollLedgerRecoveryStatus.POSTED,
              PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
              PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
            ],
          },
        },
        _sum: { amount: true },
      }),
      tx.payrollEmployeeBalanceMovement.aggregate({
        where: {
          businessId,
          payrollRunId,
          type:
            PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
          status:
            PayrollEmployeeBalanceMovementStatus.POSTED,
          reversalOfId: null,
        },
        _sum: { amount: true },
      }),
    ]);

    const netPay = new Prisma.Decimal(run.netPayTotal).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const alreadyCommitted = new Prisma.Decimal(
      committed._sum.amount ?? 0,
    ).toDecimalPlaces(2);
    const standaloneAlreadyCommitted = new Prisma.Decimal(
      standaloneCommitted._sum.amount ?? 0,
    ).toDecimalPlaces(2);
    const recoveredOrReserved = new Prisma.Decimal(
      ledgerRecoveries._sum.amount ?? 0,
    ).toDecimalPlaces(2);
    const nativeRecovered = new Prisma.Decimal(
      nativeRecoveries._sum.amount ?? 0,
    ).toDecimalPlaces(2);

    if (standaloneAlreadyCommitted.greaterThan(0)) {
      throw new ConflictException(
        'This payroll already contains standalone salary-payment evidence. Reverse or reconcile that standalone payment before using Finance Bank settlement.',
      );
    }

    if (nativeRecovered.greaterThan(0)) {
      throw new ConflictException(
        'This payroll already contains native Employee Balance Recovery evidence. Reverse or migrate that native recovery before using Finance Bank settlement.',
      );
    }

    const remaining = netPay
      .minus(alreadyCommitted)
      .minus(standaloneAlreadyCommitted)
      .minus(recoveredOrReserved)
      .toDecimalPlaces(2);

    if (!remaining.greaterThan(0)) {
      throw new ConflictException(
        `Payroll ${run.runNumber} has no unsettled Salary Payable remaining.`,
      );
    }

    if (amount.greaterThan(remaining)) {
      throw new ConflictException(
        `Payroll settlement exceeds remaining Salary Payable. Remaining=${remaining.toFixed(2)} Requested=${amount.toFixed(2)}.`,
      );
    }

    return {
      run,
      bank,
      remaining,
    };
  }

  async reverse(
    businessId: string,
    movementId: string,
    expectedVersionValue: unknown,
    reasonValue: unknown,
    postingDateValue: unknown,
    idempotencyKeyValue: unknown,
    actor: FinanceBankMovementActor = {},
  ) {
    const expectedVersion = Number(expectedVersionValue);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new BadRequestException("Expected version is required.");
    }
    const reason = this.requiredText(reasonValue, "Reversal reason", 500);
    const idempotencyKey = this.requiredText(idempotencyKeyValue, "Idempotency key", 120);
    const postingDate = this.date(postingDateValue);

    const reversal = await this.withSerializableRetry(
      "reverse",
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        const original = await tx.financeBankMovement.findFirst({
          where: { id: movementId, businessId },
        });
        if (!original) throw new NotFoundException("Finance Bank movement not found.");
        if (original.status !== FinanceBankMovementStatus.POSTED) {
          throw new ConflictException("Only a POSTED Finance Bank movement can be reversed.");
        }
        if (original.version !== expectedVersion) {
          throw new ConflictException("Finance Bank movement changed concurrently. Refresh and retry.");
        }
        const existingReversal = await tx.financeBankMovement.findFirst({
          where: { reversalOfId: original.id },
        });
        if (existingReversal) return existingReversal;
        const duplicateKey = await tx.financeBankMovement.findFirst({
          where: { businessId, idempotencyKey },
        });
        if (duplicateKey) return duplicateKey;
        const number = await this.nextMovementNumber(tx, businessId);
        const reversalSides = this.reversalBankSides(original.type, original.fromBankAccountId, original.toBankAccountId);
        return tx.financeBankMovement.create({
          data: {
            businessId,
            movementNumber: number,
            type: original.type,
            idempotencyKey,
            sourceCashMovementId: undefined,
            sourcePayrollRunId: original.sourcePayrollRunId ?? undefined,
            fromBankAccountId: reversalSides.fromBankAccountId,
            toBankAccountId: reversalSides.toBankAccountId,
            amount: original.amount,
            referenceNumber: original.referenceNumber ?? undefined,
            note: `Reversal of ${original.movementNumber}: ${reason}`,
            businessDate: postingDate,
            postingDate,
            reversalOfId: original.id,
            createdById: actor.actorUserId,
            createdByName: actor.actorName,
          },
        });
      },
    );

    const posted = await this.postExisting(businessId, reversal.id, { ...actor, reason });
    if (posted.status === FinanceBankMovementStatus.POSTED && posted.reversalOfId) {
      await this.prisma.financeBankMovement.updateMany({
        where: {
          id: posted.reversalOfId,
          businessId,
          status: FinanceBankMovementStatus.POSTED,
          version: expectedVersion,
        },
        data: {
          status: FinanceBankMovementStatus.REVERSED,
          reversedAt: new Date(),
          reversedById: actor.actorUserId,
          reversedByName: actor.actorName,
          reversalReason: reason,
          version: { increment: 1 },
        },
      });
    }
    return posted;
  }

  async reverseForCashMovement(
    businessId: string,
    originalCashMovementId: string,
    reversalCashMovementId: string,
    reason: string,
    actor: FinanceBankMovementActor = {},
  ) {
    const original = await this.prisma.financeBankMovement.findFirst({
      where: { businessId, sourceCashMovementId: originalCashMovementId },
    });
    if (!original) return null;
    if (original.status === FinanceBankMovementStatus.REVERSED) return original;
    if (original.status !== FinanceBankMovementStatus.POSTED) {
      throw new ConflictException("Linked Finance Bank movement is not POSTED and cannot be reversed automatically.");
    }
    const cashReversal = await this.prisma.cashMovement.findFirst({
      where: { id: reversalCashMovementId, businessId },
    });
    if (!cashReversal) throw new NotFoundException("Cash reversal movement not found.");
    const key = `CASH-VOID:${original.id}:${cashReversal.id}`;
    const reversal = await this.prisma.$transaction(async (tx) => {
      await this.lockBusiness(tx, businessId);
      const existing = await tx.financeBankMovement.findFirst({ where: { reversalOfId: original.id } });
      if (existing) return existing;
      const number = await this.nextMovementNumber(tx, businessId);
      const reversalSides = this.reversalBankSides(original.type, original.fromBankAccountId, original.toBankAccountId);
      return tx.financeBankMovement.create({
        data: {
          businessId,
          movementNumber: number,
          type: original.type,
          idempotencyKey: key,
          sourceCashMovementId: cashReversal.id,
          fromBankAccountId: reversalSides.fromBankAccountId,
          toBankAccountId: reversalSides.toBankAccountId,
          amount: original.amount,
          referenceNumber: cashReversal.sourceReference ?? original.referenceNumber ?? undefined,
          note: `Cash Drawer reversal of ${original.movementNumber}: ${reason}`,
          businessDate: cashReversal.createdAt,
          postingDate: cashReversal.createdAt,
          reversalOfId: original.id,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
        },
      });
    });
    const posted = await this.postExisting(businessId, reversal.id, { ...actor, reason });
    if (posted.status === FinanceBankMovementStatus.POSTED) {
      await this.prisma.financeBankMovement.updateMany({
        where: { id: original.id, businessId, status: FinanceBankMovementStatus.POSTED },
        data: {
          status: FinanceBankMovementStatus.REVERSED,
          reversedAt: new Date(),
          reversedById: actor.actorUserId,
          reversedByName: actor.actorName,
          reversalReason: reason,
          version: { increment: 1 },
        },
      });
    }
    return posted;
  }

  private async postExisting(
    businessId: string,
    movementId: string,
    actor: FinanceBankMovementActor,
  ) {
    const current = await this.prisma.financeBankMovement.findFirst({
      where: { id: movementId, businessId },
    });
    if (!current) throw new NotFoundException("Finance Bank movement not found.");
    if (current.status === FinanceBankMovementStatus.POSTED) return current;
    const result = await this.bridge.captureCashBankMovement(businessId, current.id, actor);
    if (result.status !== "POSTED") {
      return this.prisma.financeBankMovement.update({
        where: { id: current.id },
        data: {
          status: FinanceBankMovementStatus.FAILED,
          accountingEventId: result.eventRecordId ?? undefined,
          failureCode: "FINANCE_POSTING_NOT_COMPLETED",
          failureMessage: result.message ?? result.status,
        },
      });
    }
    return this.prisma.financeBankMovement.update({
      where: { id: current.id },
      data: {
        status: FinanceBankMovementStatus.POSTED,
        accountingEventId: result.eventRecordId ?? undefined,
        financeJournalId: result.journalId ?? undefined,
        failureCode: null,
        failureMessage: null,
      },
    });
  }

  private async assertFinanceActivated(businessId: string) {
    const activated = await this.bridge.isActivated(businessId);
    if (!activated) {
      throw new ConflictException("Finance production accounting must be activated before Bank movements can be posted.");
    }
  }

  private async requireCanonicalBank(businessId: string, bankAccountId: string) {
    const row = await this.prisma.financeBankAccount.findFirst({
      where: { id: bankAccountId, businessId, status: FinanceBankAccountStatus.ACTIVE },
      include: { financeControlAccount: true },
    });
    if (!row) throw new NotFoundException("Active canonical Finance Bank Account not found.");
    const role = await this.prisma.financeAccountRoleMap.findFirst({
      where: { businessId, roleKey: FINANCE_ACCOUNT_ROLES.BANK, isActive: true },
    });
    if (!role || role.accountId !== row.financeControlAccountId) {
      throw new ConflictException("Bank Account is not linked to the active canonical BANK control role.");
    }
    return row;
  }

  private async requireCanonicalBankTx(tx: Prisma.TransactionClient, businessId: string, bankAccountId: string) {
    const row = await tx.financeBankAccount.findFirst({
      where: { id: bankAccountId, businessId, status: FinanceBankAccountStatus.ACTIVE },
      include: { financeControlAccount: true },
    });
    if (!row) throw new NotFoundException("Active canonical Finance Bank Account not found.");
    const role = await tx.financeAccountRoleMap.findFirst({
      where: { businessId, roleKey: FINANCE_ACCOUNT_ROLES.BANK, isActive: true },
    });
    if (!role || role.accountId !== row.financeControlAccountId) {
      throw new ConflictException("Bank Account is not linked to the active canonical BANK control role.");
    }
    return row;
  }

  private async ensureSpecialRole(
    tx: Prisma.TransactionClient,
    businessId: string,
    roleKey: "BANK_CHARGES_EXPENSE" | "INTEREST_INCOME",
    code: string,
    name: string,
    accountClass: FinanceAccountClass,
    normalBalance: FinanceNormalBalance,
    parentCode: string,
    actor: FinanceBankMovementActor,
  ) {
    const mapped = await tx.financeAccountRoleMap.findUnique({
      where: { businessId_roleKey: { businessId, roleKey } },
      include: { account: true },
    });
    if (mapped?.isActive) {
      if (
        mapped.account.status !== FinanceAccountStatus.ACTIVE ||
        !mapped.account.isPostingAccount ||
        mapped.account.class !== accountClass ||
        mapped.account.normalBalance !== normalBalance
      ) {
        throw new ConflictException(`${roleKey} is mapped to an incompatible Finance account.`);
      }
      return mapped;
    }

    const parent = await tx.financeAccount.findFirst({
      where: { businessId, code: parentCode, isPostingAccount: false },
    });
    if (!parent) throw new ConflictException(`Finance parent account ${parentCode} is missing.`);
    let account = await tx.financeAccount.findFirst({ where: { businessId, code } });
    if (account) {
      if (account.class !== accountClass || account.normalBalance !== normalBalance || !account.isPostingAccount) {
        throw new ConflictException(`Finance account ${code} already exists with an incompatible definition.`);
      }
      if (account.status !== FinanceAccountStatus.ACTIVE) {
        account = await tx.financeAccount.update({
          where: { id: account.id },
          data: { status: FinanceAccountStatus.ACTIVE, archivedAt: null, archivedReason: null },
        });
      }
    } else {
      account = await tx.financeAccount.create({
        data: {
          businessId,
          code,
          name,
          class: accountClass,
          normalBalance,
          cashFlowClass: FinanceCashFlowClass.OPERATING,
          parentId: parent.id,
          isPostingAccount: true,
          allowManualPosting: false,
          description: `F4E governed ${name}`,
          createdById: actor.actorUserId,
          createdByName: actor.actorName,
          updatedById: actor.actorUserId,
          updatedByName: actor.actorName,
        },
      });
      await tx.financeAuditEvent.create({
        data: {
          businessId,
          entityType: "FINANCE_ACCOUNT",
          entityId: account.id,
          action: "F4E_SPECIAL_ACCOUNT_PROVISIONED",
          actorUserId: actor.actorUserId,
          actorName: actor.actorName,
          afterState: JSON.parse(JSON.stringify(account)),
          metadata: { authority: "C-W1-F4E", roleKey },
        },
      });
    }

    const role = await tx.financeAccountRoleMap.upsert({
      where: { businessId_roleKey: { businessId, roleKey } },
      update: {
        accountId: account.id,
        isActive: true,
        description: `F4E governed ${name}`,
        version: { increment: 1 },
        updatedById: actor.actorUserId,
        updatedByName: actor.actorName,
      },
      create: {
        businessId,
        roleKey,
        accountId: account.id,
        description: `F4E governed ${name}`,
        createdById: actor.actorUserId,
        createdByName: actor.actorName,
        updatedById: actor.actorUserId,
        updatedByName: actor.actorName,
      },
    });
    return role;
  }

  private reversalBankSides(
    type: FinanceBankMovementType,
    fromBankAccountId: string | null,
    toBankAccountId: string | null,
  ) {
    if (type === FinanceBankMovementType.CASH_DEPOSIT || type === FinanceBankMovementType.BANK_INTEREST) {
      return { fromBankAccountId: toBankAccountId ?? undefined, toBankAccountId: undefined };
    }
    if (type === FinanceBankMovementType.CASH_WITHDRAWAL || type === FinanceBankMovementType.BANK_CHARGE) {
      return { fromBankAccountId: undefined, toBankAccountId: fromBankAccountId ?? undefined };
    }
    if (type === FinanceBankMovementType.PAYROLL_PAYMENT) {
      return { fromBankAccountId: undefined, toBankAccountId: fromBankAccountId ?? undefined };
    }
    return {
      fromBankAccountId: toBankAccountId ?? undefined,
      toBankAccountId: fromBankAccountId ?? undefined,
    };
  }

  private directType(value: unknown) {
    const text = String(value ?? "").trim().toUpperCase();
    if (text === FinanceBankMovementType.BANK_TRANSFER) return FinanceBankMovementType.BANK_TRANSFER;
    if (text === FinanceBankMovementType.BANK_CHARGE) return FinanceBankMovementType.BANK_CHARGE;
    if (text === FinanceBankMovementType.BANK_INTEREST) return FinanceBankMovementType.BANK_INTEREST;
    throw new BadRequestException("Direct Finance Bank movement type must be BANK_TRANSFER, BANK_CHARGE, or BANK_INTEREST.");
  }

  private money(value: unknown, label: string) {
    let amount: Prisma.Decimal;
    try { amount = new Prisma.Decimal(String(value ?? "").trim()); }
    catch { throw new BadRequestException(`${label} must be a valid decimal amount.`); }
    if (!amount.greaterThan(0) || !amount.mul(100).equals(amount.mul(100).toDecimalPlaces(0))) {
      throw new BadRequestException(`${label} must be positive with at most 2 decimal places.`);
    }
    return amount.toDecimalPlaces(2);
  }

  private date(value: unknown) {
    if (!value) return new Date();
    const parsed = new Date(String(value));
    if (!Number.isFinite(parsed.getTime())) throw new BadRequestException("Posting date is invalid.");
    return parsed;
  }

  private requiredText(value: unknown, label: string, max: number) {
    const text = String(value ?? "").trim();
    if (!text) throw new BadRequestException(`${label} is required.`);
    return text.slice(0, max);
  }

  private optionalText(value: unknown, max: number) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
  }

  private async withSerializableRetry<T>(
    label: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!this.isSerializableRetryError(error) || attempt >= maxAttempts) {
          throw error;
        }
        this.logger.warn(`${label} hit Prisma P2034; retrying serializable transaction (${attempt + 1}/${maxAttempts}).`);
        await this.retryDelay(attempt);
      }
    }
    throw new ConflictException("Finance Bank transaction retry limit was exhausted.");
  }

  private isSerializableRetryError(error: unknown) {
    if (typeof error !== "object" || error === null || !("code" in error)) {
      return false;
    }
    return String((error as { code?: unknown }).code ?? "") === "P2034";
  }

  private retryDelay(attempt: number) {
    const delayMs = 25 * attempt + Math.floor(Math.random() * 25);
    return new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  }

  private async lockBusiness(tx: Prisma.TransactionClient, businessId: string) {
    await tx.$queryRaw(Prisma.sql`
      SELECT 1::int AS "locked" FROM pg_advisory_xact_lock(hashtext(${`SOFTZENO:FINANCE_BANK_MOVEMENT:${businessId}`}))
    `);
  }

  private async nextMovementNumber(tx: Prisma.TransactionClient, businessId: string) {
    const last = await tx.financeBankMovement.findFirst({
      where: { businessId },
      orderBy: { movementNumber: "desc" },
      select: { movementNumber: true },
    });
    const parsed = Number(String(last?.movementNumber ?? "").match(/(\d+)$/)?.[1] ?? 0);
    return `BMV-${String(parsed + 1).padStart(6, "0")}`;
  }
}
