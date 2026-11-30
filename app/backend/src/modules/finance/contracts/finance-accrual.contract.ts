export type FinanceAccrualActorContext = {
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  reason?: string;
};

export type FinanceAccrualScheduleQuery = {
  status?: string;
  type?: string;
  search?: string;
};

export type FinanceAccrualScheduleInput = {
  type?: unknown;
  name?: unknown;
  description?: unknown;
  totalAmount?: unknown;
  recognitionStartDate?: unknown;
  termMonths?: unknown;
  debitAccountId?: unknown;
  creditAccountId?: unknown;
  sourceJournalLineId?: unknown;
  expectedVersion?: unknown;
  reason?: unknown;
};

export type FinanceAccrualVersionInput = {
  expectedVersion?: unknown;
  reason?: unknown;
};

export type FinanceAccrualRunInput = {
  accountingPeriodId?: unknown;
  reason?: unknown;
};

export type FinanceAccrualReversalInput = {
  expectedVersion?: unknown;
  postingDate?: unknown;
  reason?: unknown;
};
