import { AiCanonicalRouterService } from "./ai-canonical-router.service";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import type {
  AiAnswerObligation,
  AiCanonicalOperation,
  AiCanonicalTurnPlan,
} from "./ai-canonical-plan.types";
import type { AiAgentDomain } from "./ai-runtime-types";

const equal = (actual: unknown, expected: unknown, label: string) => {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
};

const includes = (values: readonly string[], expected: string, label: string) => {
  if (!values.includes(expected)) {
    throw new Error(`${label}: missing ${expected}; received ${values.join(", ")}`);
  }
};

const obligation = (
  id: string,
  operation: AiCanonicalOperation,
  subject: string,
  evidence: readonly string[] = [],
): AiAnswerObligation => ({
  id,
  operation,
  subject,
  requiredEvidenceKeys: evidence,
  completionRule: `Complete ${operation}`,
});

const plan = (input: {
  domain: AiAgentDomain;
  operation: AiCanonicalOperation;
  obligations?: readonly AiAnswerObligation[];
  safety?: AiCanonicalTurnPlan["safetyIntent"]["kind"];
  clarification?: boolean;
  filters?: AiCanonicalTurnPlan["filters"];
  entity?: boolean;
}): AiCanonicalTurnPlan => ({
  planVersion: "4.1",
  conversationId: "conversation-test",
  scope: {
    businessId: "business-test",
    outletId: null,
    terminalId: null,
    actorUserId: "actor-test",
    role: "OWNER",
  },
  currentDomain: input.domain,
  operation: input.operation,
  requestedObligations:
    input.obligations || [obligation("primary", input.operation, `${input.domain} request`)],
  entities: input.entity
    ? [
        {
          kind: "GENERIC",
          domain: input.domain,
          publicReference: "REF-1",
          sourceText: "REF-1",
          provenance: "EXPLICIT_CURRENT_TURN",
        },
      ]
    : [],
  dateRange: null,
  statuses: [],
  orderTypes: [],
  filters: input.filters || {},
  sort: [],
  limit: null,
  selectedRecord: null,
  pageContext: null,
  contextProvenance: {},
  correctionInstructions: [],
  unresolvedClarification: input.clarification
    ? {
        missingFields: ["selectedRecord"],
        questionKey: "which-record",
        retainedDomain: input.domain,
        retainedOperation: input.operation,
        retainedFilters: {},
        createdAt: "2026-07-14T10:00:00.000Z",
      }
    : null,
  requiredCapabilities: [],
  requiredEvidence: [],
  safetyIntent: {
    kind: input.safety || "READ_ONLY",
    action: null,
    target: null,
    permissionRequired: null,
    provenance: "INFERRED",
  },
  confidence: { overall: 0.9, domain: 0.9, operation: 0.9, entity: 0.9, date: 0.9 },
  referenceResolution: {
    kind: "NONE",
    status: "NONE",
    sourceText: "",
    targetDomain: input.domain,
    publicReference: null,
    requestedPosition: null,
    resolvedPosition: null,
    resultSetSize: 0,
    reason: "No conversation reference was detected.",
    provenance: "INFERRED",
  },
});

function run() {
  const router = new AiCanonicalRouterService(new AiCapabilityRegistryService());

  const orders = router.route(plan({ domain: "ORDERS", operation: "COUNT" }));
  equal(orders.status, "ROUTABLE", "orders route status");
  equal(orders.capabilities[0]?.capabilityId, "query_orders", "orders capability");
  equal(orders.executionAllowed, false, "Phase 2A execution guard");

  const items = router.route(
    plan({
      domain: "ORDERS",
      operation: "DETAIL",
      obligations: [obligation("items", "DETAIL", "What items are in this order?")],
    }),
  );
  equal(items.capabilities[0]?.capabilityId, "query_order_items", "order items route");

  const billCompound = router.route(
    plan({
      domain: "BILLS",
      operation: "LIST",
      obligations: [
        obligation("list", "LIST", "Show corrected bills", ["rows"]),
        obligation("count", "COUNT", "tell me how many there are", ["count"]),
      ],
    }),
  );
  equal(billCompound.status, "ROUTABLE", "compound bill route");
  equal(billCompound.capabilities.length, 2, "operation-specific capability proposals");
  equal(billCompound.capabilities[0]?.capabilityId, "query_bills", "bill list route");
  equal(billCompound.capabilities[1]?.capabilityId, "query_bills", "bill count route");

  const ledger = router.route(
    plan({
      domain: "LEDGER",
      operation: "LIST",
      obligations: [
        obligation("list", "LIST", "List supplier accounts"),
        obligation("rank", "RANKING", "identify the highest balance"),
      ],
    }),
  );
  equal(ledger.status, "ROUTABLE", "ledger compound route");
  equal(ledger.capabilities[0]?.capabilityId, "query_ledger_accounts", "ledger route");

  const lowStock = router.route(
    plan({
      domain: "INVENTORY",
      operation: "LIST",
      obligations: [obligation("low", "LIST", "Show low-stock items")],
      filters: { health: "LOW_STOCK" },
    }),
  );
  equal(lowStock.capabilities[0]?.capabilityId, "legacy_low_stock", "low stock route");

  const zeroStock = router.route(
    plan({
      domain: "INVENTORY",
      operation: "LIST",
      obligations: [obligation("zero", "LIST", "Show zero-stock items")],
      filters: { health: "ZERO_STOCK" },
    }),
  );
  equal(zeroStock.capabilities[0]?.capabilityId, "legacy_low_stock", "zero stock candidate route");
  includes(
    zeroStock.capabilities[0]?.requiredEvidenceKeys || [],
    "rows",
    "zero stock evidence contract retained",
  );

  const topSelling = router.route(
    plan({ domain: "REPORTS", operation: "RANKING", obligations: [obligation("top", "RANKING", "Top-selling items")] }),
  );
  equal(topSelling.capabilities[0]?.capabilityId, "legacy_top_selling_items", "ranking route");

  const paymentCount = router.route(
    plan({ domain: "PAYMENTS", operation: "COUNT", obligations: [obligation("payments", "COUNT", "How many payments were received?")] }),
  );
  equal(paymentCount.status, "UNSUPPORTED", "payment-record count must not become cash summary");
  equal(paymentCount.capabilities.length, 0, "unsupported payment route has no capability");

  const cash = router.route(
    plan({ domain: "PAYMENTS", operation: "EXACT_VALUE", obligations: [obligation("cash", "EXACT_VALUE", "What is today's cash total?")] }),
  );
  equal(cash.capabilities[0]?.capabilityId, "legacy_cash_summary", "cash route");

  const businessDay = router.route(
    plan({ domain: "BUSINESS_DAY", operation: "EXACT_VALUE" }),
  );
  equal(businessDay.status, "UNSUPPORTED", "business-day read gap remains explicit");

  const definition = router.route(
    plan({ domain: "BILLS", operation: "DEFINITION", obligations: [obligation("definition", "DEFINITION", "What is a credit note?")] }),
  );
  equal(definition.status, "LOCAL_KNOWLEDGE", "definition route");
  equal(definition.capabilities[0]?.capabilityId, "local_definition_knowledge", "definition capability");

  const page = router.route(plan({ domain: "CURRENT_PAGE", operation: "CURRENT_PAGE" }));
  equal(page.capabilities[0]?.capabilityId, "local_current_page_guidance", "page route");

  const clarification = router.route(
    plan({ domain: "ORDERS", operation: "DETAIL", clarification: true }),
  );
  equal(clarification.status, "CLARIFICATION", "clarification route");
  equal(clarification.capabilities.length, 0, "clarification has no business capability");

  const mutation = router.route(
    plan({ domain: "ORDERS", operation: "SAFE_ACTION_GUIDANCE", safety: "PROTECTED_MUTATION" }),
  );
  equal(mutation.status, "SAFE_GUIDANCE", "mutation safety route");
  equal(mutation.capabilities[0]?.capabilityId, "local_safe_action_guidance", "safe guidance capability");
  equal(mutation.executionAllowed, false, "mutation execution guard");

  const unknown = router.route(plan({ domain: "UNKNOWN", operation: "DETAIL" }));
  equal(unknown.status, "UNSUPPORTED", "unknown route");
  equal(unknown.capabilities.length, 0, "unknown never gets unrelated fallback");

  console.log("Softzeno AI v4.1 Phase 2A canonical router tests: PASS");
}

run();
