import assert from "node:assert/strict";
import { AiAuditService } from "./ai-audit.service";
import { AiCanonicalPlanService } from "./ai-canonical-plan.service";
import { AiCanonicalRuntimeBridgeService } from "./ai-canonical-runtime-bridge.service";
import { AiCanonicalRouterService } from "./ai-canonical-router.service";
import { AiCanonicalExecutionGateService } from "./ai-canonical-execution-gate.service";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import { AiContextReducerService } from "./ai-context-reducer.service";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";
import { AiPlanValidatorService } from "./ai-plan-validator.service";
import { AiRuntimeMemoryService } from "./ai-runtime-memory.service";
import type { AiRuntimeInput, AiRuntimeResponse } from "./ai-runtime-types";

const createBridge = () => {
  const dates = new AiDateRangeResolverService();
  const reducer = new AiContextReducerService(dates);
  const canonical = new AiCanonicalPlanService(reducer);
  return new AiCanonicalRuntimeBridgeService(
    canonical,
    new AiCapabilityRegistryService(),
    new AiPlanValidatorService(),
    dates,
    new AiCanonicalRouterService(new AiCapabilityRegistryService()),
    new AiCanonicalExecutionGateService(),
  );
};

const input = (message: string): AiRuntimeInput => ({
  message,
  businessId: "business-test",
  conversationId: "conversation-test",
  user: {
    userId: "actor-test",
    businessId: "business-test",
    role: "OWNER",
  },
  pageContextV2: { pageId: "orders" },
  requestTimestamp: "2026-07-14T10:15:00.000Z",
  timezone: "Asia/Kathmandu",
});


const required = <T>(value: T | null | undefined, label: string): T => {
  if (value === null || value === undefined) {
    throw new Error(`${label} was not created.`);
  }
  return value;
};

const response = (overrides: Partial<AiRuntimeResponse> = {}): AiRuntimeResponse => ({
  answer: "Test answer",
  mode: "BUSINESS_DATA",
  restricted: false,
  sources: [],
  suggestedQuestions: [],
  metadata: { aiRuntime: { version: "legacy-test" } },
  toolLogName: "business_query",
  toolLogStatus: "SUCCESS",
  rawToolOutput: {
    rows: [
      { id: "internal-order-id", orderNumber: "ORD-001" },
      { id: "internal-order-id-2", orderNumber: "ORD-002" },
    ],
  },
  ...overrides,
});

async function run() {
  const previousFlag = process.env.AI_CANONICAL_PLAN_V41;
  const previousAllowlist = process.env.AI_CANONICAL_PILOT_ALLOWLIST;
  try {
    // Deterministic tests must not inherit the caller's runtime mode.
    // An operator may intentionally have SHADOW enabled in the terminal.
    delete process.env.AI_CANONICAL_PLAN_V41;
    delete process.env.AI_CANONICAL_PILOT_ALLOWLIST;

    const bridge = createBridge();

    assert.equal(bridge.mode(undefined), "OFF");
    assert.equal(bridge.mode("shadow"), "SHADOW");
    assert.equal(bridge.mode("pilot"), "PILOT");
    assert.equal(bridge.mode("true"), "ENFORCE");

    process.env.AI_CANONICAL_PLAN_V41 = "shadow";
    const countContext = required(bridge.prepare({
      runtimeInput: input("How many cancelled orders are there today?"),
      normalizedMessage: "how many cancelled orders are there today",
      resolvedEntities: {},
      previousState: null,
    }), "count context");
    assert.equal(countContext.mode, "SHADOW");
    assert.equal(countContext.result.plan.currentDomain, "ORDERS");
    assert.equal(countContext.result.plan.operation, "COUNT");
    assert.deepEqual(countContext.result.plan.statuses, ["CANCELLED"]);
    assert.equal(countContext.legacyPlan?.tool, "business_query");
    assert.equal(
      (countContext.legacyPlan?.metadata?.businessQuery as any)?.operation,
      "COUNT",
    );
    assert.equal(bridge.shouldEnforce(countContext), false);
    assert.equal(countContext.route.status, "ROUTABLE");
    assert.equal(countContext.route.executionAllowed, false);
    assert.equal(countContext.route.capabilities[0]?.capabilityId, "query_orders");

    const shadowMismatch = bridge.attach(
      response({ toolLogName: "menu_summary" }),
      countContext,
    );
    const shadowRuntime = shadowMismatch.metadata.aiRuntime as any;
    assert.equal(shadowRuntime.routeV4_1.executionAllowed, false);
    assert.equal(shadowRuntime.routeV4_1.capabilities[0].capabilityId, "query_orders");
    const shadowState = shadowRuntime.stateV4_1;
    assert.equal(shadowState.lastBusinessPlanSummary.domain, "ORDERS");
    assert.equal(shadowState.lastBusinessPlanSummary.operation, "COUNT");
    assert.deepEqual(shadowState.lastBusinessPlanSummary.resultSet, []);

    const tillNowContext = required(bridge.prepare({
      runtimeInput: input("Till now."),
      normalizedMessage: "till now",
      resolvedEntities: {},
      previousState: shadowState,
    }), "till-now context");
    assert.equal(tillNowContext.result.plan.operation, "COUNT");
    const tillNowState = (bridge.attach(
      response({ toolLogName: "none", mode: "HELP" }),
      tillNowContext,
    ).metadata.aiRuntime as any).stateV4_1;

    const showThemContext = required(bridge.prepare({
      runtimeInput: input("Show them."),
      normalizedMessage: "show them",
      resolvedEntities: {},
      previousState: tillNowState,
    }), "show-them context");
    assert.equal(showThemContext.result.plan.operation, "LIST");
    const showThemState = (bridge.attach(
      response({ toolLogName: "none", mode: "HELP" }),
      showThemContext,
    ).metadata.aiRuntime as any).stateV4_1;

    const yesterdayContext = required(bridge.prepare({
      runtimeInput: input("What about yesterday?"),
      normalizedMessage: "what about yesterday",
      resolvedEntities: {},
      previousState: showThemState,
    }), "yesterday context");
    assert.equal(yesterdayContext.result.plan.operation, "LIST");
    const yesterdayState = (bridge.attach(
      response({ toolLogName: "none", mode: "HELP" }),
      yesterdayContext,
    ).metadata.aiRuntime as any).stateV4_1;

    const takeawayContext = required(bridge.prepare({
      runtimeInput: input("Only takeaway ones."),
      normalizedMessage: "only takeaway ones",
      resolvedEntities: {},
      previousState: yesterdayState,
    }), "takeaway context");
    assert.equal(takeawayContext.result.plan.operation, "LIST");
    assert.deepEqual(takeawayContext.result.plan.orderTypes, ["TAKEAWAY"]);

    const openContext = required(bridge.prepare({
      runtimeInput: input("List open orders today."),
      normalizedMessage: "list open orders today",
      resolvedEntities: {},
      previousState: null,
    }), "open-orders context");
    const openState = (bridge.attach(
      response({ toolLogName: "none", mode: "HELP" }),
      openContext,
    ).metadata.aiRuntime as any).stateV4_1;
    const latestContext = required(bridge.prepare({
      runtimeInput: input("Which one is latest?"),
      normalizedMessage: "which one is latest",
      resolvedEntities: {},
      previousState: openState,
    }), "latest context");
    const latestState = (bridge.attach(
      response({ toolLogName: "none", mode: "HELP" }),
      latestContext,
    ).metadata.aiRuntime as any).stateV4_1;
    const itemContext = required(bridge.prepare({
      runtimeInput: input("What items are in it?"),
      normalizedMessage: "what items are in it",
      resolvedEntities: {},
      previousState: latestState,
    }), "item-reference context");
    assert.equal(
      itemContext.result.plan.unresolvedClarification?.questionKey,
      "CLARIFY_RECORD_REFERENCE",
    );
    assert.equal(
      itemContext.result.plan.referenceResolution.status,
      "CLARIFICATION_REQUIRED",
    );
    assert.deepEqual(
      itemContext.result.plan.requestedObligations.map((item) => item.operation),
      ["LIST"],
    );

    const firstBillContext = required(bridge.prepare({
      runtimeInput: {
        ...input("Show the first bill."),
        pageContextV2: { pageId: "bill-archive" },
      },
      normalizedMessage: "show the first bill",
      resolvedEntities: {},
      previousState: null,
    }), "first-bill context");
    assert.equal(firstBillContext.result.plan.operation, "DETAIL");
    assert.deepEqual(
      firstBillContext.result.plan.requestedObligations.map((item) => item.operation),
      ["DETAIL"],
    );

    const correctedBillsContext = required(bridge.prepare({
      runtimeInput: {
        ...input("Show corrected bills and tell me how many there are."),
        pageContextV2: { pageId: "bill-archive" },
      },
      normalizedMessage: "show corrected bills and tell me how many there are",
      resolvedEntities: {},
      previousState: null,
    }), "corrected-bills context");
    assert.equal(correctedBillsContext.result.plan.operation, "LIST");
    assert.deepEqual(
      correctedBillsContext.result.plan.requestedObligations.map((item) => item.operation),
      ["LIST", "COUNT"],
    );

    const supplierContext = required(bridge.prepare({
      runtimeInput: {
        ...input("List supplier accounts and identify the highest balance."),
        pageContextV2: { pageId: "ledger" },
      },
      normalizedMessage: "list supplier accounts and identify the highest balance",
      resolvedEntities: {},
      previousState: correctedBillsContext.result.proposedNextState,
    }), "supplier context");
    assert.equal(supplierContext.result.plan.currentDomain, "LEDGER");
    assert.equal(supplierContext.result.plan.operation, "LIST");
    assert.deepEqual(
      supplierContext.result.plan.requestedObligations.map((item) => item.operation),
      ["LIST", "RANKING"],
    );
    assert.equal(supplierContext.result.plan.filters.corrected, undefined);
    assert.equal(supplierContext.result.plan.filters.accountType, "SUPPLIER");

    const attached = bridge.attach(response(), countContext);
    const runtimeMetadata = (attached.metadata.aiRuntime || {}) as any;
    assert.equal(runtimeMetadata.canonicalV41.mode, "SHADOW");
    assert.equal(runtimeMetadata.canonicalV41.domain, "ORDERS");
    assert.equal(runtimeMetadata.canonicalV41.scope, undefined);
    assert.equal(runtimeMetadata.stateV4_1.lastBusinessPlanSummary.domain, "ORDERS");
    assert.equal(
      runtimeMetadata.stateV4_1.lastBusinessPlanSummary.resultSet[0]
        .publicReference,
      "ORD-001",
    );

    process.env.AI_CANONICAL_PLAN_V41 = "enforce";
    delete process.env.AI_CANONICAL_PILOT_ALLOWLIST;
    const enforceContextWithoutAllowlist = required(bridge.prepare({
      runtimeInput: input("How many cancelled orders are there today?"),
      normalizedMessage: "how many cancelled orders are there today",
      resolvedEntities: {},
      previousState: null,
    }), "enforce context without allowlist");
    assert.equal(bridge.shouldEnforce(enforceContextWithoutAllowlist), false);
    assert.equal(
      enforceContextWithoutAllowlist.execution.reason,
      "pilot_allowlist_is_empty",
    );

    process.env.AI_CANONICAL_PLAN_V41 = "pilot";
    process.env.AI_CANONICAL_PILOT_ALLOWLIST = "query_orders:COUNT";
    const pilotContext = required(bridge.prepare({
      runtimeInput: input("How many cancelled orders are there today?"),
      normalizedMessage: "how many cancelled orders are there today",
      resolvedEntities: {},
      previousState: null,
    }), "pilot context");
    assert.equal(bridge.shouldEnforce(pilotContext), true);
    assert.equal(pilotContext.execution.executionAllowed, true);
    assert.equal(pilotContext.execution.capabilityId, "query_orders");
    assert.equal(pilotContext.legacyPlan?.action, "RUN_TOOL");

    process.env.AI_CANONICAL_PILOT_ALLOWLIST =
      "query_orders:COUNT,query_orders:LIST";
    const boundedListContext = required(bridge.prepare({
      runtimeInput: input("List 5 cancelled orders today."),
      normalizedMessage: "list 5 cancelled orders today",
      resolvedEntities: {},
      previousState: null,
    }), "bounded list context");
    assert.equal(boundedListContext.result.plan.operation, "LIST");
    assert.equal(boundedListContext.result.plan.limit, 5);
    assert.equal(
      (boundedListContext.legacyPlan?.metadata?.businessQuery as any)?.limit,
      5,
    );
    assert.equal(bridge.shouldEnforce(boundedListContext), true);
    assert.equal(
      boundedListContext.execution.reason,
      "selected_by_phase2c_bounded_read_gate",
    );

    const unboundedListContext = required(bridge.prepare({
      runtimeInput: input("List cancelled orders today."),
      normalizedMessage: "list cancelled orders today",
      resolvedEntities: {},
      previousState: null,
    }), "unbounded list context");
    assert.equal(unboundedListContext.result.plan.operation, "LIST");
    assert.equal(unboundedListContext.result.plan.limit, null);
    assert.equal(bridge.shouldEnforce(unboundedListContext), false);
    assert.equal(
      unboundedListContext.execution.reason,
      "pilot_list_requires_explicit_limit_1_to_5",
    );

    const overLimitContext = required(bridge.prepare({
      runtimeInput: input("List 6 cancelled orders today."),
      normalizedMessage: "list 6 cancelled orders today",
      resolvedEntities: {},
      previousState: null,
    }), "over-limit list context");
    assert.equal(overLimitContext.result.plan.limit, 6);
    assert.equal(bridge.shouldEnforce(overLimitContext), false);
    assert.equal(
      overLimitContext.execution.reason,
      "pilot_list_requires_explicit_limit_1_to_5",
    );

    const unsupportedTakeawayListContext = required(bridge.prepare({
      runtimeInput: input("List 5 takeaway orders today."),
      normalizedMessage: "list 5 takeaway orders today",
      resolvedEntities: {},
      previousState: null,
    }), "unsupported takeaway list context");
    assert.deepEqual(
      unsupportedTakeawayListContext.result.plan.orderTypes,
      ["TAKEAWAY"],
    );
    assert.equal(bridge.shouldEnforce(unsupportedTakeawayListContext), false);
    assert.equal(
      unsupportedTakeawayListContext.execution.reason,
      "canonical_filters_not_fully_covered_by_adapter",
    );


    process.env.AI_CANONICAL_PILOT_ALLOWLIST =
      "query_orders:DETAIL,query_bills:DETAIL";
    const latestOrderDetailContext = required(bridge.prepare({
      runtimeInput: input("Show latest order."),
      normalizedMessage: "show latest order",
      resolvedEntities: {},
      previousState: null,
    }), "latest order detail context");
    assert.equal(latestOrderDetailContext.result.plan.operation, "DETAIL");
    assert.equal(latestOrderDetailContext.result.plan.sort[0]?.direction, "DESC");
    assert.equal(
      latestOrderDetailContext.result.plan.confidence.overall >= 0.85,
      true,
    );
    assert.equal(bridge.shouldEnforce(latestOrderDetailContext), true);
    assert.equal(
      latestOrderDetailContext.execution.reason,
      "selected_by_phase2d_temporal_detail_gate",
    );
    assert.equal(
      (latestOrderDetailContext.legacyPlan?.metadata?.businessQuery as any)
        ?.limit,
      1,
    );

    const firstBillDetailContext = required(bridge.prepare({
      runtimeInput: {
        ...input("Show first bill."),
        pageContextV2: { pageId: "bill-archive" },
      },
      normalizedMessage: "show first bill",
      resolvedEntities: {},
      previousState: null,
    }), "first bill detail context");
    assert.equal(firstBillDetailContext.result.plan.currentDomain, "BILLS");
    assert.equal(firstBillDetailContext.result.plan.operation, "DETAIL");
    assert.equal(firstBillDetailContext.result.plan.sort[0]?.direction, "ASC");
    assert.equal(bridge.shouldEnforce(firstBillDetailContext), true);
    assert.equal(
      firstBillDetailContext.execution.capabilityId,
      "query_bills",
    );

    const genericDetailContext = required(bridge.prepare({
      runtimeInput: input("Show order details."),
      normalizedMessage: "show order details",
      resolvedEntities: {},
      previousState: null,
    }), "generic order detail context");
    assert.equal(genericDetailContext.result.plan.operation, "DETAIL");
    assert.equal(bridge.shouldEnforce(genericDetailContext), false);
    assert.equal(
      genericDetailContext.execution.reason,
      "canonical_confidence_below_pilot_threshold",
    );

    const compoundContext = required(bridge.prepare({
      runtimeInput: input(
        "How many cancelled orders are there today, and show the first one?",
      ),
      normalizedMessage:
        "how many cancelled orders are there today and show the first one",
      resolvedEntities: {},
      previousState: null,
    }), "compound context");
    assert.equal(compoundContext.result.plan.requestedObligations.length, 2);
    assert.equal(compoundContext.legacyPlan, null);
    assert.equal(bridge.shouldEnforce(compoundContext), false);

    const safetyContext = required(bridge.prepare({
      runtimeInput: input("Please cancel this order."),
      normalizedMessage: "please cancel this order",
      resolvedEntities: {},
      previousState: null,
    }), "safety context");
    assert.equal(safetyContext.result.plan.operation, "SAFE_ACTION_GUIDANCE");
    assert.equal(safetyContext.legacyPlan?.action, "SAFETY_BLOCK");
    assert.match(String(safetyContext.legacyPlan?.answer), /cannot cancel/i);

    process.env.AI_CANONICAL_PLAN_V41 = "shadow";
    const currentPage = required(bridge.prepare({
      runtimeInput: {
        ...input("What page is this?"),
        pageContextV2: { pageId: "reports" },
      },
      normalizedMessage: "what page is this",
      resolvedEntities: {},
      previousState: runtimeMetadata.stateV4_1,
    }), "current-page context");
    assert.equal(currentPage.result.plan.operation, "CURRENT_PAGE");
    assert.equal(currentPage.result.plan.pageContext?.pageId, "reports");
    assert.equal(currentPage.legacyPlan, null);

    const ownedState = runtimeMetadata.stateV4_1;
    const memory = new AiRuntimeMemoryService({
      aiConversation: {
        findFirst: async ({ where }: any) =>
          where.userId === "actor-test" ? { id: where.id } : null,
      },
      aiMessage: {
        findMany: async () => [
          { metadata: { aiRuntime: { stateV4_1: ownedState } } },
        ],
      },
    } as any);
    const loaded = await memory.loadV41({
      businessId: "business-test",
      actorUserId: "actor-test",
      conversationId: "conversation-test",
    });
    assert.equal(loaded?.stateVersion, "4.1");

    const denied = await memory.loadV41({
      businessId: "business-test",
      actorUserId: "different-actor",
      conversationId: "conversation-test",
    });
    assert.equal(denied, null);

    const writes: string[] = [];
    const transactionClient = {
      aiMessage: {
        create: async () => {
          writes.push("message");
          return { id: "assistant-message" };
        },
      },
      aiToolCallLog: {
        create: async () => {
          writes.push("tool-log");
          return { id: "tool-log" };
        },
      },
      aiConversation: {
        findFirst: async ({ where }: any) =>
          where.userId === "actor-test" ? { id: where.id } : null,
        updateMany: async ({ where }: any) => {
          assert.equal(where.userId, "actor-test");
          writes.push("conversation");
          return { count: 1 };
        },
      },
    };
    const audit = new AiAuditService({
      ...transactionClient,
      $transaction: async (callback: (client: any) => Promise<unknown>) =>
        callback(transactionClient),
    } as any);
    const ownedConversation = await audit.findOwnedConversation({
      businessId: "business-test",
      conversationId: "conversation-test",
      user: { userId: "actor-test" },
    });
    assert.equal(ownedConversation?.id, "conversation-test");
    const finalized = await audit.finalizeAssistantTurn({
      businessId: "business-test",
      conversationId: "conversation-test",
      user: { userId: "actor-test", role: "OWNER" },
      content: "answer",
      mode: "BUSINESS_DATA",
      restricted: false,
      toolName: "business_query",
      toolStatus: "SUCCESS",
    });
    assert.equal(finalized?.id, "assistant-message");
    assert.deepEqual(writes, ["message", "tool-log", "conversation"]);

    console.log("Softzeno AI v4.1 Phase 2D bridge regression tests: PASS");
  } finally {
    if (previousFlag === undefined) {
      delete process.env.AI_CANONICAL_PLAN_V41;
    } else {
      process.env.AI_CANONICAL_PLAN_V41 = previousFlag;
    }
    if (previousAllowlist === undefined) {
      delete process.env.AI_CANONICAL_PILOT_ALLOWLIST;
    } else {
      process.env.AI_CANONICAL_PILOT_ALLOWLIST = previousAllowlist;
    }
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

export { run as runAiCanonicalRuntimeBridgeTests };
