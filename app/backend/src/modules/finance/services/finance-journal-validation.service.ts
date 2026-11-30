import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import {
  FinanceAccountStatus,
  FinanceDimensionStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { FinanceManualJournalLineInput } from "../contracts/finance-journal.contract";

export type ValidatedFinanceJournalLine = {
  lineNumber: number;
  accountId: string;
  description: string;
  debitAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  counterpartyKind?: string;
  counterpartyId?: string;
  counterpartyName?: string;
  sourceLineRef?: string;
  taxCode?: string;
  taxRate?: Prisma.Decimal;
  taxAmount?: Prisma.Decimal;
  metadata?: Prisma.InputJsonObject;
  dimensions: Array<{ dimensionId: string; dimensionType: any }>;
};

@Injectable()
export class FinanceJournalValidationService {
  constructor(private readonly prisma: PrismaService) {}

  async validateManualLines(
    businessId: string,
    lines: FinanceManualJournalLineInput[],
  ): Promise<{ lines: ValidatedFinanceJournalLine[]; totalDebit: Prisma.Decimal; totalCredit: Prisma.Decimal }> {
    return this.prisma.$transaction((tx) => this.validateLines(tx, businessId, lines, true));
  }

  async validateLines(
    tx: Prisma.TransactionClient,
    businessId: string,
    lines: FinanceManualJournalLineInput[],
    manual: boolean,
  ): Promise<{ lines: ValidatedFinanceJournalLine[]; totalDebit: Prisma.Decimal; totalCredit: Prisma.Decimal }> {
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new BadRequestException("A Finance journal requires at least two lines.");
    }
    if (lines.length > 500) {
      throw new BadRequestException("A Finance journal cannot contain more than 500 lines.");
    }

    const accountIds = [...new Set(lines.map((line) => line.accountId?.trim()).filter(Boolean))];
    if (accountIds.length === 0) throw new BadRequestException("Finance journal accounts are required.");
    const accounts = await tx.financeAccount.findMany({
      where: { businessId, id: { in: accountIds } },
      select: { id: true, status: true, isPostingAccount: true, allowManualPosting: true },
    });
    const accountMap = new Map<string, { id: string; status: FinanceAccountStatus; isPostingAccount: boolean; allowManualPosting: boolean }>(
      accounts.map((account: any) => [account.id, account]),
    );

    const dimensionIds = [...new Set(lines.flatMap((line) => (line.dimensions ?? []).map((d) => d.dimensionId?.trim()).filter(Boolean)))];
    const dimensions = dimensionIds.length
      ? await tx.financeDimension.findMany({
          where: { businessId, id: { in: dimensionIds } },
          select: { id: true, type: true, status: true },
        })
      : [];
    const dimensionMap = new Map<string, { id: string; type: any; status: FinanceDimensionStatus }>(
      dimensions.map((dimension: any) => [dimension.id, dimension]),
    );

    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);
    const validated: ValidatedFinanceJournalLine[] = [];

    lines.forEach((input, index) => {
      const accountId = input.accountId?.trim();
      const account = accountMap.get(accountId);
      if (!account) throw new BadRequestException(`Finance journal line ${index + 1} account does not belong to the business.`);
      if (account.status !== FinanceAccountStatus.ACTIVE) {
        throw new ConflictException(`Finance journal line ${index + 1} account is not ACTIVE.`);
      }
      if (!account.isPostingAccount) {
        throw new ConflictException(`Finance journal line ${index + 1} account is a header/non-posting account.`);
      }
      if (manual && !account.allowManualPosting) {
        throw new ConflictException(`Finance journal line ${index + 1} account does not allow manual posting.`);
      }

      const debit = this.money(input.debitAmount ?? "0", `line ${index + 1} debitAmount`);
      const credit = this.money(input.creditAmount ?? "0", `line ${index + 1} creditAmount`);
      if (debit.isNegative() || credit.isNegative()) {
        throw new BadRequestException(`Finance journal line ${index + 1} cannot contain a negative debit/credit.`);
      }
      const debitPositive = debit.greaterThan(0);
      const creditPositive = credit.greaterThan(0);
      if (debitPositive === creditPositive) {
        throw new BadRequestException(`Finance journal line ${index + 1} must have exactly one positive debit or credit.`);
      }
      const description = input.description?.trim();
      if (!description) throw new BadRequestException(`Finance journal line ${index + 1} description is required.`);

      const seenTypes = new Set<string>();
      const lineDimensions = (input.dimensions ?? []).map((binding) => {
        const dimension = dimensionMap.get(binding.dimensionId?.trim());
        if (!dimension) throw new BadRequestException(`Finance journal line ${index + 1} dimension does not belong to the business.`);
        if (dimension.status !== FinanceDimensionStatus.ACTIVE) {
          throw new ConflictException(`Finance journal line ${index + 1} dimension is not ACTIVE.`);
        }
        if (seenTypes.has(dimension.type)) {
          throw new BadRequestException(`Finance journal line ${index + 1} cannot use two dimensions of type ${dimension.type}.`);
        }
        seenTypes.add(dimension.type);
        return { dimensionId: dimension.id, dimensionType: dimension.type };
      });

      totalDebit = totalDebit.add(debit);
      totalCredit = totalCredit.add(credit);
      validated.push({
        lineNumber: index + 1,
        accountId,
        description: description.slice(0, 500),
        debitAmount: debit,
        creditAmount: credit,
        counterpartyKind: input.counterpartyKind?.trim() || undefined,
        counterpartyId: input.counterpartyId?.trim() || undefined,
        counterpartyName: input.counterpartyName?.trim() || undefined,
        sourceLineRef: input.sourceLineRef?.trim() || undefined,
        taxCode: input.taxCode?.trim() || undefined,
        taxRate: input.taxRate !== undefined ? this.money(input.taxRate, `line ${index + 1} taxRate`) : undefined,
        taxAmount: input.taxAmount !== undefined ? this.money(input.taxAmount, `line ${index + 1} taxAmount`) : undefined,
        metadata: input.metadata as Prisma.InputJsonObject | undefined,
        dimensions: lineDimensions,
      });
    });

    if (!totalDebit.equals(totalCredit)) {
      throw new BadRequestException(`Finance journal is not balanced. Debit=${totalDebit.toFixed(2)} Credit=${totalCredit.toFixed(2)}.`);
    }
    if (!totalDebit.greaterThan(0)) throw new BadRequestException("Finance journal total must be greater than zero.");
    return { lines: validated, totalDebit, totalCredit };
  }

  money(value: string | number | Prisma.Decimal, label: string): Prisma.Decimal {
    try {
      const decimal = new Prisma.Decimal(value as any);
      if (!decimal.isFinite()) throw new Error("not finite");
      return decimal;
    } catch {
      throw new BadRequestException(`${label} must be a valid decimal amount.`);
    }
  }
}
