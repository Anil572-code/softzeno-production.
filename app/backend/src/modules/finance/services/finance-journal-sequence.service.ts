import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  FINANCE_JOURNAL_DEFAULT_PREFIX,
  FINANCE_JOURNAL_NUMBER_WIDTH,
} from "../constants/finance-journal.constants";

@Injectable()
export class FinanceJournalSequenceService {
  async next(
    tx: Prisma.TransactionClient,
    businessId: string,
    fiscalYearId: string,
    fiscalYearName: string,
  ): Promise<{ sequenceNumber: number; journalNumber: string }> {
    const sequence = await tx.financeJournalSequence.upsert({
      where: { businessId_fiscalYearId: { businessId, fiscalYearId } },
      create: {
        businessId,
        fiscalYearId,
        prefix: FINANCE_JOURNAL_DEFAULT_PREFIX,
        currentNumber: 1,
      },
      update: {
        currentNumber: { increment: 1 },
        version: { increment: 1 },
      },
      select: { prefix: true, currentNumber: true },
    });
    const fiscalToken = fiscalYearName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || fiscalYearId.slice(-8).toUpperCase();
    const number = String(sequence.currentNumber).padStart(FINANCE_JOURNAL_NUMBER_WIDTH, "0");
    return {
      sequenceNumber: sequence.currentNumber,
      journalNumber: `${sequence.prefix}-${fiscalToken}-${number}`,
    };
  }
}
