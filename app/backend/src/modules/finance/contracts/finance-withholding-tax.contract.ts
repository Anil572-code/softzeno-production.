export type FinanceWithholdingActor = { actorUserId?: string; actorName?: string; actorRole?: string; reason?: string };
export type FinanceWithholdingProfileInput = { payableAccountId?: unknown; receivableAccountId?: unknown; expectedVersion?: unknown; reason?: unknown };
export type FinanceWithholdingEntryInput = { direction?: unknown; sourceJournalLineId?: unknown; taxCode?: unknown; taxableBase?: unknown; ratePercent?: unknown; counterpartyName?: unknown; counterpartyPanOrVat?: unknown; certificateReference?: unknown; note?: unknown; reason?: unknown };
export type FinanceWithholdingVersionInput = { expectedVersion?: unknown; reason?: unknown };
export type FinanceWithholdingSettlementInput = { amount?: unknown; bankAccountId?: unknown; postingDate?: unknown; reason?: unknown };
export type FinanceWithholdingSettlementActionInput = { expectedVersion?: unknown; postingDate?: unknown; reason?: unknown };
