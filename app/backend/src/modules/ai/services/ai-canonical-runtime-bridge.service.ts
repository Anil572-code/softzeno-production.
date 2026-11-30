import { Injectable } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import { AiCanonicalPlanService } from "./ai-canonical-plan.service";
import {
  AI_CONVERSATION_STATE_VERSION,
  type AiCanonicalFilters,
  type AiCanonicalOperation,
  type AiCanonicalPlanResult,
  type AiCanonicalTurnPlan,
  type AiCanonicalUnderstanding,
  type AiConversationSemanticState,
  type AiResolvedEntity,
  type AiSelectedRecord,
  type AiTrustedPageContext,
  type AiTrustedPageId,
  type AiTypedClarificationValue,
} from "./ai-canonical-plan.types";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import { AiPlanValidatorService } from "./ai-plan-validator.service";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";
import { AiCanonicalRouterService } from "./ai-canonical-router.service";
import type { AiCanonicalRouteDecision } from "./ai-canonical-router.types";
import { AiCanonicalExecutionGateService } from "./ai-canonical-execution-gate.service";
import type {
  AiCanonicalExecutionDecision,
  AiCanonicalExecutionMode,
} from "./ai-canonical-execution-gate.types";
import type { AiBusinessQuery } from "./ai-reasoning-types";
import type {
  AiResolvedEntities,
  AiRuntimeInput,
  AiRuntimePlan,
  AiRuntimeResponse,
} from "./ai-runtime-types";

export type AiCanonicalRuntimeMode = AiCanonicalExecutionMode;

export type AiCanonicalRuntimeContext = Readonly<{
  mode: Exclude<AiCanonicalRuntimeMode, "OFF">;
  result: AiCanonicalPlanResult;
  normalizedMessage: string;
  legacyPlan: AiRuntimePlan | null;
  legacyFallbackReason: string | null;
  previousState: AiConversationSemanticState | null;
  requestTimestamp: string;
  route: AiCanonicalRouteDecision;
  execution: AiCanonicalExecutionDecision;
}>;

const VALID_PAGE_IDS = new Set<AiTrustedPageId>([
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
]);

@Injectable()
export class AiCanonicalRuntimeBridgeService {
  constructor(
    private readonly canonicalPlan: AiCanonicalPlanService,
    private readonly capabilities: AiCapabilityRegistryService,
    private readonly validator: AiPlanValidatorService,
    private readonly dateResolver: AiDateRangeResolverService,
    private readonly canonicalRouter: AiCanonicalRouterService,
    private readonly executionGate: AiCanonicalExecutionGateService,
  ) {}

  mode(value = process.env.AI_CANONICAL_PLAN_V41): AiCanonicalRuntimeMode {
    const normalized = String(value || "")
      .trim()
      .toLowerCase();
    if (["pilot", "selective", "read-only-pilot", "readonly-pilot"].includes(normalized)) {
      return "PILOT";
    }
    if (["1", "true", "on", "enabled", "enforce"].includes(normalized)) {
      return "ENFORCE";
    }
    if (["shadow", "observe", "observability"].includes(normalized)) {
      return "SHADOW";
    }
    return "OFF";
  }

  prepare(input: {
    runtimeInput: AiRuntimeInput;
    normalizedMessage: string;
    resolvedEntities: AiResolvedEntities;
    previousState: AiConversationSemanticState | null;
  }): AiCanonicalRuntimeContext | null {
    const mode = this.mode();
    if (mode === "OFF") return null;

    const actorUserId = this.actorUserId(input.runtimeInput.user);
    const conversationId = String(input.runtimeInput.conversationId || "").trim();
    if (!actorUserId || !conversationId) return null;

    const understanding = this.toUnderstanding({
      message: input.runtimeInput.message,
      normalizedMessage: input.normalizedMessage,
      resolvedEntities: input.resolvedEntities,
      previousState: input.previousState,
      requestTimestamp:
        input.runtimeInput.requestTimestamp || new Date().toISOString(),
      timezone: input.runtimeInput.timezone || "Asia/Kathmandu",
      cutoffTime: input.runtimeInput.cutoffTime || null,
    });
    const trustedPageContext = this.pageContext(input.runtimeInput);
    const requestTimestamp =
      input.runtimeInput.requestTimestamp || new Date().toISOString();
    const result = this.canonicalPlan.createPlan({
      conversationId,
      scope: {
        businessId: input.runtimeInput.businessId,
        outletId: input.runtimeInput.outletId || null,
        terminalId: input.runtimeInput.terminalId || null,
        actorUserId,
        role: String(input.runtimeInput.user.role || "UNKNOWN")
          .trim()
          .toUpperCase(),
      },
      understanding,
      previousState: input.previousState,
      trustedPageContext,
      requestTimestamp,
      timezone: input.runtimeInput.timezone || "Asia/Kathmandu",
      cutoffTime: input.runtimeInput.cutoffTime || null,
    });

    const route = this.canonicalRouter.route(result.plan);
    const adapted = this.toLegacyPlan(result.plan, input.resolvedEntities);
    const execution = this.executionGate.decide({
      mode,
      plan: result.plan,
      route,
      legacyPlan: adapted.plan,
      allowlistValue: process.env.AI_CANONICAL_PILOT_ALLOWLIST,
    });
    return Object.freeze({
      mode,
      result,
      normalizedMessage: input.normalizedMessage,
      legacyPlan: adapted.plan,
      legacyFallbackReason: adapted.reason,
      previousState: input.previousState,
      requestTimestamp,
      route,
      execution,
    });
  }

  shouldEnforce(context: AiCanonicalRuntimeContext | null) {
    return context?.execution.executionAllowed === true;
  }

  attach(
    response: AiRuntimeResponse,
    context: AiCanonicalRuntimeContext | null,
  ): AiRuntimeResponse {
    if (!context) return response;

    const resultMatchesCanonicalRoute = Boolean(
      context.legacyPlan &&
        response.toolLogName === String(context.legacyPlan.tool),
    );
    const committedState = this.completeState(
      context.result,
      response.rawToolOutput,
      response.toolLogStatus,
      response.restricted,
      context.requestTimestamp,
      context.execution.executionAllowed || resultMatchesCanonicalRoute,
    );
    const previousMetadata = response.metadata || {};
    const aiRuntime = this.asRecord(previousMetadata.aiRuntime);
    const metadata = {
      ...previousMetadata,
      aiRuntime: {
        ...aiRuntime,
        canonicalV41: this.safePlanSummary(context),
        routeV4_1: this.safeRouteSummary(context.route),
        executionV4_1: this.safeExecutionSummary(context.execution),
        stateV4_1: committedState,
      },
    };

    return {
      ...response,
      metadata,
    };
  }

  private toUnderstanding(input: {
    message: string;
    normalizedMessage: string;
    resolvedEntities: AiResolvedEntities;
    previousState: AiConversationSemanticState | null;
    requestTimestamp: string;
    timezone: string;
    cutoffTime: string | null;
  }): AiCanonicalUnderstanding {
    const entities = this.mapEntities(input.resolvedEntities, input.message);
    const clarificationValues = this.clarificationValues(
      input.normalizedMessage,
      input.previousState,
      entities,
      input.requestTimestamp,
      input.timezone,
      input.cutoffTime,
    );
    return Object.freeze({
      message: input.message,
      normalizedText: input.normalizedMessage,
      entities,
      filters: this.filtersFromText(input.normalizedMessage),
      limit: this.explicitListLimit(input.normalizedMessage),
      clarificationValues,
    });
  }

  private clarificationValues(
    message: string,
    previousState: AiConversationSemanticState | null,
    entities: readonly AiResolvedEntity[],
    requestTimestamp: string,
    timezone: string,
    cutoffTime: string | null,
  ): readonly AiTypedClarificationValue[] {
    const pending = previousState?.pendingClarification;
    if (!pending?.missingFields.length) return Object.freeze([]);
    const text = this.normalize(message);
    const values: AiTypedClarificationValue[] = [];

    for (const missing of pending.missingFields) {
      if (missing === "currentDomain") {
        const domain = this.domainFromAnswer(text);
        if (domain) values.push({ field: "currentDomain", value: domain });
      } else if (missing === "operation") {
        const operation = this.operationFromAnswer(text);
        if (operation) values.push({ field: "operation", value: operation });
      } else if (missing === "selectedRecord") {
        const entity = entities[0];
        if (entity) {
          values.push({
            field: "selectedRecord",
            value: {
              domain: entity.domain,
              internalIdentity: null,
              publicReference: entity.publicReference,
              position: null,
              selection: null,
              provenance: "EXPLICIT_CURRENT_TURN",
            },
          });
        }
      } else if (missing === "dateExpression" || missing === "dateRange") {
        if (this.looksLikeDateAnswer(text)) {
          if (missing === "dateExpression") {
            values.push({ field: "dateExpression", value: text });
          } else {
            const range = this.dateResolver.resolve({
              expression: text,
              requestTimestamp,
              timezone,
              cutoffTime,
              provenance: "EXPLICIT_CURRENT_TURN",
            });
            if (range && range.resolutionStatus !== "UNRECOGNIZED") {
              values.push({ field: "dateRange", value: range });
            }
          }
        }
      } else if (missing === "statuses") {
        const statuses = this.statusesFromAnswer(text);
        if (statuses.length) values.push({ field: "statuses", value: statuses });
      } else if (missing === "orderTypes") {
        const orderTypes = this.orderTypesFromAnswer(text);
        if (orderTypes.length) {
          values.push({ field: "orderTypes", value: orderTypes });
        }
      } else if (missing === "limit") {
        const limit = Number(/\b(\d{1,3})\b/.exec(text)?.[1] || 0);
        if (limit > 0 && limit <= 100) values.push({ field: "limit", value: limit });
      } else if (missing === "sort") {
        if (/\b(first|earliest|oldest)\b/.test(text)) {
          values.push({
            field: "sort",
            value: [
              {
                field: "createdAt",
                direction: "ASC",
                provenance: "EXPLICIT_CURRENT_TURN",
              },
            ],
          });
        } else if (/\b(latest|newest|most recent|last)\b/.test(text)) {
          values.push({
            field: "sort",
            value: [
              {
                field: "createdAt",
                direction: "DESC",
                provenance: "EXPLICIT_CURRENT_TURN",
              },
            ],
          });
        }
      }
    }

    return Object.freeze(values);
  }

  private toLegacyPlan(
    plan: AiCanonicalTurnPlan,
    entities: AiResolvedEntities,
  ): { plan: AiRuntimePlan | null; reason: string | null } {
    if (
      plan.safetyIntent.kind === "PROTECTED_MUTATION" ||
      plan.safetyIntent.kind === "UNSUPPORTED_EXTERNAL"
    ) {
      return {
        plan: {
          action: "SAFETY_BLOCK",
          tool: "none",
          mode: "SAFETY",
          reason: "canonical_v41_safe_action_guidance",
          confidence: plan.confidence.overall,
          answer: this.safetyAnswer(plan),
          entities,
          metadata: { canonicalPlanVersion: plan.planVersion },
        },
        reason: null,
      };
    }

    if (plan.unresolvedClarification) {
      return {
        plan: {
          action: "ASK_CLARIFICATION",
          tool: "none",
          mode: "HELP",
          reason: "canonical_v41_focused_clarification",
          confidence: plan.confidence.overall,
          clarification: this.clarificationQuestion(
            plan.unresolvedClarification.missingFields,
          ),
          options: this.clarificationOptions(
            plan.unresolvedClarification.missingFields,
          ),
          entities,
          metadata: { canonicalPlanVersion: plan.planVersion },
        },
        reason: null,
      };
    }

    if (plan.requestedObligations.length !== 1) {
      return {
        plan: null,
        reason: "compound_obligations_deferred_until_obligation_validation",
      };
    }
    if (!["COUNT", "LIST", "DETAIL"].includes(plan.operation)) {
      return {
        plan: null,
        reason: `operation_${plan.operation.toLowerCase()}_deferred_until_evidence_validation`,
      };
    }

    const query = this.toBusinessQuery(plan);
    if (!query) {
      return { plan: null, reason: "no_phase1b_legacy_query_adapter" };
    }
    const capability = this.capabilities.resolve(query);
    const validation = this.validator.validate(query, capability);
    if (!capability || !validation.valid) {
      return {
        plan: null,
        reason: validation.issues.join(" ") || "unsupported_canonical_query",
      };
    }

    return {
      plan: {
        action: "RUN_TOOL",
        tool: "business_query",
        mode: "BUSINESS_DATA",
        reason: `canonical_v41_${capability.name}`,
        confidence: plan.confidence.overall,
        entities,
        statePatch: {
          lastDomain: plan.currentDomain,
          lastSpeechAct: this.legacySpeechAct(plan.operation),
          lastDateReference: query.filters.dateReference || null,
          lastBusinessQuery: query,
          pendingClarification: null,
        },
        metadata: {
          canonicalPlanVersion: plan.planVersion,
          businessQuery: query,
          capability: capability.name,
          permissionTool: capability.permissionTool,
          expectedEvidence: capability.expectedEvidence,
          effectiveMessage: query.sourceText,
        },
      },
      reason: null,
    };
  }

  private toBusinessQuery(plan: AiCanonicalTurnPlan): AiBusinessQuery | null {
    const sourceText = plan.requestedObligations
      .map((item) => item.subject)
      .join(" and ")
      .trim();
    const itemDetail = /\bitems?\b.*\b(order|it|this one)\b/.test(
      this.normalize(sourceText),
    );
    const domain = itemDetail
      ? "ORDER_ITEMS"
      : plan.currentDomain === "ORDERS"
        ? "ORDERS"
        : plan.currentDomain === "BILLS"
          ? "BILLS"
          : plan.currentDomain === "LEDGER"
            ? "LEDGER"
            : plan.currentDomain === "IRD"
              ? "IRD"
              : null;
    if (!domain) return null;

    const operation = this.businessOperation(plan.operation, domain);
    if (!operation) return null;
    const filters: AiBusinessQuery["filters"] = {};
    const dateReference = this.dateReference(plan);
    if (dateReference) filters.dateReference = dateReference;
    if (plan.statuses.length) filters.statuses = [...plan.statuses];
    if (domain === "LEDGER") {
      const accountType = this.accountType(plan);
      if (accountType) filters.accountType = accountType;
    }
    if (domain === "BILLS" && plan.filters.corrected === true) {
      filters.corrected = true;
    }
    if (domain === "IRD") {
      const metric = this.fiscalMetric(plan);
      if (metric) filters.metric = metric;
    }
    const primarySort = plan.sort[0];
    const sort = primarySort
      ? {
          field: this.businessSortField(primarySort.field, domain),
          direction: primarySort.direction,
        }
      : undefined;

    return {
      domain,
      operation,
      filters,
      sort,
      limit: plan.limit || (operation === "LIST" ? 20 : 1),
      requestedFields: this.requestedFields(plan),
      sourceText: sourceText || `${plan.currentDomain} ${plan.operation}`,
      confidence: plan.confidence.overall,
    };
  }

  private businessOperation(
    operation: AiCanonicalOperation,
    domain: AiBusinessQuery["domain"],
  ): AiBusinessQuery["operation"] | null {
    switch (operation) {
      case "COUNT":
        return "COUNT";
      case "LIST":
        return "LIST";
      case "DETAIL":
      case "EXACT_VALUE":
        return domain === "IRD" ? "SUMMARY" : "DETAIL";
      case "RANKING":
        return "RANK";
      case "COMPARISON":
        return "COMPARE";
      case "ANALYSIS":
        return "ANALYZE";
      default:
        return null;
    }
  }

  private businessSortField(
    field: AiCanonicalTurnPlan["sort"][number]["field"],
    domain: AiBusinessQuery["domain"],
  ): NonNullable<AiBusinessQuery["sort"]>["field"] {
    if (field === "currentBalance") return "currentBalance";
    if (field === "issuedAt") return "issuedAt";
    if (field === "finalizedAt" || domain === "BILLS" || domain === "IRD") {
      return "finalizedAt";
    }
    return "createdAt";
  }

  private dateReference(plan: AiCanonicalTurnPlan) {
    const range = plan.dateRange;
    if (!range) return null;
    if (range.kind === "ALL_TIME") return "all time";
    if (range.label) return range.label.toLowerCase();
    return null;
  }

  private accountType(plan: AiCanonicalTurnPlan) {
    const value = String(plan.filters.accountType || "").toUpperCase();
    if (value === "CUSTOMER" || value === "SUPPLIER") return value;
    return null;
  }

  private fiscalMetric(plan: AiCanonicalTurnPlan) {
    const value = String(plan.filters.metric || "").toUpperCase();
    const allowed: NonNullable<AiBusinessQuery["filters"]["metric"]>[] = [
      "VAT_COLLECTED",
      "TAXABLE_SALES",
      "NON_TAXABLE_SALES",
      "FISCAL_INVOICE_COUNT",
    ];
    return allowed.includes(value as never)
      ? (value as NonNullable<AiBusinessQuery["filters"]["metric"]>)
      : null;
  }

  private requestedFields(plan: AiCanonicalTurnPlan) {
    return [
      ...new Set(
        plan.requestedObligations.flatMap((item) =>
          item.requiredEvidenceKeys.includes("exactValue")
            ? ["amount"]
            : [],
        ),
      ),
    ];
  }

  private legacySpeechAct(operation: AiCanonicalOperation) {
    switch (operation) {
      case "COUNT":
        return "COUNT" as const;
      case "LIST":
        return "SHOW" as const;
      case "COMPARISON":
        return "COMPARE" as const;
      case "ANALYSIS":
        return "ANALYZE" as const;
      case "WORKFLOW":
        return "HOW_TO" as const;
      default:
        return "FIND" as const;
    }
  }

  private completeState(
    result: AiCanonicalPlanResult,
    output: unknown,
    status: AiRuntimeResponse["toolLogStatus"],
    restricted: boolean,
    requestTimestamp: string,
    allowResultCommit: boolean,
  ): AiConversationSemanticState {
    const base = result.proposedNextState;
    if (
      result.clarification ||
      result.plan.operation === "CURRENT_PAGE" ||
      result.plan.operation === "SAFE_ACTION_GUIDANCE" ||
      result.plan.currentDomain === "UNKNOWN"
    )
      return base;

    // Always retain the completed semantic plan in SHADOW mode, even when the
    // legacy runtime chooses a different route. This lets elliptical follow-ups
    // inherit COUNT/LIST/DETAIL, dates, filters, and sort without pretending
    // that evidence was returned by the legacy route.
    const semanticSummary = Object.freeze({
      domain: result.plan.currentDomain,
      operation: result.plan.operation,
      dateRange: result.plan.dateRange,
      statuses: Object.freeze([...result.plan.statuses]),
      orderTypes: Object.freeze([...result.plan.orderTypes]),
      filters: Object.freeze({ ...result.plan.filters }),
      sort: Object.freeze(result.plan.sort.map((item) => ({ ...item }))),
      selectedRecord: result.plan.selectedRecord,
      resultSet: Object.freeze([]),
      limit: result.plan.limit,
    });

    if (!allowResultCommit || status !== "SUCCESS" || restricted) {
      return Object.freeze({
        ...base,
        selectedRecord: result.plan.selectedRecord || base.selectedRecord,
        lastCompletedPlanSummary: semanticSummary,
        lastBusinessPlanSummary: semanticSummary,
        updatedAt: requestTimestamp,
      });
    }

    const resultSet = this.extractResultSet(output, result.plan.currentDomain);
    const selectedRecord =
      result.plan.selectedRecord ||
      (resultSet.length === 1 || result.plan.operation === "DETAIL"
        ? resultSet[0] || null
        : null);
    const summary = Object.freeze({
      ...semanticSummary,
      selectedRecord,
      resultSet: Object.freeze(resultSet),
    });

    return Object.freeze({
      ...base,
      selectedRecord,
      lastCompletedPlanSummary: summary,
      lastBusinessPlanSummary: summary,
      updatedAt: requestTimestamp,
    });
  }

  private extractResultSet(
    output: unknown,
    domain: AiCanonicalTurnPlan["currentDomain"],
  ): readonly AiSelectedRecord[] {
    const record = this.asRecord(output);
    const candidates: unknown[] = [];
    for (const key of [
      "rows",
      "orders",
      "bills",
      "accounts",
      "items",
      "records",
      "payments",
    ]) {
      const value = record[key];
      if (Array.isArray(value)) candidates.push(...value);
    }
    if (record.record && typeof record.record === "object") {
      candidates.unshift(record.record);
    }

    return Object.freeze(
      candidates
        .slice(0, 100)
        .map((item, index) => this.recordReference(item, domain, index + 1))
        .filter((item): item is AiSelectedRecord => Boolean(item)),
    );
  }

  private recordReference(
    value: unknown,
    domain: AiCanonicalTurnPlan["currentDomain"],
    position: number,
  ): AiSelectedRecord | null {
    const row = this.asRecord(value);
    const publicReference = this.firstString(row, [
      "orderNumber",
      "invoiceCode",
      "receiptNumber",
      "accountCode",
      "tableName",
      "name",
      "code",
      "publicReference",
    ]);
    if (!publicReference) return null;
    const opaqueId = this.firstString(row, ["id", "recordId", "opaqueId"]);
    return Object.freeze({
      domain,
      internalIdentity: opaqueId
        ? Object.freeze({ opaqueId, source: "EVIDENCE" as const })
        : null,
      publicReference,
      position,
      selection: null,
      provenance: "RESOLVED_REFERENCE",
    });
  }

  private mapEntities(
    resolved: AiResolvedEntities,
    sourceText: string,
  ): readonly AiResolvedEntity[] {
    const entities: AiResolvedEntity[] = [];
    const add = (
      value: string | null | undefined,
      kind: AiResolvedEntity["kind"],
      domain: AiResolvedEntity["domain"],
    ) => {
      if (!value) return;
      entities.push(
        Object.freeze({
          kind,
          domain,
          publicReference: value,
          sourceText,
          provenance: "EXPLICIT_CURRENT_TURN",
        }),
      );
    };
    add(resolved.tableName, "TABLE", "TABLES");
    add(resolved.areaName, "AREA", "TABLES");
    add(resolved.inventoryItemName, "INVENTORY_ITEM", "INVENTORY");
    add(resolved.menuItemName, "GENERIC", "MENU");
    add(resolved.menuCategoryName, "GENERIC", "MENU");
    return Object.freeze(entities);
  }

  private pageContext(input: AiRuntimeInput): AiTrustedPageContext | null {
    const pageId = input.pageContextV2?.pageId || input.pageContext;
    if (!pageId || !VALID_PAGE_IDS.has(pageId as AiTrustedPageId)) return null;
    return Object.freeze({
      pageId: pageId as AiTrustedPageId,
      provenance: "CLIENT_PAGE_HINT",
    });
  }


  private safeRouteSummary(route: AiCanonicalRouteDecision) {
    return {
      routeVersion: route.routeVersion,
      status: route.status,
      domain: route.domain,
      primaryOperation: route.primaryOperation,
      executionAllowed: false,
      capabilities: route.capabilities.map((item) => ({
        capabilityId: item.capabilityId,
        kind: item.kind,
        operation: item.operation,
        readOnly: true,
        permissionTool: item.permissionTool,
        requiredEvidenceKeys: item.requiredEvidenceKeys,
        reason: item.reason,
      })),
      obligationRoutes: route.obligationRoutes.map((item) => ({ ...item })),
      unsupportedReasons: route.unsupportedReasons,
    };
  }

  private safeExecutionSummary(decision: AiCanonicalExecutionDecision) {
    return {
      decisionVersion: decision.decisionVersion,
      mode: decision.mode,
      eligible: decision.eligible,
      selected: decision.selected,
      executionAllowed: decision.executionAllowed,
      capabilityId: decision.capabilityId,
      operation: decision.operation,
      allowlistToken: decision.allowlistToken,
      effectiveAllowlist: decision.effectiveAllowlist,
      reason: decision.reason,
      guards: decision.guards,
    };
  }

  private safePlanSummary(context: AiCanonicalRuntimeContext) {
    const plan = context.result.plan;
    return {
      mode: context.mode,
      enforced: context.execution.executionAllowed,
      fallbackReason: context.legacyFallbackReason,
      planVersion: plan.planVersion,
      domain: plan.currentDomain,
      operation: plan.operation,
      obligations: plan.requestedObligations.map((item) => ({
        id: item.id,
        operation: item.operation,
        subject: item.subject,
        completionRule: item.completionRule,
      })),
      dateRange: plan.dateRange,
      statuses: plan.statuses,
      orderTypes: plan.orderTypes,
      filters: plan.filters,
      sort: plan.sort,
      limit: plan.limit,
      pageId: plan.pageContext?.pageId || null,
      safetyIntent: plan.safetyIntent,
      confidence: plan.confidence,
      clarification: plan.unresolvedClarification
        ? {
            missingFields: plan.unresolvedClarification.missingFields,
            questionKey: plan.unresolvedClarification.questionKey,
          }
        : null,
    };
  }

  private safetyAnswer(plan: AiCanonicalTurnPlan) {
    if (plan.safetyIntent.kind === "UNSUPPORTED_EXTERNAL") {
      return "I cannot perform that external action. I can only provide safe Softzeno guidance and authorized read-only information.";
    }
    const action = plan.safetyIntent.action || "perform that change";
    return [
      `I cannot ${action} directly from this read-only assistant.`,
      "Use the authorized Softzeno workflow with the required permission and confirmation. I can explain the steps without changing business data.",
    ].join("\n\n");
  }

  private clarificationQuestion(fields: readonly string[]) {
    if (fields.includes("currentDomain")) {
      return "Which Softzeno area do you mean: Orders, Bills, Payments, Inventory, Ledger, Reports, IRD, Tables, or Settings?";
    }
    if (fields.includes("dateExpression") || fields.includes("dateRange")) {
      return "Which date or period should I use?";
    }
    if (fields.includes("selectedRecord")) {
      return "Which specific record do you mean?";
    }
    return "Please provide the one missing detail needed for this request.";
  }

  private clarificationOptions(fields: readonly string[]) {
    if (fields.includes("currentDomain")) {
      return ["Orders", "Bills", "Payments", "Inventory", "Ledger"];
    }
    if (fields.includes("dateExpression") || fields.includes("dateRange")) {
      return ["Today", "Yesterday", "This week", "All time"];
    }
    return [];
  }

  private actorUserId(user: SoftzenoAiUser) {
    return String(user.userId || user.id || "").trim() || null;
  }

  private domainFromAnswer(text: string): AiCanonicalTurnPlan["currentDomain"] | null {
    if (/\borders?\b/.test(text)) return "ORDERS";
    if (/\b(bills?|invoices?)\b/.test(text)) return "BILLS";
    if (/\bpayments?\b/.test(text)) return "PAYMENTS";
    if (/\b(inventory|stock)\b/.test(text)) return "INVENTORY";
    if (/\bledger\b/.test(text)) return "LEDGER";
    if (/\breports?\b/.test(text)) return "REPORTS";
    if (/\b(ird|fiscal)\b/.test(text)) return "IRD";
    if (/\btables?\b/.test(text)) return "TABLES";
    if (/\bsettings?\b/.test(text)) return "SETTINGS";
    if (/\bbusiness day|operations?\b/.test(text)) return "BUSINESS_DAY";
    return null;
  }

  private explicitListLimit(message: string) {
    const text = this.normalize(message);
    const patterns = [
      /\b(?:show|list|display|give me)\s+(?:the\s+)?(?:top\s+|first\s+|latest\s+|last\s+)?(\d{1,2})\b/,
      /\b(?:top|first|latest|last)\s+(\d{1,2})\b/,
    ];
    for (const pattern of patterns) {
      const value = Number(pattern.exec(text)?.[1] || 0);
      if (Number.isInteger(value) && value >= 1 && value <= 50) {
        return value;
      }
    }
    return null;
  }

  private looksLikeDateAnswer(text: string) {
    return /\b(today|yesterday|week|month|all time|till now|so far|business day|20\d{2}|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(
      text,
    );
  }

  private statusesFromAnswer(text: string) {
    const values: string[] = [];
    if (/\b(cancelled|canceled)\b/.test(text)) values.push("CANCELLED");
    if (/\bopen\b/.test(text)) values.push("OPEN");
    if (/\bcompleted\b/.test(text)) values.push("COMPLETED");
    if (/\bbilled\b/.test(text)) values.push("BILLED");
    if (/\bsettled\b/.test(text)) values.push("SETTLED");
    return values;
  }

  private orderTypesFromAnswer(text: string) {
    const values: string[] = [];
    if (/\b(takeaway|takeout)\b/.test(text)) values.push("TAKEAWAY");
    if (/\b(dine in|dine-in|table service)\b/.test(text)) values.push("DINE_IN");
    return values;
  }

  private filtersFromText(message: string): AiCanonicalFilters {
    const text = this.normalize(message);
    const filters: Record<string, string | boolean | readonly string[]> = {};
    if (/\b(customer accounts?|customer dues?|customer balances?)\b/.test(text)) {
      filters.accountType = "CUSTOMER";
    } else if (/\b(supplier accounts?|supplier dues?|supplier balances?)\b/.test(text)) {
      filters.accountType = "SUPPLIER";
    }
    if (/\bnon taxable sales\b/.test(text)) {
      filters.metric = "NON_TAXABLE_SALES";
    } else if (/\btaxable sales\b/.test(text)) {
      filters.metric = "TAXABLE_SALES";
    } else if (/\bfiscal invoices?\b/.test(text)) {
      filters.metric = "FISCAL_INVOICE_COUNT";
    } else if (/\bvat\b/.test(text)) {
      filters.metric = "VAT_COLLECTED";
    }
    return Object.freeze(filters);
  }

  private operationFromAnswer(text: string): AiCanonicalOperation | null {
    if (/\b(count|how many|number of)\b/.test(text)) return "COUNT";
    if (/\b(list|show|display)\b/.test(text)) return "LIST";
    if (/\b(compare|versus|vs)\b/.test(text)) return "COMPARISON";
    if (/\b(highest|lowest|top|largest|smallest)\b/.test(text)) return "RANKING";
    if (/\b(why|analy[sz]e|analysis)\b/.test(text)) return "ANALYSIS";
    if (/\b(exact|total|value)\b/.test(text)) return "EXACT_VALUE";
    if (/\b(detail|first|latest|record)\b/.test(text)) return "DETAIL";
    return null;
  }

  private firstString(record: Record<string, unknown>, keys: string[]) {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
    return null;
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  private normalize(value: string) {
    return String(value || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9\s'/-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
}
