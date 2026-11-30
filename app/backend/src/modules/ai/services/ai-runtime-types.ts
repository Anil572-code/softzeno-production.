import type { AiBusinessQuery } from "./ai-reasoning-types";
import type { SoftzenoAiUser } from "./ai-permission.service";
import type { AiTrustedPageId } from "./ai-canonical-plan.types";

export type AiRuntimeMode = "HELP" | "BUSINESS_DATA" | "SAFETY" | "GENERAL";

export type AiAgentSpeechAct =
  | "EXPLAIN"
  | "HOW_TO"
  | "SHOW"
  | "COUNT"
  | "FIND"
  | "COMPARE"
  | "ANALYZE"
  | "NAVIGATE"
  | "EXECUTE"
  | "UNKNOWN";

export type AiAgentDomain =
  | "BUSINESS_DAY"
  | "BILLS"
  | "SALES"
  | "PAYMENTS"
  | "ORDERS"
  | "TABLES"
  | "INVENTORY"
  | "MENU"
  | "LEDGER"
  | "REPORTS"
  | "POS"
  | "IRD"
  | "SETTINGS"
  | "CURRENT_PAGE"
  | "GENERAL_HELP"
  | "UNKNOWN";

export type AiRuntimeToolName =
  | "none"
  | "help_docs"
  | "sales_summary"
  | "top_selling_items"
  | "low_stock"
  | "cash_summary"
  | "bill_search"
  | "bill_summary"
  | "corrected_bill_summary"
  | "staff_activity"
  | "table_status"
  | "table_detail"
  | "table_bill_lookup"
  | "order_lookup"
  | "order_summary"
  | "floor_area_summary"
  | "table_filter_summary"
  | "floor_area_comparison"
  | "menu_summary"
  | "menu_category_summary"
  | "inventory_item_lookup"
  | "inventory_summary"
  | "inventory_restock_suggestion"
  | "ledger_summary"
  | "ledger_due_summary"
  | "payment_status_lookup"
  | "business_reasoning"
  | "business_query";

export type AiRuntimeAction =
  | "DIRECT_ANSWER"
  | "ASK_CLARIFICATION"
  | "RUN_TOOL"
  | "SAFETY_BLOCK"
  | "FALLBACK";

export type AiPendingEntity =
  | "DATE_REFERENCE"
  | "DOMAIN"
  | "SPEECH_ACT"
  | "IDENTIFIER"
  | "FILTER"
  | "RESULT_SCOPE";

export type AiPendingClarification = {
  type:
    | "TABLE_INTENT"
    | "CONFIRM_CORRECTION"
    | "STOCK_INTENT"
    | "MENU_INTENT"
    | "ORDER_INTENT"
    | "LEDGER_INTENT"
    | "BILL_INTENT"
    | "DATE_INTENT"
    | "GENERAL_CHOICE";
  entity?: string | null;
  normalizedEntity?: string | null;
  domain?: AiAgentDomain | null;
  speechAct?: AiAgentSpeechAct | null;
  dateReference?: string | null;
  missingEntities?: AiPendingEntity[];
  sourceReason?: string | null;
  options?: string[];
  question?: string;
  createdAt?: string;
};

/**
 * @deprecated v4.1 Phase 1A introduces AiConversationSemanticState. The active
 * runtime continues to use this compatibility type until Phase 1B activation.
 */
export type AiRuntimeState = {
  lastTableName?: string | null;
  lastAreaName?: string | null;
  lastBillTableName?: string | null;
  lastInvoiceCode?: string | null;
  lastOrderCode?: string | null;
  lastModule?: string | null;
  lastIntent?: string | null;
  lastTool?: AiRuntimeToolName | null;
  lastConversationTopic?: string | null;
  lastSpeechAct?: AiAgentSpeechAct | null;
  lastDomain?: AiAgentDomain | null;
  lastDateReference?: string | null;
  lastResultDomain?: AiAgentDomain | null;
  lastResultSpeechAct?: AiAgentSpeechAct | null;
  lastResultDateReference?: string | null;
  lastResultTool?: AiRuntimeToolName | null;
  lastUserMessage?: string | null;
  teachingTopic?: string | null;
  teachingStep?: number | null;
  lastInventoryItemName?: string | null;
  lastLedgerType?: string | null;
  pendingClarification?: AiPendingClarification | null;
  lastBusinessQuery?: AiBusinessQuery | null;
};

export type AiResolvedEntities = {
  tableName?: string | null;
  areaName?: string | null;
  moduleName?: string | null;
  moduleKey?: string | null;
  menuItemName?: string | null;
  menuCategoryName?: string | null;
  inventoryItemName?: string | null;
  inventoryItemCandidates?: string[];
  inventoryItemResolution?: "EXACT" | "UNIQUE" | "AMBIGUOUS" | "NOT_FOUND";
  correctedText?: string;
  correction?: {
    from: string;
    to: string;
    kind: "module" | "table" | "area" | "menu" | "inventory" | "domain-word";
    confidence: number;
  } | null;
};

/**
 * @deprecated v4.1 Phase 1A introduces AiCanonicalTurnPlan. Existing routers
 * must keep using this type until the Phase 1B cutover is implemented.
 */
export type AiRuntimePlan = {
  action: AiRuntimeAction;
  tool: AiRuntimeToolName;
  mode: AiRuntimeMode;
  reason: string;
  confidence: number;
  answer?: string;
  clarification?: string;
  options?: string[];
  entities?: AiResolvedEntities;
  statePatch?: Partial<AiRuntimeState>;
  metadata?: Record<string, unknown>;
};

export type AiRuntimeInput = {
  message: string;
  user: SoftzenoAiUser;
  businessId: string;
  conversationId?: string | null;
  pageContext?: string;
  pageContextV2?: Readonly<{ pageId: AiTrustedPageId }> | null;
  /** Server-resolved or verified request scope only. Never take these from page context. */
  outletId?: string | null;
  terminalId?: string | null;
  requestTimestamp?: string;
  timezone?: string | null;
  cutoffTime?: string | null;
};

export type AiRuntimeResponse = {
  answer: string;
  mode: AiRuntimeMode;
  restricted: boolean;
  sources: unknown[];
  suggestedQuestions: string[];
  metadata: Record<string, unknown>;
  toolLogName: string;
  toolLogStatus: "SUCCESS" | "DENIED" | "FAILED" | "SKIPPED";
  rawToolOutput?: unknown;
  errorText?: string;
};
