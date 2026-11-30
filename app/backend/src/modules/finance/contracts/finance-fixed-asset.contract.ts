export type FinanceFixedAssetActorContext = {
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  reason?: string;
};

export type FinanceFixedAssetQuery = { status?: string; search?: string };
export type FinanceFixedAssetDraftInput = {
  assetCode?: unknown; name?: unknown; category?: unknown; description?: unknown;
  sourceJournalLineId?: unknown; acquisitionDate?: unknown; depreciationStartDate?: unknown;
  acquisitionCost?: unknown; residualValue?: unknown; depreciationMethod?: unknown;
  usefulLifeMonths?: unknown; annualRatePercent?: unknown; reason?: unknown;
};
export type FinanceFixedAssetVersionInput = { expectedVersion?: unknown; reason?: unknown };
export type FinanceFixedAssetDepreciationRunInput = { accountingPeriodId?: unknown; reason?: unknown };
export type FinanceFixedAssetDisposalInput = {
  disposalDate?: unknown; proceedsAmount?: unknown; proceedsAccountId?: unknown;
  note?: unknown; expectedVersion?: unknown; reason?: unknown;
};
export type FinanceFixedAssetReversalInput = {
  expectedVersion?: unknown; postingDate?: unknown; reason?: unknown;
};
