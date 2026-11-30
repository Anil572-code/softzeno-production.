import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceBankAccountStatus,
  FinanceBankStatementDirection,
  FinanceBankStatementSource,
  FinanceBankStatementStatus,
  Prisma,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";

export type FinanceBankStatementActor = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

type NormalizedLine = {
  lineNumber: number;
  transactionDate: Date;
  valueDate: Date | null;
  direction: FinanceBankStatementDirection;
  amount: Prisma.Decimal;
  description: string;
  reference: string | null;
  externalTransactionId: string | null;
  runningBalance: Prisma.Decimal | null;
  lineFingerprint: string;
  sourceRowNumber: number | null;
};

@Injectable()
export class FinanceBankStatementAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    businessId: string,
    query: {
      bankAccountId?: string;
      status?: FinanceBankStatementStatus;
      fromDate?: Date;
      toDate?: Date;
      search?: string;
    } = {},
  ) {
    const search = query.search?.trim();

    return this.prisma.financeBankStatement.findMany({
      where: {
        businessId,
        bankAccountId: query.bankAccountId,
        status: query.status,
        ...(query.fromDate || query.toDate
          ? {
              periodEnd: query.fromDate
                ? { gte: query.fromDate }
                : undefined,
              periodStart: query.toDate
                ? { lte: query.toDate }
                : undefined,
            }
          : {}),
        ...(search
          ? {
              OR: [
                {
                  statementNumber: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  sourceFileName: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  note: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  bankAccount: {
                    bankName: {
                      contains: search,
                      mode: "insensitive",
                    },
                  },
                },
                {
                  bankAccount: {
                    accountName: {
                      contains: search,
                      mode: "insensitive",
                    },
                  },
                },
              ],
            }
          : {}),
      },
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
        _count: {
          select: {
            lines: true,
          },
        },
      },
      orderBy: [
        { periodEnd: "desc" },
        { importedAt: "desc" },
        { statementNumber: "desc" },
      ],
    });
  }

  async getRequired(
    businessId: string,
    statementId: string,
  ) {
    const row = await this.prisma.financeBankStatement.findFirst({
      where: {
        id: statementId,
        businessId,
      },
      include: {
        bankAccount: {
          select: {
            id: true,
            code: true,
            bankName: true,
            accountName: true,
            accountNumber: true,
            branchName: true,
            accountType: true,
            currency: true,
            status: true,
            financeControlAccountId: true,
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
        },
        lines: {
          orderBy: {
            lineNumber: "asc",
          },
        },
      },
    });

    if (!row) {
      throw new NotFoundException("Finance bank statement not found.");
    }

    return row;
  }

  async importStatement(
    businessId: string,
    input: Record<string, unknown>,
    actor: FinanceBankStatementActor = {},
  ) {
    const normalized = this.normalizeImport(input);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        await this.assertBusiness(tx, businessId);

        const bank = await tx.financeBankAccount.findFirst({
          where: {
            id: normalized.bankAccountId,
            businessId,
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
        });

        if (!bank) {
          throw new NotFoundException(
            "Canonical Finance bank account not found.",
          );
        }

        if (bank.status === FinanceBankAccountStatus.ARCHIVED) {
          throw new ConflictException(
            "Archived bank accounts cannot receive new bank statements.",
          );
        }

        if (
          bank.financeControlAccount.code !== "1120" ||
          bank.financeControlAccount.status !== "ACTIVE" ||
          !bank.financeControlAccount.isPostingAccount
        ) {
          throw new ConflictException(
            "The selected bank is not linked to active canonical 1120 Bank Control.",
          );
        }

        if (bank.currency !== normalized.currency) {
          throw new BadRequestException(
            `Statement currency ${normalized.currency} does not match the bank account currency ${bank.currency}.`,
          );
        }

        const overlap = await tx.financeBankStatement.findFirst({
          where: {
            businessId,
            bankAccountId: bank.id,
            status: FinanceBankStatementStatus.IMPORTED,
            periodStart: {
              lte: normalized.periodEnd,
            },
            periodEnd: {
              gte: normalized.periodStart,
            },
          },
          select: {
            id: true,
            statementNumber: true,
            periodStart: true,
            periodEnd: true,
          },
        });

        if (overlap) {
          throw new ConflictException(
            `This period overlaps imported statement ${overlap.statementNumber}. Void the incorrect statement first or import a non-overlapping period.`,
          );
        }

        const duplicate = await tx.financeBankStatement.findFirst({
          where: {
            businessId,
            bankAccountId: bank.id,
            sourceFingerprint: normalized.sourceFingerprint,
          },
          select: {
            id: true,
            statementNumber: true,
            status: true,
          },
        });

        if (duplicate) {
          throw new ConflictException(
            `This statement content was already imported as ${duplicate.statementNumber} (${duplicate.status}).`,
          );
        }

        const statementNumber = await this.nextStatementNumber(
          tx,
          businessId,
        );

        const created = await tx.financeBankStatement.create({
          data: {
            businessId,
            bankAccountId: bank.id,
            statementNumber,
            source: normalized.source,
            sourceFileName: normalized.sourceFileName,
            sourceFileSha256: normalized.sourceFileSha256,
            sourceFingerprint: normalized.sourceFingerprint,
            periodStart: normalized.periodStart,
            periodEnd: normalized.periodEnd,
            openingBalance: normalized.openingBalance,
            closingBalance: normalized.closingBalance,
            totalDebits: normalized.totalDebits,
            totalCredits: normalized.totalCredits,
            lineCount: normalized.lines.length,
            note: normalized.note,
            importedById: actor.actorUserId,
            importedByName: actor.actorName,
            lines: {
              create: normalized.lines.map((line) => ({
                businessId,
                lineNumber: line.lineNumber,
                transactionDate: line.transactionDate,
                valueDate: line.valueDate,
                direction: line.direction,
                amount: line.amount,
                description: line.description,
                reference: line.reference,
                externalTransactionId:
                  line.externalTransactionId,
                runningBalance: line.runningBalance,
                lineFingerprint: line.lineFingerprint,
                sourceRowNumber: line.sourceRowNumber,
              })),
            },
          },
          include: {
            bankAccount: {
              select: {
                id: true,
                code: true,
                bankName: true,
                accountName: true,
                accountNumber: true,
                currency: true,
                status: true,
              },
            },
            lines: {
              orderBy: {
                lineNumber: "asc",
              },
            },
          },
        });

        await this.audit(
          tx,
          businessId,
          created.id,
          "FINANCE_BANK_STATEMENT_IMPORTED",
          actor,
          null,
          {
            id: created.id,
            statementNumber: created.statementNumber,
            bankAccountId: created.bankAccountId,
            source: created.source,
            sourceFileName: created.sourceFileName,
            sourceFileSha256: created.sourceFileSha256,
            sourceFingerprint: created.sourceFingerprint,
            periodStart: created.periodStart,
            periodEnd: created.periodEnd,
            openingBalance: created.openingBalance,
            closingBalance: created.closingBalance,
            totalDebits: created.totalDebits,
            totalCredits: created.totalCredits,
            lineCount: created.lineCount,
            status: created.status,
          },
          {
            immutableLines: true,
            closingBalanceValidated: true,
            canonicalBankControlCode: "1120",
          },
        );

        return created;
      },
      {
        maxWait: 10000,
        timeout: 45000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async voidStatement(
    businessId: string,
    statementId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankStatementActor,
  ) {
    const expectedVersion = this.expectedVersion(
      expectedVersionValue,
    );
    const reason = this.requiredText(
      actor.reason,
      "Void reason",
      1000,
    );

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);

        const current =
          await tx.financeBankStatement.findFirst({
            where: {
              id: statementId,
              businessId,
            },
            include: {
              bankAccount: {
                select: {
                  id: true,
                  code: true,
                  bankName: true,
                  accountName: true,
                },
              },
              _count: {
                select: {
                  lines: true,
                },
              },
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Finance bank statement not found.",
          );
        }

        if (
          current.status ===
          FinanceBankStatementStatus.VOIDED
        ) {
          return current;
        }

        const reconciliation =
          await tx.financeBankReconciliation.findFirst({
            where: {
              statementId: current.id,
              status: {
                in: ["OPEN", "CLOSED"],
              },
            },
            select: {
              reconciliationNumber: true,
              status: true,
            },
          });

        if (reconciliation) {
          throw new ConflictException(
            `Statement ${current.statementNumber} is attached to reconciliation ${reconciliation.reconciliationNumber} (${reconciliation.status}). Resolve or void the reconciliation before voiding this statement.`,
          );
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank statement changed concurrently. Refresh and retry.",
          );
        }

        const changed =
          await tx.financeBankStatement.updateMany({
            where: {
              id: current.id,
              businessId,
              status:
                FinanceBankStatementStatus.IMPORTED,
              version: expectedVersion,
            },
            data: {
              status: FinanceBankStatementStatus.VOIDED,
              voidedAt: new Date(),
              voidedById: actor.actorUserId,
              voidedByName: actor.actorName,
              voidReason: reason,
              version: { increment: 1 },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank statement changed concurrently. Refresh and retry.",
          );
        }

        const updated =
          await tx.financeBankStatement.findUniqueOrThrow({
            where: {
              id: current.id,
            },
            include: {
              bankAccount: {
                select: {
                  id: true,
                  code: true,
                  bankName: true,
                  accountName: true,
                },
              },
              _count: {
                select: {
                  lines: true,
                },
              },
            },
          });

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_STATEMENT_VOIDED",
          {
            ...actor,
            reason,
          },
          current,
          updated,
          {
            immutableLinesPreserved: true,
            lineCount: current._count.lines,
          },
        );

        return updated;
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  private normalizeImport(input: Record<string, unknown>) {
    const bankAccountId = this.requiredText(
      input.bankAccountId,
      "Bank account",
      120,
    );

    const source = this.source(input.source);
    const sourceFileName =
      source === FinanceBankStatementSource.CSV
        ? this.requiredText(
            input.sourceFileName,
            "CSV file name",
            255,
          )
        : this.optionalText(input.sourceFileName, 255);

    const sourceFileSha256 =
      source === FinanceBankStatementSource.CSV
        ? this.sha256(
            input.sourceFileSha256,
            "CSV file SHA-256",
          )
        : this.optionalSha256(input.sourceFileSha256);

    const periodStart = this.dateOnly(
      input.periodStart,
      "Period start",
    );
    const periodEnd = this.dateOnly(
      input.periodEnd,
      "Period end",
    );

    if (periodStart.getTime() > periodEnd.getTime()) {
      throw new BadRequestException(
        "Statement period start must be on or before period end.",
      );
    }

    const currency = this.currency(input.currency);
    const openingBalance = this.money(
      input.openingBalance,
      "Opening balance",
      true,
    );
    const closingBalance = this.money(
      input.closingBalance,
      "Closing balance",
      true,
    );
    const note = this.optionalText(input.note, 1000);

    if (!Array.isArray(input.lines)) {
      throw new BadRequestException(
        "Statement lines are required.",
      );
    }

    if (
      input.lines.length < 1 ||
      input.lines.length > 5000
    ) {
      throw new BadRequestException(
        "A bank statement must contain between 1 and 5,000 lines.",
      );
    }

    const lines: NormalizedLine[] = input.lines.map(
      (raw, index) => {
        if (
          !raw ||
          typeof raw !== "object" ||
          Array.isArray(raw)
        ) {
          throw new BadRequestException(
            `Statement line ${index + 1} is invalid.`,
          );
        }

        return this.normalizeLine(
          raw as Record<string, unknown>,
          index + 1,
          periodStart,
          periodEnd,
        );
      },
    );

    let totalDebits = new Prisma.Decimal(0);
    let totalCredits = new Prisma.Decimal(0);
    let running = openingBalance;

    for (const line of lines) {
      if (
        line.direction ===
        FinanceBankStatementDirection.DEBIT
      ) {
        totalDebits = totalDebits.add(line.amount);
        running = running.sub(line.amount);
      } else {
        totalCredits = totalCredits.add(line.amount);
        running = running.add(line.amount);
      }

      if (
        line.runningBalance !== null &&
        !this.sameMoney(line.runningBalance, running)
      ) {
        throw new BadRequestException(
          `Running balance mismatch on statement line ${line.lineNumber}. Expected ${running.toFixed(2)}.`,
        );
      }
    }

    totalDebits = totalDebits.toDecimalPlaces(2);
    totalCredits = totalCredits.toDecimalPlaces(2);
    running = running.toDecimalPlaces(2);

    if (!this.sameMoney(running, closingBalance)) {
      throw new BadRequestException(
        `Closing balance does not reconcile. Opening ${openingBalance.toFixed(2)} + credits ${totalCredits.toFixed(2)} - debits ${totalDebits.toFixed(2)} = ${running.toFixed(2)}, not ${closingBalance.toFixed(2)}.`,
      );
    }

    const sourceFingerprint = this.hash(
      JSON.stringify({
        authority: "C-W1-F4C",
        bankAccountId,
        currency,
        periodStart: this.isoDate(periodStart),
        periodEnd: this.isoDate(periodEnd),
        openingBalance: openingBalance.toFixed(2),
        closingBalance: closingBalance.toFixed(2),
        lines: lines.map((line) => ({
          transactionDate: this.isoDate(
            line.transactionDate,
          ),
          valueDate: line.valueDate
            ? this.isoDate(line.valueDate)
            : null,
          direction: line.direction,
          amount: line.amount.toFixed(2),
          description: line.description,
          reference: line.reference,
          externalTransactionId:
            line.externalTransactionId,
          runningBalance: line.runningBalance
            ? line.runningBalance.toFixed(2)
            : null,
        })),
      }),
    );

    return {
      bankAccountId,
      source,
      sourceFileName,
      sourceFileSha256,
      sourceFingerprint,
      periodStart,
      periodEnd,
      currency,
      openingBalance,
      closingBalance,
      totalDebits,
      totalCredits,
      note,
      lines,
    };
  }

  private normalizeLine(
    raw: Record<string, unknown>,
    lineNumber: number,
    periodStart: Date,
    periodEnd: Date,
  ): NormalizedLine {
    const transactionDate = this.dateOnly(
      raw.transactionDate,
      `Transaction date on line ${lineNumber}`,
    );

    if (
      transactionDate.getTime() <
        periodStart.getTime() ||
      transactionDate.getTime() >
        periodEnd.getTime()
    ) {
      throw new BadRequestException(
        `Transaction date on line ${lineNumber} is outside the statement period.`,
      );
    }

    const valueDate = this.optionalDateOnly(
      raw.valueDate,
      `Value date on line ${lineNumber}`,
    );
    const direction = this.direction(raw.direction);
    const amount = this.money(
      raw.amount,
      `Amount on line ${lineNumber}`,
      false,
    );

    if (amount.lte(0)) {
      throw new BadRequestException(
        `Amount on line ${lineNumber} must be greater than zero.`,
      );
    }

    const description = this.requiredText(
      raw.description,
      `Description on line ${lineNumber}`,
      500,
    );
    const reference = this.optionalText(
      raw.reference,
      200,
    );
    const externalTransactionId = this.optionalText(
      raw.externalTransactionId,
      200,
    );
    const runningBalance =
      raw.runningBalance === undefined ||
      raw.runningBalance === null ||
      String(raw.runningBalance).trim() === ""
        ? null
        : this.money(
            raw.runningBalance,
            `Running balance on line ${lineNumber}`,
            true,
          );

    const sourceRowNumberRaw = Number(
      raw.sourceRowNumber,
    );
    const sourceRowNumber =
      Number.isInteger(sourceRowNumberRaw) &&
      sourceRowNumberRaw > 0
        ? sourceRowNumberRaw
        : null;

    const lineFingerprint = this.hash(
      JSON.stringify({
        transactionDate: this.isoDate(transactionDate),
        valueDate: valueDate
          ? this.isoDate(valueDate)
          : null,
        direction,
        amount: amount.toFixed(2),
        description,
        reference,
        externalTransactionId,
        runningBalance: runningBalance
          ? runningBalance.toFixed(2)
          : null,
      }),
    );

    return {
      lineNumber,
      transactionDate,
      valueDate,
      direction,
      amount,
      description,
      reference,
      externalTransactionId,
      runningBalance,
      lineFingerprint,
      sourceRowNumber,
    };
  }

  private source(value: unknown) {
    const normalized = String(value ?? "")
      .trim()
      .toUpperCase();

    if (
      !Object.values(FinanceBankStatementSource).includes(
        normalized as FinanceBankStatementSource,
      )
    ) {
      throw new BadRequestException(
        "Statement source must be CSV or MANUAL.",
      );
    }

    return normalized as FinanceBankStatementSource;
  }

  private direction(value: unknown) {
    const normalized = String(value ?? "")
      .trim()
      .toUpperCase();

    if (
      !Object.values(
        FinanceBankStatementDirection,
      ).includes(
        normalized as FinanceBankStatementDirection,
      )
    ) {
      throw new BadRequestException(
        "Statement line direction must be DEBIT or CREDIT.",
      );
    }

    return normalized as FinanceBankStatementDirection;
  }

  private currency(value: unknown) {
    const normalized = String(value ?? "NPR")
      .trim()
      .toUpperCase();

    if (!/^[A-Z]{3}$/.test(normalized)) {
      throw new BadRequestException(
        "Currency must be a three-letter ISO code.",
      );
    }

    return normalized;
  }

  private dateOnly(
    value: unknown,
    label: string,
  ) {
    const text = String(value ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      throw new BadRequestException(
        `${label} must use YYYY-MM-DD.`,
      );
    }

    const date = new Date(`${text}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      this.isoDate(date) !== text
    ) {
      throw new BadRequestException(
        `${label} is not a valid calendar date.`,
      );
    }

    return date;
  }

  private optionalDateOnly(
    value: unknown,
    label: string,
  ) {
    const text = String(value ?? "").trim();
    return text ? this.dateOnly(text, label) : null;
  }

  private money(
    value: unknown,
    label: string,
    allowNegative: boolean,
  ) {
    const text = String(value ?? "")
      .trim()
      .replace(/,/g, "");

    if (
      !/^-?\d+(?:\.\d{1,2})?$/.test(text)
    ) {
      throw new BadRequestException(
        `${label} must be a monetary value with at most 2 decimal places.`,
      );
    }

    const amount = new Prisma.Decimal(text).toDecimalPlaces(2);

    if (!allowNegative && amount.lt(0)) {
      throw new BadRequestException(
        `${label} cannot be negative.`,
      );
    }

    if (amount.abs().gt(new Prisma.Decimal("9999999999999999.99"))) {
      throw new BadRequestException(
        `${label} exceeds the supported monetary range.`,
      );
    }

    return amount;
  }

  private sameMoney(
    left: Prisma.Decimal,
    right: Prisma.Decimal,
  ) {
    return left
      .sub(right)
      .abs()
      .lt(new Prisma.Decimal("0.005"));
  }

  private sha256(
    value: unknown,
    label: string,
  ) {
    const text = String(value ?? "")
      .trim()
      .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(text)) {
      throw new BadRequestException(
        `${label} must be a 64-character SHA-256 value.`,
      );
    }

    return text;
  }

  private optionalSha256(value: unknown) {
    const text = String(value ?? "").trim();
    return text
      ? this.sha256(text, "Source file SHA-256")
      : null;
  }

  private requiredText(
    value: unknown,
    label: string,
    max: number,
  ) {
    const text = String(value ?? "").trim();
    if (!text) {
      throw new BadRequestException(`${label} is required.`);
    }
    return text.slice(0, max);
  }

  private optionalText(value: unknown, max: number) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
  }

  private expectedVersion(value: unknown) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException(
        "expectedVersion is required.",
      );
    }
    return parsed;
  }

  private hash(value: string) {
    return createHash("sha256")
      .update(value, "utf8")
      .digest("hex");
  }

  private isoDate(value: Date) {
    return value.toISOString().slice(0, 10);
  }

  private async assertBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const business = await tx.business.findUnique({
      where: {
        id: businessId,
      },
      select: {
        id: true,
      },
    });

    if (!business) {
      throw new NotFoundException("Business not found.");
    }
  }

  private async nextStatementNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.financeBankStatement.findMany({
      where: {
        businessId,
      },
      select: {
        statementNumber: true,
      },
    });

    let max = 0;

    for (const row of rows) {
      const match = /^BST-(\d{6})$/.exec(
        row.statementNumber,
      );
      if (!match) continue;
      max = Math.max(max, Number(match[1]));
    }

    return `BST-${String(max + 1).padStart(6, "0")}`;
  }

  private async lockBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<
      Array<{ lockResult: string }>
    >(
      Prisma.sql`
        SELECT CAST(
          pg_advisory_xact_lock(
            hashtext(
              ${`SOFTZENO:FINANCE_BANK_STATEMENT:${businessId}`}
            )
          )
          AS text
        ) AS "lockResult"
      `,
    );

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new ConflictException(
        "Unable to acquire Finance bank-statement governance lock.",
      );
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: FinanceBankStatementActor,
    before: unknown,
    after: unknown,
    metadata: Record<string, unknown> = {},
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "FINANCE_BANK_STATEMENT",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason?.trim() || undefined,
        beforeState:
          before === null
            ? undefined
            : (JSON.parse(
                JSON.stringify(before),
              ) as Prisma.InputJsonValue),
        afterState:
          after === null
            ? undefined
            : (JSON.parse(
                JSON.stringify(after),
              ) as Prisma.InputJsonValue),
        metadata: {
          authority: "C-W1-F4C",
          externalEvidenceOnly: true,
          createsAccountingEvent: false,
          createsFinanceJournal: false,
          immutableStatementLines: true,
          ...metadata,
        },
      },
    });
  }
}
