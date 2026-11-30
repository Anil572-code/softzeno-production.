import { Injectable } from "@nestjs/common";
import type { AiCanonicalTurnPlan } from "./ai-canonical-plan.types";
import type { AiBusinessQuery } from "./ai-reasoning-types";
import type {
  AiCanonicalExecutionDecision,
  AiCanonicalExecutionGateInput,
  AiCanonicalExecutionGuardSummary,
} from "./ai-canonical-execution-gate.types";

const HARD_ALLOWLIST = new Set<string>([
  "query_orders:COUNT",
  "query_bills:COUNT",
  "query_ledger_accounts:COUNT",
  "query_fiscal_records:COUNT",
  "query_orders:LIST",
  "query_bills:LIST",
  "query_orders:DETAIL",
  "query_bills:DETAIL",
]);

const MINIMUM_CONFIDENCE = 0.85;
const MAX_PILOT_LIST_LIMIT = 5;

@Injectable()
export class AiCanonicalExecutionGateService {
  decide(input: AiCanonicalExecutionGateInput): AiCanonicalExecutionDecision {
    const capability = input.route.capabilities[0] || null;
    const token = capability
      ? `${capability.capabilityId}:${input.plan.operation}`
      : null;
    const effectiveAllowlist = this.effectiveAllowlist(input.allowlistValue);
    const businessQuery = input.legacyPlan?.metadata?.businessQuery as
      | AiBusinessQuery
      | undefined;
    const supportedPilotOperation = ["COUNT", "LIST", "DETAIL"].includes(
      input.plan.operation,
    );
    const boundedListLimit =
      input.plan.operation !== "LIST" ||
      this.isBoundedExplicitList(input.plan, businessQuery);
    const temporalDetailSelection =
      input.plan.operation !== "DETAIL" ||
      this.isExplicitTemporalDetail(input.plan, businessQuery);

    const guards: AiCanonicalExecutionGuardSummary = Object.freeze({
      activeMode: input.mode === "PILOT" || input.mode === "ENFORCE",
      allowlistConfigured: effectiveAllowlist.length > 0,
      routeFullySupported:
        input.route.status === "ROUTABLE" &&
        input.route.unsupportedReasons.length === 0,
      singleObligation:
        input.plan.requestedObligations.length === 1 &&
        input.route.obligationRoutes.length === 1,
      singleRegisteredRead:
        input.route.capabilities.length === 1 &&
        capability?.kind === "REGISTERED_READ" &&
        capability.readOnly === true,
      readOnlyIntent: input.plan.safetyIntent.kind === "READ_ONLY",
      noClarification: input.plan.unresolvedClarification === null,
      minimumConfidenceMet:
        Number.isFinite(input.plan.confidence.overall) &&
        input.plan.confidence.overall >= MINIMUM_CONFIDENCE,
      supportedPilotOperation,
      boundedListLimit,
      temporalDetailSelection,
      adapterCoversCanonicalFilters: this.adapterCoversCanonicalFilters(
        input.plan,
        businessQuery,
      ),
      adapterMatchesRoute: Boolean(
        capability &&
          supportedPilotOperation &&
          input.legacyPlan?.action === "RUN_TOOL" &&
          input.legacyPlan.tool === "business_query" &&
          String(input.legacyPlan.metadata?.capability || "") ===
            capability.capabilityId &&
          String(input.legacyPlan.metadata?.permissionTool || "") ===
            String(capability.permissionTool || "") &&
          businessQuery?.operation === input.plan.operation &&
          input.route.obligationRoutes[0]?.supported === true &&
          input.route.obligationRoutes[0]?.capabilityId ===
            capability.capabilityId,
      ),
    });

    const reason = this.firstFailureReason({
      guards,
      token,
      effectiveAllowlist,
    });
    const eligible = reason === null;
    const selected = eligible && Boolean(token);

    return Object.freeze({
      decisionVersion: "4.1-phase2d" as const,
      mode: input.mode,
      eligible,
      selected,
      executionAllowed: selected,
      capabilityId: capability?.capabilityId || null,
      operation: input.plan.operation,
      allowlistToken: token,
      effectiveAllowlist: Object.freeze([...effectiveAllowlist]),
      reason:
        reason ||
        (input.plan.operation === "DETAIL"
          ? "selected_by_phase2d_temporal_detail_gate"
          : "selected_by_phase2c_bounded_read_gate"),
      guards,
    });
  }

  private isBoundedExplicitList(
    plan: AiCanonicalTurnPlan,
    query?: AiBusinessQuery,
  ) {
    const planLimit = Number(plan.limit);
    const queryLimit = Number(query?.limit);
    return Boolean(
      Number.isInteger(planLimit) &&
        planLimit >= 1 &&
        planLimit <= MAX_PILOT_LIST_LIMIT &&
        Number.isInteger(queryLimit) &&
        queryLimit === planLimit,
    );
  }

  private isExplicitTemporalDetail(
    plan: AiCanonicalTurnPlan,
    query?: AiBusinessQuery,
  ) {
    if (!query || query.operation !== "DETAIL" || Number(query.limit) !== 1) {
      return false;
    }
    if (plan.currentDomain !== "ORDERS" && plan.currentDomain !== "BILLS") {
      return false;
    }
    if (plan.selectedRecord) return false;
    if (plan.statuses.length > 0 || plan.orderTypes.length > 0) return false;

    const activeFilterKeys = Object.entries(plan.filters)
      .filter(([, value]) => {
        if (value === undefined || value === null || value === false) return false;
        if (typeof value === "string" && !value.trim()) return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
      .map(([key]) => key);
    if (activeFilterKeys.length > 0) return false;

    if (plan.sort.length !== 1 || !query.sort) return false;
    const canonicalSort = plan.sort[0];
    if (canonicalSort.direction !== query.sort.direction) return false;

    const expectedField =
      plan.currentDomain === "BILLS" ? "finalizedAt" : "createdAt";
    if (
      canonicalSort.field !== expectedField ||
      query.sort.field !== expectedField
    ) {
      return false;
    }

    const source = String(query.sourceText || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const target = String.raw`(?:order|bill|invoice)`;
    const earliest = new RegExp(
      String.raw`\b(?:first|earliest|oldest)\b(?:\s+\w+){0,3}\s+${target}\b`,
    ).test(source);
    const latest = new RegExp(
      String.raw`\b(?:latest|most recent|last)\b(?:\s+\w+){0,3}\s+${target}\b`,
    ).test(source);

    return (
      (earliest && canonicalSort.direction === "ASC") ||
      (latest && canonicalSort.direction === "DESC")
    );
  }

  private adapterCoversCanonicalFilters(
    plan: AiCanonicalTurnPlan,
    query?: AiBusinessQuery,
  ) {
    if (!query) return false;
    if (plan.orderTypes.length > 0) return false;

    const activeFilterKeys = Object.entries(plan.filters)
      .filter(([, value]) => {
        if (value === undefined || value === null || value === false) return false;
        if (typeof value === "string" && !value.trim()) return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
      .map(([key]) => key)
      .sort();

    if (!this.statusesMatch(plan.statuses, query.filters.statuses)) {
      return false;
    }

    switch (query.domain) {
      case "ORDERS":
        return activeFilterKeys.length === 0;
      case "BILLS": {
        if (activeFilterKeys.some((key) => key !== "corrected")) return false;
        const corrected = plan.filters.corrected === true;
        if (query.operation === "LIST" && corrected) return false;
        return Boolean(query.filters.corrected) === corrected;
      }
      case "LEDGER": {
        if (activeFilterKeys.some((key) => key !== "accountType")) return false;
        const expected = String(plan.filters.accountType || "").toUpperCase();
        const actual = String(query.filters.accountType || "").toUpperCase();
        return expected === actual;
      }
      case "IRD": {
        if (activeFilterKeys.some((key) => key !== "metric")) return false;
        const expected = String(plan.filters.metric || "").toUpperCase();
        const actual = String(query.filters.metric || "").toUpperCase();
        return expected === actual;
      }
      default:
        return false;
    }
  }

  private statusesMatch(
    canonicalStatuses: readonly string[],
    queryStatuses?: readonly string[],
  ) {
    const canonical = [...canonicalStatuses].map((item) =>
      String(item).toUpperCase(),
    );
    const adapted = [...(queryStatuses || [])].map((item) =>
      String(item).toUpperCase(),
    );
    return JSON.stringify(canonical) === JSON.stringify(adapted);
  }

  private effectiveAllowlist(value?: string | null): readonly string[] {
    const requested = String(value || "")
      .split(/[;,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const [capability, operation] = item.split(":");
        return `${String(capability || "").toLowerCase()}:${String(
          operation || "",
        ).toUpperCase()}`;
      });

    return Object.freeze(
      [...new Set(requested)].filter((item) => HARD_ALLOWLIST.has(item)),
    );
  }

  private firstFailureReason(input: {
    guards: AiCanonicalExecutionGuardSummary;
    token: string | null;
    effectiveAllowlist: readonly string[];
  }): string | null {
    if (!input.guards.activeMode) return "mode_is_not_pilot_or_enforce";
    if (!input.guards.allowlistConfigured) return "pilot_allowlist_is_empty";
    if (!input.guards.readOnlyIntent) return "canonical_intent_is_not_read_only";
    if (!input.guards.noClarification) return "clarification_is_required";
    if (!input.guards.routeFullySupported) return "route_is_not_fully_supported";
    if (!input.guards.singleObligation) return "compound_requests_are_not_enabled";
    if (!input.guards.singleRegisteredRead)
      return "route_is_not_one_registered_read";
    if (!input.guards.minimumConfidenceMet)
      return "canonical_confidence_below_pilot_threshold";
    if (!input.guards.supportedPilotOperation)
      return "operation_is_not_enabled_for_phase2c";
    if (!input.guards.boundedListLimit)
      return "pilot_list_requires_explicit_limit_1_to_5";
    if (!input.guards.temporalDetailSelection)
      return "pilot_detail_requires_explicit_first_or_latest_record";
    if (!input.guards.adapterCoversCanonicalFilters)
      return "canonical_filters_not_fully_covered_by_adapter";
    if (!input.guards.adapterMatchesRoute)
      return "legacy_adapter_does_not_match_canonical_route";
    if (!input.token || !input.effectiveAllowlist.includes(input.token))
      return "capability_operation_is_not_allowlisted";
    return null;
  }
}
