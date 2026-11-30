import type { AiAgentDomain } from "./ai-runtime-types";

export const AI_CANONICAL_PLAN_VERSION = "4.1" as const;
export const AI_CONVERSATION_STATE_VERSION = "4.1" as const;

export const SOFTZENO_AI_TRUSTED_PAGE_IDS = [
  "dashboard",
  "orders",
  "tables",
  "inventory",
  "bill-archive",
  "payments",
  "ledger",
  "reports",
  "ird",
  "operations",
  "pos",
  "menu",
  "settings",
] as const;

export type AiTrustedPageId = (typeof SOFTZENO_AI_TRUSTED_PAGE_IDS)[number];

export type AiCanonicalOperation =
  | "COUNT"
  | "LIST"
  | "DETAIL"
  | "DEFINITION"
  | "WORKFLOW"
  | "COMPARISON"
  | "RANKING"
  | "ANALYSIS"
  | "EXACT_VALUE"
  | "CURRENT_PAGE"
  | "SAFE_ACTION_GUIDANCE";

export type AiContextProvenance =
  | "EXPLICIT_CURRENT_TURN"
  | "CORRECTION"
  | "RESOLVED_REFERENCE"
  | "INHERITED_CONVERSATION"
  | "CLIENT_PAGE_HINT"
  | "TRUSTED_PAGE"
  | "AUTH_SCOPE"
  | "DEFAULT"
  | "INFERRED";

export type AiDateResolutionStatus =
  | "RESOLVED"
  | "REQUIRES_BUSINESS_DAY_EVIDENCE"
  | "UNRECOGNIZED";

export type AiTemporalSelection = "EARLIEST" | "LATEST" | null;

export type AiCanonicalDateRange = Readonly<{
  from: string | null;
  to: string | null;
  label: string;
  kind:
    | "CALENDAR_DAY"
    | "ELAPSED_CALENDAR_DAY"
    | "ELAPSED_PRIOR_DAY"
    | "CALENDAR_WEEK"
    | "CALENDAR_MONTH"
    | "ALL_TIME"
    | "POINT_IN_TIME"
    | "BUSINESS_DAY_REFERENCE";
  timezone: string;
  cutoffTime: string | null;
  resolutionStatus: AiDateResolutionStatus;
  semanticRequirement: string | null;
  temporalSelection: AiTemporalSelection;
  provenance: AiContextProvenance;
}>;

export type AiTrustedPageContext = Readonly<{
  pageId: AiTrustedPageId;
  provenance: "CLIENT_PAGE_HINT" | "TRUSTED_PAGE";
}>;

export type AiAuthenticatedPlanScope = Readonly<{
  /** Internal planning scope. It must never be copied into public answer DTOs. */
  businessId: string;
  /** Internal planning scope. It must never be copied into public answer DTOs. */
  outletId: string | null;
  /** Internal planning scope. It must never be copied into public answer DTOs. */
  terminalId: string | null;
  /** Internal authenticated actor identity. Never accept this from page context. */
  actorUserId: string;
  role: string;
}>;



export type AiConversationReferenceKind =
  | "NONE"
  | "SELECTED_RECORD"
  | "RESULT_SET"
  | "ORDINAL"
  | "RELATIVE"
  | "TEMPORAL"
  | "DOMAIN_TRANSFER"
  | "CORRECTION";

export type AiConversationReferenceStatus =
  | "NONE"
  | "RESOLVED"
  | "DEFERRED"
  | "CLARIFICATION_REQUIRED"
  | "OUT_OF_RANGE";

export type AiConversationReferenceResolution = Readonly<{
  kind: AiConversationReferenceKind;
  status: AiConversationReferenceStatus;
  sourceText: string;
  targetDomain: AiAgentDomain;
  publicReference: string | null;
  requestedPosition: number | null;
  resolvedPosition: number | null;
  resultSetSize: number;
  reason: string;
  provenance: AiContextProvenance;
}>;

export type AiCanonicalScalar = string | number | boolean | null;

export type AiSemanticFilterKey =
  | "section"
  | "include"
  | "corrected"
  | "correctionType"
  | "health"
  | "accountType"
  | "metric"
  | "paymentMethod"
  | "comparisonDateExpressions"
  | "requestedFields";

export type AiCanonicalFilterValue =
  | AiCanonicalScalar
  | readonly AiCanonicalScalar[];

export type AiCanonicalFilters = Readonly<
  Partial<Record<AiSemanticFilterKey, AiCanonicalFilterValue>> &
    Record<string, AiCanonicalFilterValue | undefined>
>;

export type AiCanonicalSortField =
  | "createdAt"
  | "finalizedAt"
  | "issuedAt"
  | "businessDate"
  | "currentBalance"
  | "quantity"
  | "amount"
  | "name";

export type AiResolvedEntity = Readonly<{
  kind:
    | "RECORD_REFERENCE"
    | "RESULT_SET"
    | "TABLE"
    | "AREA"
    | "ORDER"
    | "BILL"
    | "INVENTORY_ITEM"
    | "LEDGER_ACCOUNT"
    | "GENERIC";
  domain: AiAgentDomain;
  publicReference: string;
  sourceText: string;
  provenance: AiContextProvenance;
}>;

export type AiSelectedRecord = Readonly<{
  domain: AiAgentDomain;
  /** Internal identity is available only inside the canonical plan/state. */
  internalIdentity: AiInternalRecordIdentity | null;
  publicReference: string;
  position: number | null;
  selection: AiTemporalSelection;
  provenance: AiContextProvenance;
}>;

export type AiInternalRecordIdentity = Readonly<{
  opaqueId: string;
  source: "DATABASE" | "EVIDENCE" | "CONVERSATION";
}>;

/** Safe projection for future public answers; it cannot contain internalIdentity. */
export type AiPublicRecordReference = Readonly<{
  domain: AiAgentDomain;
  publicReference: string;
  position: number | null;
  selection: AiTemporalSelection;
}>;

export type AiCanonicalSort = Readonly<{
  field: AiCanonicalSortField;
  direction: "ASC" | "DESC";
  provenance: AiContextProvenance;
}>;

export type AiCorrectionInstruction = Readonly<{
  field: string;
  replaceWith: AiCanonicalFilterValue | AiAgentDomain | AiCanonicalOperation;
  rejectedValue:
    | AiCanonicalFilterValue
    | AiAgentDomain
    | AiCanonicalOperation
    | null;
  sourceText: string;
  provenance: "CORRECTION";
}>;

export type AiAnswerObligation = Readonly<{
  id: string;
  operation: AiCanonicalOperation;
  subject: string;
  requiredEvidenceKeys: readonly string[];
  completionRule: string;
}>;

export type AiEvidenceRequirement = Readonly<{
  key: string;
  domain: AiAgentDomain;
  description: string;
  requiredFields: readonly string[];
}>;

export type AiSafetyIntent = Readonly<{
  kind:
    | "READ_ONLY"
    | "PROTECTED_MUTATION"
    | "INSTRUCTIONAL_WORKFLOW"
    | "UNSUPPORTED_EXTERNAL"
    | "UNKNOWN";
  action: string | null;
  target: string | null;
  permissionRequired: string | null;
  provenance: AiContextProvenance;
}>;

export type AiCanonicalConfidence = Readonly<{
  overall: number;
  domain: number;
  operation: number;
  entity: number;
  date: number;
}>;

export type AiPendingSemanticClarification = Readonly<{
  missingFields: readonly AiClarificationField[];
  questionKey: string;
  retainedDomain: AiAgentDomain;
  retainedOperation: AiCanonicalOperation;
  retainedFilters: AiCanonicalFilters;
  createdAt: string;
}>;

export type AiClarificationField =
  | "currentDomain"
  | "operation"
  | "selectedRecord"
  | "dateExpression"
  | "dateRange"
  | "statuses"
  | "orderTypes"
  | "limit"
  | "sort"
  | `filter.${string}`;

export type AiTypedClarificationValue =
  | Readonly<{ field: "currentDomain"; value: AiAgentDomain }>
  | Readonly<{ field: "operation"; value: AiCanonicalOperation }>
  | Readonly<{ field: "selectedRecord"; value: AiSelectedRecord }>
  | Readonly<{ field: "dateExpression"; value: string }>
  | Readonly<{ field: "dateRange"; value: AiCanonicalDateRange }>
  | Readonly<{ field: "statuses"; value: readonly string[] }>
  | Readonly<{ field: "orderTypes"; value: readonly string[] }>
  | Readonly<{ field: "limit"; value: number }>
  | Readonly<{ field: "sort"; value: readonly AiCanonicalSort[] }>
  | Readonly<{
      field: "filter";
      key: AiSemanticFilterKey | string;
      value: AiCanonicalFilterValue;
    }>;

export type AiCompletedPlanSummary = Readonly<{
  domain: AiAgentDomain;
  operation: AiCanonicalOperation;
  dateRange: AiCanonicalDateRange | null;
  statuses: readonly string[];
  orderTypes: readonly string[];
  filters: AiCanonicalFilters;
  sort: readonly AiCanonicalSort[];
  selectedRecord: AiSelectedRecord | null;
  resultSet: readonly AiSelectedRecord[];
  limit?: number | null;
}>;

export type AiConversationSemanticState = Readonly<{
  stateVersion: typeof AI_CONVERSATION_STATE_VERSION;
  currentDomain: AiAgentDomain;
  activeBusinessDomain: AiAgentDomain;
  dateRange: AiCanonicalDateRange | null;
  statuses: readonly string[];
  orderTypes: readonly string[];
  filters: AiCanonicalFilters;
  sort: readonly AiCanonicalSort[];
  selectedRecord: AiSelectedRecord | null;
  entities: readonly AiResolvedEntity[];
  pendingClarification: AiPendingSemanticClarification | null;
  pageContext: AiTrustedPageContext | null;
  lastCorrection: AiCorrectionInstruction | null;
  lastCompletedPlanSummary: AiCompletedPlanSummary | null;
  lastBusinessPlanSummary: AiCompletedPlanSummary | null;
  lastReferenceResolution: AiConversationReferenceResolution | null;
  updatedAt: string;
}>;

export type AiCanonicalTurnPlan = Readonly<{
  planVersion: typeof AI_CANONICAL_PLAN_VERSION;
  conversationId: string;
  scope: AiAuthenticatedPlanScope;
  currentDomain: AiAgentDomain;
  operation: AiCanonicalOperation;
  requestedObligations: readonly AiAnswerObligation[];
  entities: readonly AiResolvedEntity[];
  dateRange: AiCanonicalDateRange | null;
  statuses: readonly string[];
  orderTypes: readonly string[];
  filters: AiCanonicalFilters;
  sort: readonly AiCanonicalSort[];
  limit: number | null;
  selectedRecord: AiSelectedRecord | null;
  referenceResolution: AiConversationReferenceResolution;
  pageContext: AiTrustedPageContext | null;
  contextProvenance: Readonly<Record<string, AiContextProvenance>>;
  correctionInstructions: readonly AiCorrectionInstruction[];
  unresolvedClarification: AiPendingSemanticClarification | null;
  /** Semantic requirements only in Phase 1A. No runtime capability is selected. */
  requiredCapabilities: readonly string[];
  requiredEvidence: readonly AiEvidenceRequirement[];
  safetyIntent: AiSafetyIntent;
  confidence: AiCanonicalConfidence;
}>;

export type AiCanonicalUnderstanding = Readonly<{
  message: string;
  normalizedText: string;
  domain?: AiAgentDomain | null;
  operation?: AiCanonicalOperation | null;
  dateExpression?: string | null;
  statuses?: readonly string[];
  orderTypes?: readonly string[];
  filters?: AiCanonicalFilters;
  sort?: readonly AiCanonicalSort[];
  limit?: number | null;
  entities?: readonly AiResolvedEntity[];
  selectedRecord?: AiSelectedRecord | null;
  clarificationValues?: readonly AiTypedClarificationValue[];
  safetyIntent?: AiSafetyIntent;
  confidence?: Partial<AiCanonicalConfidence>;
}>;

export type AiContextReductionInput = Readonly<{
  understanding: AiCanonicalUnderstanding;
  previousState: AiConversationSemanticState | null;
  trustedPageContext: AiTrustedPageContext | null;
  requestTimestamp: string;
  timezone?: string | null;
  cutoffTime?: string | null;
}>;

export type AiContextReductionResult = Readonly<{
  currentDomain: AiAgentDomain;
  operation: AiCanonicalOperation;
  dateRange: AiCanonicalDateRange | null;
  statuses: readonly string[];
  orderTypes: readonly string[];
  filters: AiCanonicalFilters;
  sort: readonly AiCanonicalSort[];
  limit: number | null;
  selectedRecord: AiSelectedRecord | null;
  referenceResolution: AiConversationReferenceResolution;
  entities: readonly AiResolvedEntity[];
  pageContext: AiTrustedPageContext | null;
  corrections: readonly AiCorrectionInstruction[];
  pendingClarification: AiPendingSemanticClarification | null;
  provenance: Readonly<Record<string, AiContextProvenance>>;
  proposedNextState: AiConversationSemanticState;
}>;

export type AiCanonicalPlanInput = Readonly<{
  conversationId: string;
  scope: AiAuthenticatedPlanScope;
  understanding: AiCanonicalUnderstanding;
  previousState: AiConversationSemanticState | null;
  trustedPageContext: AiTrustedPageContext | null;
  requestTimestamp: string;
  timezone?: string | null;
  cutoffTime?: string | null;
}>;

export type AiCanonicalPlanResult = Readonly<{
  plan: AiCanonicalTurnPlan;
  proposedNextState: AiConversationSemanticState;
  clarification: AiPendingSemanticClarification | null;
}>;
