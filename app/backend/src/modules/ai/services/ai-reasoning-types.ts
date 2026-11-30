export type AiBusinessQueryDomain =
  | "ORDERS"
  | "ORDER_ITEMS"
  | "BILLS"
  | "LEDGER"
  | "IRD";

export type AiBusinessQueryOperation =
  | "COUNT"
  | "LIST"
  | "DETAIL"
  | "SUMMARY"
  | "RANK"
  | "COMPARE"
  | "ANALYZE";

export type AiBusinessQuerySort = {
  field: "createdAt" | "finalizedAt" | "issuedAt" | "currentBalance";
  direction: "ASC" | "DESC";
};

export type AiBusinessQueryFilters = {
  dateReference?: string | null;
  statuses?: string[];
  accountType?: "CUSTOMER" | "SUPPLIER" | null;
  corrected?: boolean;
  metric?:
    | "VAT_COLLECTED"
    | "TAXABLE_SALES"
    | "NON_TAXABLE_SALES"
    | "FISCAL_INVOICE_COUNT"
    | null;
};

/**
 * @deprecated This remains the production runtime query contract in Phase 1A.
 * Phase 1B+ will derive capability inputs from AiCanonicalTurnPlan instead.
 */
export type AiBusinessQuery = {
  domain: AiBusinessQueryDomain;
  operation: AiBusinessQueryOperation;
  filters: AiBusinessQueryFilters;
  sort?: AiBusinessQuerySort;
  limit?: number;
  requestedFields?: string[];
  sourceText: string;
  confidence: number;
};

export type AiCapabilityName =
  | "query_orders"
  | "query_order_items"
  | "query_bills"
  | "query_ledger_accounts"
  | "query_fiscal_records";

export type AiCapabilityDefinition = {
  name: AiCapabilityName;
  domain: AiBusinessQueryDomain;
  operations: AiBusinessQueryOperation[];
  supportedFilters: Array<keyof AiBusinessQueryFilters>;
  permissionTool:
    | "order_lookup"
    | "bill_search"
    | "ledger_summary"
    | "sales_summary";
  expectedEvidence: string[];
};

export type AiReasoningPlan = {
  capability: AiCapabilityDefinition;
  query: AiBusinessQuery;
  reason: string;
  confidence: number;
};

export type AiPlanValidation = {
  valid: boolean;
  issues: string[];
};

export type AiResultEvaluation = {
  answersQuestion: boolean;
  missingEvidence: string[];
  answerOverride?: string;
};
