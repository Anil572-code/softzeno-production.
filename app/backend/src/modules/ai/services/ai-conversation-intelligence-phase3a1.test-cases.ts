import "reflect-metadata";
import assert from "node:assert/strict";
import {
  type AiCanonicalPlanResult,
  type AiCanonicalUnderstanding,
  type AiCompletedPlanSummary,
  type AiConversationSemanticState,
  type AiSelectedRecord,
} from "./ai-canonical-plan.types";
import { AiCanonicalPlanService } from "./ai-canonical-plan.service";
import { AiContextReducerService } from "./ai-context-reducer.service";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";

const REQUEST_TIMESTAMP = "2026-07-25T03:30:00.000Z";
const reducer = new AiContextReducerService(new AiDateRangeResolverService());
const planner = new AiCanonicalPlanService(reducer);

function record(
  publicReference: string,
  position: number,
  domain: AiSelectedRecord["domain"] = "ORDERS",
): AiSelectedRecord {
  return Object.freeze({
    domain,
    internalIdentity: null,
    publicReference,
    position,
    selection: null,
    provenance: "RESOLVED_REFERENCE",
  });
}

function baseState(
  overrides: Partial<AiConversationSemanticState> = {},
): AiConversationSemanticState {
  return Object.freeze({
    ...reducer.emptyState(REQUEST_TIMESTAMP),
    ...overrides,
  });
}

function summary(
  overrides: Partial<AiCompletedPlanSummary> = {},
): AiCompletedPlanSummary {
  return Object.freeze({
    domain: "ORDERS",
    operation: "LIST",
    dateRange: null,
    statuses: Object.freeze(["OPEN"]),
    orderTypes: Object.freeze(["DINE_IN"]),
    filters: Object.freeze({}),
    sort: Object.freeze([
      Object.freeze({
        field: "createdAt",
        direction: "DESC",
        provenance: "EXPLICIT_CURRENT_TURN",
      }),
    ]),
    selectedRecord: null,
    resultSet: Object.freeze([
      record("#205", 1),
      record("#204", 2),
      record("#203", 3),
      record("#202", 4),
      record("#201", 5),
    ]),
    limit: 5,
    ...overrides,
  });
}

function stateWithSummary(
  value: AiCompletedPlanSummary = summary(),
  selectedRecord: AiSelectedRecord | null = value.selectedRecord,
) {
  return baseState({
    currentDomain: value.domain,
    activeBusinessDomain: value.domain,
    dateRange: value.dateRange,
    statuses: value.statuses,
    orderTypes: value.orderTypes,
    filters: value.filters,
    sort: value.sort,
    selectedRecord,
    lastCompletedPlanSummary: value,
    lastBusinessPlanSummary: value,
  });
}

function understanding(
  message: string,
  overrides: Partial<AiCanonicalUnderstanding> = {},
): AiCanonicalUnderstanding {
  return Object.freeze({
    message,
    normalizedText: message,
    ...overrides,
  });
}

function create(
  message: string,
  previousState: AiConversationSemanticState | null,
  overrides: Partial<AiCanonicalUnderstanding> = {},
): AiCanonicalPlanResult {
  return planner.createPlan({
    conversationId: "phase3a1-conversation",
    scope: {
      businessId: "phase3a1-business",
      outletId: "phase3a1-outlet",
      terminalId: "phase3a1-terminal",
      actorUserId: "phase3a1-actor",
      role: "OWNER",
    },
    understanding: understanding(message, overrides),
    previousState,
    trustedPageContext: null,
    requestTimestamp: REQUEST_TIMESTAMP,
    timezone: "Asia/Kathmandu",
  });
}

function selected(result: AiCanonicalPlanResult, reference: string, position: number) {
  assert.equal(result.plan.selectedRecord?.publicReference, reference);
  assert.equal(result.plan.selectedRecord?.position, position);
  assert.equal(result.plan.referenceResolution.status, "RESOLVED");
  assert.equal(result.plan.unresolvedClarification, null);
}

export function runPhase3A1ConversationIntelligenceTests() {
  const tests: Array<{ name: string; run: () => void }> = [
    {
      name: "second one resolves displayed position two",
      run: () => {
        const result = create("Show the second one.", stateWithSummary());
        selected(result, "#204", 2);
        assert.equal(result.plan.referenceResolution.kind, "ORDINAL");
      },
    },
    {
      name: "last one resolves the last displayed row",
      run: () => {
        const result = create("Show the last one.", stateWithSummary());
        selected(result, "#201", 5);
        assert.equal(result.plan.referenceResolution.kind, "ORDINAL");
      },
    },
    {
      name: "fourth row resolves displayed position four",
      run: () => {
        const result = create("Open the fourth row.", stateWithSummary());
        selected(result, "#202", 4);
      },
    },
    {
      name: "numeric ordinal resolves displayed position",
      run: () => {
        const result = create("Show the 3rd record.", stateWithSummary());
        selected(result, "#203", 3);
      },
    },
    {
      name: "out of range ordinal requests clarification",
      run: () => {
        const result = create("Show the tenth one.", stateWithSummary());
        assert.equal(result.plan.referenceResolution.status, "OUT_OF_RANGE");
        assert.equal(
          result.plan.unresolvedClarification?.questionKey,
          "CLARIFY_RESULT_POSITION",
        );
      },
    },
    {
      name: "next one resolves relative to selected record",
      run: () => {
        const prior = record("#204", 2);
        const result = create(
          "Show the next one.",
          stateWithSummary(summary({ selectedRecord: prior }), prior),
        );
        selected(result, "#203", 3);
        assert.equal(result.plan.referenceResolution.kind, "RELATIVE");
      },
    },
    {
      name: "previous one resolves relative to selected record",
      run: () => {
        const prior = record("#204", 2);
        const result = create(
          "Show the previous one.",
          stateWithSummary(summary({ selectedRecord: prior }), prior),
        );
        selected(result, "#205", 1);
      },
    },
    {
      name: "relative reference without a selected record clarifies",
      run: () => {
        const result = create("Show the next one.", stateWithSummary());
        assert.equal(
          result.plan.referenceResolution.status,
          "CLARIFICATION_REQUIRED",
        );
        assert.equal(
          result.plan.unresolvedClarification?.questionKey,
          "CLARIFY_RECORD_REFERENCE",
        );
      },
    },
    {
      name: "singular pronoun resolves the selected record",
      run: () => {
        const prior = record("#203", 3);
        const result = create(
          "Open it.",
          stateWithSummary(summary({ selectedRecord: prior }), prior),
        );
        selected(result, "#203", 3);
        assert.equal(result.plan.referenceResolution.kind, "SELECTED_RECORD");
      },
    },
    {
      name: "plural pronoun resolves the active result set",
      run: () => {
        const result = create("Show them.", stateWithSummary());
        assert.equal(result.plan.referenceResolution.kind, "RESULT_SET");
        assert.equal(result.plan.referenceResolution.resultSetSize, 5);
        assert.equal(result.plan.entities.length, 5);
      },
    },
    {
      name: "bare latest one resolves newest row in descending result set",
      run: () => {
        const result = create("Show the latest one.", stateWithSummary());
        selected(result, "#205", 1);
        assert.equal(result.plan.referenceResolution.kind, "TEMPORAL");
      },
    },
    {
      name: "bare earliest one resolves oldest row in descending result set",
      run: () => {
        const result = create("Show the earliest one.", stateWithSummary());
        selected(result, "#201", 5);
      },
    },
    {
      name: "bare latest one respects ascending result ordering",
      run: () => {
        const ascending = summary({
          sort: Object.freeze([
            Object.freeze({
              field: "createdAt",
              direction: "ASC",
              provenance: "EXPLICIT_CURRENT_TURN",
            }),
          ]),
          resultSet: Object.freeze([
            record("#201", 1),
            record("#202", 2),
            record("#203", 3),
          ]),
        });
        const result = create("Show the latest one.", stateWithSummary(ascending));
        selected(result, "#203", 3);
      },
    },
    {
      name: "bare latest one without a result set never guesses",
      run: () => {
        const result = create(
          "Show the latest one.",
          baseState({
            currentDomain: "ORDERS",
            activeBusinessDomain: "ORDERS",
          }),
        );
        assert.equal(
          result.plan.referenceResolution.status,
          "CLARIFICATION_REQUIRED",
        );
        assert.equal(result.plan.confidence.entity, 0.2);
      },
    },
    {
      name: "first one is displayed ordinal rather than temporal rewrite",
      run: () => {
        const result = create("Show the first one.", stateWithSummary());
        selected(result, "#205", 1);
        assert.equal(result.plan.referenceResolution.kind, "ORDINAL");
        assert.equal(result.plan.sort[0]?.direction, "DESC");
      },
    },
    {
      name: "explicit first order remains all-time temporal detail",
      run: () => {
        const result = create(
          "Show the first order.",
          baseState({
            currentDomain: "ORDERS",
            activeBusinessDomain: "ORDERS",
          }),
        );
        assert.equal(result.plan.operation, "DETAIL");
        assert.equal(result.plan.sort[0]?.direction, "ASC");
        assert.equal(result.plan.dateRange?.kind, "ALL_TIME");
      },
    },
    {
      name: "same for bills preserves count and historical date",
      run: () => {
        const today = create("How many open orders today?", null);
        const prior = stateWithSummary(
          summary({
            operation: "COUNT",
            dateRange: today.plan.dateRange,
            statuses: Object.freeze(["OPEN"]),
            orderTypes: Object.freeze([]),
            resultSet: Object.freeze([]),
            limit: null,
          }),
        );
        const result = create("Do the same for bills.", prior);
        assert.equal(result.plan.currentDomain, "BILLS");
        assert.equal(result.plan.operation, "COUNT");
        assert.equal(result.plan.dateRange?.label, "today");
        assert.deepEqual([...result.plan.statuses], []);
        assert.equal(result.plan.referenceResolution.kind, "DOMAIN_TRANSFER");
      },
    },
    {
      name: "what about bills preserves bounded list and remaps temporal sort",
      run: () => {
        const prior = stateWithSummary(
          summary({
            operation: "LIST",
            statuses: Object.freeze([]),
            orderTypes: Object.freeze([]),
            limit: 3,
          }),
        );
        const result = create("What about bills?", prior);
        assert.equal(result.plan.currentDomain, "BILLS");
        assert.equal(result.plan.operation, "LIST");
        assert.equal(result.plan.limit, 3);
        assert.equal(result.plan.sort[0]?.field, "finalizedAt");
      },
    },
    {
      name: "same for inventory preserves operation but clears historical date",
      run: () => {
        const today = create("Show 3 orders today.", null, { limit: 3 });
        const prior = stateWithSummary(
          summary({
            operation: "LIST",
            dateRange: today.plan.dateRange,
            statuses: Object.freeze([]),
            orderTypes: Object.freeze([]),
            limit: 3,
          }),
        );
        const result = create("Do the same for inventory.", prior);
        assert.equal(result.plan.currentDomain, "INVENTORY");
        assert.equal(result.plan.operation, "LIST");
        assert.equal(result.plan.limit, 3);
        assert.equal(result.plan.dateRange, null);
      },
    },
    {
      name: "and bills is a same-query domain transfer",
      run: () => {
        const prior = stateWithSummary(
          summary({
            operation: "COUNT",
            statuses: Object.freeze([]),
            orderTypes: Object.freeze([]),
            resultSet: Object.freeze([]),
            limit: null,
          }),
        );
        const result = create("And bills?", prior);
        assert.equal(result.plan.currentDomain, "BILLS");
        assert.equal(result.plan.operation, "COUNT");
        assert.equal(result.plan.referenceResolution.kind, "DOMAIN_TRANSFER");
      },
    },
    {
      name: "domain transfer clears selected record and result-specific entities",
      run: () => {
        const priorRecord = record("#205", 1);
        const prior = stateWithSummary(
          summary({ selectedRecord: priorRecord }),
          priorRecord,
        );
        const result = create("Do the same for bills.", prior);
        assert.equal(result.plan.selectedRecord, null);
        assert.equal(result.plan.entities.length, 0);
      },
    },
    {
      name: "domain noun without transfer language starts a fresh request",
      run: () => {
        const prior = stateWithSummary(
          summary({ operation: "COUNT", resultSet: Object.freeze([]) }),
        );
        const result = create("Show bills.", prior);
        assert.equal(result.plan.currentDomain, "BILLS");
        assert.equal(result.plan.operation, "LIST");
        assert.notEqual(result.plan.referenceResolution.kind, "DOMAIN_TRANSFER");
      },
    },
    {
      name: "third one state records the reference trace",
      run: () => {
        const result = create("Show the third one.", stateWithSummary());
        assert.equal(
          result.proposedNextState.lastReferenceResolution?.publicReference,
          "#203",
        );
      },
    },
    {
      name: "page question does not destroy business reference state",
      run: () => {
        const priorRecord = record("#203", 3);
        const prior = stateWithSummary(
          summary({ selectedRecord: priorRecord }),
          priorRecord,
        );
        const result = planner.createPlan({
          conversationId: "phase3a1-page",
          scope: {
            businessId: "phase3a1-business",
            outletId: "phase3a1-outlet",
            terminalId: "phase3a1-terminal",
            actorUserId: "phase3a1-actor",
            role: "OWNER",
          },
          understanding: understanding("What page is this?"),
          previousState: prior,
          trustedPageContext: {
            pageId: "orders",
            provenance: "CLIENT_PAGE_HINT",
          },
          requestTimestamp: REQUEST_TIMESTAMP,
          timezone: "Asia/Kathmandu",
        });
        assert.equal(
          result.proposedNextState.selectedRecord?.publicReference,
          "#203",
        );
        assert.equal(
          result.proposedNextState.lastBusinessPlanSummary?.resultSet.length,
          5,
        );
      },
    },
    {
      name: "out-of-range ordinal retains current domain and operation",
      run: () => {
        const result = create("Show the 9th row.", stateWithSummary());
        assert.equal(result.plan.currentDomain, "ORDERS");
        assert.equal(result.plan.operation, "DETAIL");
        assert.equal(
          result.plan.unresolvedClarification?.retainedOperation,
          "DETAIL",
        );
      },
    },
    {
      name: "last displayed row is distinct from latest temporal row",
      run: () => {
        const result = create("Show the last row.", stateWithSummary());
        selected(result, "#201", 5);
        assert.equal(result.plan.selectedRecord?.selection, null);
      },
    },
    {
      name: "most recent one resolves temporally within result set",
      run: () => {
        const result = create("Open the most recent one.", stateWithSummary());
        selected(result, "#205", 1);
        assert.equal(result.plan.selectedRecord?.selection, "LATEST");
      },
    },
    {
      name: "oldest one resolves temporally within result set",
      run: () => {
        const result = create("Open the oldest one.", stateWithSummary());
        selected(result, "#201", 5);
        assert.equal(result.plan.selectedRecord?.selection, "EARLIEST");
      },
    },
    {
      name: "same query transfer does not inherit order-only filters",
      run: () => {
        const prior = stateWithSummary(
          summary({
            statuses: Object.freeze(["OPEN"]),
            orderTypes: Object.freeze(["TAKEAWAY"]),
            filters: Object.freeze({ section: "KITCHEN" }),
          }),
        );
        const result = create("Do the same for bills.", prior);
        assert.deepEqual([...result.plan.statuses], []);
        assert.deepEqual([...result.plan.orderTypes], []);
        assert.deepEqual(result.plan.filters, {});
      },
    },
    {
      name: "same-turn ordinal dependency is deferred without clarification",
      run: () => {
        const result = create(
          "How many cancelled orders are there today, and show the first one?",
          null,
        );
        assert.equal(result.plan.referenceResolution.kind, "ORDINAL");
        assert.equal(result.plan.referenceResolution.status, "DEFERRED");
        assert.equal(result.plan.referenceResolution.requestedPosition, 1);
        assert.equal(result.plan.unresolvedClarification, null);
        assert.deepEqual(
          result.plan.requestedObligations.map((item) => item.operation),
          ["COUNT", "DETAIL"],
        );
      },
    },
    {
      name: "reference trace never exposes internal identity",
      run: () => {
        const result = create("Show the second one.", stateWithSummary());
        assert.equal(
          Object.prototype.hasOwnProperty.call(
            result.plan.referenceResolution,
            "internalIdentity",
          ),
          false,
        );
      },
    },
  ];

  let passed = 0;
  const failures: string[] = [];
  for (const test of tests) {
    try {
      test.run();
      passed += 1;
      console.log(`PASS ${test.name}`);
    } catch (error) {
      failures.push(
        `${test.name}: ${error instanceof Error ? error.stack || error.message : String(error)}`,
      );
      console.error(`FAIL ${test.name}:`, error);
    }
  }
  console.log(
    `RESULT ${JSON.stringify({ passed, failed: failures.length, total: tests.length })}`,
  );
  if (failures.length) {
    throw new Error(
      `Phase 3A.1 conversation intelligence tests failed:\n${failures.join("\n")}`,
    );
  }
  return { passed, failed: 0, total: tests.length };
}

if (require.main === module) {
  runPhase3A1ConversationIntelligenceTests();
}
