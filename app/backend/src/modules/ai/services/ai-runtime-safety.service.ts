import { Injectable } from "@nestjs/common";
import {
  AiPermissionService,
  AiToolKey,
  SoftzenoAiUser,
} from "./ai-permission.service";
import type { AiRuntimePlan, AiRuntimeToolName } from "./ai-runtime-types";

@Injectable()
export class AiRuntimeSafetyService {
  constructor(private readonly permissions: AiPermissionService) {}

  restrictedActionPlan(message: string): AiRuntimePlan | null {
    if (!this.permissions.isRestrictedAction(message)) return null;
    return {
      action: "SAFETY_BLOCK",
      tool: "none",
      mode: "SAFETY",
      reason: "restricted-action",
      confidence: 1,
      answer: [
        "I cannot directly modify bills, invoices, VAT, IRD records, stock, payments, cash drawer, users, or permissions.",
        "",
        "I can guide you to the correct screen, but the final action must be done by an authorized user through Softzeno and logged by the backend.",
      ].join("\n"),
    };
  }

  canRunRuntimePlan(user: SoftzenoAiUser, plan: AiRuntimePlan) {
    if (plan.tool !== "business_query") {
      return this.canRunRuntimeTool(user, plan.tool);
    }
    const mapped = this.businessQueryPermissionTool(plan);
    if (!mapped) return false;
    return this.permissions.canUseTool(user, mapped);
  }

  deniedAnswerForPlan(plan: AiRuntimePlan) {
    if (plan.tool !== "business_query") return this.deniedAnswer(plan.tool);
    const mapped = this.businessQueryPermissionTool(plan);
    if (!mapped)
      return "Your role does not have permission for this AI request.";
    return this.permissions.explainDenied(mapped);
  }

  canRunRuntimeTool(user: SoftzenoAiUser, tool: AiRuntimeToolName) {
    if (tool === "none") return true;
    const mapped = this.mapTool(tool);
    if (!mapped) return false;
    return this.permissions.canUseTool(user, mapped);
  }

  deniedAnswer(tool: AiRuntimeToolName) {
    const mapped = this.mapTool(tool);
    if (!mapped)
      return "Your role does not have permission for this AI request.";
    return this.permissions.explainDenied(mapped);
  }

  private businessQueryPermissionTool(plan: AiRuntimePlan): AiToolKey | null {
    const value = String(plan.metadata?.permissionTool || "");
    const allowed: AiToolKey[] = [
      "order_lookup",
      "bill_search",
      "ledger_summary",
      "sales_summary",
    ];
    return allowed.includes(value as AiToolKey) ? (value as AiToolKey) : null;
  }

  private mapTool(tool: AiRuntimeToolName): AiToolKey | null {
    switch (tool) {
      case "help_docs":
        return "help_docs";
      case "sales_summary":
        return "sales_summary";
      case "top_selling_items":
        return "top_selling_items";
      case "low_stock":
      case "inventory_item_lookup":
      case "inventory_summary":
      case "inventory_restock_suggestion":
        return "low_stock";
      case "cash_summary":
        return "cash_summary";
      case "bill_search":
      case "bill_summary":
      case "corrected_bill_summary":
      case "payment_status_lookup":
        return "bill_search";
      case "staff_activity":
        return "staff_activity";
      case "ledger_summary":
      case "ledger_due_summary":
        return "ledger_summary";
      case "table_status":
        return "table_status";
      case "table_detail":
        return "table_detail";
      case "table_bill_lookup":
        return "table_bill_lookup";
      case "order_lookup":
      case "order_summary":
        return "order_lookup";
      case "floor_area_summary":
      case "table_filter_summary":
      case "floor_area_comparison":
        return "floor_area_summary";
      case "menu_summary":
        return "menu_summary";
      case "menu_category_summary":
        return "menu_category_summary";
      case "business_reasoning":
        return "sales_summary";
      default:
        return null;
    }
  }
}
