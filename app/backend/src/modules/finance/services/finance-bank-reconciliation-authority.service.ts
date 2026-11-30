import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceBankReconciliationConfidence,
  FinanceBankReconciliationMatchStatus,
  FinanceBankReconciliationMatchType,
  FinanceBankReconciliationStatus,
  FinanceBankStatementDirection,
  FinanceBankStatementStatus,
  FinanceJournalStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";

export type FinanceBankReconciliationActor = {
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  reason?: string;
};

type AllocationInput = {
  id: string;
  amount: Prisma.Decimal;
};

type AllocationRow = {
  amount: Prisma.Decimal;
  statementLineId?: string;
  journalLineId?: string;
};

type FinanceJournalLineReadClient = Pick<
  Prisma.TransactionClient,
  "financeJournalLine"
>;

@Injectable()
export class FinanceBankReconciliationAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  list(
    businessId: string,
    query: {
      bankAccountId?: string;
      status?: FinanceBankReconciliationStatus;
      search?: string;
    } = {},
  ) {
    const search = query.search?.trim();

    return this.prisma.financeBankReconciliation.findMany({
      where: {
        businessId,
        bankAccountId: query.bankAccountId,
        status: query.status,
        ...(search
          ? {
              OR: [
                {
                  reconciliationNumber: {
                    contains: search,
                    mode: "insensitive",
                  },
                },
                {
                  statement: {
                    statementNumber: {
                      contains: search,
                      mode: "insensitive",
                    },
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
            currency: true,
            status: true,
          },
        },
        statement: {
          select: {
            id: true,
            statementNumber: true,
            periodStart: true,
            periodEnd: true,
            openingBalance: true,
            closingBalance: true,
            status: true,
            lineCount: true,
          },
        },
        _count: {
          select: {
            matches: true,
          },
        },
      },
      orderBy: [
        { periodEnd: "desc" },
        { createdAt: "desc" },
        { reconciliationNumber: "desc" },
      ],
    });
  }

  async getRequired(
    businessId: string,
    reconciliationId: string,
  ) {
    const row =
      await this.prisma.financeBankReconciliation.findFirst({
        where: {
          id: reconciliationId,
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
                  normalBalance: true,
                },
              },
            },
          },
          statement: {
            include: {
              lines: {
                orderBy: {
                  lineNumber: "asc",
                },
              },
            },
          },
          matches: {
            include: {
              statementAllocations: {
                include: {
                  statementLine: true,
                },
              },
              journalAllocations: {
                include: {
                  journalLine: {
                    include: {
                      journal: {
                        select: {
                          id: true,
                          journalNumber: true,
                          status: true,
                          postingDate: true,
                          sourceModule: true,
                          sourceDocumentType: true,
                          sourceDocumentId: true,
                          sourceDocumentNumber: true,
                          description: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: {
              matchNumber: "asc",
            },
          },
        },
      });

    if (!row) {
      throw new NotFoundException(
        "Finance bank reconciliation not found.",
      );
    }

    return row;
  }

  async create(
    businessId: string,
    statementIdValue: unknown,
    actor: FinanceBankReconciliationActor = {},
  ) {
    const statementId = this.requiredText(
      statementIdValue,
      "Bank statement",
      120,
    );

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBusiness(tx, businessId);
        await this.assertBusiness(tx, businessId);

        const statement =
          await tx.financeBankStatement.findFirst({
            where: {
              id: statementId,
              businessId,
            },
            include: {
              bankAccount: {
                include: {
                  financeControlAccount: {
                    select: {
                      id: true,
                      code: true,
                      name: true,
                      status: true,
                      isPostingAccount: true,
                      normalBalance: true,
                    },
                  },
                },
              },
            },
          });

        if (!statement) {
          throw new NotFoundException(
            "Finance bank statement not found.",
          );
        }

        if (
          statement.status !==
          FinanceBankStatementStatus.IMPORTED
        ) {
          throw new ConflictException(
            "Only an active IMPORTED Bank Statement can be reconciled.",
          );
        }

        if (
          statement.bankAccount.financeControlAccount.code !==
            "1120" ||
          statement.bankAccount.financeControlAccount.status !==
            "ACTIVE" ||
          !statement.bankAccount.financeControlAccount
            .isPostingAccount
        ) {
          throw new ConflictException(
            "The statement Bank Account is not linked to active canonical 1120 Bank Control.",
          );
        }

        const existing =
          await tx.financeBankReconciliation.findFirst({
            where: {
              businessId,
              statementId: statement.id,
              status: {
                in: [
                  FinanceBankReconciliationStatus.OPEN,
                  FinanceBankReconciliationStatus.CLOSED,
                ],
              },
            },
          });

        if (existing) {
          return existing;
        }

        const bookOpeningBalance =
          await this.bankBalanceBefore(
            tx,
            businessId,
            statement.bankAccount.financeControlAccountId,
            statement.periodStart,
          );

        const bookClosingBalance =
          await this.bankBalanceThrough(
            tx,
            businessId,
            statement.bankAccount.financeControlAccountId,
            statement.periodEnd,
          );

        const number =
          await this.nextReconciliationNumber(
            tx,
            businessId,
          );

        const created =
          await tx.financeBankReconciliation.create({
            data: {
              businessId,
              bankAccountId: statement.bankAccountId,
              statementId: statement.id,
              reconciliationNumber: number,
              periodStart: statement.periodStart,
              periodEnd: statement.periodEnd,
              statementOpeningBalance:
                statement.openingBalance,
              statementClosingBalance:
                statement.closingBalance,
              bookOpeningBalance,
              bookClosingBalance,
              varianceAmount:
                new Prisma.Decimal(
                  statement.closingBalance,
                ).sub(bookClosingBalance),
              createdById: actor.actorUserId,
              createdByName: actor.actorName,
            },
          });

        await this.audit(
          tx,
          businessId,
          created.id,
          "FINANCE_BANK_RECONCILIATION_CREATED",
          actor,
          null,
          created,
          {
            statementNumber: statement.statementNumber,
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

  async candidates(
    businessId: string,
    reconciliationId: string,
  ) {
    const reconciliation =
      await this.getRequired(
        businessId,
        reconciliationId,
      );

    const activeMatches = reconciliation.matches.filter(
      (match) =>
        match.status ===
        FinanceBankReconciliationMatchStatus.ACTIVE,
    );

    const statementAllocated = new Map<
      string,
      Prisma.Decimal
    >();
    const journalAllocated = new Map<
      string,
      Prisma.Decimal
    >();

    for (const match of activeMatches) {
      for (const allocation of match.statementAllocations) {
        statementAllocated.set(
          allocation.statementLineId,
          (statementAllocated.get(
            allocation.statementLineId,
          ) ?? new Prisma.Decimal(0)).add(
            allocation.amount,
          ),
        );
      }

      for (const allocation of match.journalAllocations) {
        journalAllocated.set(
          allocation.journalLineId,
          (journalAllocated.get(
            allocation.journalLineId,
          ) ?? new Prisma.Decimal(0)).add(
            allocation.amount,
          ),
        );
      }
    }

    const statementLines = reconciliation.statement.lines.map(
      (line) => {
        const allocated =
          statementAllocated.get(line.id) ??
          new Prisma.Decimal(0);
        const available = new Prisma.Decimal(
          line.amount,
        ).sub(allocated);

        return {
          ...line,
          allocatedAmount: allocated.toFixed(2),
          availableAmount: available.toFixed(2),
          fullyMatched:
            available.abs().lessThan(
              new Prisma.Decimal("0.005"),
            ),
        };
      },
    );

    const rawBookLines =
      await this.bankJournalLinesForPeriod(
        this.prisma,
        businessId,
        reconciliation.bankAccount
          .financeControlAccountId,
        reconciliation.periodStart,
        reconciliation.periodEnd,
      );

    const bookLines = rawBookLines.map((line) => {
      const debit = new Prisma.Decimal(
        line.debitAmount,
      );
      const credit = new Prisma.Decimal(
        line.creditAmount,
      );
      const sideAmount = debit.greaterThan(0)
        ? debit
        : credit;
      const allocated =
        journalAllocated.get(line.id) ??
        new Prisma.Decimal(0);
      const available = sideAmount.sub(allocated);

      return {
        id: line.id,
        journalId: line.journalId,
        journalNumber: line.journal.journalNumber,
        journalStatus: line.journal.status,
        postingDate: line.journal.postingDate,
        sourceModule: line.journal.sourceModule,
        sourceDocumentType:
          line.journal.sourceDocumentType,
        sourceDocumentId: line.journal.sourceDocumentId,
        sourceDocumentNumber:
          line.journal.sourceDocumentNumber,
        description: line.description,
        debitAmount: debit.toFixed(2),
        creditAmount: credit.toFixed(2),
        allocatedAmount: allocated.toFixed(2),
        availableAmount: available.toFixed(2),
        expectedStatementDirection:
          debit.greaterThan(0)
            ? FinanceBankStatementDirection.CREDIT
            : FinanceBankStatementDirection.DEBIT,
        fullyMatched:
          available.abs().lessThan(
            new Prisma.Decimal("0.005"),
          ),
      };
    });

    return {
      reconciliation: {
        id: reconciliation.id,
        reconciliationNumber:
          reconciliation.reconciliationNumber,
        status: reconciliation.status,
        version: reconciliation.version,
        periodStart: reconciliation.periodStart,
        periodEnd: reconciliation.periodEnd,
        statementClosingBalance:
          reconciliation.statementClosingBalance,
        bookClosingBalance:
          reconciliation.bookClosingBalance,
        varianceAmount: reconciliation.varianceAmount,
      },
      statementLines,
      bookLines,
      summary: this.candidateSummary(
        statementLines,
        bookLines,
      ),
    };
  }

  async createMatch(
    businessId: string,
    reconciliationId: string,
    input: Record<string, unknown>,
    actor: FinanceBankReconciliationActor = {},
  ) {
    const statementAllocations = this.allocations(
      input.statementAllocations,
      "Statement allocations",
    );
    const journalAllocations = this.allocations(
      input.journalAllocations,
      "Book allocations",
    );
    const note = this.optionalText(input.note, 1000);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockReconciliation(
          tx,
          businessId,
          reconciliationId,
        );

        const reconciliation =
          await tx.financeBankReconciliation.findFirst({
            where: {
              id: reconciliationId,
              businessId,
            },
            include: {
              statement: true,
              bankAccount: true,
            },
          });

        if (!reconciliation) {
          throw new NotFoundException(
            "Finance bank reconciliation not found.",
          );
        }

        if (
          reconciliation.status !==
          FinanceBankReconciliationStatus.OPEN
        ) {
          throw new ConflictException(
            "Matches can be created only while reconciliation is OPEN.",
          );
        }

        if (
          reconciliation.statement.status !==
          FinanceBankStatementStatus.IMPORTED
        ) {
          throw new ConflictException(
            "The linked Bank Statement is no longer active.",
          );
        }

        const statementLines =
          await tx.financeBankStatementLine.findMany({
            where: {
              businessId,
              statementId: reconciliation.statementId,
              id: {
                in: statementAllocations.map(
                  (row) => row.id,
                ),
              },
            },
          });

        if (
          statementLines.length !==
          statementAllocations.length
        ) {
          throw new BadRequestException(
            "One or more Statement allocation lines are invalid.",
          );
        }

        const journalLines =
          await tx.financeJournalLine.findMany({
            where: {
              id: {
                in: journalAllocations.map(
                  (row) => row.id,
                ),
              },
              accountId:
                reconciliation.bankAccount
                  .financeControlAccountId,
              journal: {
                businessId,
                status: {
                  in: [
                    FinanceJournalStatus.POSTED,
                    FinanceJournalStatus.REVERSED,
                  ],
                },
                postingDate: {
                  gte: reconciliation.periodStart,
                  lte: reconciliation.periodEnd,
                },
              },
            },
            include: {
              journal: true,
            },
          });

        if (
          journalLines.length !==
          journalAllocations.length
        ) {
          throw new BadRequestException(
            "One or more Book allocation lines are not eligible in-period Bank Control journal lines.",
          );
        }

        const existingStatement =
          await tx.financeBankReconciliationStatementAllocation.findMany({
            where: {
              businessId,
              statementLineId: {
                in: statementAllocations.map(
                  (row) => row.id,
                ),
              },
              match: {
                reconciliationId,
                status:
                  FinanceBankReconciliationMatchStatus.ACTIVE,
              },
            },
            select: {
              statementLineId: true,
              amount: true,
            },
          });

        const existingJournal =
          await tx.financeBankReconciliationJournalAllocation.findMany({
            where: {
              businessId,
              journalLineId: {
                in: journalAllocations.map(
                  (row) => row.id,
                ),
              },
              match: {
                reconciliationId,
                status:
                  FinanceBankReconciliationMatchStatus.ACTIVE,
              },
            },
            select: {
              journalLineId: true,
              amount: true,
            },
          });

        const statementUsed = this.sumById(
          existingStatement,
          "statementLineId",
        );
        const journalUsed = this.sumById(
          existingJournal,
          "journalLineId",
        );

        const statementDirection =
          statementLines[0].direction;

        if (
          statementLines.some(
            (row) =>
              row.direction !== statementDirection,
          )
        ) {
          throw new BadRequestException(
            "Grouped Statement allocations must use a single direction.",
          );
        }

        for (const allocation of statementAllocations) {
          const line = statementLines.find(
            (row) => row.id === allocation.id,
          )!;
          const used =
            statementUsed.get(line.id) ??
            new Prisma.Decimal(0);
          const available = new Prisma.Decimal(
            line.amount,
          ).sub(used);

          if (
            allocation.amount.greaterThan(
              available.add("0.004"),
            )
          ) {
            throw new ConflictException(
              `Statement line ${line.lineNumber} has only ${available.toFixed(2)} remaining.`,
            );
          }
        }

        for (const allocation of journalAllocations) {
          const line = journalLines.find(
            (row) => row.id === allocation.id,
          )!;
          const debit = new Prisma.Decimal(
            line.debitAmount,
          );
          const expectedDirection =
            debit.greaterThan(0)
              ? FinanceBankStatementDirection.CREDIT
              : FinanceBankStatementDirection.DEBIT;

          if (
            expectedDirection !==
            statementDirection
          ) {
            throw new BadRequestException(
              "Statement CREDIT lines must match Bank Control debits, and Statement DEBIT lines must match Bank Control credits.",
            );
          }

          const sideAmount =
            expectedDirection ===
            FinanceBankStatementDirection.CREDIT
              ? debit
              : new Prisma.Decimal(line.creditAmount);
          const used =
            journalUsed.get(line.id) ??
            new Prisma.Decimal(0);
          const available = sideAmount.sub(used);

          if (
            allocation.amount.greaterThan(
              available.add("0.004"),
            )
          ) {
            throw new ConflictException(
              `Book line ${line.journal.journalNumber} has only ${available.toFixed(2)} remaining.`,
            );
          }
        }

        const statementTotal = statementAllocations.reduce(
          (sum, row) => sum.add(row.amount),
          new Prisma.Decimal(0),
        );
        const bookTotal = journalAllocations.reduce(
          (sum, row) => sum.add(row.amount),
          new Prisma.Decimal(0),
        );

        if (!this.sameMoney(statementTotal, bookTotal)) {
          throw new BadRequestException(
            `Match allocations must balance exactly. Statement ${statementTotal.toFixed(2)} vs Book ${bookTotal.toFixed(2)}.`,
          );
        }

        const matchType = this.matchType(
          statementAllocations.length,
          journalAllocations.length,
        );
        const confidence = this.confidence(
          statementLines,
          journalLines,
          statementTotal,
        );
        const matchNumber =
          await this.nextMatchNumber(
            tx,
            reconciliationId,
          );

        const created =
          await tx.financeBankReconciliationMatch.create({
            data: {
              businessId,
              reconciliationId,
              matchNumber,
              matchType,
              confidence,
              statementAmount:
                statementTotal.toDecimalPlaces(2),
              bookAmount: bookTotal.toDecimalPlaces(2),
              varianceAmount: new Prisma.Decimal(0),
              note,
              matchedById: actor.actorUserId,
              matchedByName: actor.actorName,
              statementAllocations: {
                create: statementAllocations.map(
                  (row) => ({
                    businessId,
                    statementLineId: row.id,
                    amount:
                      row.amount.toDecimalPlaces(2),
                  }),
                ),
              },
              journalAllocations: {
                create: journalAllocations.map(
                  (row) => ({
                    businessId,
                    journalLineId: row.id,
                    amount:
                      row.amount.toDecimalPlaces(2),
                  }),
                ),
              },
            },
            include: {
              statementAllocations: true,
              journalAllocations: true,
            },
          });

        await this.audit(
          tx,
          businessId,
          reconciliation.id,
          "FINANCE_BANK_RECONCILIATION_MATCH_CREATED",
          actor,
          null,
          created,
          {
            matchType,
            confidence,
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

  async voidMatch(
    businessId: string,
    reconciliationId: string,
    matchId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankReconciliationActor,
  ) {
    const expectedVersion = this.expectedVersion(
      expectedVersionValue,
    );
    const reason = this.requiredText(
      actor.reason,
      "Unmatch reason",
      1000,
    );

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockReconciliation(
          tx,
          businessId,
          reconciliationId,
        );

        const reconciliation =
          await tx.financeBankReconciliation.findFirst({
            where: {
              id: reconciliationId,
              businessId,
            },
          });

        if (!reconciliation) {
          throw new NotFoundException(
            "Finance bank reconciliation not found.",
          );
        }

        if (
          reconciliation.status !==
          FinanceBankReconciliationStatus.OPEN
        ) {
          throw new ConflictException(
            "Matches can be removed only while reconciliation is OPEN.",
          );
        }

        const current =
          await tx.financeBankReconciliationMatch.findFirst({
            where: {
              id: matchId,
              businessId,
              reconciliationId,
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Finance bank reconciliation match not found.",
          );
        }

        if (
          current.status ===
          FinanceBankReconciliationMatchStatus.VOIDED
        ) {
          return current;
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Reconciliation match changed concurrently. Refresh and retry.",
          );
        }

        const changed =
          await tx.financeBankReconciliationMatch.updateMany({
            where: {
              id: current.id,
              reconciliationId,
              status:
                FinanceBankReconciliationMatchStatus.ACTIVE,
              version: expectedVersion,
            },
            data: {
              status:
                FinanceBankReconciliationMatchStatus.VOIDED,
              voidedAt: new Date(),
              voidedById: actor.actorUserId,
              voidedByName: actor.actorName,
              voidReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Reconciliation match changed concurrently. Refresh and retry.",
          );
        }

        const updated =
          await tx.financeBankReconciliationMatch.findUniqueOrThrow({
            where: {
              id: current.id,
            },
            include: {
              statementAllocations: true,
              journalAllocations: true,
            },
          });

        await this.audit(
          tx,
          businessId,
          reconciliation.id,
          "FINANCE_BANK_RECONCILIATION_MATCH_VOIDED",
          { ...actor, reason },
          current,
          updated,
          {
            allocationsPreserved: true,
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

  async close(
    businessId: string,
    reconciliationId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankReconciliationActor,
  ) {
    const expectedVersion = this.expectedVersion(
      expectedVersionValue,
    );
    const reason = this.requiredText(
      actor.reason,
      "Close reason",
      1000,
    );

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockReconciliation(
          tx,
          businessId,
          reconciliationId,
        );

        const current =
          await tx.financeBankReconciliation.findFirst({
            where: {
              id: reconciliationId,
              businessId,
            },
            include: {
              statement: {
                include: {
                  lines: true,
                },
              },
              bankAccount: true,
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Finance bank reconciliation not found.",
          );
        }

        if (
          current.status ===
          FinanceBankReconciliationStatus.CLOSED
        ) {
          return current;
        }

        if (
          current.status !==
          FinanceBankReconciliationStatus.OPEN
        ) {
          throw new ConflictException(
            "Only an OPEN reconciliation can be closed.",
          );
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        if (
          current.statement.status !==
          FinanceBankStatementStatus.IMPORTED
        ) {
          throw new ConflictException(
            "The linked Bank Statement is no longer active.",
          );
        }

        if (
          current.createdById &&
          current.createdById === actor.actorUserId &&
          String(actor.actorRole ?? "").toUpperCase() !==
            "OWNER"
        ) {
          throw new ConflictException(
            "Maker-checker control requires another authorized user to close this reconciliation.",
          );
        }

        const snapshot =
          await this.reconciliationSnapshot(
            tx,
            current,
          );

        if (
          snapshot.statementUnmatchedAmount !== "0.00" ||
          snapshot.bookUnmatchedAmount !== "0.00"
        ) {
          throw new ConflictException(
            "Reconciliation cannot close while Statement or Book amounts remain unmatched.",
          );
        }

        if (
          snapshot.statementClosingBalance !==
            snapshot.bookClosingBalance ||
          snapshot.varianceAmount !== "0.00"
        ) {
          throw new ConflictException(
            "Reconciliation cannot close until Statement and Finance Bank closing balances agree with zero variance.",
          );
        }

        const changed =
          await tx.financeBankReconciliation.updateMany({
            where: {
              id: current.id,
              businessId,
              status:
                FinanceBankReconciliationStatus.OPEN,
              version: expectedVersion,
            },
            data: {
              status:
                FinanceBankReconciliationStatus.CLOSED,
              bookOpeningBalance:
                new Prisma.Decimal(
                  snapshot.bookOpeningBalance,
                ),
              bookClosingBalance:
                new Prisma.Decimal(
                  snapshot.bookClosingBalance,
                ),
              varianceAmount:
                new Prisma.Decimal(
                  snapshot.varianceAmount,
                ),
              closeSnapshot:
                snapshot as Prisma.InputJsonValue,
              closedAt: new Date(),
              closedById: actor.actorUserId,
              closedByName: actor.actorName,
              closeReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        const updated =
          await tx.financeBankReconciliation.findUniqueOrThrow({
            where: {
              id: current.id,
            },
          });

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_RECONCILIATION_CLOSED",
          { ...actor, reason },
          current,
          updated,
          {
            closeSnapshot: snapshot,
            makerChecker:
              Boolean(current.createdById) &&
              current.createdById !== actor.actorUserId,
            ownerOverride:
              current.createdById === actor.actorUserId &&
              String(actor.actorRole ?? "").toUpperCase() ===
                "OWNER",
          },
        );

        return updated;
      },
      {
        maxWait: 10000,
        timeout: 45000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }

  async reopen(
    businessId: string,
    reconciliationId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankReconciliationActor,
  ) {
    const expectedVersion = this.expectedVersion(
      expectedVersionValue,
    );
    const reason = this.requiredText(
      actor.reason,
      "Reopen reason",
      1000,
    );

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockReconciliation(
          tx,
          businessId,
          reconciliationId,
        );

        const current =
          await tx.financeBankReconciliation.findFirst({
            where: {
              id: reconciliationId,
              businessId,
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Finance bank reconciliation not found.",
          );
        }

        if (
          current.status ===
          FinanceBankReconciliationStatus.OPEN
        ) {
          return current;
        }

        if (
          current.status !==
          FinanceBankReconciliationStatus.CLOSED
        ) {
          throw new ConflictException(
            "Only a CLOSED reconciliation can be reopened.",
          );
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        const changed =
          await tx.financeBankReconciliation.updateMany({
            where: {
              id: current.id,
              businessId,
              status:
                FinanceBankReconciliationStatus.CLOSED,
              version: expectedVersion,
            },
            data: {
              status:
                FinanceBankReconciliationStatus.OPEN,
              reopenedAt: new Date(),
              reopenedById: actor.actorUserId,
              reopenedByName: actor.actorName,
              reopenReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        const updated =
          await tx.financeBankReconciliation.findUniqueOrThrow({
            where: {
              id: current.id,
            },
          });

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_RECONCILIATION_REOPENED",
          { ...actor, reason },
          current,
          updated,
          {
            priorCloseSnapshot: current.closeSnapshot,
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

  async voidReconciliation(
    businessId: string,
    reconciliationId: string,
    expectedVersionValue: unknown,
    actor: FinanceBankReconciliationActor,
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
        await this.lockReconciliation(
          tx,
          businessId,
          reconciliationId,
        );

        const current =
          await tx.financeBankReconciliation.findFirst({
            where: {
              id: reconciliationId,
              businessId,
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Finance bank reconciliation not found.",
          );
        }

        if (
          current.status ===
          FinanceBankReconciliationStatus.VOIDED
        ) {
          return current;
        }

        if (
          current.status !==
          FinanceBankReconciliationStatus.OPEN
        ) {
          throw new ConflictException(
            "A CLOSED reconciliation must be reopened before it can be voided.",
          );
        }

        if (current.version !== expectedVersion) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        const activeMatches =
          await tx.financeBankReconciliationMatch.count({
            where: {
              reconciliationId: current.id,
              status:
                FinanceBankReconciliationMatchStatus.ACTIVE,
            },
          });

        if (activeMatches > 0) {
          throw new ConflictException(
            "Remove active reconciliation matches before voiding the reconciliation.",
          );
        }

        const changed =
          await tx.financeBankReconciliation.updateMany({
            where: {
              id: current.id,
              businessId,
              status:
                FinanceBankReconciliationStatus.OPEN,
              version: expectedVersion,
            },
            data: {
              status:
                FinanceBankReconciliationStatus.VOIDED,
              voidedAt: new Date(),
              voidedById: actor.actorUserId,
              voidedByName: actor.actorName,
              voidReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            "Finance bank reconciliation changed concurrently. Refresh and retry.",
          );
        }

        const updated =
          await tx.financeBankReconciliation.findUniqueOrThrow({
            where: {
              id: current.id,
            },
          });

        await this.audit(
          tx,
          businessId,
          current.id,
          "FINANCE_BANK_RECONCILIATION_VOIDED",
          { ...actor, reason },
          current,
          updated,
          {
            matchesPreserved: true,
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

  private async reconciliationSnapshot(
    tx: Prisma.TransactionClient,
    reconciliation: {
      id: string;
      businessId: string;
      periodStart: Date;
      periodEnd: Date;
      statementOpeningBalance: Prisma.Decimal;
      statementClosingBalance: Prisma.Decimal;
      bankAccount: {
        financeControlAccountId: string;
      };
      statement: {
        lines: Array<{
          id: string;
          amount: Prisma.Decimal;
        }>;
      };
    },
  ) {
    const statementLineIds =
      reconciliation.statement.lines.map(
        (line) => line.id,
      );

    const statementAllocations =
      await tx.financeBankReconciliationStatementAllocation.findMany({
        where: {
          businessId: reconciliation.businessId,
          statementLineId: {
            in: statementLineIds,
          },
          match: {
            reconciliationId: reconciliation.id,
            status:
              FinanceBankReconciliationMatchStatus.ACTIVE,
          },
        },
        select: {
          statementLineId: true,
          amount: true,
        },
      });

    const bookLines =
      await this.bankJournalLinesForPeriod(
        tx,
        reconciliation.businessId,
        reconciliation.bankAccount
          .financeControlAccountId,
        reconciliation.periodStart,
        reconciliation.periodEnd,
      );

    const journalAllocations =
      await tx.financeBankReconciliationJournalAllocation.findMany({
        where: {
          businessId: reconciliation.businessId,
          journalLineId: {
            in: bookLines.map((line) => line.id),
          },
          match: {
            reconciliationId: reconciliation.id,
            status:
              FinanceBankReconciliationMatchStatus.ACTIVE,
          },
        },
        select: {
          journalLineId: true,
          amount: true,
        },
      });

    const statementUsed = this.sumById(
      statementAllocations,
      "statementLineId",
    );
    const journalUsed = this.sumById(
      journalAllocations,
      "journalLineId",
    );

    let statementUnmatched = new Prisma.Decimal(0);

    for (const line of reconciliation.statement.lines) {
      const used =
        statementUsed.get(line.id) ??
        new Prisma.Decimal(0);
      statementUnmatched = statementUnmatched.add(
        new Prisma.Decimal(line.amount).sub(used),
      );
    }

    let bookUnmatched = new Prisma.Decimal(0);

    for (const line of bookLines) {
      const debit = new Prisma.Decimal(
        line.debitAmount,
      );
      const amount = debit.greaterThan(0)
        ? debit
        : new Prisma.Decimal(line.creditAmount);
      const used =
        journalUsed.get(line.id) ??
        new Prisma.Decimal(0);
      bookUnmatched = bookUnmatched.add(
        amount.sub(used),
      );
    }

    const bookOpeningBalance =
      await this.bankBalanceBefore(
        tx,
        reconciliation.businessId,
        reconciliation.bankAccount
          .financeControlAccountId,
        reconciliation.periodStart,
      );

    const bookClosingBalance =
      await this.bankBalanceThrough(
        tx,
        reconciliation.businessId,
        reconciliation.bankAccount
          .financeControlAccountId,
        reconciliation.periodEnd,
      );

    const statementClosingBalance =
      new Prisma.Decimal(
        reconciliation.statementClosingBalance,
      ).toDecimalPlaces(2);

    return {
      generatedAt: new Date().toISOString(),
      statementOpeningBalance:
        new Prisma.Decimal(
          reconciliation.statementOpeningBalance,
        ).toFixed(2),
      statementClosingBalance:
        statementClosingBalance.toFixed(2),
      bookOpeningBalance:
        bookOpeningBalance.toFixed(2),
      bookClosingBalance:
        bookClosingBalance.toFixed(2),
      statementUnmatchedAmount:
        statementUnmatched.toDecimalPlaces(2).toFixed(2),
      bookUnmatchedAmount:
        bookUnmatched.toDecimalPlaces(2).toFixed(2),
      varianceAmount:
        statementClosingBalance
          .sub(bookClosingBalance)
          .toDecimalPlaces(2)
          .toFixed(2),
      activeMatchCount:
        await tx.financeBankReconciliationMatch.count({
          where: {
            reconciliationId: reconciliation.id,
            status:
              FinanceBankReconciliationMatchStatus.ACTIVE,
          },
        }),
      createsAccountingEvent: false,
      createsFinanceJournal: false,
    };
  }

  private candidateSummary(
    statementLines: Array<{
      availableAmount: string;
    }>,
    bookLines: Array<{
      availableAmount: string;
    }>,
  ) {
    const statementUnmatched = statementLines.reduce(
      (sum, line) =>
        sum.add(line.availableAmount),
      new Prisma.Decimal(0),
    );
    const bookUnmatched = bookLines.reduce(
      (sum, line) =>
        sum.add(line.availableAmount),
      new Prisma.Decimal(0),
    );

    return {
      statementLineCount: statementLines.length,
      bookLineCount: bookLines.length,
      statementUnmatchedAmount:
        statementUnmatched.toFixed(2),
      bookUnmatchedAmount:
        bookUnmatched.toFixed(2),
    };
  }

  private bankJournalLinesForPeriod(
    tx: FinanceJournalLineReadClient,
    businessId: string,
    accountId: string,
    periodStart: Date,
    periodEnd: Date,
  ) {
    return tx.financeJournalLine.findMany({
      where: {
        accountId,
        OR: [
          {
            debitAmount: {
              gt: new Prisma.Decimal(0),
            },
          },
          {
            creditAmount: {
              gt: new Prisma.Decimal(0),
            },
          },
        ],
        journal: {
          businessId,
          status: {
            in: [
              FinanceJournalStatus.POSTED,
              FinanceJournalStatus.REVERSED,
            ],
          },
          postingDate: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
      },
      include: {
        journal: true,
      },
      orderBy: [
        {
          journal: {
            postingDate: "asc",
          },
        },
        {
          lineNumber: "asc",
        },
      ],
    });
  }

  private async bankBalanceBefore(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountId: string,
    periodStart: Date,
  ) {
    const lines = await tx.financeJournalLine.findMany({
      where: {
        accountId,
        journal: {
          businessId,
          status: {
            in: [
              FinanceJournalStatus.POSTED,
              FinanceJournalStatus.REVERSED,
            ],
          },
          postingDate: {
            lt: periodStart,
          },
        },
      },
      select: {
        debitAmount: true,
        creditAmount: true,
      },
    });

    return this.netDebitBalance(lines);
  }

  private async bankBalanceThrough(
    tx: Prisma.TransactionClient,
    businessId: string,
    accountId: string,
    periodEnd: Date,
  ) {
    const lines = await tx.financeJournalLine.findMany({
      where: {
        accountId,
        journal: {
          businessId,
          status: {
            in: [
              FinanceJournalStatus.POSTED,
              FinanceJournalStatus.REVERSED,
            ],
          },
          postingDate: {
            lte: periodEnd,
          },
        },
      },
      select: {
        debitAmount: true,
        creditAmount: true,
      },
    });

    return this.netDebitBalance(lines);
  }

  private netDebitBalance(
    lines: Array<{
      debitAmount: Prisma.Decimal;
      creditAmount: Prisma.Decimal;
    }>,
  ) {
    let debit = new Prisma.Decimal(0);
    let credit = new Prisma.Decimal(0);

    for (const line of lines) {
      debit = debit.add(line.debitAmount);
      credit = credit.add(line.creditAmount);
    }

    return debit.sub(credit).toDecimalPlaces(2);
  }

  private allocations(
    value: unknown,
    label: string,
  ): AllocationInput[] {
    if (!Array.isArray(value) || value.length < 1) {
      throw new BadRequestException(
        `${label} are required.`,
      );
    }

    if (value.length > 50) {
      throw new BadRequestException(
        `${label} cannot exceed 50 rows per match.`,
      );
    }

    const ids = new Set<string>();

    return value.map((raw, index) => {
      if (
        !raw ||
        typeof raw !== "object" ||
        Array.isArray(raw)
      ) {
        throw new BadRequestException(
          `${label} row ${index + 1} is invalid.`,
        );
      }

      const row = raw as Record<string, unknown>;
      const id = this.requiredText(
        row.id,
        `${label} row ${index + 1} ID`,
        120,
      );

      if (ids.has(id)) {
        throw new BadRequestException(
          `${label} contain duplicate ID ${id}.`,
        );
      }

      ids.add(id);

      return {
        id,
        amount: this.positiveMoney(
          row.amount,
          `${label} row ${index + 1} amount`,
        ),
      };
    });
  }

  private confidence(
    statementLines: Array<{
      reference: string | null;
      externalTransactionId: string | null;
      transactionDate: Date;
    }>,
    journalLines: Array<{
      journal: {
        postingDate: Date;
        sourceDocumentId: string | null;
        sourceDocumentNumber: string | null;
      };
    }>,
    amount: Prisma.Decimal,
  ) {
    const statementTokens = new Set(
      statementLines
        .flatMap((line) => [
          line.reference,
          line.externalTransactionId,
        ])
        .filter(
          (value): value is string =>
            typeof value === "string" &&
            Boolean(value.trim()),
        )
        .map((value) =>
          value.trim().toUpperCase(),
        ),
    );

    const journalTokens = new Set(
      journalLines
        .flatMap((line) => [
          line.journal.sourceDocumentId,
          line.journal.sourceDocumentNumber,
        ])
        .filter(
          (value): value is string =>
            typeof value === "string" &&
            Boolean(value.trim()),
        )
        .map((value) =>
          value.trim().toUpperCase(),
        ),
    );

    if (
      [...statementTokens].some((token) =>
        journalTokens.has(token),
      )
    ) {
      return FinanceBankReconciliationConfidence.EXACT_REFERENCE;
    }

    if (
      amount.greaterThan(0) &&
      statementLines.some((statement) =>
        journalLines.some(
          (journal) =>
            Math.abs(
              statement.transactionDate.getTime() -
                journal.journal.postingDate.getTime(),
            ) <=
            3 * 24 * 60 * 60 * 1000,
        ),
      )
    ) {
      return FinanceBankReconciliationConfidence.EXACT_AMOUNT_DATE;
    }

    return FinanceBankReconciliationConfidence.MANUAL;
  }

  private matchType(
    statementCount: number,
    journalCount: number,
  ) {
    if (statementCount === 1 && journalCount === 1) {
      return FinanceBankReconciliationMatchType.ONE_TO_ONE;
    }
    if (statementCount > 1 && journalCount === 1) {
      return FinanceBankReconciliationMatchType.MANY_TO_ONE;
    }
    if (statementCount === 1 && journalCount > 1) {
      return FinanceBankReconciliationMatchType.ONE_TO_MANY;
    }
    return FinanceBankReconciliationMatchType.MANY_TO_MANY;
  }

  private sumById(
    rows: AllocationRow[],
    key: "statementLineId" | "journalLineId",
  ) {
    const result = new Map<string, Prisma.Decimal>();

    for (const row of rows) {
      const rawId = row[key];

      if (!rawId) {
        continue;
      }

      const id = rawId;
      result.set(
        id,
        (result.get(id) ?? new Prisma.Decimal(0)).add(
          row.amount,
        ),
      );
    }

    return result;
  }

  private async nextReconciliationNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const count =
      await tx.financeBankReconciliation.count({
        where: { businessId },
      });

    return `BRC-${String(count + 1).padStart(6, "0")}`;
  }

  private async nextMatchNumber(
    tx: Prisma.TransactionClient,
    reconciliationId: string,
  ) {
    const count =
      await tx.financeBankReconciliationMatch.count({
        where: { reconciliationId },
      });

    return count + 1;
  }

  private expectedVersion(value: unknown) {
    const parsed = Number(value);

    if (
      !Number.isInteger(parsed) ||
      parsed < 1
    ) {
      throw new BadRequestException(
        "Expected version is required.",
      );
    }

    return parsed;
  }

  private positiveMoney(
    value: unknown,
    label: string,
  ) {
    let amount: Prisma.Decimal;

    try {
      amount = new Prisma.Decimal(
        String(value ?? "").trim(),
      );
    } catch {
      throw new BadRequestException(
        `${label} must be a valid decimal amount.`,
      );
    }

    if (
      !amount.greaterThan(0) ||
      !amount
        .mul(100)
        .equals(
          amount.mul(100).toDecimalPlaces(0),
        )
    ) {
      throw new BadRequestException(
        `${label} must be positive with at most 2 decimals.`,
      );
    }

    return amount.toDecimalPlaces(2);
  }

  private requiredText(
    value: unknown,
    label: string,
    maxLength: number,
  ) {
    const text = String(value ?? "").trim();

    if (!text) {
      throw new BadRequestException(
        `${label} is required.`,
      );
    }

    return text.slice(0, maxLength);
  }

  private optionalText(
    value: unknown,
    maxLength: number,
  ) {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, maxLength) : null;
  }

  private sameMoney(
    left: Prisma.Decimal,
    right: Prisma.Decimal,
  ) {
    return left
      .sub(right)
      .abs()
      .lessThan(
        new Prisma.Decimal("0.005"),
      );
  }

  private async lockBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ lockResult: string | null }>>(
      Prisma.sql`
        SELECT CAST(
          pg_advisory_xact_lock(
            hashtext(${`SOFTZENO:FINANCE_BANK_RECON:${businessId}`})
          )
          AS text
        ) AS "lockResult"
      `,
    );

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new ConflictException(
        "Unable to acquire Finance bank-reconciliation governance lock.",
      );
    }
  }

  private async lockReconciliation(
    tx: Prisma.TransactionClient,
    businessId: string,
    reconciliationId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ lockResult: string | null }>>(
      Prisma.sql`
        SELECT CAST(
          pg_advisory_xact_lock(
            hashtext(
              ${`SOFTZENO:FINANCE_BANK_RECON:${businessId}:${reconciliationId}`}
            )
          )
          AS text
        ) AS "lockResult"
      `,
    );

    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new ConflictException(
        "Unable to acquire Finance bank-reconciliation governance lock.",
      );
    }
  }

  private async assertBusiness(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });

    if (!business) {
      throw new NotFoundException(
        "Business not found.",
      );
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    reconciliationId: string,
    action: string,
    actor: FinanceBankReconciliationActor,
    before: unknown,
    after: unknown,
    metadata: Record<string, unknown> = {},
  ) {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType:
          "FINANCE_BANK_RECONCILIATION",
        entityId: reconciliationId,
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
          authority: "C-W1-F4D",
          externalEvidenceOnly: true,
          createsAccountingEvent: false,
          createsFinanceJournal: false,
          immutableMatches: true,
          ...metadata,
        } as Prisma.InputJsonValue,
      },
    });
  }
}
