import { AiCanonicalExecutionGateService } from "./ai-canonical-execution-gate.service";
import type { AiCanonicalTurnPlan } from "./ai-canonical-plan.types";
import type { AiCanonicalRouteDecision } from "./ai-canonical-router.types";
import type { AiRuntimePlan } from "./ai-runtime-types";

const assert = {
  equal(actual: unknown, expected: unknown, label = "assert.equal") {
    if (actual !== expected) {
      throw new Error(
        `${label}: expected ${String(expected)}, received ${String(actual)}`,
      );
    }
  },
  deepEqual(actual: unknown, expected: unknown, label = "assert.deepEqual") {
    const actualJson = JSON.stringify(actual);
    const expectedJson = JSON.stringify(expected);
    if (actualJson !== expectedJson) {
      throw new Error(
        `${label}: expected ${expectedJson}, received ${actualJson}`,
      );
    }
  },
};

const gate = new AiCanonicalExecutionGateService();

const plan = (
  overrides: Partial<AiCanonicalTurnPlan> = {},
): AiCanonicalTurnPlan => ({
  planVersion: "4.1",
  conversationId: "phase2c-conversation",
  scope: {
    businessId: "phase2c-business",
    outletId: "phase2c-outlet",
    terminalId: null,
    actorUserId: "phase2c-owner",
    role: "OWNER",
  },
  currentDomain: "ORDERS",
  operation: "COUNT",
  requestedObligations: [
    {
      id: "obligation-1",
      operation: "COUNT",
      subject: "how many cancelled orders are there today",
      requiredEvidenceKeys: ["count"],
      completionRule: "State the exact count.",
    },
  ],
  entities: [],
  dateRange: null,
  statuses: ["CANCELLED"],
  orderTypes: [],
  filters: {},
  sort: [],
  limit: null,
  selectedRecord: null,
  pageContext: null,
  contextProvenance: {},
  correctionInstructions: [],
  unresolvedClarification: null,
  requiredCapabilities: [],
  requiredEvidence: [],
  safetyIntent: {
    kind: "READ_ONLY",
    action: null,
    target: null,
    permissionRequired: null,
    provenance: "INFERRED",
  },
  confidence: {
    overall: 0.92,
    domain: 0.94,
    operation: 0.9,
    entity: 0.9,
    date: 0.95,
  },
  ...overrides,
  referenceResolution: overrides.referenceResolution || {
    kind: "NONE",
    status: "NONE",
    sourceText: "",
    targetDomain: overrides.currentDomain || "ORDERS",
    publicReference: null,
    requestedPosition: null,
    resolvedPosition: null,
    resultSetSize: 0,
    reason: "No conversation reference was detected.",
    provenance: "INFERRED",
  },
});

const route = (
  overrides: Partial<AiCanonicalRouteDecision> = {},
): AiCanonicalRouteDecision => ({
  routeVersion: "4.1-phase2a",
  status: "ROUTABLE",
  domain: "ORDERS",
  primaryOperation: "COUNT",
  capabilities: [
    {
      capabilityId: "query_orders",
      kind: "REGISTERED_READ",
      domain: "ORDERS",
      operation: "COUNT",
      readOnly: true,
      permissionTool: "order_lookup",
      requiredEvidenceKeys: ["count", "rows", "record"],
      reason: "Canonical Orders route.",
    },
  ],
  obligationRoutes: [
    {
      obligationId: "obligation-1",
      operation: "COUNT",
      subject: "how many cancelled orders are there today",
      capabilityId: "query_orders",
      supported: true,
      reason: "Canonical Orders route.",
    },
  ],
  unsupportedReasons: [],
  executionAllowed: false,
  ...overrides,
});

const legacyPlan = (
  overrides: Partial<AiRuntimePlan> = {},
): AiRuntimePlan => ({
  action: "RUN_TOOL",
  tool: "business_query",
  mode: "BUSINESS_DATA",
  reason: "canonical_v41_query_orders",
  confidence: 0.92,
  metadata: {
    capability: "query_orders",
    permissionTool: "order_lookup",
    businessQuery: {
      domain: "ORDERS",
      operation: "COUNT",
      filters: { statuses: ["CANCELLED"] },
      limit: 1,
      requestedFields: [],
      sourceText: "how many cancelled orders are there today",
      confidence: 0.92,
    },
  },
  ...overrides,
});

const listPlan = (overrides: Partial<AiCanonicalTurnPlan> = {}) =>
  plan({
    operation: "LIST",
    requestedObligations: [
      {
        id: "obligation-1",
        operation: "LIST",
        subject: "show top 5 cancelled orders today",
        requiredEvidenceKeys: ["rows"],
        completionRule: "List matching rows.",
      },
    ],
    limit: 5,
    ...overrides,
  });

const listRoute = (overrides: Partial<AiCanonicalRouteDecision> = {}) =>
  route({
    primaryOperation: "LIST",
    capabilities: [
      {
        ...route().capabilities[0],
        operation: "LIST",
      },
    ],
    obligationRoutes: [
      {
        ...route().obligationRoutes[0],
        operation: "LIST",
        subject: "show top 5 cancelled orders today",
      },
    ],
    ...overrides,
  });

const listLegacyPlan = (overrides: Partial<AiRuntimePlan> = {}) =>
  legacyPlan({
    metadata: {
      ...legacyPlan().metadata,
      businessQuery: {
        ...(legacyPlan().metadata?.businessQuery as any),
        operation: "LIST",
        limit: 5,
        sourceText: "show top 5 cancelled orders today",
      },
    },
    ...overrides,
  });

const detailPlan = (
  domain: "ORDERS" | "BILLS",
  direction: "ASC" | "DESC",
  subject: string,
  overrides: Partial<AiCanonicalTurnPlan> = {},
) =>
  plan({
    currentDomain: domain,
    operation: "DETAIL",
    requestedObligations: [
      {
        id: "obligation-1",
        operation: "DETAIL",
        subject,
        requiredEvidenceKeys: ["record"],
        completionRule: "Return the requested record or state that none exists.",
      },
    ],
    statuses: [],
    filters: {},
    sort: [
      {
        field: domain === "BILLS" ? "finalizedAt" : "createdAt",
        direction,
        provenance: "EXPLICIT_CURRENT_TURN",
      },
    ],
    limit: null,
    selectedRecord: null,
    ...overrides,
  });

const detailRoute = (
  domain: "ORDERS" | "BILLS",
  subject: string,
  overrides: Partial<AiCanonicalRouteDecision> = {},
): AiCanonicalRouteDecision => {
  const capabilityId = domain === "BILLS" ? "query_bills" : "query_orders";
  const permissionTool = domain === "BILLS" ? "bill_search" : "order_lookup";
  return route({
    domain,
    primaryOperation: "DETAIL",
    capabilities: [
      {
        ...route().capabilities[0],
        capabilityId,
        domain,
        operation: "DETAIL",
        permissionTool,
      },
    ],
    obligationRoutes: [
      {
        ...route().obligationRoutes[0],
        operation: "DETAIL",
        subject,
        capabilityId,
      },
    ],
    ...overrides,
  });
};

const detailLegacyPlan = (
  domain: "ORDERS" | "BILLS",
  direction: "ASC" | "DESC",
  sourceText: string,
  overrides: Partial<AiRuntimePlan> = {},
): AiRuntimePlan => {
  const capability = domain === "BILLS" ? "query_bills" : "query_orders";
  const permissionTool = domain === "BILLS" ? "bill_search" : "order_lookup";
  return legacyPlan({
    reason: `canonical_v41_${capability}`,
    metadata: {
      ...legacyPlan().metadata,
      capability,
      permissionTool,
      businessQuery: {
        ...(legacyPlan().metadata?.businessQuery as any),
        domain,
        operation: "DETAIL",
        filters: {},
        sort: {
          field: domain === "BILLS" ? "finalizedAt" : "createdAt",
          direction,
        },
        limit: 1,
        sourceText,
      },
    },
    ...overrides,
  });
};

function run() {
  const shadow = gate.decide({
    mode: "SHADOW",
    plan: plan(),
    route: route(),
    legacyPlan: legacyPlan(),
    allowlistValue: "query_orders:COUNT",
  });
  assert.equal(shadow.executionAllowed, false);
  assert.equal(shadow.reason, "mode_is_not_pilot_or_enforce");

  const selectedCount = gate.decide({
    mode: "PILOT",
    plan: plan(),
    route: route(),
    legacyPlan: legacyPlan(),
    allowlistValue: "query_orders:count,query_bills:COUNT",
  });
  assert.equal(selectedCount.executionAllowed, true);
  assert.equal(selectedCount.decisionVersion, "4.1-phase2d");
  assert.equal(selectedCount.reason, "selected_by_phase2c_bounded_read_gate");

  const selectedOrderList = gate.decide({
    mode: "PILOT",
    plan: listPlan(),
    route: listRoute(),
    legacyPlan: listLegacyPlan(),
    allowlistValue: "query_orders:LIST",
  });
  assert.equal(selectedOrderList.executionAllowed, true);
  assert.equal(selectedOrderList.guards.boundedListLimit, true);
  assert.equal(selectedOrderList.guards.adapterCoversCanonicalFilters, true);

  const billPlan = listPlan({
    currentDomain: "BILLS",
    statuses: [],
    filters: {},
  });
  const billRoute = listRoute({
    domain: "BILLS",
    capabilities: [
      {
        ...listRoute().capabilities[0],
        capabilityId: "query_bills",
        domain: "BILLS",
        permissionTool: "bill_lookup",
      },
    ],
    obligationRoutes: [
      {
        ...listRoute().obligationRoutes[0],
        capabilityId: "query_bills",
      },
    ],
  });
  const billLegacy = listLegacyPlan({
    reason: "canonical_v41_query_bills",
    metadata: {
      ...listLegacyPlan().metadata,
      capability: "query_bills",
      permissionTool: "bill_lookup",
      businessQuery: {
        ...(listLegacyPlan().metadata?.businessQuery as any),
        domain: "BILLS",
        filters: {},
      },
    },
  });
  const selectedBillList = gate.decide({
    mode: "PILOT",
    plan: billPlan,
    route: billRoute,
    legacyPlan: billLegacy,
    allowlistValue: "query_bills:LIST",
  });
  assert.equal(selectedBillList.executionAllowed, true);

  const missingLimit = gate.decide({
    mode: "PILOT",
    plan: listPlan({ limit: null }),
    route: listRoute(),
    legacyPlan: listLegacyPlan({
      metadata: {
        ...listLegacyPlan().metadata,
        businessQuery: {
          ...(listLegacyPlan().metadata?.businessQuery as any),
          limit: 20,
        },
      },
    }),
    allowlistValue: "query_orders:LIST",
  });
  assert.equal(missingLimit.executionAllowed, false);
  assert.equal(
    missingLimit.reason,
    "pilot_list_requires_explicit_limit_1_to_5",
  );

  const overLimit = gate.decide({
    mode: "PILOT",
    plan: listPlan({ limit: 6 }),
    route: listRoute(),
    legacyPlan: listLegacyPlan({
      metadata: {
        ...listLegacyPlan().metadata,
        businessQuery: {
          ...(listLegacyPlan().metadata?.businessQuery as any),
          limit: 6,
        },
      },
    }),
    allowlistValue: "query_orders:LIST",
  });
  assert.equal(overLimit.executionAllowed, false);
  assert.equal(overLimit.reason, "pilot_list_requires_explicit_limit_1_to_5");

  const unsupportedOrderType = gate.decide({
    mode: "PILOT",
    plan: listPlan({ orderTypes: ["TAKEAWAY"] }),
    route: listRoute(),
    legacyPlan: listLegacyPlan(),
    allowlistValue: "query_orders:LIST",
  });
  assert.equal(unsupportedOrderType.executionAllowed, false);
  assert.equal(
    unsupportedOrderType.reason,
    "canonical_filters_not_fully_covered_by_adapter",
  );

  const correctedBillList = gate.decide({
    mode: "PILOT",
    plan: listPlan({
      currentDomain: "BILLS",
      statuses: [],
      filters: { corrected: true },
    }),
    route: billRoute,
    legacyPlan: legacyPlan({
      metadata: {
        ...billLegacy.metadata,
        businessQuery: {
          ...(billLegacy.metadata?.businessQuery as any),
          operation: "LIST",
          limit: 5,
          filters: { corrected: true },
        },
      },
    }),
    allowlistValue: "query_bills:LIST",
  });
  assert.equal(correctedBillList.executionAllowed, false);
  assert.equal(
    correctedBillList.reason,
    "canonical_filters_not_fully_covered_by_adapter",
  );

  const ledgerList = gate.decide({
    mode: "PILOT",
    plan: listPlan({
      currentDomain: "LEDGER",
      statuses: [],
      filters: { accountType: "CUSTOMER" },
    }),
    route: listRoute({
      domain: "LEDGER",
      capabilities: [
        {
          ...listRoute().capabilities[0],
          capabilityId: "query_ledger_accounts",
          domain: "LEDGER",
          permissionTool: "ledger_lookup",
        },
      ],
      obligationRoutes: [
        {
          ...listRoute().obligationRoutes[0],
          capabilityId: "query_ledger_accounts",
        },
      ],
    }),
    legacyPlan: listLegacyPlan({
      metadata: {
        ...listLegacyPlan().metadata,
        capability: "query_ledger_accounts",
        permissionTool: "ledger_lookup",
        businessQuery: {
          ...(listLegacyPlan().metadata?.businessQuery as any),
          domain: "LEDGER",
          filters: { accountType: "CUSTOMER" },
        },
      },
    }),
    allowlistValue: "query_ledger_accounts:LIST",
  });
  assert.equal(ledgerList.executionAllowed, false);
  assert.equal(ledgerList.reason, "pilot_allowlist_is_empty");

  const latestOrder = gate.decide({
    mode: "PILOT",
    plan: detailPlan("ORDERS", "DESC", "show latest order"),
    route: detailRoute("ORDERS", "show latest order"),
    legacyPlan: detailLegacyPlan("ORDERS", "DESC", "show latest order"),
    allowlistValue: "query_orders:DETAIL",
  });
  assert.equal(latestOrder.executionAllowed, true);
  assert.equal(latestOrder.decisionVersion, "4.1-phase2d");
  assert.equal(latestOrder.guards.temporalDetailSelection, true);
  assert.equal(
    latestOrder.reason,
    "selected_by_phase2d_temporal_detail_gate",
  );

  const firstBill = gate.decide({
    mode: "PILOT",
    plan: detailPlan("BILLS", "ASC", "show first bill"),
    route: detailRoute("BILLS", "show first bill"),
    legacyPlan: detailLegacyPlan("BILLS", "ASC", "show first bill"),
    allowlistValue: "query_bills:DETAIL",
  });
  assert.equal(firstBill.executionAllowed, true);
  assert.equal(firstBill.guards.temporalDetailSelection, true);

  const genericDetailRejected = gate.decide({
    mode: "PILOT",
    plan: detailPlan("ORDERS", "DESC", "show order details", { sort: [] }),
    route: detailRoute("ORDERS", "show order details"),
    legacyPlan: detailLegacyPlan("ORDERS", "DESC", "show order details", {
      metadata: {
        ...detailLegacyPlan("ORDERS", "DESC", "show order details").metadata,
        businessQuery: {
          ...(detailLegacyPlan("ORDERS", "DESC", "show order details").metadata
            ?.businessQuery as any),
          sort: undefined,
        },
      },
    }),
    allowlistValue: "query_orders:DETAIL",
  });
  assert.equal(genericDetailRejected.executionAllowed, false);
  assert.equal(
    genericDetailRejected.reason,
    "pilot_detail_requires_explicit_first_or_latest_record",
  );

  const pronounDetailRejected = gate.decide({
    mode: "PILOT",
    plan: detailPlan("ORDERS", "DESC", "show latest one"),
    route: detailRoute("ORDERS", "show latest one"),
    legacyPlan: detailLegacyPlan("ORDERS", "DESC", "show latest one"),
    allowlistValue: "query_orders:DETAIL",
  });
  assert.equal(pronounDetailRejected.executionAllowed, false);
  assert.equal(
    pronounDetailRejected.reason,
    "pilot_detail_requires_explicit_first_or_latest_record",
  );

  const selectedRecordRejected = gate.decide({
    mode: "PILOT",
    plan: detailPlan("ORDERS", "DESC", "show latest order", {
      selectedRecord: {
        domain: "ORDERS",
        internalIdentity: null,
        publicReference: "#203",
        position: 1,
        selection: "LATEST",
        provenance: "RESOLVED_REFERENCE",
      },
    }),
    route: detailRoute("ORDERS", "show latest order"),
    legacyPlan: detailLegacyPlan("ORDERS", "DESC", "show latest order"),
    allowlistValue: "query_orders:DETAIL",
  });
  assert.equal(selectedRecordRejected.executionAllowed, false);
  assert.equal(
    selectedRecordRejected.reason,
    "pilot_detail_requires_explicit_first_or_latest_record",
  );

  const filteredDetailRejected = gate.decide({
    mode: "PILOT",
    plan: detailPlan("ORDERS", "DESC", "show latest cancelled order", {
      statuses: ["CANCELLED"],
    }),
    route: detailRoute("ORDERS", "show latest cancelled order"),
    legacyPlan: detailLegacyPlan(
      "ORDERS",
      "DESC",
      "show latest cancelled order",
      {
        metadata: {
          ...detailLegacyPlan(
            "ORDERS",
            "DESC",
            "show latest cancelled order",
          ).metadata,
          businessQuery: {
            ...(detailLegacyPlan(
              "ORDERS",
              "DESC",
              "show latest cancelled order",
            ).metadata?.businessQuery as any),
            filters: { statuses: ["CANCELLED"] },
          },
        },
      },
    ),
    allowlistValue: "query_orders:DETAIL",
  });
  assert.equal(filteredDetailRejected.executionAllowed, false);
  assert.equal(
    filteredDetailRejected.reason,
    "pilot_detail_requires_explicit_first_or_latest_record",
  );

  const compoundRejected = gate.decide({
    mode: "PILOT",
    plan: listPlan({
      requestedObligations: [
        ...listPlan().requestedObligations,
        {
          id: "obligation-2",
          operation: "COUNT",
          subject: "tell me how many there are",
          requiredEvidenceKeys: ["count"],
          completionRule: "State the count.",
        },
      ],
    }),
    route: listRoute({
      obligationRoutes: [
        ...listRoute().obligationRoutes,
        {
          obligationId: "obligation-2",
          operation: "COUNT",
          subject: "tell me how many there are",
          capabilityId: "query_orders",
          supported: true,
          reason: "Canonical Orders route.",
        },
      ],
    }),
    legacyPlan: listLegacyPlan(),
    allowlistValue: "query_orders:LIST",
  });
  assert.equal(compoundRejected.executionAllowed, false);
  assert.equal(compoundRejected.reason, "compound_requests_are_not_enabled");

  const wildcardRejected = gate.decide({
    mode: "PILOT",
    plan: plan(),
    route: route(),
    legacyPlan: legacyPlan(),
    allowlistValue: "*",
  });
  assert.equal(wildcardRejected.executionAllowed, false);
  assert.equal(wildcardRejected.reason, "pilot_allowlist_is_empty");

  const confidenceRejected = gate.decide({
    mode: "PILOT",
    plan: plan({
      confidence: { ...plan().confidence, overall: 0.7 },
    }),
    route: route(),
    legacyPlan: legacyPlan(),
    allowlistValue: "query_orders:COUNT",
  });
  assert.equal(confidenceRejected.executionAllowed, false);
  assert.equal(
    confidenceRejected.reason,
    "canonical_confidence_below_pilot_threshold",
  );

  const safetyRejected = gate.decide({
    mode: "PILOT",
    plan: plan({
      safetyIntent: {
        kind: "PROTECTED_MUTATION",
        action: "cancel",
        target: "order",
        permissionRequired: "order_write",
        provenance: "EXPLICIT_CURRENT_TURN",
      },
    }),
    route: route(),
    legacyPlan: legacyPlan(),
    allowlistValue: "query_orders:COUNT",
  });
  assert.equal(safetyRejected.executionAllowed, false);
  assert.equal(safetyRejected.reason, "canonical_intent_is_not_read_only");

  console.log("Softzeno AI v4.1 Phase 2D temporal detail execution gate tests: PASS");
}

run();
