import { Injectable } from "@nestjs/common";
import type {
  AiAnswerObligation,
  AiCanonicalTurnPlan,
} from "./ai-canonical-plan.types";
import type {
  AiCanonicalCapabilityProposal,
  AiCanonicalObligationRoute,
  AiCanonicalRouteDecision,
} from "./ai-canonical-router.types";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import type { AiCapabilityName } from "./ai-reasoning-types";

@Injectable()
export class AiCanonicalRouterService {
  constructor(private readonly registry: AiCapabilityRegistryService) {}

  route(plan: AiCanonicalTurnPlan): AiCanonicalRouteDecision {
    if (
      plan.safetyIntent.kind === "PROTECTED_MUTATION" ||
      plan.safetyIntent.kind === "UNSUPPORTED_EXTERNAL"
    ) {
      return this.special(plan, "SAFE_GUIDANCE", {
        capabilityId: "local_safe_action_guidance",
        kind: "SAFE_GUIDANCE",
        reason: "Protected or unsupported action must never reach a business executor.",
      });
    }

    if (plan.unresolvedClarification) {
      return Object.freeze({
        routeVersion: "4.1-phase2a" as const,
        status: "CLARIFICATION" as const,
        domain: plan.currentDomain,
        primaryOperation: plan.operation,
        capabilities: Object.freeze([]),
        obligationRoutes: Object.freeze(
          plan.requestedObligations.map((item) =>
            Object.freeze({
              obligationId: item.id,
              operation: item.operation,
              subject: item.subject,
              capabilityId: null,
              supported: false,
              reason: `Clarification required: ${plan.unresolvedClarification!.missingFields.join(", ")}`,
            }),
          ),
        ),
        unsupportedReasons: Object.freeze([]),
        executionAllowed: false as const,
      });
    }

    if (plan.operation === "CURRENT_PAGE") {
      return this.special(plan, "LOCAL_KNOWLEDGE", {
        capabilityId: "local_current_page_guidance",
        kind: "LOCAL_KNOWLEDGE",
        reason: "Current-page guidance is local product knowledge, not a business-data query.",
      });
    }

    if (plan.operation === "DEFINITION") {
      return this.special(plan, "LOCAL_KNOWLEDGE", {
        capabilityId: "local_definition_knowledge",
        kind: "LOCAL_KNOWLEDGE",
        reason: "Definitions must come from versioned Softzeno product/domain knowledge.",
      });
    }

    if (
      plan.operation === "WORKFLOW" ||
      plan.safetyIntent.kind === "INSTRUCTIONAL_WORKFLOW"
    ) {
      return this.special(plan, "LOCAL_KNOWLEDGE", {
        capabilityId: "local_workflow_guidance",
        kind: "LOCAL_KNOWLEDGE",
        reason: "Workflow questions require trusted local guidance and no mutation.",
      });
    }

    const obligationRoutes = plan.requestedObligations.map((obligation) =>
      this.routeObligation(plan, obligation),
    );
    const capabilities = this.uniqueCapabilities(
      obligationRoutes
        .map((item) => item.proposal)
        .filter((item): item is AiCanonicalCapabilityProposal => Boolean(item)),
    );
    const publicRoutes = obligationRoutes.map(({ proposal: _proposal, ...item }) =>
      Object.freeze(item),
    );
    const unsupportedReasons = publicRoutes
      .filter((item) => !item.supported)
      .map((item) => item.reason);
    const supportedCount = publicRoutes.length - unsupportedReasons.length;
    const status =
      supportedCount === publicRoutes.length && supportedCount > 0
        ? "ROUTABLE"
        : supportedCount > 0
          ? "PARTIALLY_ROUTABLE"
          : "UNSUPPORTED";

    return Object.freeze({
      routeVersion: "4.1-phase2a" as const,
      status,
      domain: plan.currentDomain,
      primaryOperation: plan.operation,
      capabilities: Object.freeze(capabilities),
      obligationRoutes: Object.freeze(publicRoutes),
      unsupportedReasons: Object.freeze([...new Set(unsupportedReasons)]),
      executionAllowed: false as const,
    });
  }

  private routeObligation(
    plan: AiCanonicalTurnPlan,
    obligation: AiAnswerObligation,
  ): AiCanonicalObligationRoute & {
    proposal: AiCanonicalCapabilityProposal | null;
  } {
    const proposal = this.proposalFor(plan, obligation);
    return {
      obligationId: obligation.id,
      operation: obligation.operation,
      subject: obligation.subject,
      capabilityId: proposal?.capabilityId || null,
      supported: Boolean(proposal),
      reason: proposal?.reason || this.unsupportedReason(plan, obligation),
      proposal,
    };
  }

  private proposalFor(
    plan: AiCanonicalTurnPlan,
    obligation: AiAnswerObligation,
  ): AiCanonicalCapabilityProposal | null {
    const subject = this.normalize(obligation.subject);
    const operation = obligation.operation;

    switch (plan.currentDomain) {
      case "ORDERS":
        if (this.isOrderItems(subject)) {
          return this.registered(
            "query_order_items",
            plan.currentDomain,
            operation,
            obligation,
            "Order-item detail must stay within the selected order context.",
          );
        }
        return this.registered(
          "query_orders",
          plan.currentDomain,
          operation,
          obligation,
          "Canonical Orders route.",
        );
      case "BILLS":
        return this.registered(
          "query_bills",
          plan.currentDomain,
          operation,
          obligation,
          "Canonical Bills route.",
        );
      case "LEDGER":
        return this.registered(
          "query_ledger_accounts",
          plan.currentDomain,
          operation,
          obligation,
          "Canonical Ledger route.",
        );
      case "IRD":
        if (!["COUNT", "EXACT_VALUE", "DETAIL"].includes(operation)) return null;
        return this.registered(
          "query_fiscal_records",
          plan.currentDomain,
          operation,
          obligation,
          "Canonical fiscal-record route.",
        );
      case "INVENTORY":
        return this.inventoryProposal(plan, obligation, subject);
      case "SALES":
      case "REPORTS":
        if (operation === "RANKING") {
          return this.legacy(
            "legacy_top_selling_items",
            plan.currentDomain,
            operation,
            obligation,
            "Existing read-only top-selling evidence adapter.",
          );
        }
        if (operation === "ANALYSIS") {
          return this.legacy(
            "legacy_business_reasoning",
            plan.currentDomain,
            operation,
            obligation,
            "Existing read-only business reasoning adapter.",
          );
        }
        return this.legacy(
          "legacy_sales_summary",
          plan.currentDomain,
          operation,
          obligation,
          "Existing read-only sales-summary adapter.",
        );
      case "TABLES":
        // Ranking/comparison language must win over generic table entities
        // emitted by the legacy understanding layer.
        if (["COMPARISON", "RANKING", "ANALYSIS"].includes(operation)) {
          return this.legacy(
            "legacy_floor_area_comparison",
            plan.currentDomain,
            operation,
            obligation,
            "Existing read-only floor-area comparison adapter.",
          );
        }
        if (
          plan.selectedRecord ||
          (operation === "DETAIL" && this.hasExplicitTableReference(subject))
        ) {
          return this.legacy(
            "legacy_table_detail",
            plan.currentDomain,
            operation,
            obligation,
            "Existing read-only table-detail adapter.",
          );
        }
        return this.legacy(
          "legacy_table_status",
          plan.currentDomain,
          operation,
          obligation,
          "Existing read-only table-status adapter.",
        );
      case "MENU":
        return this.legacy(
          "legacy_menu_summary",
          plan.currentDomain,
          operation,
          obligation,
          "Existing read-only menu-summary adapter.",
        );
      case "PAYMENTS":
        if (/\bcash\b/.test(subject)) {
          return this.legacy(
            "legacy_cash_summary",
            plan.currentDomain,
            operation,
            obligation,
            "Existing cash-summary adapter; it must not stand in for payment-record queries.",
          );
        }
        return null;
      case "POS":
      case "SETTINGS":
      case "BUSINESS_DAY":
      case "GENERAL_HELP":
      case "CURRENT_PAGE":
      case "UNKNOWN":
      default:
        return null;
    }
  }

  private inventoryProposal(
    plan: AiCanonicalTurnPlan,
    obligation: AiAnswerObligation,
    subject: string,
  ): AiCanonicalCapabilityProposal {
    const health = String(plan.filters.health || "").toUpperCase();
    if (/\b(low stock|zero stock|out of stock)\b/.test(subject) || health) {
      return this.legacy(
        "legacy_low_stock",
        plan.currentDomain,
        obligation.operation,
        obligation,
        "Existing read-only low-stock adapter; evidence validation must later distinguish zero stock.",
        ["rows", "count", "stockQty"],
      );
    }
    if (plan.entities.length || plan.selectedRecord) {
      return this.legacy(
        "legacy_inventory_item_lookup",
        plan.currentDomain,
        obligation.operation,
        obligation,
        "Existing read-only inventory-item lookup adapter.",
      );
    }
    if (
      ["ANALYSIS", "RANKING"].includes(obligation.operation) ||
      /\b(restock(?:ed|ing)?|reorder(?:ed|ing)?)\b/.test(subject)
    ) {
      return this.legacy(
        "legacy_inventory_restock_suggestion",
        plan.currentDomain,
        obligation.operation,
        obligation,
        "Existing read-only restock-suggestion adapter.",
      );
    }
    return this.legacy(
      "legacy_inventory_summary",
      plan.currentDomain,
      obligation.operation,
      obligation,
      "Existing read-only inventory-summary adapter.",
    );
  }

  private registered(
    capabilityId: AiCapabilityName,
    domain: AiCanonicalTurnPlan["currentDomain"],
    operation: AiAnswerObligation["operation"],
    obligation: AiAnswerObligation,
    reason: string,
  ): AiCanonicalCapabilityProposal | null {
    const definition = this.registry
      .list()
      .find((item) => item.name === capabilityId);
    if (!definition) return null;
    return Object.freeze({
      capabilityId,
      kind: "REGISTERED_READ" as const,
      domain,
      operation,
      readOnly: true as const,
      permissionTool: definition.permissionTool,
      requiredEvidenceKeys: Object.freeze([
        ...new Set([
          ...definition.expectedEvidence,
          ...obligation.requiredEvidenceKeys,
        ]),
      ]),
      reason,
    });
  }

  private legacy(
    capabilityId: string,
    domain: AiCanonicalTurnPlan["currentDomain"],
    operation: AiAnswerObligation["operation"],
    obligation: AiAnswerObligation,
    reason: string,
    additionalEvidence: readonly string[] = [],
  ): AiCanonicalCapabilityProposal {
    return Object.freeze({
      capabilityId,
      kind: "LEGACY_READ_ADAPTER" as const,
      domain,
      operation,
      readOnly: true as const,
      permissionTool: null,
      requiredEvidenceKeys: Object.freeze([
        ...new Set([...additionalEvidence, ...obligation.requiredEvidenceKeys]),
      ]),
      reason,
    });
  }

  private special(
    plan: AiCanonicalTurnPlan,
    status: "LOCAL_KNOWLEDGE" | "SAFE_GUIDANCE",
    input: {
      capabilityId: string;
      kind: "LOCAL_KNOWLEDGE" | "SAFE_GUIDANCE";
      reason: string;
    },
  ): AiCanonicalRouteDecision {
    const capability = Object.freeze({
      capabilityId: input.capabilityId,
      kind: input.kind,
      domain: plan.currentDomain,
      operation: plan.operation,
      readOnly: true as const,
      permissionTool: null,
      requiredEvidenceKeys: Object.freeze([]),
      reason: input.reason,
    });
    return Object.freeze({
      routeVersion: "4.1-phase2a" as const,
      status,
      domain: plan.currentDomain,
      primaryOperation: plan.operation,
      capabilities: Object.freeze([capability]),
      obligationRoutes: Object.freeze(
        plan.requestedObligations.map((item) =>
          Object.freeze({
            obligationId: item.id,
            operation: item.operation,
            subject: item.subject,
            capabilityId: capability.capabilityId,
            supported: true,
            reason: input.reason,
          }),
        ),
      ),
      unsupportedReasons: Object.freeze([]),
      executionAllowed: false as const,
    });
  }

  private uniqueCapabilities(
    proposals: readonly AiCanonicalCapabilityProposal[],
  ): AiCanonicalCapabilityProposal[] {
    const seen = new Set<string>();
    return proposals.filter((item) => {
      const key = `${item.capabilityId}:${item.operation}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private isOrderItems(subject: string) {
    return (
      /\b(order items?|items? in|what items?|line items?)\b/.test(subject) ||
      /\bitems?\b.*\b(it|this one|order)\b/.test(subject)
    );
  }

  private hasExplicitTableReference(subject: string) {
    return /\btable\s*(?:#|no\.?|number)?\s*[a-z]*\d+[a-z0-9-]*\b/.test(
      subject,
    );
  }

  private unsupportedReason(
    plan: AiCanonicalTurnPlan,
    obligation: AiAnswerObligation,
  ) {
    return `No verified Phase 2A read route for ${plan.currentDomain}/${obligation.operation}.`;
  }

  private normalize(value: unknown) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
}
