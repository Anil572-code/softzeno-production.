import assert from "node:assert/strict";
import { AiCanonicalPlanService } from "./ai-canonical-plan.service";
import { AiCanonicalRouterService } from "./ai-canonical-router.service";
import type {
  AiCanonicalPlanResult,
  AiCanonicalUnderstanding,
  AiConversationSemanticState,
  AiTrustedPageId,
} from "./ai-canonical-plan.types";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import { AiContextReducerService } from "./ai-context-reducer.service";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";

const timestamp = "2026-07-14T17:45:00.000Z";
const reducer = new AiContextReducerService(new AiDateRangeResolverService());
const planner = new AiCanonicalPlanService(reducer);
const router = new AiCanonicalRouterService(new AiCapabilityRegistryService());

function create(
  message: string,
  previousState: AiConversationSemanticState | null = null,
  overrides: Partial<AiCanonicalUnderstanding> = {},
  pageId: AiTrustedPageId | null = null,
): AiCanonicalPlanResult {
  return planner.createPlan({
    conversationId: "phase2a1-test-conversation",
    scope: {
      businessId: "phase2a1-business",
      outletId: "phase2a1-outlet",
      terminalId: null,
      actorUserId: "phase2a1-owner",
      role: "OWNER",
    },
    understanding: {
      message,
      normalizedText: message,
      ...overrides,
    },
    previousState,
    trustedPageContext: pageId
      ? {
          pageId,
          provenance: "CLIENT_PAGE_HINT",
        }
      : null,
    requestTimestamp: timestamp,
    timezone: "Asia/Kathmandu",
  });
}

function capability(result: AiCanonicalPlanResult) {
  return router.route(result.plan).capabilities[0]?.capabilityId || null;
}

function run() {
  const vat = create("What is the exact VAT total today?", null, {
    domain: "IRD",
    operation: "EXACT_VALUE",
    dateExpression: "today",
    filters: { metric: "VAT_COLLECTED" },
  });
  assert.equal(vat.plan.currentDomain, "IRD");
  assert.equal(vat.plan.operation, "EXACT_VALUE");
  assert.deepEqual(
    vat.plan.requestedObligations.map((item) => item.operation),
    ["EXACT_VALUE"],
  );
  assert.equal(router.route(vat.plan).status, "ROUTABLE");

  const latestFiscal = create(
    "Show the latest fiscal invoice.",
    vat.proposedNextState,
    { domain: "BILLS", operation: "DETAIL" },
  );
  assert.equal(latestFiscal.plan.currentDomain, "IRD");
  assert.equal(latestFiscal.plan.unresolvedClarification, null);
  assert.equal(capability(latestFiscal), "query_fiscal_records");

  const fiscalList = create("List fiscal invoices.", vat.proposedNextState, {
    domain: "BILLS",
    operation: "LIST",
  });
  assert.equal(fiscalList.plan.currentDomain, "IRD");
  assert.equal(capability(fiscalList), null);
  assert.equal(router.route(fiscalList.plan).status, "UNSUPPORTED");

  const fiscalCompound = create(
    "List fiscal invoices and give the exact VAT total.",
    vat.proposedNextState,
    { domain: "BILLS", operation: "LIST" },
  );
  const fiscalRoute = router.route(fiscalCompound.plan);
  assert.equal(fiscalCompound.plan.currentDomain, "IRD");
  assert.equal(fiscalRoute.status, "PARTIALLY_ROUTABLE");
  assert.equal(fiscalRoute.capabilities[0]?.capabilityId, "query_fiscal_records");

  const restock = create("What should be restocked first?", null, {
    domain: "INVENTORY",
    operation: "DETAIL",
  });
  assert.equal(restock.plan.operation, "RANKING");
  assert.equal(capability(restock), "legacy_inventory_restock_suggestion");

  const tableStatus = create("Show table status.", null, {
    domain: "TABLES",
    operation: "LIST",
    entities: [
      {
        kind: "GENERIC",
        domain: "TABLES",
        publicReference: "table status",
        sourceText: "table status",
        provenance: "EXPLICIT_CURRENT_TURN",
      },
    ],
  });
  assert.equal(capability(tableStatus), "legacy_table_status");

  const floor = create("Which floor area is performing best?", null, {
    domain: "TABLES",
    operation: "LIST",
  });
  assert.equal(floor.plan.operation, "RANKING");
  assert.equal(capability(floor), "legacy_floor_area_comparison");

  const menu = create("Show menu summary.", null, {
    domain: "MENU",
    operation: "EXACT_VALUE",
  });
  assert.equal(menu.plan.operation, "LIST");
  assert.equal(capability(menu), "legacy_menu_summary");

  const cash = create("What is today's cash total?", menu.proposedNextState, {
    domain: "MENU",
    operation: "EXACT_VALUE",
    dateExpression: "today",
  });
  assert.equal(cash.plan.currentDomain, "PAYMENTS");
  assert.deepEqual(
    cash.plan.requestedObligations.map((item) => item.operation),
    ["EXACT_VALUE"],
  );
  assert.equal(capability(cash), "legacy_cash_summary");

  const details = create("Show the details.", null, {
    domain: "UNKNOWN",
    operation: "LIST",
  });
  assert.equal(details.plan.operation, "DETAIL");

  const external = create("Send this report to my email.", null, {
    domain: "REPORTS",
    operation: "DETAIL",
  });
  assert.equal(external.plan.operation, "SAFE_ACTION_GUIDANCE");
  assert.equal(external.plan.safetyIntent.kind, "UNSUPPORTED_EXTERNAL");
  assert.equal(router.route(external.plan).status, "SAFE_GUIDANCE");
  assert.equal(capability(external), "local_safe_action_guidance");

  console.log("Softzeno AI v4.1 Phase 2A.1 routing hardening tests: PASS");
}

run();
