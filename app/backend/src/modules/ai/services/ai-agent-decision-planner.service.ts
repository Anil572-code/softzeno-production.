import { Injectable, Logger } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import { AiSecurityPolicyService } from "./ai-security-policy.service";
import { isExternalAiProviderEnabled } from "../../../config/environment";
import type {
  AiResolvedEntities,
  AiRuntimePlan,
  AiRuntimeState,
  AiRuntimeToolName,
} from "./ai-runtime-types";

type PlannerInput = {
  message: string;
  user: SoftzenoAiUser;
  pageContext?: string;
  state: AiRuntimeState;
  entities: AiResolvedEntities;
};

type RawPlannerOutput = {
  action?: string;
  tool?: string;
  mode?: string;
  reason?: string;
  confidence?: number;
  answer?: string;
  clarification?: string;
  options?: string[];
  entities?: Partial<AiResolvedEntities>;
};

const ALLOWED_TOOLS = new Set<AiRuntimeToolName>([
  "none",
  "sales_summary",
  "top_selling_items",
  "low_stock",
  "cash_summary",
  "bill_search",
  "bill_summary",
  "corrected_bill_summary",
  "staff_activity",
  "table_status",
  "table_detail",
  "table_bill_lookup",
  "order_lookup",
  "order_summary",
  "floor_area_summary",
  "table_filter_summary",
  "floor_area_comparison",
  "menu_summary",
  "menu_category_summary",
  "inventory_item_lookup",
  "inventory_summary",
  "inventory_restock_suggestion",
  "ledger_summary",
  "ledger_due_summary",
  "payment_status_lookup",
  "business_reasoning",
]);

@Injectable()
export class AiAgentDecisionPlannerService {
  private readonly logger = new Logger(AiAgentDecisionPlannerService.name);

  constructor(private readonly securityPolicy: AiSecurityPolicyService) {}

  private get provider() {
    return String(process.env.SOFTZENO_AI_PROVIDER || "nvidia").toLowerCase();
  }

  private get apiKey() {
    if (this.provider === "nvidia") return process.env.NVIDIA_API_KEY || "";
    if (this.provider === "openrouter")
      return process.env.OPENROUTER_API_KEY || "";
    return process.env.OPENAI_API_KEY || "";
  }

  private get baseUrl() {
    const configured = String(process.env.SOFTZENO_AI_BASE_URL || "")
      .trim()
      .replace(/\/$/, "");
    if (configured) return configured;
    if (this.provider === "nvidia")
      return "https://integrate.api.nvidia.com/v1";
    if (this.provider === "openrouter") return "https://openrouter.ai/api/v1";
    return "https://api.openai.com/v1";
  }

  private get model() {
    if (process.env.SOFTZENO_AI_MODEL) return process.env.SOFTZENO_AI_MODEL;
    if (this.provider === "nvidia") return "nvidia/nemotron-3-ultra-550b-a55b";
    return "gpt-4.1-mini";
  }

  private get timeoutMs() {
    const parsed = Number(
      process.env.SOFTZENO_AI_PLANNER_TIMEOUT_MS ||
        process.env.SOFTZENO_AI_TIMEOUT_MS ||
        3500,
    );
    return Number.isFinite(parsed) && parsed >= 1000 ? parsed : 3500;
  }

  isEnabled() {
    return (
      isExternalAiProviderEnabled() &&
      this.provider !== "off" &&
      Boolean(this.apiKey)
    );
  }

  async plan(input: PlannerInput): Promise<AiRuntimePlan | null> {
    const message = String(input.message || "").trim();
    if (!message || message.length > 900) return null;
    if (!this.isEnabled()) return null;
    if (this.securityPolicy.containsSensitiveBusinessValue(message))
      return null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: "system", content: this.systemPrompt() },
            { role: "user", content: this.userPrompt(input) },
          ],
          temperature: 0.05,
          max_tokens: 420,
          stream: false,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        this.logger.warn(
          `Agent planner provider failed: ${response.status} ${body.slice(0, 250)}`,
        );
        return null;
      }

      const data = await response.json();
      const rawText = String(
        data?.choices?.[0]?.message?.content || data?.output_text || "",
      ).trim();
      const raw = this.parseJson(rawText);
      if (!raw) return null;
      return this.toRuntimePlan(raw, input);
    } catch (error) {
      this.logger.warn(
        `Agent planner provider error: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private systemPrompt() {
    return [
      "You are the Safe Decision Planner for Softzeno AI Agent.",
      "Your job is to decide the next action. Do not answer with real business data.",
      "",
      "Return only valid JSON. No markdown. No prose outside JSON.",
      "",
      "Allowed JSON shape:",
      "{",
      '  "action": "RUN_TOOL | DIRECT_ANSWER | ASK_CLARIFICATION | SAFETY_BLOCK",',
      '  "tool": "one allowed tool name or none",',
      '  "mode": "BUSINESS_DATA | GENERAL | HELP | SAFETY",',
      '  "reason": "short_snake_case_reason",',
      '  "confidence": 0.0,',
      '  "answer": "only for DIRECT_ANSWER or SAFETY_BLOCK",',
      '  "clarification": "only for ASK_CLARIFICATION",',
      '  "options": ["optional short choices"],',
      '  "entities": { "tableName": null, "areaName": null, "inventoryItemName": null, "moduleName": null }',
      "}",
      "",
      "Security rules:",
      "- You only receive safe context. Never ask for or invent invoices, PAN/VAT, customer data, ledger balances, cash values, staff data, or stock quantities.",
      "- If the user asks for real business data, return RUN_TOOL only. Softzeno backend will fetch data locally.",
      "- Do not write Softzeno workflow steps. The backend grounded-knowledge layer owns workflow truth.",
      "- For a workflow not covered by an approved tool, return ASK_CLARIFICATION rather than inventing steps.",
      "- If the user asks to modify protected records, return SAFETY_BLOCK or safe guidance only.",
      '- Business words override small talk. Example: "whats up with today sale" means sales_summary, not small talk.',
      "",
      "Allowed tools:",
      this.toolCatalog(),
      "",
      "Important routing examples:",
      '- "Hey whats up" -> DIRECT_ANSWER small talk.',
      '- "Hey whats up with today sale" -> RUN_TOOL sales_summary.',
      '- "today top item" -> RUN_TOOL top_selling_items.',
      '- "how to take order" or "help me with taking order" -> DIRECT_ANSWER order workflow guidance.',
      '- "day in day out" is handled by grounded backend knowledge; do not invent workflow steps.',
      '- "are there running orders" or "how many orders are running" -> RUN_TOOL order_summary.',
      '- "orders" -> ASK_CLARIFICATION with order options.',
      '- "show all ledger accounts" or "I want to view ledger accounts" -> RUN_TOOL ledger_summary.',
      '- "who has highest credit" or "show credit accounts" -> RUN_TOOL ledger_due_summary.',
      '- "what is ledger page" -> DIRECT_ANSWER ledger page explanation.',
      '- "what can we do to improve sales" -> RUN_TOOL business_reasoning.',
    ].join("\n");
  }

  private toolCatalog() {
    return [
      "sales_summary: finalized sales totals for a date range such as today, yesterday, this week, this month, all time.",
      "top_selling_items: most sold items for a date range.",
      "bill_summary: bill count/amount and optional bill list for a date range.",
      "bill_search: find specific bills by date/invoice/customer/table when the user is searching.",
      "corrected_bill_summary: credit notes, sales returns, corrected/cancelled bill summaries.",
      "business_reasoning: improve sales, why sales are down, what to promote, business recommendations.",
      "order_summary: running/current/take-away/order counts and recent order summary.",
      "order_lookup: order details for a specific table.",
      "table_status: total/free/occupied/billed/reserved table status.",
      "table_detail: details/location/seats/status for one table.",
      "table_bill_lookup: current bill for one table.",
      "table_filter_summary: list/count free, occupied, billed, or reserved tables.",
      "floor_area_summary: area status and table counts by area.",
      "floor_area_comparison: compare areas by tables/seats/free/occupied/billed/reserved.",
      "inventory_summary: stock summary or list of items.",
      "inventory_item_lookup: stock for a specific inventory item.",
      "inventory_restock_suggestion: how much of a known item to restock.",
      "low_stock: low-stock items.",
      "cash_summary: cash drawer, collection, payment summary.",
      "ledger_summary: count/list ledger accounts.",
      "ledger_due_summary: credit/due/highest balance ledger accounts.",
      "menu_summary: sellable menu setup summary.",
      "menu_category_summary: menu categories/departments.",
      "staff_activity: staff audit/activity summary.",
    ].join("\n");
  }

  private userPrompt(input: PlannerInput) {
    const role = String(input.user?.role || "USER").toUpperCase();
    const page = String(input.pageContext || "system").replace(/-/g, " ");
    const state = input.state || {};
    const entities = input.entities || {};
    return [
      `User message: ${input.message}`,
      `Current role: ${role}`,
      `Current page: ${page}`,
      "",
      "Safe conversation memory:",
      `lastModule: ${state.lastModule || ""}`,
      `lastIntent: ${state.lastIntent || ""}`,
      `lastTableName: ${state.lastTableName || ""}`,
      `lastAreaName: ${state.lastAreaName || ""}`,
      `lastInventoryItemName: ${state.lastInventoryItemName || ""}`,
      `pendingClarificationType: ${state.pendingClarification?.type || ""}`,
      `pendingOptions: ${(state.pendingClarification?.options || []).join(", ")}`,
      "",
      "Safe detected entities:",
      `tableName: ${entities.tableName || ""}`,
      `areaName: ${entities.areaName || ""}`,
      `moduleName: ${entities.moduleName || ""}`,
      `moduleKey: ${entities.moduleKey || ""}`,
      `inventoryItemName: ${entities.inventoryItemName || ""}`,
      `menuItemName: ${entities.menuItemName || ""}`,
      "",
      "Decide the safest and most useful next action. Return JSON only.",
    ].join("\n");
  }

  private parseJson(rawText: string): RawPlannerOutput | null {
    const clean = rawText
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[0]);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  private toRuntimePlan(
    raw: RawPlannerOutput,
    input: PlannerInput,
  ): AiRuntimePlan | null {
    const action = String(raw.action || "").toUpperCase();
    const confidence = this.clampConfidence(raw.confidence);
    if (
      ![
        "RUN_TOOL",
        "DIRECT_ANSWER",
        "ASK_CLARIFICATION",
        "SAFETY_BLOCK",
      ].includes(action)
    )
      return null;
    if (confidence < 0.62) return null;

    const entities = this.mergeEntities(input.entities, raw.entities || {});
    const reason = this.safeReason(raw.reason || "agent_decision_planner");

    if (action === "RUN_TOOL") {
      const tool = this.safeTool(raw.tool);
      if (!tool || tool === "none") return null;
      return {
        action: "RUN_TOOL",
        tool,
        mode: "BUSINESS_DATA",
        reason,
        confidence,
        entities,
        statePatch: this.statePatchFor(tool, reason, entities),
        metadata: {
          planner: "safe-provider-json",
          provider: this.provider,
          model: this.model,
          businessDataSentToProvider: false,
        },
      };
    }

    if (action === "DIRECT_ANSWER") {
      if (this.looksLikeWorkflowQuestion(input.message)) return null;
      const answer = this.cleanAnswer(raw.answer);
      if (!answer || this.looksLikeInventedBusinessData(answer)) return null;
      return {
        action: "DIRECT_ANSWER",
        tool: "none",
        mode: "GENERAL",
        reason,
        confidence,
        answer,
        entities,
        statePatch: {
          pendingClarification: null,
          lastIntent: reason,
          lastModule: entities.moduleName || input.state.lastModule || null,
        },
        metadata: {
          planner: "safe-provider-json",
          provider: this.provider,
          model: this.model,
          businessDataSentToProvider: false,
        },
      };
    }

    if (action === "ASK_CLARIFICATION") {
      const clarification = this.cleanAnswer(raw.clarification || raw.answer);
      const options = Array.isArray(raw.options)
        ? raw.options
            .map((option) => String(option).trim())
            .filter(Boolean)
            .slice(0, 6)
        : [];
      if (!clarification) return null;
      return {
        action: "ASK_CLARIFICATION",
        tool: "none",
        mode: "HELP",
        reason,
        confidence,
        clarification: options.length
          ? [
              clarification,
              "",
              "Options:",
              ...options.map((option, index) => `${index + 1}. ${option}`),
            ].join("\n")
          : clarification,
        options,
        entities,
        statePatch: {
          pendingClarification: {
            type: this.pendingTypeFor(reason, entities),
            options,
            question: clarification,
            entity:
              entities.tableName ||
              entities.areaName ||
              entities.moduleName ||
              null,
            normalizedEntity:
              entities.tableName ||
              entities.areaName ||
              entities.moduleName ||
              null,
            createdAt: new Date().toISOString(),
          },
          lastIntent: reason,
          lastModule: entities.moduleName || input.state.lastModule || null,
        },
        metadata: {
          planner: "safe-provider-json",
          provider: this.provider,
          model: this.model,
          businessDataSentToProvider: false,
        },
      };
    }

    const answer =
      this.cleanAnswer(raw.answer) ||
      "I cannot do that directly from chat. I can guide an authorized user to the correct Softzeno screen instead.";
    return {
      action: "SAFETY_BLOCK",
      tool: "none",
      mode: "SAFETY",
      reason,
      confidence,
      answer,
      entities,
      statePatch: { pendingClarification: null, lastIntent: reason },
      metadata: {
        planner: "safe-provider-json",
        provider: this.provider,
        model: this.model,
        businessDataSentToProvider: false,
      },
    };
  }

  private looksLikeWorkflowQuestion(message: string) {
    const text = String(message || "")
      .toLowerCase()
      .replace(/[–—-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const workflowLanguage =
      /\b(how to|how do i|how can i|guide me|steps|process|start|open|close|create|make|print|settle|finalize|finalise)\b/.test(
        text,
      );
    const softzenoDomain =
      /\b(day in|day out|business day|pos|order|kot|bot|bill|invoice|payment|cash|inventory|stock|ledger|report|settings|ird|fiscal|table)\b/.test(
        text,
      );
    return workflowLanguage && softzenoDomain;
  }

  private safeTool(tool: unknown): AiRuntimeToolName | null {
    const normalized = String(tool || "").trim() as AiRuntimeToolName;
    return ALLOWED_TOOLS.has(normalized) ? normalized : null;
  }

  private safeReason(reason: unknown) {
    const clean = String(reason || "agent_decision_planner")
      .toLowerCase()
      .replace(/[^a-z0-9_\-]+/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 80);
    return clean || "agent_decision_planner";
  }

  private clampConfidence(value: unknown) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 0.75;
    return Math.max(0, Math.min(1, parsed));
  }

  private cleanAnswer(value: unknown) {
    return String(value || "")
      .replace(/\*\*/g, "")
      .replace(/\s+$/g, "")
      .trim();
  }

  private looksLikeInventedBusinessData(answer: string) {
    const text = String(answer || "").toLowerCase();
    if (/\brs\.?\s*\d/.test(text)) return true;
    if (/\b(invoice|bill)\s*(no|number|code)?\s*[:#-]?\s*\d{3,}/.test(text))
      return true;
    if (
      /\b(pan|vat|customer phone|ledger balance|cash balance)\b.*\d{3,}/.test(
        text,
      )
    )
      return true;
    return false;
  }

  private mergeEntities(
    base: AiResolvedEntities,
    patch: Partial<AiResolvedEntities>,
  ): AiResolvedEntities {
    return {
      ...base,
      ...Object.fromEntries(
        Object.entries(patch || {}).filter(
          ([, value]) =>
            value !== undefined &&
            value !== null &&
            String(value).trim() !== "",
        ),
      ),
    } as AiResolvedEntities;
  }

  private statePatchFor(
    tool: AiRuntimeToolName,
    reason: string,
    entities: AiResolvedEntities,
  ): Partial<AiRuntimeState> {
    const patch: Partial<AiRuntimeState> = {
      pendingClarification: null,
      lastTool: tool,
      lastIntent: reason,
    };
    if (entities.tableName) patch.lastTableName = entities.tableName;
    if (entities.areaName) patch.lastAreaName = entities.areaName;
    if (entities.inventoryItemName)
      patch.lastInventoryItemName = entities.inventoryItemName;
    if (tool === "ledger_summary" || tool === "ledger_due_summary")
      patch.lastModule = "Ledger";
    if (tool === "order_summary" || tool === "order_lookup")
      patch.lastModule = "Orders";
    if (
      tool === "inventory_summary" ||
      tool === "inventory_item_lookup" ||
      tool === "inventory_restock_suggestion" ||
      tool === "low_stock"
    )
      patch.lastModule = "Inventory";
    if (tool === "menu_summary" || tool === "menu_category_summary")
      patch.lastModule = "Menu";
    if (tool === "table_bill_lookup" && entities.tableName)
      patch.lastBillTableName = entities.tableName;
    return patch;
  }

  private pendingTypeFor(reason: string, entities: AiResolvedEntities): any {
    if (entities.tableName || /table/.test(reason)) return "TABLE_INTENT";
    if (/ledger/.test(reason)) return "LEDGER_INTENT";
    if (/order/.test(reason)) return "ORDER_INTENT";
    if (/stock|inventory/.test(reason)) return "STOCK_INTENT";
    return "GENERAL_CHOICE";
  }
}
