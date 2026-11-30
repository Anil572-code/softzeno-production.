import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  FinanceAccountClass,
  FinanceAccountStatus,
  FinanceCashFlowClass,
  FinanceDimensionType,
  FinanceJournalStatus,
  FinanceJournalType,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_AUTHORITATIVE_JOURNAL_STATUSES,
  FINANCE_REPORTING_LIMITS,
} from "../constants/finance-reporting.constants";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  FinanceBalanceSheetQuery,
  FinanceBalanceSheetResult,
  FinanceCashFlowQuery,
  FinanceCashFlowResult,
  FinanceGeneralLedgerQuery,
  FinanceGeneralLedgerResult,
  FinanceJournalRegisterQuery,
  FinanceProfitAndLossQuery,
  FinanceProfitAndLossResult,
  FinanceReportingDimensionFilter,
  FinanceReportingScope,
  FinanceTrialBalanceQuery,
  FinanceTrialBalanceResult,
} from "../contracts/finance-reporting.contract";

const D = (value: unknown = 0) => new Prisma.Decimal(value as any);

@Injectable()
export class FinanceFinancialReportingService {
  constructor(private readonly prisma: PrismaService) {}

  async trialBalance(businessId: string, query: FinanceTrialBalanceQuery): Promise<FinanceTrialBalanceResult> {
    const scope = this.normalizeScope(query);
    const accounts = await this.loadAccounts(businessId);
    const hierarchy = this.hierarchyPaths(accounts);
    const opening = scope.from
      ? await this.aggregateByAccount(businessId, { ...scope, to: this.before(scope.from), from: undefined })
      : new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    const movement = await this.aggregateByAccount(businessId, scope);

    const rows = accounts
      .filter((account: any) => account.isPostingAccount)
      .map((account: any) => {
        const open = opening.get(account.id) ?? { debit: D(0), credit: D(0) };
        const move = movement.get(account.id) ?? { debit: D(0), credit: D(0) };
        const openingNet = open.debit.sub(open.credit);
        const closingNet = openingNet.add(move.debit).sub(move.credit);
        const splitOpen = this.splitDebitCredit(openingNet);
        const splitClose = this.splitDebitCredit(closingNet);
        return {
          accountId: account.id,
          code: account.code,
          name: account.name,
          accountClass: account.class,
          normalBalance: account.normalBalance,
          hierarchyPath: hierarchy.get(account.id) ?? [account.code],
          openingDebit: splitOpen.debit.toFixed(2),
          openingCredit: splitOpen.credit.toFixed(2),
          periodDebit: move.debit.toFixed(2),
          periodCredit: move.credit.toFixed(2),
          closingDebit: splitClose.debit.toFixed(2),
          closingCredit: splitClose.credit.toFixed(2),
        };
      })
      .filter((row: any) => query.includeZeroAccounts || [row.openingDebit, row.openingCredit, row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit].some((v) => v !== "0.00"))
      .sort((a: any, b: any) => a.code.localeCompare(b.code));

    const totals = rows.reduce(
      (acc: any, row: any) => ({
        openingDebit: acc.openingDebit.add(row.openingDebit),
        openingCredit: acc.openingCredit.add(row.openingCredit),
        periodDebit: acc.periodDebit.add(row.periodDebit),
        periodCredit: acc.periodCredit.add(row.periodCredit),
        closingDebit: acc.closingDebit.add(row.closingDebit),
        closingCredit: acc.closingCredit.add(row.closingCredit),
      }),
      { openingDebit: D(0), openingCredit: D(0), periodDebit: D(0), periodCredit: D(0), closingDebit: D(0), closingCredit: D(0) },
    );
    const difference = totals.closingDebit.sub(totals.closingCredit);
    return {
      generatedAt: new Date().toISOString(),
      fromPostingDate: scope.from?.toISOString(),
      toPostingDate: scope.to.toISOString(),
      rows,
      totals: {
        openingDebit: totals.openingDebit.toFixed(2),
        openingCredit: totals.openingCredit.toFixed(2),
        periodDebit: totals.periodDebit.toFixed(2),
        periodCredit: totals.periodCredit.toFixed(2),
        closingDebit: totals.closingDebit.toFixed(2),
        closingCredit: totals.closingCredit.toFixed(2),
        closingDifference: difference.toFixed(2),
      },
      balanced: difference.equals(0),
    };
  }

  async generalLedger(businessId: string, query: FinanceGeneralLedgerQuery): Promise<FinanceGeneralLedgerResult> {
    const scope = this.normalizeScope(query);
    const page = this.positiveInt(query.page ?? 1, "page", 1, Number.MAX_SAFE_INTEGER);
    const pageSize = this.positiveInt(query.pageSize ?? 100, "pageSize", 1, FINANCE_REPORTING_LIMITS.GENERAL_LEDGER_PAGE_SIZE);
    const account = await this.prisma.financeAccount.findFirst({
      where: { id: query.accountId, businessId },
      select: { id: true, code: true, name: true, class: true, normalBalance: true, isPostingAccount: true },
    });
    if (!account) throw new NotFoundException("Finance account not found.");
    if (!account.isPostingAccount) throw new BadRequestException("General Ledger is available for posting accounts only.");

    const baseWhere = this.lineWhere(businessId, scope, query.accountId);
    const totalEntries = await this.prisma.financeJournalLine.count({ where: baseWhere });
    if (totalEntries > FINANCE_REPORTING_LIMITS.GENERAL_LEDGER_MAX_SCAN_LINES) {
      throw new ConflictException(`General Ledger scope contains ${totalEntries} lines. Narrow the period/dimensions before drill-down.`);
    }
    const all = await this.prisma.financeJournalLine.findMany({
      where: baseWhere,
      orderBy: [
        { journal: { postingDate: "asc" } },
        { journal: { journalNumber: "asc" } },
        { lineNumber: "asc" },
        { id: "asc" },
      ],
      include: {
        journal: {
          select: {
            id: true, journalNumber: true, type: true, status: true, postingDate: true, businessDate: true,
            sourceModule: true, sourceDocumentType: true, sourceDocumentId: true, sourceDocumentNumber: true,
            accountingEvent: { select: { id: true, eventId: true } },
          },
        },
        dimensions: { include: { dimension: { select: { id: true, code: true, name: true } } } },
      },
    });
    const openingAgg = scope.from
      ? await this.prisma.financeJournalLine.aggregate({
          where: this.lineWhere(businessId, { ...scope, from: undefined, to: this.before(scope.from) }, query.accountId),
          _sum: { debitAmount: true, creditAmount: true },
        })
      : { _sum: { debitAmount: D(0), creditAmount: D(0) } };
    const openingNet = D(openingAgg._sum.debitAmount ?? 0).sub(openingAgg._sum.creditAmount ?? 0);
    const opening = this.splitDebitCredit(openingNet);
    let running = openingNet;
    const enriched = all.map((line: any) => {
      running = running.add(line.debitAmount).sub(line.creditAmount);
      const split = this.splitDebitCredit(running);
      return {
        journalLineId: line.id,
        journalId: line.journal.id,
        journalNumber: line.journal.journalNumber,
        journalType: line.journal.type,
        journalStatus: line.journal.status,
        postingDate: line.journal.postingDate.toISOString(),
        businessDate: line.journal.businessDate.toISOString(),
        description: line.description,
        debit: line.debitAmount.toFixed(2),
        credit: line.creditAmount.toFixed(2),
        runningDebit: split.debit.toFixed(2),
        runningCredit: split.credit.toFixed(2),
        sourceModule: line.journal.sourceModule ?? undefined,
        sourceDocumentType: line.journal.sourceDocumentType ?? undefined,
        sourceDocumentId: line.journal.sourceDocumentId ?? undefined,
        sourceDocumentNumber: line.journal.sourceDocumentNumber ?? undefined,
        accountingEventId: line.journal.accountingEvent?.id,
        accountingEventExternalId: line.journal.accountingEvent?.eventId,
        dimensions: line.dimensions.map((binding: any) => ({
          type: binding.dimensionType,
          dimensionId: binding.dimension.id,
          code: binding.dimension.code,
          name: binding.dimension.name,
        })),
      };
    });
    const periodDebit = all.reduce((sum: Prisma.Decimal, line: any) => sum.add(line.debitAmount), D(0));
    const periodCredit = all.reduce((sum: Prisma.Decimal, line: any) => sum.add(line.creditAmount), D(0));
    const closing = this.splitDebitCredit(openingNet.add(periodDebit).sub(periodCredit));
    const start = (page - 1) * pageSize;
    return {
      generatedAt: new Date().toISOString(),
      account: { id: account.id, code: account.code, name: account.name, accountClass: account.class, normalBalance: account.normalBalance },
      fromPostingDate: scope.from?.toISOString(),
      toPostingDate: scope.to.toISOString(),
      openingDebit: opening.debit.toFixed(2),
      openingCredit: opening.credit.toFixed(2),
      page,
      pageSize,
      totalEntries,
      entries: enriched.slice(start, start + pageSize),
      periodDebit: periodDebit.toFixed(2),
      periodCredit: periodCredit.toFixed(2),
      closingDebit: closing.debit.toFixed(2),
      closingCredit: closing.credit.toFixed(2),
    };
  }

  async profitAndLoss(businessId: string, query: FinanceProfitAndLossQuery): Promise<FinanceProfitAndLossResult> {
    const scope = this.normalizeScope(query);
    const accounts = await this.loadAccounts(businessId);
    const hierarchy = this.hierarchyPaths(accounts);
    const movement = await this.aggregateByAccount(
      businessId,
      {
        ...scope,
        excludeFiscalYearClosing: true,
      },
    );
    const rows = accounts
      .filter((account: any) => account.isPostingAccount && (account.class === FinanceAccountClass.REVENUE || account.class === FinanceAccountClass.EXPENSE))
      .map((account: any) => {
        const values = movement.get(account.id) ?? { debit: D(0), credit: D(0) };
        const amount = account.class === FinanceAccountClass.REVENUE
          ? values.credit.sub(values.debit)
          : values.debit.sub(values.credit);
        return { accountId: account.id, code: account.code, name: account.name, accountClass: account.class, hierarchyPath: hierarchy.get(account.id) ?? [account.code], amount };
      })
      .filter((row: any) => !row.amount.equals(0))
      .sort((a: any, b: any) => a.code.localeCompare(b.code));
    const revenueRows = rows.filter((row: any) => row.accountClass === FinanceAccountClass.REVENUE);
    const expenseRows = rows.filter((row: any) => row.accountClass === FinanceAccountClass.EXPENSE);
    const totalRevenue = revenueRows.reduce((sum: Prisma.Decimal, row: any) => sum.add(row.amount), D(0));
    const totalExpenses = expenseRows.reduce((sum: Prisma.Decimal, row: any) => sum.add(row.amount), D(0));
    return {
      generatedAt: new Date().toISOString(),
      fromPostingDate: scope.from?.toISOString(),
      toPostingDate: scope.to.toISOString(),
      revenue: revenueRows.map((row: any) => ({ ...row, amount: row.amount.toFixed(2) })),
      expenses: expenseRows.map((row: any) => ({ ...row, amount: row.amount.toFixed(2) })),
      totalRevenue: totalRevenue.toFixed(2),
      totalExpenses: totalExpenses.toFixed(2),
      netProfitOrLoss: totalRevenue.sub(totalExpenses).toFixed(2),
    };
  }

  async balanceSheet(businessId: string, query: FinanceBalanceSheetQuery): Promise<FinanceBalanceSheetResult> {
    const scope = this.normalizeScope({
      toPostingDate: query.asOfPostingDate,
      accountingPeriodIds: query.accountingPeriodIds,
      dimensionFilters: query.dimensionFilters,
    });
    const accounts = await this.loadAccounts(businessId);
    const hierarchy = this.hierarchyPaths(accounts);
    const movement = await this.aggregateByAccount(businessId, scope);
    const balanceRows = accounts
      .filter((account: any) => account.isPostingAccount && [FinanceAccountClass.ASSET, FinanceAccountClass.LIABILITY, FinanceAccountClass.EQUITY].includes(account.class))
      .map((account: any) => {
        const values = movement.get(account.id) ?? { debit: D(0), credit: D(0) };
        const amount = account.class === FinanceAccountClass.ASSET ? values.debit.sub(values.credit) : values.credit.sub(values.debit);
        return { accountId: account.id, code: account.code, name: account.name, accountClass: account.class, hierarchyPath: hierarchy.get(account.id) ?? [account.code], amount };
      })
      .filter((row: any) => !row.amount.equals(0))
      .sort((a: any, b: any) => a.code.localeCompare(b.code));
    const pnlRows = accounts
      .filter((account: any) => account.isPostingAccount && (account.class === FinanceAccountClass.REVENUE || account.class === FinanceAccountClass.EXPENSE))
      .map((account: any) => {
        const values = movement.get(account.id) ?? { debit: D(0), credit: D(0) };
        return account.class === FinanceAccountClass.REVENUE ? values.credit.sub(values.debit) : values.debit.sub(values.credit).negated();
      });
    const unclosedCurrentEarnings = pnlRows.reduce((sum: Prisma.Decimal, value: Prisma.Decimal) => sum.add(value), D(0));
    const assets = balanceRows.filter((row: any) => row.accountClass === FinanceAccountClass.ASSET);
    const liabilities = balanceRows.filter((row: any) => row.accountClass === FinanceAccountClass.LIABILITY);
    const equity = balanceRows.filter((row: any) => row.accountClass === FinanceAccountClass.EQUITY);
    const totalAssets = assets.reduce((sum: Prisma.Decimal, row: any) => sum.add(row.amount), D(0));
    const totalLiabilities = liabilities.reduce((sum: Prisma.Decimal, row: any) => sum.add(row.amount), D(0));
    const totalEquity = equity.reduce((sum: Prisma.Decimal, row: any) => sum.add(row.amount), D(0));
    const equityIncluding = totalEquity.add(unclosedCurrentEarnings);
    const liabilitiesAndEquity = totalLiabilities.add(equityIncluding);
    const difference = totalAssets.sub(liabilitiesAndEquity);
    const cast = (rows: any[]) => rows.map((row: any) => ({ ...row, amount: row.amount.toFixed(2) }));
    return {
      generatedAt: new Date().toISOString(),
      asOfPostingDate: scope.to.toISOString(),
      assets: cast(assets),
      liabilities: cast(liabilities),
      equity: cast(equity),
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      totalEquityBeforeCurrentEarnings: totalEquity.toFixed(2),
      unclosedCurrentEarnings: unclosedCurrentEarnings.toFixed(2),
      totalEquityIncludingCurrentEarnings: equityIncluding.toFixed(2),
      liabilitiesAndEquity: liabilitiesAndEquity.toFixed(2),
      difference: difference.toFixed(2),
      balanced: difference.equals(0),
    };
  }

  async cashFlow(businessId: string, query: FinanceCashFlowQuery): Promise<FinanceCashFlowResult> {
    const scope = this.normalizeScope(query);
    const cashAccountIds = query.cashAccountIds?.length
      ? await this.validateCashAccounts(businessId, query.cashAccountIds)
      : await this.resolveCanonicalCashAccounts(businessId);
    if (cashAccountIds.length === 0) {
      return this.emptyCashFlow(scope, [], ["No canonical Cash/Bank accounts are configured yet."], false);
    }
    const journals = await this.prisma.financeJournal.findMany({
      where: {
        businessId,
        status: { in: [...FINANCE_AUTHORITATIVE_JOURNAL_STATUSES] },
        postingDate: { gte: scope.from, lte: scope.to },
        accountingPeriodId: scope.accountingPeriodIds?.length ? { in: scope.accountingPeriodIds } : undefined,
        sourceModule: scope.sourceModule,
        lines: this.dimensionJournalLineFilter(scope.dimensionFilters),
      },
      include: {
        reversalOfJournal: { select: { type: true } },
        lines: { include: { account: { select: { id: true, cashFlowClass: true } }, dimensions: true } },
      },
      orderBy: [{ postingDate: "asc" }, { journalNumber: "asc" }],
    });
    let operating = D(0), investing = D(0), financing = D(0), unclassified = D(0), netCash = D(0);
    const warnings: string[] = [];
    for (const journal of journals as any[]) {
      if (journal.type === FinanceJournalType.OPENING || journal.type === FinanceJournalType.MIGRATION) continue;
      if (journal.type === FinanceJournalType.REVERSAL && [FinanceJournalType.OPENING, FinanceJournalType.MIGRATION].includes(journal.reversalOfJournal?.type)) continue;
      const lines = this.filterLinesForDimensions(journal.lines, scope.dimensionFilters);
      const cashLines = lines.filter((line: any) => cashAccountIds.includes(line.accountId));
      if (cashLines.length === 0) continue;
      const cashDelta = cashLines.reduce((sum: Prisma.Decimal, line: any) => sum.add(line.debitAmount).sub(line.creditAmount), D(0));
      netCash = netCash.add(cashDelta);
      const nonCashLines = lines.filter((line: any) => !cashAccountIds.includes(line.accountId));
      if (nonCashLines.length === 0) continue; // internal transfer among cash/cash-equivalent accounts
      for (const line of nonCashLines) {
        const cashEffect = D(line.creditAmount).sub(line.debitAmount);
        switch (line.account.cashFlowClass) {
          case FinanceCashFlowClass.OPERATING: operating = operating.add(cashEffect); break;
          case FinanceCashFlowClass.INVESTING: investing = investing.add(cashEffect); break;
          case FinanceCashFlowClass.FINANCING: financing = financing.add(cashEffect); break;
          default: unclassified = unclassified.add(cashEffect); break;
        }
      }
    }
    const classified = operating.add(investing).add(financing).add(unclassified);
    const reconciliation = netCash.sub(classified);
    if (!reconciliation.equals(0)) warnings.push(`Cash-flow classification differs from net cash movement by ${reconciliation.toFixed(2)}.`);
    if (!unclassified.equals(0)) warnings.push("Some cash movements have NON_CASH/unset counterpart classification and require Finance review.");
    return {
      generatedAt: new Date().toISOString(),
      fromPostingDate: scope.from?.toISOString(),
      toPostingDate: scope.to.toISOString(),
      operating: operating.toFixed(2),
      investing: investing.toFixed(2),
      financing: financing.toFixed(2),
      unclassified: unclassified.toFixed(2),
      netCashMovement: netCash.toFixed(2),
      cashAccountIds,
      authoritative: warnings.length === 0,
      warnings,
    };
  }

  async journalRegister(businessId: string, query: FinanceJournalRegisterQuery) {
    const scope = this.normalizeScope(query);
    const page = this.positiveInt(query.page ?? 1, "page", 1, Number.MAX_SAFE_INTEGER);
    const pageSize = this.positiveInt(query.pageSize ?? 100, "pageSize", 1, FINANCE_REPORTING_LIMITS.JOURNAL_REGISTER_PAGE_SIZE);
    const status = query.status;
    if (status && status !== FinanceJournalStatus.POSTED && status !== FinanceJournalStatus.REVERSED) {
      throw new BadRequestException("Financial journal register accepts authoritative POSTED/REVERSED statuses only.");
    }
    const where = {
      businessId,
      status: status ?? { in: [...FINANCE_AUTHORITATIVE_JOURNAL_STATUSES] },
      type: query.type,
      postingDate: { gte: scope.from, lte: scope.to },
      accountingPeriodId: scope.accountingPeriodIds?.length ? { in: scope.accountingPeriodIds } : undefined,
      sourceModule: scope.sourceModule,
      lines: this.dimensionJournalLineFilter(scope.dimensionFilters),
    };
    const [total, rows] = await Promise.all([
      this.prisma.financeJournal.count({ where }),
      this.prisma.financeJournal.findMany({
        where,
        orderBy: [{ postingDate: "desc" }, { journalNumber: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true, journalNumber: true, type: true, status: true, postingDate: true, businessDate: true,
          description: true, totalDebit: true, totalCredit: true, sourceModule: true, sourceDocumentType: true,
          sourceDocumentId: true, sourceDocumentNumber: true, postingRuleKey: true, postingRuleVersion: true,
          accountingEvent: { select: { id: true, eventId: true, eventType: true } },
          _count: { select: { lines: true } },
        },
      }),
    ]);
    return { generatedAt: new Date().toISOString(), page, pageSize, total, rows };
  }

  private normalizeScope(query: FinanceReportingScope) {
    const from = query.fromPostingDate ? this.date(query.fromPostingDate, "fromPostingDate") : undefined;
    const to = this.date(query.toPostingDate, "toPostingDate");
    if (from && from > to) throw new BadRequestException("fromPostingDate must be on/before toPostingDate.");
    const accountingPeriodIds = this.uniqueNonEmpty(query.accountingPeriodIds);
    const dimensionFilters = this.normalizeDimensionFilters(query.dimensionFilters);
    return { from, to, accountingPeriodIds, dimensionFilters, sourceModule: query.sourceModule?.trim() || undefined };
  }

  private async loadAccounts(businessId: string) {
    return this.prisma.financeAccount.findMany({
      where: { businessId, status: { not: FinanceAccountStatus.ARCHIVED } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, class: true, normalBalance: true, cashFlowClass: true, parentId: true, isPostingAccount: true },
    });
  }

  private async aggregateByAccount(
    businessId: string,
    scope: any,
  ): Promise<Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>> {
    const grouped = await this.prisma.financeJournalLine.groupBy({
      by: ["accountId"],
      where: this.lineWhere(businessId, scope),
      _sum: { debitAmount: true, creditAmount: true },
    });
    return new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>(
      grouped.map((row: any) => [
        String(row.accountId),
        { debit: D(row._sum.debitAmount ?? 0), credit: D(row._sum.creditAmount ?? 0) },
      ]),
    );
  }

  private lineWhere(businessId: string, scope: any, accountId?: string) {
    return {
      accountId,
      journal: {
        businessId,
        status: { in: [...FINANCE_AUTHORITATIVE_JOURNAL_STATUSES] },
        postingDate: { gte: scope.from, lte: scope.to },
        accountingPeriodId: scope.accountingPeriodIds?.length ? { in: scope.accountingPeriodIds } : undefined,
        sourceModule: scope.sourceModule,
        OR: scope.excludeFiscalYearClosing
          ? [
              { sourceDocumentType: null },
              {
                sourceDocumentType: {
                  notIn: [
                    "FISCAL_YEAR_CLOSE",
                    "FISCAL_YEAR_CLOSE_REVERSAL",
                  ],
                },
              },
            ]
          : undefined,
      },
      AND: (scope.dimensionFilters ?? []).map((filter: FinanceReportingDimensionFilter) => ({
        dimensions: { some: { dimensionType: filter.type, dimensionId: { in: filter.dimensionIds } } },
      })),
    };
  }

  private dimensionJournalLineFilter(filters?: FinanceReportingDimensionFilter[]) {
    if (!filters?.length) return undefined;
    return {
      some: {
        AND: filters.map((filter) => ({
          dimensions: { some: { dimensionType: filter.type, dimensionId: { in: filter.dimensionIds } } },
        })),
      },
    };
  }

  private filterLinesForDimensions(lines: any[], filters?: FinanceReportingDimensionFilter[]) {
    if (!filters?.length) return lines;
    return lines.filter((line: any) => filters.every((filter) => line.dimensions.some((binding: any) => binding.dimensionType === filter.type && filter.dimensionIds.includes(binding.dimensionId))));
  }

  private hierarchyPaths(accounts: any[]) {
    const byId = new Map(accounts.map((account) => [account.id, account]));
    const paths = new Map<string, string[]>();
    const visit = (id: string, seen = new Set<string>()): string[] => {
      if (paths.has(id)) return paths.get(id)!;
      if (seen.has(id)) return [byId.get(id)?.code ?? id];
      seen.add(id);
      const account = byId.get(id);
      if (!account) return [id];
      const path = account.parentId ? [...visit(account.parentId, seen), account.code] : [account.code];
      paths.set(id, path);
      return path;
    };
    for (const account of accounts) visit(account.id);
    return paths;
  }

  private splitDebitCredit(netDebitPositive: Prisma.Decimal) {
    if (netDebitPositive.isNegative()) return { debit: D(0), credit: netDebitPositive.negated() };
    return { debit: netDebitPositive, credit: D(0) };
  }

  private async resolveCanonicalCashAccounts(businessId: string) {
    const roots = await this.prisma.financeAccountRoleMap.findMany({
      where: { businessId, isActive: true, roleKey: { in: [FINANCE_ACCOUNT_ROLES.CASH_ON_HAND, FINANCE_ACCOUNT_ROLES.BANK] } },
      select: { accountId: true },
    });
    const rootIds: string[] = roots.map((row: any) => String(row.accountId));
    if (!rootIds.length) return [];
    const accounts = await this.prisma.financeAccount.findMany({ where: { businessId, status: { not: FinanceAccountStatus.ARCHIVED } }, select: { id: true, parentId: true } });
    const result = new Set<string>(rootIds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const account of accounts as any[]) {
        if (account.parentId && result.has(account.parentId) && !result.has(account.id)) { result.add(account.id); changed = true; }
      }
    }
    return [...result];
  }

  private async validateCashAccounts(businessId: string, accountIds: string[]) {
    const unique = this.uniqueNonEmpty(accountIds) ?? [];
    const count = await this.prisma.financeAccount.count({ where: { businessId, id: { in: unique }, class: FinanceAccountClass.ASSET, status: { not: FinanceAccountStatus.ARCHIVED } } });
    if (count !== unique.length) throw new BadRequestException("One or more cash-account overrides are invalid for this business.");
    return unique;
  }

  private emptyCashFlow(scope: any, cashAccountIds: string[], warnings: string[], authoritative: boolean): FinanceCashFlowResult {
    return {
      generatedAt: new Date().toISOString(),
      fromPostingDate: scope.from?.toISOString(),
      toPostingDate: scope.to.toISOString(),
      operating: "0.00", investing: "0.00", financing: "0.00", unclassified: "0.00", netCashMovement: "0.00",
      cashAccountIds, authoritative, warnings,
    };
  }

  private normalizeDimensionFilters(filters?: FinanceReportingDimensionFilter[]) {
    if (!filters?.length) return undefined;
    const seen = new Set<FinanceDimensionType>();
    return filters.map((filter) => {
      if (seen.has(filter.type)) throw new BadRequestException(`Duplicate dimension filter type: ${filter.type}.`);
      seen.add(filter.type);
      const ids = this.uniqueNonEmpty(filter.dimensionIds);
      if (!ids?.length) throw new BadRequestException(`Dimension filter ${filter.type} requires at least one dimension id.`);
      return { type: filter.type, dimensionIds: ids };
    });
  }

  private uniqueNonEmpty(values?: string[]) {
    if (!values?.length) return undefined;
    const cleaned = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
    return cleaned.length ? cleaned : undefined;
  }

  private positiveInt(value: number, label: string, min: number, max: number) {
    if (!Number.isInteger(value) || value < min || value > max) throw new BadRequestException(`${label} must be an integer between ${min} and ${max}.`);
    return value;
  }

  private date(value: Date | string, label: string) {
    const result = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    if (Number.isNaN(result.getTime())) throw new BadRequestException(`${label} must be a valid date.`);
    return result;
  }

  private before(value: Date) {
    return new Date(value.getTime() - 1);
  }
}
