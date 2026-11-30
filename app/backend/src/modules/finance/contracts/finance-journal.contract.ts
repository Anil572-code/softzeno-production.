import { FinanceJournalStatus, FinanceJournalType } from "@prisma/client";
import { FinanceAccountRoleKey } from "../constants/finance-foundation.constants";

export type FinanceJournalActorContext = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

export type FinanceJournalDimensionInput = {
  dimensionId: string;
};

export type FinanceManualJournalLineInput = {
  accountId: string;
  description: string;
  debitAmount?: string;
  creditAmount?: string;
  counterpartyKind?: string;
  counterpartyId?: string;
  counterpartyName?: string;
  sourceLineRef?: string;
  taxCode?: string;
  taxRate?: string;
  taxAmount?: string;
  metadata?: Record<string, unknown>;
  dimensions?: FinanceJournalDimensionInput[];
};

export type CreateFinanceManualJournalInput = {
  businessDate: string;
  postingDate: string;
  currency?: string;
  description: string;
  lines: FinanceManualJournalLineInput[];
};

export type ReplaceFinanceManualJournalInput = {
  expectedVersion: number;
  businessDate?: string;
  postingDate?: string;
  description?: string;
  lines: FinanceManualJournalLineInput[];
};

export type ApproveFinanceJournalInput = {
  expectedVersion: number;
};

export type PostFinanceJournalInput = {
  expectedVersion: number;
};

export type ReverseFinanceJournalInput = {
  expectedVersion: number;
  postingDate: string;
  reason: string;
};

export type FinanceJournalQuery = {
  status?: FinanceJournalStatus;
  type?: FinanceJournalType;
  accountingPeriodId?: string;
  fromPostingDate?: string;
  toPostingDate?: string;
  sourceModule?: string;
  sourceDocumentId?: string;
};

export type FinancePostingSide = "DEBIT" | "CREDIT";

export type FinancePostingInstruction = {
  accountRoleKey: FinanceAccountRoleKey;
  side: FinancePostingSide;
  amount: string;
  description: string;
  counterpartyKind?: string;
  counterpartyId?: string;
  counterpartyName?: string;
  sourceLineRef?: string;
  taxCode?: string;
  taxRate?: string;
  taxAmount?: string;
  metadata?: Record<string, unknown>;
};

export type FinancePostingPlan = {
  postingRuleKey: string;
  postingRuleVersion: number;
  description: string;
  lines: FinancePostingInstruction[];
};

export type FinanceJournalPostingResult = {
  journalId: string;
  journalNumber: string;
  status: FinanceJournalStatus;
  accountingEventId?: string;
  idempotentReplay: boolean;
};
