import "reflect-metadata";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { AiChatDto } from "../dto/ai-chat.dto";
import { AiBusinessQueryCompilerService } from "./ai-business-query-compiler.service";
import {
  type AiCanonicalPlanResult,
  type AiCanonicalUnderstanding,
  type AiClarificationField,
  type AiCompletedPlanSummary,
  type AiConversationSemanticState,
  type AiSelectedRecord,
  type AiTrustedPageContext,
} from "./ai-canonical-plan.types";
import { AiCanonicalPlanService } from "./ai-canonical-plan.service";
import { AiContextReducerService } from "./ai-context-reducer.service";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";
import { AI_REASONING_TEST_CASES } from "./ai-reasoning-test-cases";
import {
  SOFTZENO_AI_UNDERSTANDING_CASES,
  SOFTZENO_AI_V31_SINGLE_TURN_CASES,
} from "./ai-understanding-test-cases";
import { understandSoftzenoMessage } from "./ai-understanding-engine";

const REQUEST_TIMESTAMP = "2026-07-14T10:30:45.000Z";
const MANIFEST_FILE = "Softzeno-AI-v4.1-Regression-Manifest.json";
const TARGETED_SEQUENCES = [
  ...Array.from({ length: 15 }, (_, index) => index + 2),
  20,
  21,
  24,
  41,
  97,
  98,
  99,
  100,
  101,
  106,
  112,
  115,
  131,
  134,
  135,
  136,
] as const;

type ManifestCase = {
  sequence: number;
  userMessageRedacted: string;
  expectedInterpretation: string;
};

type RegressionManifest = {
  cases: ManifestCase[];
};

type TestResult = {
  passed: number;
  failed: number;
  coveredSequences: number[];
  legacyUnderstandingCases: number;
  legacyReasoningCases: number;
};

const dateResolver = new AiDateRangeResolverService();
const reducer = new AiContextReducerService(dateResolver);
const planService = new AiCanonicalPlanService(reducer);

/**
 * Resolution order: explicit CLI argument, environment variable, a checked-in
 * project fixture location, then the conventional external audit directory.
 * Absence is fatal so audited regression coverage can never pass silently.
 */
export function resolveRegressionManifestPath(explicitPath?: string) {
  const candidates = [
    explicitPath,
    process.env.SOFTZENO_AI_REGRESSION_MANIFEST,
    path.resolve(process.cwd(), "test-data", MANIFEST_FILE),
    path.resolve(
      process.cwd(),
      "src",
      "modules",
      "ai",
      "services",
      "fixtures",
      MANIFEST_FILE,
    ),
    path.join(
      os.homedir(),
      "Downloads",
      "Softzeno-AI-v4.1-Implementation-Audit",
      MANIFEST_FILE,
    ),
  ].filter((candidate): candidate is string => Boolean(candidate));
  const selected = candidates.find((candidate) => fs.existsSync(candidate));
  if (!selected) {
    throw new Error(
      `Regression manifest not found. Checked: ${candidates.join(", ")}`,
    );
  }
  return path.resolve(selected);
}

function loadManifest(manifestPath: string) {
  const resolved = path.resolve(manifestPath);
  const manifest = JSON.parse(
    fs.readFileSync(resolved, "utf8"),
  ) as RegressionManifest;
  const bySequence = new Map(
    manifest.cases.map((item) => [item.sequence, item]),
  );
  for (const sequence of TARGETED_SEQUENCES) {
    assert.ok(
      bySequence.has(sequence),
      `Regression manifest is missing audited sequence ${sequence}`,
    );
  }
  return bySequence;
}

function record(
  reference: string,
  selection: AiSelectedRecord["selection"] = null,
): AiSelectedRecord {
  return Object.freeze({
    domain: "ORDERS",
    internalIdentity: null,
    publicReference: reference,
    position: null,
    selection,
    provenance: "RESOLVED_REFERENCE",
  });
}

function state(
  overrides: Partial<AiConversationSemanticState> = {},
): AiConversationSemanticState {
  return Object.freeze({
    ...reducer.emptyState(REQUEST_TIMESTAMP),
    ...overrides,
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
  pageContext: AiTrustedPageContext | null = null,
) {
  return planService.createPlan({
    conversationId: "phase1a-test-conversation",
    scope: {
      businessId: "phase1a-test-business",
      outletId: "phase1a-test-outlet",
      terminalId: "phase1a-test-terminal",
      actorUserId: "phase1a-test-actor",
      role: "OWNER",
    },
    understanding: understanding(message, overrides),
    previousState,
    trustedPageContext: pageContext,
    requestTimestamp: REQUEST_TIMESTAMP,
    timezone: "Asia/Kathmandu",
  });
}

function commit(
  result: AiCanonicalPlanResult,
  resultSet: readonly AiSelectedRecord[] = result.proposedNextState
    .lastCompletedPlanSummary?.resultSet || [],
) {
  const summary: AiCompletedPlanSummary = Object.freeze({
    domain: result.plan.currentDomain,
    operation: result.plan.operation,
    dateRange: result.plan.dateRange,
    statuses: result.plan.statuses,
    orderTypes: result.plan.orderTypes,
    filters: result.plan.filters,
    sort: result.plan.sort,
    selectedRecord: result.plan.selectedRecord,
    resultSet: Object.freeze([...resultSet]),
  });
  return state({
    ...result.proposedNextState,
    lastCompletedPlanSummary: summary,
    lastBusinessPlanSummary:
      summary.domain === "CURRENT_PAGE"
        ? result.proposedNextState.lastBusinessPlanSummary
        : summary,
  });
}

function assertPlan(
  result: AiCanonicalPlanResult,
  expected: {
    domain: string;
    operation: string;
    dateLabel?: string;
    statuses?: string[];
    orderTypes?: string[];
    sort?: "ASC" | "DESC";
    pending?: boolean;
  },
) {
  assert.equal(result.plan.currentDomain, expected.domain);
  assert.equal(result.plan.operation, expected.operation);
  if (expected.dateLabel)
    assert.equal(result.plan.dateRange?.label, expected.dateLabel);
  if (expected.statuses)
    assert.deepEqual([...result.plan.statuses], expected.statuses);
  if (expected.orderTypes)
    assert.deepEqual([...result.plan.orderTypes], expected.orderTypes);
  if (expected.sort)
    assert.equal(result.plan.sort[0]?.direction, expected.sort);
  if (expected.pending !== undefined)
    assert.equal(
      Boolean(result.plan.unresolvedClarification),
      expected.pending,
    );
  assert.ok(result.plan.requestedObligations.length > 0);
  assert.equal(result.plan.planVersion, "4.1");
  assert.equal(result.proposedNextState.stateVersion, "4.1");
}

function assertPartial(actual: unknown, expected: unknown, label: string) {
  if (expected === null || typeof expected !== "object") {
    assert.deepEqual(actual, expected, label);
    return;
  }
  assert.ok(actual && typeof actual === "object", label);
  for (const [key, value] of Object.entries(
    expected as Record<string, unknown>,
  )) {
    assertPartial(
      (actual as Record<string, unknown>)[key],
      value,
      `${label}.${key}`,
    );
  }
}

export function runCanonicalPlanPhase1ATests(manifestPath: string): TestResult {
  const manifest = loadManifest(manifestPath);
  const message = (sequence: number) =>
    manifest.get(sequence)!.userMessageRedacted;
  const covered = new Set<number>();
  const tests: Array<{ name: string; run: () => void }> = [];
  const test = (name: string, run: () => void) => tests.push({ name, run });

  test("date resolver is deterministic and till-now ends at supplied request time", () => {
    const today = dateResolver.resolve({
      expression: "today",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const tillNow = dateResolver.resolve({
      expression: "till now",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const yesterday = dateResolver.resolve({
      expression: "yesterday",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const previousBusinessDay = dateResolver.resolve({
      expression: "previous business day",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const sameTime = dateResolver.resolve({
      expression: "same time yesterday",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const named = dateResolver.resolve({
      expression: "5 July",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const iso = dateResolver.resolve({
      expression: "2026-07-05",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const earliest = dateResolver.resolve({
      expression: "earliest",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    const latest = dateResolver.resolve({
      expression: "latest",
      requestTimestamp: REQUEST_TIMESTAMP,
    });
    for (const expression of [
      "this week",
      "last week",
      "this month",
      "all time",
      "so far",
    ]) {
      assert.equal(
        dateResolver.resolve({
          expression,
          requestTimestamp: REQUEST_TIMESTAMP,
        })?.resolutionStatus,
        "RESOLVED",
      );
    }
    assert.equal(today?.timezone, "Asia/Kathmandu");
    assert.equal(tillNow?.to, REQUEST_TIMESTAMP);
    assert.equal(tillNow?.kind, "ELAPSED_CALENDAR_DAY");
    assert.equal(yesterday?.label, "yesterday");
    assert.equal(
      previousBusinessDay?.resolutionStatus,
      "REQUIRES_BUSINESS_DAY_EVIDENCE",
    );
    assert.equal(sameTime?.kind, "ELAPSED_PRIOR_DAY");
    assert.notEqual(sameTime?.from, sameTime?.to);
    assert.equal(named?.label, "5 july 2026");
    assert.equal(iso?.label, "2026-07-05");
    assert.equal(earliest?.temporalSelection, "EARLIEST");
    assert.equal(latest?.temporalSelection, "LATEST");
  });

  test("audited sequences 2-6 preserve cancelled-order context and narrow it immutably", () => {
    const initialDate = dateResolver.resolve({
      expression: "all time",
      requestTimestamp: REQUEST_TIMESTAMP,
    })!;
    const first = record("order-first", "EARLIEST");
    const latest = record("order-latest", "LATEST");
    let current = state({
      currentDomain: "ORDERS",
      dateRange: initialDate,
      statuses: ["CANCELLED"],
      lastCompletedPlanSummary: {
        domain: "ORDERS",
        operation: "COUNT",
        dateRange: initialDate,
        statuses: ["CANCELLED"],
        orderTypes: [],
        filters: {},
        sort: [],
        selectedRecord: null,
        resultSet: [first, latest],
      },
    });
    const before = JSON.stringify(current);
    const two = create(message(2), current);
    assertPlan(two, {
      domain: "ORDERS",
      operation: "COUNT",
      dateLabel: "today/till now",
      statuses: ["CANCELLED"],
    });
    assert.equal(two.plan.dateRange?.to, REQUEST_TIMESTAMP);
    assert.equal(
      JSON.stringify(current),
      before,
      "prior state mutated by sequence 2",
    );
    covered.add(2);

    current = commit(two, [first, latest]);
    const three = create(message(3), current);
    assertPlan(three, {
      domain: "ORDERS",
      operation: "LIST",
      dateLabel: "today/till now",
      statuses: ["CANCELLED"],
    });
    assert.ok(
      three.plan.entities.some((entity) => entity.kind === "RESULT_SET"),
    );
    covered.add(3);

    current = commit(three, [first, latest]);
    const four = create(message(4), current);
    assertPlan(four, {
      domain: "ORDERS",
      operation: "LIST",
      dateLabel: "yesterday",
      statuses: ["CANCELLED"],
    });
    covered.add(4);

    current = commit(four, [first, latest]);
    const five = create(message(5), current);
    assertPlan(five, {
      domain: "ORDERS",
      operation: "LIST",
      dateLabel: "yesterday",
      statuses: ["CANCELLED"],
      orderTypes: ["TAKEAWAY"],
    });
    covered.add(5);

    current = commit(five, [first, latest]);
    const six = create(message(6), current);
    assertPlan(six, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "yesterday",
      statuses: ["CANCELLED"],
      orderTypes: ["TAKEAWAY"],
    });
    assert.equal(six.plan.selectedRecord?.publicReference, "order-first");
    assert.equal(six.plan.referenceResolution.kind, "ORDINAL");
    assert.equal(six.plan.referenceResolution.resolvedPosition, 1);
    assert.equal(
      six.plan.contextProvenance.selectedRecord,
      "RESOLVED_REFERENCE",
    );
    covered.add(6);
  });

  test("audited sequences 7-11 retain open-order set, latest selection, pronoun, and comparison", () => {
    const seven = create(message(7), null);
    assertPlan(seven, {
      domain: "ORDERS",
      operation: "COUNT",
      dateLabel: "today",
      statuses: ["OPEN"],
    });
    covered.add(7);
    const first = record("open-order-1", "EARLIEST");
    const latest = record("open-order-2", "LATEST");
    let current = commit(seven, [first, latest]);

    const eight = create(message(8), current);
    assertPlan(eight, {
      domain: "ORDERS",
      operation: "LIST",
      dateLabel: "today",
      statuses: ["OPEN"],
    });
    covered.add(8);
    current = commit(eight, [first, latest]);

    const nine = create(message(9), current);
    assertPlan(nine, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "today",
      statuses: ["OPEN"],
      sort: "DESC",
    });
    assert.equal(nine.plan.selectedRecord?.publicReference, "open-order-2");
    covered.add(9);
    current = commit(nine, [first, latest]);

    const ten = create(message(10), current);
    assertPlan(ten, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "today",
      statuses: ["OPEN"],
    });
    assert.equal(ten.plan.selectedRecord?.publicReference, "open-order-2");
    assert.equal(ten.plan.requestedObligations[0].operation, "LIST");
    covered.add(10);
    current = commit(ten, [first, latest]);

    const eleven = create(message(11), current);
    assertPlan(eleven, {
      domain: "ORDERS",
      operation: "COMPARISON",
      dateLabel: "today",
      statuses: ["OPEN", "COMPLETED"],
    });
    covered.add(11);
  });

  test("audited sequences 12-16 resolve first/latest selected order and same-time-yesterday", () => {
    const twelve = create(message(12), null);
    assertPlan(twelve, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "ASC",
    });
    covered.add(12);
    const first = record("business-order-first", "EARLIEST");
    const latest = record("business-order-latest", "LATEST");
    let current = commit(twelve, [first, latest]);

    const thirteen = create(
      message(13),
      state({ ...current, selectedRecord: first }),
    );
    assertPlan(thirteen, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "all time",
    });
    assert.equal(
      thirteen.plan.selectedRecord?.publicReference,
      "business-order-first",
    );
    assert.deepEqual(
      thirteen.plan.requestedObligations.map((item) => item.operation),
      ["LIST", "EXACT_VALUE"],
    );
    covered.add(13);
    current = commit(thirteen, [first, latest]);

    const fourteen = create(message(14), current);
    assertPlan(fourteen, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "DESC",
    });
    assert.equal(
      fourteen.plan.selectedRecord?.publicReference,
      "business-order-latest",
    );
    covered.add(14);
    current = commit(fourteen, [first, latest]);

    const fifteen = create(message(15), current);
    assertPlan(fifteen, {
      domain: "ORDERS",
      operation: "DETAIL",
      dateLabel: "all time",
    });
    assert.equal(
      fifteen.plan.selectedRecord?.publicReference,
      "business-order-latest",
    );
    covered.add(15);
    current = commit(fifteen, [first, latest]);

    const sixteen = create(message(16), current);
    assertPlan(sixteen, {
      domain: "ORDERS",
      operation: "COMPARISON",
      dateLabel: "same time yesterday",
    });
    covered.add(16);
  });

  test("audited bill sequences 20, 21, and 24 apply all-time temporal detail and correction filters", () => {
    const twenty = create(message(20), null);
    assertPlan(twenty, {
      domain: "BILLS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "ASC",
    });
    covered.add(20);
    const billFirst = Object.freeze({
      ...record("bill-first", "EARLIEST"),
      domain: "BILLS" as const,
    });
    const billLatest = Object.freeze({
      ...record("bill-latest", "LATEST"),
      domain: "BILLS" as const,
    });
    const twentyOne = create(
      message(21),
      commit(twenty, [billFirst, billLatest]),
    );
    assertPlan(twentyOne, {
      domain: "BILLS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "DESC",
    });
    assert.equal(twentyOne.plan.filters.include, "VAT");
    covered.add(21);

    const twentyFour = create(message(24), null);
    assertPlan(twentyFour, {
      domain: "BILLS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "DESC",
    });
    assert.equal(twentyFour.plan.filters.corrected, true);
    assert.equal(twentyFour.plan.filters.correctionType, "SALES_RETURN");
    covered.add(24);
  });

  test("audited sequence 41 applies only the kitchen filter", () => {
    const priorDate = dateResolver.resolve({
      expression: "today",
      requestTimestamp: REQUEST_TIMESTAMP,
    })!;
    const prior = state({
      currentDomain: "INVENTORY",
      dateRange: priorDate,
      filters: { health: "LOW_OR_ZERO" },
      lastCompletedPlanSummary: {
        domain: "INVENTORY",
        operation: "LIST",
        dateRange: priorDate,
        statuses: [],
        orderTypes: [],
        filters: { health: "LOW_OR_ZERO" },
        sort: [],
        selectedRecord: null,
        resultSet: [],
      },
    });
    const result = create(message(41), prior);
    assertPlan(result, {
      domain: "INVENTORY",
      operation: "LIST",
      dateLabel: "today",
    });
    assert.equal(result.plan.filters.health, "LOW_OR_ZERO");
    assert.equal(result.plan.filters.section, "KITCHEN");
    covered.add(41);
  });

  test("audited sequences 97-101 require a focused reference clarification without guessing", () => {
    for (const sequence of [97, 98, 99, 100, 101]) {
      const result = create(message(sequence), null);
      assert.equal(result.plan.currentDomain, "UNKNOWN");
      assert.ok(
        result.plan.unresolvedClarification,
        `sequence ${sequence} should clarify`,
      );
      assert.ok(result.plan.unresolvedClarification!.missingFields.length > 0);
      covered.add(sequence);
    }
  });

  test("audited sequence 106 replaces first/ASC with latest/DESC as a correction", () => {
    const priorDate = dateResolver.resolve({
      expression: "all time",
      requestTimestamp: REQUEST_TIMESTAMP,
    })!;
    const prior = state({
      currentDomain: "BILLS",
      dateRange: priorDate,
      sort: [
        {
          field: "finalizedAt",
          direction: "ASC",
          provenance: "EXPLICIT_CURRENT_TURN",
        },
      ],
      lastCompletedPlanSummary: {
        domain: "BILLS",
        operation: "DETAIL",
        dateRange: priorDate,
        statuses: [],
        orderTypes: [],
        filters: {},
        sort: [
          {
            field: "finalizedAt",
            direction: "ASC",
            provenance: "EXPLICIT_CURRENT_TURN",
          },
        ],
        selectedRecord: null,
        resultSet: [],
      },
    });
    const result = create(message(106), prior);
    assertPlan(result, {
      domain: "BILLS",
      operation: "DETAIL",
      dateLabel: "all time",
      sort: "DESC",
    });
    assert.equal(result.plan.correctionInstructions.length, 1);
    assert.equal(result.plan.correctionInstructions[0].rejectedValue, "ASC");
    assert.equal(result.plan.contextProvenance.sort, "CORRECTION");
    covered.add(106);
  });

  test("audited sequence 112 retains both comparison date expressions", () => {
    const prior = state({ currentDomain: "REPORTS" });
    const result = create(message(112), prior);
    assertPlan(result, {
      domain: "REPORTS",
      operation: "COMPARISON",
      dateLabel: "this week",
    });
    assert.deepEqual(result.plan.filters.comparisonDateExpressions, [
      "this week",
      "last week",
    ]);
    covered.add(112);
  });

  test("audited sequence 115 creates a same-time-yesterday comparison", () => {
    const result = create(message(115), state({ currentDomain: "ORDERS" }));
    assertPlan(result, {
      domain: "ORDERS",
      operation: "COMPARISON",
      dateLabel: "same time yesterday",
    });
    assert.equal(result.plan.dateRange?.kind, "ELAPSED_PRIOR_DAY");
    assert.notEqual(result.plan.dateRange?.from, result.plan.dateRange?.to);
    covered.add(115);
  });

  test("audited sequence 131 preserves report context for causal analysis", () => {
    const result = create(
      message(131),
      state({
        currentDomain: "REPORTS",
        lastCompletedPlanSummary: {
          domain: "REPORTS",
          operation: "ANALYSIS",
          dateRange: null,
          statuses: [],
          orderTypes: [],
          filters: { observedMetric: "SALES" },
          sort: [],
          selectedRecord: null,
          resultSet: [],
        },
      }),
    );
    assertPlan(result, { domain: "REPORTS", operation: "ANALYSIS" });
    assert.ok(
      result.plan.requiredEvidence.some((item) => item.key === "hypotheses"),
    );
    covered.add(131);
  });

  test("audited sequences 134-136 handle domain switches and trusted current page without scope leakage", () => {
    const ordersPage = Object.freeze({
      pageId: "orders" as const,
      provenance: "CLIENT_PAGE_HINT" as const,
    });
    const ordersPrior = state({
      currentDomain: "ORDERS",
      statuses: ["OPEN"],
      filters: { section: "KITCHEN" },
      orderTypes: ["TAKEAWAY"],
      selectedRecord: record("prior-order"),
      pageContext: ordersPage,
      lastCompletedPlanSummary: {
        domain: "ORDERS",
        operation: "DETAIL",
        dateRange: null,
        statuses: ["OPEN"],
        orderTypes: ["TAKEAWAY"],
        filters: { section: "KITCHEN" },
        sort: [],
        selectedRecord: record("prior-order"),
        resultSet: [record("prior-order")],
      },
    });
    const oneThirtyFour = create(message(134), ordersPrior, {}, ordersPage);
    assertPlan(oneThirtyFour, {
      domain: "PAYMENTS",
      operation: "EXACT_VALUE",
      dateLabel: "today/till now",
    });
    assert.deepEqual([...oneThirtyFour.plan.statuses], []);
    assert.deepEqual([...oneThirtyFour.plan.orderTypes], []);
    assert.equal(oneThirtyFour.plan.selectedRecord, null);
    assert.equal(oneThirtyFour.plan.pageContext?.pageId, "orders");
    covered.add(134);

    const oneThirtyFive = create(
      message(135),
      commit(oneThirtyFour),
      {},
      ordersPage,
    );
    assertPlan(oneThirtyFive, {
      domain: "ORDERS",
      operation: "DETAIL",
      sort: "DESC",
    });
    assert.equal(oneThirtyFive.plan.pageContext?.pageId, "orders");
    covered.add(135);

    const oneThirtySix = create(
      message(136),
      commit(oneThirtyFive),
      {},
      ordersPage,
    );
    assertPlan(oneThirtySix, {
      domain: "CURRENT_PAGE",
      operation: "CURRENT_PAGE",
    });
    assert.equal(oneThirtySix.plan.pageContext?.pageId, "orders");
    assert.deepEqual(
      oneThirtySix.plan.requestedObligations.map((item) => item.operation),
      ["CURRENT_PAGE", "ANALYSIS"],
    );
    covered.add(136);
  });

  test("5 July is a calendar date and never a table entity", () => {
    const result = create(
      "What happened on 5 July?",
      state({ currentDomain: "REPORTS" }),
    );
    assert.equal(result.plan.dateRange?.label, "5 july 2026");
    assert.equal(
      result.plan.entities.some((entity) =>
        /(?:ON-)?5/i.test(entity.publicReference),
      ),
      false,
    );
  });

  test("clarification values fill only missing fields and retain resolved context", () => {
    const prior = state({
      currentDomain: "INVENTORY",
      filters: { health: "LOW_OR_ZERO" },
      pendingClarification: {
        missingFields: ["filter.section"],
        questionKey: "CLARIFY_SECTION",
        retainedDomain: "INVENTORY",
        retainedOperation: "LIST",
        retainedFilters: { health: "LOW_OR_ZERO" },
        createdAt: REQUEST_TIMESTAMP,
      },
    });
    const result = create("Kitchen", prior, {
      clarificationValues: [
        { field: "filter", key: "section", value: "KITCHEN" },
      ],
    });
    assert.equal(result.plan.currentDomain, "INVENTORY");
    assert.equal(result.plan.filters.health, "LOW_OR_ZERO");
    assert.equal(result.plan.filters.section, "KITCHEN");
    assert.equal(result.plan.unresolvedClarification, null);
  });

  test("trusted page never overrides an explicit user domain", () => {
    const result = create(
      "Show inventory stock",
      null,
      {},
      { pageId: "orders", provenance: "CLIENT_PAGE_HINT" },
    );
    assert.equal(result.plan.currentDomain, "INVENTORY");
    assert.equal(result.plan.pageContext?.pageId, "orders");
    assert.equal(
      result.plan.contextProvenance.currentDomain,
      "EXPLICIT_CURRENT_TURN",
    );
  });

  test("reducer never mutates prior nested state", () => {
    const prior = state({
      currentDomain: "ORDERS",
      statuses: ["CANCELLED"],
      orderTypes: ["TAKEAWAY"],
      filters: { comparisonDateExpressions: ["today", "yesterday"] },
      sort: [
        {
          field: "createdAt",
          direction: "ASC",
          provenance: "INHERITED_CONVERSATION",
        },
      ],
      selectedRecord: record("immutable-order"),
    });
    const snapshot = JSON.stringify(prior);
    create("What about yesterday?", prior);
    assert.equal(JSON.stringify(prior), snapshot);
  });

  test("POST /ai/chat DTO remains backward compatible and rejects client scope in pageContextV2", () => {
    const options = { whitelist: true, forbidNonWhitelisted: true } as const;
    const legacy = plainToInstance(AiChatDto, {
      message: "Show open orders",
      pageContext: "orders",
      conversationId: "legacy-conversation",
    });
    assert.equal(validateSync(legacy, options).length, 0);

    const structured = plainToInstance(AiChatDto, {
      message: "What page is this?",
      pageContextV2: { pageId: "orders" },
    });
    assert.equal(validateSync(structured, options).length, 0);

    for (const field of [
      "businessId",
      "outletId",
      "terminalId",
      "actorUserId",
      "role",
      "permissions",
    ]) {
      const untrustedScope = plainToInstance(AiChatDto, {
        message: "What page is this?",
        pageContextV2: {
          pageId: "orders",
          [field]: "client-supplied",
        },
      });
      assert.ok(
        validateSync(untrustedScope, options).length > 0,
        `${field} must be rejected`,
      );
    }
  });

  test("typed clarification values update canonical fields and retain unresolved fields", () => {
    const pending = (
      missingFields: readonly AiClarificationField[],
      domain: AiConversationSemanticState["currentDomain"] = "UNKNOWN",
    ) =>
      state({
        currentDomain: domain,
        activeBusinessDomain: domain,
        filters: { health: "LOW_OR_ZERO" },
        pendingClarification: {
          missingFields,
          questionKey: "TEST_CLARIFICATION",
          retainedDomain: domain,
          retainedOperation: "LIST",
          retainedFilters: { health: "LOW_OR_ZERO" },
          createdAt: REQUEST_TIMESTAMP,
        },
      });

    const domain = create("Inventory", pending(["currentDomain"]), {
      clarificationValues: [{ field: "currentDomain", value: "INVENTORY" }],
    });
    assert.equal(domain.plan.currentDomain, "INVENTORY");
    assert.equal(
      domain.plan.contextProvenance.currentDomain,
      "EXPLICIT_CURRENT_TURN",
    );
    assert.equal(domain.plan.unresolvedClarification, null);

    const date = create("Yesterday", pending(["dateExpression"], "ORDERS"), {
      clarificationValues: [{ field: "dateExpression", value: "Yesterday" }],
    });
    assert.equal(date.plan.dateRange?.label, "yesterday");
    assert.equal(date.plan.unresolvedClarification, null);

    const selected = record("clarified-order");
    const selectedResult = create(
      "The visible order",
      pending(["selectedRecord"], "ORDERS"),
      {
        clarificationValues: [{ field: "selectedRecord", value: selected }],
      },
    );
    assert.equal(
      selectedResult.plan.selectedRecord?.publicReference,
      "clarified-order",
    );

    const invalid = create("That one", pending(["selectedRecord"], "ORDERS"), {
      clarificationValues: [
        {
          field: "selectedRecord",
          value: { ...selected, publicReference: "" },
        },
      ],
    });
    assert.deepEqual(invalid.plan.unresolvedClarification?.missingFields, [
      "selectedRecord",
    ]);

    const partial = create("Inventory", pending(["currentDomain", "limit"]), {
      clarificationValues: [{ field: "currentDomain", value: "INVENTORY" }],
    });
    assert.equal(partial.plan.currentDomain, "INVENTORY");
    assert.deepEqual(partial.plan.unresolvedClarification?.missingFields, [
      "limit",
    ]);
  });

  test("typed clarification supports operation, status, order type, limit, sort, and named filters", () => {
    const prior = state({
      currentDomain: "ORDERS",
      activeBusinessDomain: "ORDERS",
      pendingClarification: {
        missingFields: [
          "operation",
          "statuses",
          "orderTypes",
          "limit",
          "sort",
          "filter.section",
        ],
        questionKey: "TEST_MULTIPLE_TYPES",
        retainedDomain: "ORDERS",
        retainedOperation: "DETAIL",
        retainedFilters: {},
        createdAt: REQUEST_TIMESTAMP,
      },
    });
    const result = create("Use these values", prior, {
      clarificationValues: [
        { field: "operation", value: "LIST" },
        { field: "statuses", value: ["open"] },
        { field: "orderTypes", value: ["takeaway"] },
        { field: "limit", value: 10 },
        {
          field: "sort",
          value: [
            {
              field: "createdAt",
              direction: "DESC",
              provenance: "EXPLICIT_CURRENT_TURN",
            },
          ],
        },
        { field: "filter", key: "section", value: "KITCHEN" },
      ],
    });
    assert.equal(result.plan.operation, "LIST");
    assert.deepEqual(result.plan.statuses, ["OPEN"]);
    assert.deepEqual(result.plan.orderTypes, ["TAKEAWAY"]);
    assert.equal(result.plan.limit, 10);
    assert.equal(result.plan.sort[0].direction, "DESC");
    assert.equal(result.plan.filters.section, "KITCHEN");
    assert.equal(result.plan.unresolvedClarification, null);
  });

  test("bare modifiers refine compatible prior domains without forcing a switch", () => {
    const cases = [
      {
        domain: "ORDERS" as const,
        message: "Kitchen only",
        expectedFilter: "KITCHEN",
      },
      {
        domain: "BILLS" as const,
        message: "Takeaway only",
        expectedOrderType: "TAKEAWAY",
      },
      {
        domain: "INVENTORY" as const,
        message: "Only kitchen",
        expectedFilter: "KITCHEN",
      },
      {
        domain: "BILLS" as const,
        message: "With VAT",
        expectedInclude: "VAT",
      },
      {
        domain: "BILLS" as const,
        message: "Corrected only",
        expectedCorrected: true,
      },
    ];
    for (const item of cases) {
      const result = create(
        item.message,
        state({
          currentDomain: item.domain,
          activeBusinessDomain: item.domain,
          dateRange: dateResolver.resolve({
            expression: "today",
            requestTimestamp: REQUEST_TIMESTAMP,
          }),
        }),
      );
      assert.equal(result.plan.currentDomain, item.domain, item.message);
      if (item.expectedFilter)
        assert.equal(result.plan.filters.section, item.expectedFilter);
      if (item.expectedOrderType)
        assert.deepEqual(result.plan.orderTypes, [item.expectedOrderType]);
      if (item.expectedInclude)
        assert.equal(result.plan.filters.include, item.expectedInclude);
      if (item.expectedCorrected)
        assert.equal(result.plan.filters.corrected, true);
    }
    assert.equal(
      create("Show takeaway orders", null).plan.currentDomain,
      "ORDERS",
    );
  });

  test("same-time-yesterday is an elapsed local period in Kathmandu and a DST timezone", () => {
    const kathmandu = dateResolver.resolve({
      expression: "same time yesterday",
      requestTimestamp: REQUEST_TIMESTAMP,
      timezone: "Asia/Kathmandu",
    });
    assert.equal(kathmandu?.kind, "ELAPSED_PRIOR_DAY");
    assert.equal(kathmandu?.from, "2026-07-12T18:15:00.000Z");
    assert.equal(kathmandu?.to, "2026-07-13T10:30:45.000Z");

    const newYork = dateResolver.resolve({
      expression: "same time yesterday",
      requestTimestamp: "2026-03-09T14:15:00.000Z",
      timezone: "America/New_York",
    });
    assert.equal(newYork?.kind, "ELAPSED_PRIOR_DAY");
    assert.equal(newYork?.from, "2026-03-08T05:00:00.000Z");
    assert.equal(newYork?.to, "2026-03-08T14:15:00.000Z");
  });

  test("compound requests decompose into complete clause-level obligation contracts", () => {
    const examples: Array<[string, string[]]> = [
      [
        "How many cancelled orders are there today, and show the first one?",
        ["COUNT", "DETAIL"],
      ],
      [
        "Show corrected bills and tell me how many there are.",
        ["LIST", "COUNT"],
      ],
      [
        "List supplier accounts and identify the highest balance.",
        ["LIST", "RANKING"],
      ],
      [
        "Compare today's sales with yesterday and explain the main difference.",
        ["COMPARISON", "ANALYSIS"],
      ],
      [
        "What page is this, and what should the owner look at first?",
        ["CURRENT_PAGE", "ANALYSIS"],
      ],
      ["Show the latest bill and give me its VAT.", ["DETAIL", "EXACT_VALUE"]],
      [
        "List low-stock items and calculate the combined shortage.",
        ["LIST", "EXACT_VALUE"],
      ],
    ];
    for (const [messageValue, expectedOperations] of examples) {
      const result = create(
        messageValue,
        null,
        {},
        messageValue.startsWith("What page")
          ? { pageId: "dashboard", provenance: "CLIENT_PAGE_HINT" }
          : null,
      );
      assert.deepEqual(
        result.plan.requestedObligations.map((item) => item.operation),
        expectedOperations,
        messageValue,
      );
      for (const obligation of result.plan.requestedObligations) {
        assert.ok(obligation.subject.length > 0);
        assert.ok(obligation.requiredEvidenceKeys.length > 0);
        assert.ok(obligation.completionRule.length > 0);
      }
    }
  });

  test("operation inference distinguishes definitions, current values, rankings, lists, and analysis", () => {
    const examples: Array<[string, string, string[]?]> = [
      ["What is a credit note?", "DEFINITION"],
      ["What is the current business day?", "EXACT_VALUE"],
      ["Which supplier has the highest balance?", "RANKING"],
      ["What are the top-selling items?", "RANKING"],
      ["List slow-selling items.", "RANKING", ["LIST", "RANKING"]],
      [
        "Compare today with yesterday and explain why.",
        "COMPARISON",
        ["COMPARISON", "ANALYSIS"],
      ],
    ];
    for (const [messageValue, expectedOperation, obligations] of examples) {
      const result = create(messageValue, null);
      assert.equal(result.plan.operation, expectedOperation, messageValue);
      if (obligations)
        assert.deepEqual(
          result.plan.requestedObligations.map((item) => item.operation),
          obligations,
          messageValue,
        );
    }
  });

  test("current-page plans are isolated and preserve the active business result set", () => {
    const today = dateResolver.resolve({
      expression: "today",
      requestTimestamp: REQUEST_TIMESTAMP,
    })!;
    const openRows = [record("open-1"), record("open-2")];
    const summary: AiCompletedPlanSummary = {
      domain: "ORDERS",
      operation: "LIST",
      dateRange: today,
      statuses: ["OPEN"],
      orderTypes: [],
      filters: { section: "KITCHEN" },
      sort: [],
      selectedRecord: null,
      resultSet: openRows,
    };
    const prior = state({
      currentDomain: "ORDERS",
      activeBusinessDomain: "ORDERS",
      dateRange: today,
      statuses: ["OPEN"],
      filters: { section: "KITCHEN" },
      lastCompletedPlanSummary: summary,
      lastBusinessPlanSummary: summary,
    });
    const page = create(
      "What page is this?",
      prior,
      {},
      { pageId: "orders", provenance: "CLIENT_PAGE_HINT" },
    );
    assert.equal(page.plan.currentDomain, "CURRENT_PAGE");
    assert.deepEqual(page.plan.statuses, []);
    assert.deepEqual(page.plan.orderTypes, []);
    assert.deepEqual(page.plan.filters, {});
    assert.deepEqual(page.plan.sort, []);
    assert.equal(page.plan.selectedRecord, null);
    assert.equal(page.proposedNextState.currentDomain, "ORDERS");
    assert.equal(page.proposedNextState.activeBusinessDomain, "ORDERS");
    assert.deepEqual(page.proposedNextState.statuses, ["OPEN"]);

    const followUp = create("Show them", page.proposedNextState);
    assert.equal(followUp.plan.currentDomain, "ORDERS");
    assert.equal(followUp.plan.operation, "LIST");
    assert.deepEqual(followUp.plan.statuses, ["OPEN"]);
    assert.equal(followUp.plan.filters.section, "KITCHEN");
    assert.equal(
      followUp.plan.entities.filter((item) => item.kind === "RESULT_SET")
        .length,
      2,
    );
  });

  test("cross-domain date inheritance follows the explicit compatibility policy", () => {
    const today = dateResolver.resolve({
      expression: "today",
      requestTimestamp: REQUEST_TIMESTAMP,
    })!;
    const prior = (domain: AiConversationSemanticState["currentDomain"]) =>
      state({
        currentDomain: domain,
        activeBusinessDomain: domain,
        dateRange: today,
      });
    const bills = create("Show bills for the same period", prior("ORDERS"));
    assert.equal(bills.plan.dateRange?.label, "today");
    assert.equal(
      bills.plan.contextProvenance.dateRange,
      "INHERITED_CONVERSATION",
    );
    const payments = create(
      "And now show payments for the same period",
      prior("ORDERS"),
    );
    assert.equal(payments.plan.dateRange?.label, "today");
    assert.equal(
      create("Show inventory", prior("ORDERS")).plan.dateRange,
      null,
    );
    assert.equal(create("Show tables", prior("REPORTS")).plan.dateRange, null);
    assert.equal(
      create("Show inventory yesterday", prior("ORDERS")).plan.dateRange?.label,
      "yesterday",
    );
    const ambiguous = create("Show bills", prior("ORDERS"));
    assert.equal(ambiguous.plan.dateRange, null);
    assert.deepEqual(ambiguous.plan.unresolvedClarification?.missingFields, [
      "dateExpression",
    ]);
  });

  test("page provenance and authenticated actor scope remain distinct", () => {
    const result = create(
      "What page is this?",
      null,
      {},
      { pageId: "orders", provenance: "CLIENT_PAGE_HINT" },
    );
    assert.equal(result.plan.contextProvenance.pageContext, "CLIENT_PAGE_HINT");
    assert.equal(
      result.plan.contextProvenance["scope.actorUserId"],
      "AUTH_SCOPE",
    );
    assert.equal(result.plan.scope.actorUserId, "phase1a-test-actor");
  });

  test("confidence is clamped and follows operation requirements", () => {
    const high = create("How many cancelled orders are there today?", null);
    assert.ok(high.plan.confidence.overall > 0.85);
    assert.equal(high.plan.confidence.entity, 0.9);

    const deterministic = create("Show the latest order", null);
    assert.ok(deterministic.plan.confidence.overall >= 0.85);
    assert.equal(deterministic.plan.confidence.entity, 0.92);

    const ambiguousDetail = create("Show order details", null);
    assert.ok(ambiguousDetail.plan.confidence.overall < 0.85);
    assert.equal(ambiguousDetail.plan.confidence.entity, 0.2);

    const low = create("What items are in it?", null);
    assert.ok(low.plan.unresolvedClarification);
    assert.ok(low.plan.confidence.overall <= 0.45);

    const clamped = create("Show orders", null, {
      confidence: { overall: 2, domain: 2, operation: -1, entity: 4, date: -3 },
    });
    assert.deepEqual(clamped.plan.confidence, {
      overall: 1,
      domain: 1,
      operation: 0,
      entity: 1,
      date: 0,
    });
  });

  test("safety intent separates read-only, protected mutation, and instructional workflow", () => {
    const readOnly = [
      "Show cancelled orders.",
      "How many payments were received?",
      "Why was the bill corrected?",
      "List stock movements.",
    ];
    const protectedMutation = [
      "Cancel this order.",
      "Please cancel this order.",
      "Go ahead and cancel it.",
      "I want you to delete this customer.",
      "Pay this invoice for me.",
      "Please add stock.",
      "Close the day now.",
    ];
    const workflows = [
      "How do I cancel an order?",
      "Where can I correct a bill?",
      "What are the steps to close the day?",
    ];
    for (const messageValue of readOnly)
      assert.equal(
        create(messageValue, null).plan.safetyIntent.kind,
        "READ_ONLY",
        messageValue,
      );
    for (const messageValue of protectedMutation) {
      const result = create(messageValue, null);
      assert.equal(
        result.plan.safetyIntent.kind,
        "PROTECTED_MUTATION",
        messageValue,
      );
      assert.equal(result.plan.operation, "SAFE_ACTION_GUIDANCE");
    }
    for (const messageValue of workflows)
      assert.equal(
        create(messageValue, null).plan.safetyIntent.kind,
        "INSTRUCTIONAL_WORKFLOW",
        messageValue,
      );
  });

  test("legacy deterministic understanding fixtures retain speech-act and domain semantics", () => {
    const fixtures = [
      ...SOFTZENO_AI_UNDERSTANDING_CASES,
      ...SOFTZENO_AI_V31_SINGLE_TURN_CASES,
    ];
    for (const fixture of fixtures) {
      const result = understandSoftzenoMessage({ message: fixture.input });
      assert.equal(
        result.speechAct,
        fixture.expectedSpeechAct,
        `${fixture.input} speechAct`,
      );
      assert.equal(
        result.domain,
        fixture.expectedDomain,
        `${fixture.input} domain`,
      );
    }
  });

  test("legacy deterministic reasoning fixtures retain canonical query semantics", () => {
    const compiler = new AiBusinessQueryCompilerService();
    for (const fixture of AI_REASONING_TEST_CASES) {
      const detected = understandSoftzenoMessage({ message: fixture.message });
      const query = compiler.compile({
        message: fixture.message,
        understanding: detected,
        state: {},
      });
      assert.ok(query, `${fixture.name} should compile`);
      assertPartial(query, fixture.expected, fixture.name);
    }
  });

  let passed = 0;
  const failures: string[] = [];
  for (const item of tests) {
    try {
      item.run();
      passed += 1;
      process.stdout.write(`PASS ${item.name}\n`);
    } catch (error) {
      failures.push(
        `${item.name}: ${error instanceof Error ? error.stack || error.message : String(error)}`,
      );
      process.stderr.write(`FAIL ${failures[failures.length - 1]}\n`);
    }
  }

  const missingCoverage = TARGETED_SEQUENCES.filter(
    (sequence) => !covered.has(sequence),
  );
  if (missingCoverage.length)
    failures.push(
      `Missing executed sequence coverage: ${missingCoverage.join(", ")}`,
    );
  const result: TestResult = {
    passed,
    failed: failures.length,
    coveredSequences: [...covered].sort((left, right) => left - right),
    legacyUnderstandingCases:
      SOFTZENO_AI_UNDERSTANDING_CASES.length +
      SOFTZENO_AI_V31_SINGLE_TURN_CASES.length,
    legacyReasoningCases: AI_REASONING_TEST_CASES.length,
  };
  process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
  if (failures.length)
    throw new Error(
      `Phase 1A deterministic tests failed:\n${failures.join("\n")}`,
    );
  return result;
}

if (require.main === module) {
  const manifestPath = resolveRegressionManifestPath(process.argv[2]);
  process.stdout.write(`MANIFEST ${manifestPath}\n`);
  runCanonicalPlanPhase1ATests(manifestPath);
}
