import { Injectable } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import { AiGroundedKnowledgeService } from "./ai-grounded-knowledge.service";
import {
  AiConversationReferenceService,
  type AiConversationReferenceResolution,
} from "./ai-conversation-reference.service";
import {
  understandSoftzenoMessage,
  type AiAgentDomain,
  type AiAgentSpeechAct,
  type AiUnderstanding,
} from "./ai-understanding-engine";
import type {
  AiPendingClarification,
  AiResolvedEntities,
  AiRuntimePlan,
  AiRuntimeState,
  AiRuntimeToolName,
} from "./ai-runtime-types";

export type AiUnifiedUnderstandingInput = {
  originalMessage: string;
  message: string;
  pageContext?: string;
  user: SoftzenoAiUser;
  state: AiRuntimeState;
  entities: AiResolvedEntities;
  corrections?: Array<{ from: string; to: string; reason: string }>;
};

@Injectable()
export class AiUnifiedUnderstandingService {
  constructor(
    private readonly knowledge: AiGroundedKnowledgeService,
    private readonly references: AiConversationReferenceService,
  ) {}

  plan(input: AiUnifiedUnderstandingInput): AiRuntimePlan | null {
    const detected = understandSoftzenoMessage({
      message: input.message,
      state: input.state,
    });
    const reference = this.references.resolve({
      message: input.message,
      state: input.state,
      detected,
    });
    const understanding = this.enrichWithResolvedEntities(
      reference.understanding,
      input.entities,
    );
    const resolvedInput: AiUnifiedUnderstandingInput = {
      ...input,
      message: reference.effectiveMessage,
    };
    const metadata = this.metadata(input, understanding, reference);

    if (
      input.state.pendingClarification &&
      this.isClarificationHelpMessage(input.message)
    ) {
      return this.repeatPendingClarification(
        input.state.pendingClarification,
        understanding,
        resolvedInput,
        metadata,
      );
    }

    if (this.isAmbiguousDateQuestion(understanding)) {
      return this.clarification(
        "What would you like to check for that date?",
        ["Show sales", "Show bills", "Show cash summary", "Show orders"],
        "ambiguous_date_intent",
        understanding,
        resolvedInput,
        metadata,
        {
          type: "DATE_INTENT",
          domain: null,
          speechAct: "SHOW",
          dateReference: understanding.dateReference,
          missingEntities: ["DOMAIN"],
        },
      );
    }

    switch (understanding.domain) {
      case "CURRENT_PAGE":
        return this.direct(
          this.knowledge.pageAnswer(
            resolvedInput.pageContext,
            this.role(resolvedInput.user),
          ),
          "grounded_current_page",
          understanding,
          resolvedInput,
          metadata,
        );
      case "BUSINESS_DAY":
        return this.businessDayPlan(understanding, resolvedInput, metadata);
      case "BILLS":
        return this.billPlan(understanding, resolvedInput, metadata);
      case "INVENTORY":
        return this.inventoryPlan(understanding, resolvedInput, metadata);
      case "SALES":
        return this.salesPlan(understanding, resolvedInput, metadata);
      case "ORDERS":
        return this.orderPlan(understanding, resolvedInput, metadata);
      case "TABLES":
        return this.tablePlan(understanding, resolvedInput, metadata);
      case "PAYMENTS":
        return this.paymentPlan(understanding, resolvedInput, metadata);
      case "LEDGER":
        return this.ledgerPlan(understanding, resolvedInput, metadata);
      case "MENU":
        return this.menuPlan(understanding, resolvedInput, metadata);
      case "POS":
      case "REPORTS":
      case "IRD":
      case "SETTINGS":
        return this.modulePlan(understanding, resolvedInput, metadata);
      case "GENERAL_HELP":
      case "UNKNOWN":
      default:
        return null;
    }
  }

  private businessDayPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const kind = this.businessDayKind(understanding.normalizedText);

    if (
      understanding.speechAct === "EXPLAIN" &&
      kind === "BOTH" &&
      /\bwhat is (?:a )?business day\b/.test(understanding.normalizedText)
    ) {
      return this.direct(
        this.knowledge.businessDayDefinitionAnswer(),
        "grounded_business_day_definition",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "EXECUTE") {
      return this.direct(
        this.knowledge.businessDayExecutionBoundary(
          kind,
          this.role(input.user),
        ),
        `business_day_${kind.toLowerCase()}_execution_boundary`,
        understanding,
        input,
        metadata,
      );
    }

    return this.direct(
      this.knowledge.businessDayAnswer(kind, this.role(input.user)),
      `grounded_business_day_${kind.toLowerCase()}`,
      understanding,
      input,
      metadata,
    );
  }

  private billPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const text = understanding.normalizedText;

    if (
      /\b(provisional bill|provisional invoice|temporary bill|estimate bill)\b/.test(
        text,
      )
    ) {
      return this.direct(
        this.knowledge.provisionalBillAnswer(this.role(input.user)),
        "grounded_provisional_bill_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (
      /\b(final billing|final bill|settle bill|complete bill|finalize bill|finalise bill)\b/.test(
        text,
      )
    ) {
      return this.direct(
        this.knowledge.finalBillingAnswer(this.role(input.user)),
        "grounded_final_billing_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.billCheckingAnswer(
          understanding.dateReference,
          this.role(input.user),
        ),
        "grounded_bill_checking_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to do with bills?",
        [
          "Show today’s bills",
          "Show yesterday’s bills",
          "Find a specific bill",
          "Explain Bill Archive",
        ],
        "bill_intent_clarification",
        understanding,
        input,
        metadata,
        {
          type: "BILL_INTENT",
          domain: "BILLS",
          speechAct: "SHOW",
          missingEntities: ["DATE_REFERENCE", "SPEECH_ACT"],
        },
      );
    }

    const singularSpecificSearch =
      understanding.hasSpecificIdentifier ||
      (/\b(find|search|locate|reprint|open)\b/.test(
        understanding.normalizedText,
      ) &&
        /\b(bill|invoice)\b/.test(understanding.normalizedText) &&
        !/\b(bills|invoices|all|list|count|how many)\b/.test(
          understanding.normalizedText,
        ));

    if (singularSpecificSearch) {
      return this.run(
        "bill_search",
        "bill_search",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "bill_summary",
      "bill_summary",
      understanding,
      input,
      metadata,
    );
  }

  private inventoryPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const text = understanding.normalizedText;
    const lowStockIntent =
      /\b(low stock|low stocks|zero stock|out of stock|reorder)\b/.test(text);

    if (lowStockIntent && this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.lowStockCheckingAnswer(this.role(input.user)),
        "grounded_low_stock_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (lowStockIntent && understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to do with low stock?",
        ["Show current low-stock items", "Explain how to check low stock"],
        "low_stock_intent_clarification",
        understanding,
        input,
        metadata,
        {
          type: "STOCK_INTENT",
          domain: "INVENTORY",
          speechAct: null,
          entity: "low_stock",
          normalizedEntity: "low stock",
          missingEntities: ["SPEECH_ACT"],
        },
      );
    }

    if (lowStockIntent) {
      return this.run("low_stock", "low_stock", understanding, input, metadata);
    }

    if (
      input.entities.inventoryItemResolution === "AMBIGUOUS" &&
      input.entities.inventoryItemCandidates?.length &&
      !this.isGuidanceAct(understanding.speechAct)
    ) {
      return this.clarification(
        "I found more than one inventory item that may match. Which item do you mean?",
        input.entities.inventoryItemCandidates.map(
          (candidate) => `Check ${candidate} stock`,
        ),
        "inventory_item_ambiguity",
        understanding,
        input,
        metadata,
        {
          type: "STOCK_INTENT",
          domain: "INVENTORY",
          speechAct: "SHOW",
          entity: "inventory_item",
          normalizedEntity: "stock",
          missingEntities: ["IDENTIFIER"],
        },
      );
    }

    if (
      input.entities.inventoryItemName &&
      !this.isGuidanceAct(understanding.speechAct)
    ) {
      return this.run(
        "inventory_item_lookup",
        "inventory_item_lookup",
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("inventory", this.role(input.user)),
        "grounded_inventory_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check in Inventory?",
        [
          "Show inventory summary",
          "Show low-stock items",
          "Check one inventory item",
          "Explain Inventory",
        ],
        "inventory_intent_clarification",
        understanding,
        input,
        metadata,
        {
          type: "STOCK_INTENT",
          domain: "INVENTORY",
          speechAct: "SHOW",
          missingEntities: ["SPEECH_ACT"],
        },
      );
    }

    return this.run(
      "inventory_summary",
      "inventory_summary",
      understanding,
      input,
      metadata,
    );
  }

  private salesPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    if (
      understanding.speechAct === "ANALYZE" ||
      understanding.speechAct === "COMPARE"
    ) {
      return this.run(
        "business_reasoning",
        "business_reasoning",
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.salesExplanationAnswer(),
        "grounded_sales_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to know about sales?",
        [
          "Show today’s sales",
          "Compare sales",
          "Show top-selling items",
          "Analyze how to improve sales",
        ],
        "sales_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    if (
      /\b(top|most sold|best selling|highest selling)\b/.test(
        understanding.normalizedText,
      )
    ) {
      return this.run(
        "top_selling_items",
        "top_selling_items",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "sales_summary",
      "sales_summary",
      understanding,
      input,
      metadata,
    );
  }

  private orderPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const text = understanding.normalizedText;

    if (
      /\b(take order|taking order|create order|new order|place order|start order)\b/.test(
        text,
      )
    ) {
      return this.direct(
        this.knowledge.orderTakingAnswer(this.role(input.user)),
        "grounded_order_taking_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (
      /\b(kot|bot|kitchen order|bar order)\b/.test(text) &&
      this.isGuidanceAct(understanding.speechAct)
    ) {
      const kind =
        /\b(kot|kitchen order)\b/.test(text) && /\b(bot|bar order)\b/.test(text)
          ? "BOTH"
          : /\b(kot|kitchen order)\b/.test(text)
            ? "KOT"
            : "BOT";
      return this.direct(
        this.knowledge.kotBotAnswer(kind),
        `grounded_${kind.toLowerCase()}_workflow`,
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("orders", this.role(input.user)),
        "grounded_orders_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check about orders?",
        [
          "Show active orders",
          "Show take-away orders",
          "Check an order for a table",
          "Explain the Orders page",
        ],
        "order_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    if (input.entities.tableName || understanding.hasSpecificIdentifier) {
      return this.run(
        "order_lookup",
        "order_lookup",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "order_summary",
      "order_summary",
      understanding,
      input,
      metadata,
    );
  }

  private tablePlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const text = understanding.normalizedText;
    const addTableIntent =
      /\b(add|create|new|insert|setup|set up)\b.*\btable|\btable\b.*\b(add|create|new|insert|setup|set up)\b/.test(
        text,
      );
    const addAreaIntent =
      /\b(add|create|new|setup|set up)\b.*\b(area|floor)|\b(area|floor)\b.*\b(add|create|new|setup|set up)\b/.test(
        text,
      );
    const areaIntent =
      Boolean(input.entities.areaName) ||
      /\b(area|areas|floor area|floor areas|floors)\b/.test(text);

    if (this.isGuidanceAct(understanding.speechAct) && addAreaIntent) {
      return this.direct(
        this.knowledge.addAreaAnswer(this.role(input.user)),
        "grounded_add_area_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct) && addTableIntent) {
      return this.direct(
        this.knowledge.addTableAnswer(this.role(input.user)),
        "grounded_add_table_workflow",
        understanding,
        input,
        metadata,
      );
    }

    if (
      understanding.speechAct === "COUNT" &&
      /\b(items?|things?|objects?)\b.*\b(add|table page|tables page)\b/.test(
        text,
      )
    ) {
      return this.clarification(
        "Do you want to know how many tables are configured, or which items can be added in the layout editor?",
        [
          "Show configured table count",
          "Explain items available in the layout editor",
        ],
        "table_setup_count_clarification",
        understanding,
        input,
        metadata,
        {
          type: "TABLE_INTENT",
          domain: "TABLES",
          speechAct: null,
          missingEntities: ["SPEECH_ACT", "RESULT_SCOPE"],
        },
      );
    }

    if (areaIntent && understanding.speechAct === "COMPARE") {
      return this.run(
        "floor_area_comparison",
        "floor_area_comparison",
        understanding,
        input,
        metadata,
      );
    }

    if (
      areaIntent &&
      !this.isGuidanceAct(understanding.speechAct) &&
      understanding.speechAct !== "UNKNOWN"
    ) {
      return this.run(
        "floor_area_summary",
        "floor_area_summary",
        understanding,
        input,
        metadata,
      );
    }

    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("tables", this.role(input.user)),
        "grounded_tables_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (input.entities.tableName || understanding.hasSpecificIdentifier) {
      return this.run(
        "table_detail",
        "table_detail",
        understanding,
        input,
        metadata,
      );
    }

    if (/\b(free|available|occupied|billed|reserved)\b/.test(text)) {
      return this.run(
        "table_filter_summary",
        "table_filter_summary",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check about tables?",
        [
          "Show table status",
          "Show floor areas",
          "Show free tables",
          "Explain the Tables page",
        ],
        "table_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "table_status",
      "table_status",
      understanding,
      input,
      metadata,
    );
  }

  private paymentPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("payments", this.role(input.user)),
        "grounded_payments_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check in Payments?",
        [
          "Show today’s cash summary",
          "Show yesterday’s cash summary",
          "Check payment status for a table",
          "Explain Payments",
        ],
        "payment_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    if (
      input.entities.tableName &&
      /\b(paid|payment status|balance|remaining)\b/.test(
        understanding.normalizedText,
      )
    ) {
      return this.run(
        "payment_status_lookup",
        "payment_status_lookup",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "cash_summary",
      "cash_summary",
      understanding,
      input,
      metadata,
    );
  }

  private ledgerPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("ledger", this.role(input.user)),
        "grounded_ledger_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check in Ledger?",
        [
          "Show ledger accounts",
          "Show accounts with remaining balance",
          "Show highest credit account",
          "Explain Ledger",
        ],
        "ledger_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    if (
      /\b(credit|due|remaining balance|highest balance|receivable|payable)\b/.test(
        understanding.normalizedText,
      )
    ) {
      return this.run(
        "ledger_due_summary",
        "ledger_due_summary",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "ledger_summary",
      "ledger_summary",
      understanding,
      input,
      metadata,
    );
  }

  private menuPlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    if (this.isGuidanceAct(understanding.speechAct)) {
      return this.direct(
        this.knowledge.moduleAnswer("menu", this.role(input.user)),
        "grounded_menu_explanation",
        understanding,
        input,
        metadata,
      );
    }

    if (understanding.speechAct === "UNKNOWN") {
      return this.clarification(
        "What would you like to check in Menu?",
        ["Show menu summary", "Show menu categories", "Explain the Menu page"],
        "menu_intent_clarification",
        understanding,
        input,
        metadata,
      );
    }

    if (
      /\b(category|categories|department|departments)\b/.test(
        understanding.normalizedText,
      )
    ) {
      return this.run(
        "menu_category_summary",
        "menu_category_summary",
        understanding,
        input,
        metadata,
      );
    }

    return this.run(
      "menu_summary",
      "menu_summary",
      understanding,
      input,
      metadata,
    );
  }

  private modulePlan(
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    const moduleKey =
      understanding.explicitModuleKey ||
      this.domainModuleKey(understanding.domain);

    if (
      this.isGuidanceAct(understanding.speechAct) ||
      understanding.speechAct === "UNKNOWN"
    ) {
      return this.direct(
        this.knowledge.moduleAnswer(moduleKey, this.role(input.user)),
        `grounded_${moduleKey.replace(/-/g, "_")}_explanation`,
        understanding,
        input,
        metadata,
      );
    }

    return this.clarification(
      `What would you like to do in ${this.moduleLabel(moduleKey)}?`,
      [
        `Explain ${this.moduleLabel(moduleKey)}`,
        "Show available read-only information",
      ],
      `${moduleKey.replace(/-/g, "_")}_intent_clarification`,
      understanding,
      input,
      metadata,
    );
  }

  private run(
    tool: AiRuntimeToolName,
    reason: string,
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    return {
      action: "RUN_TOOL",
      tool,
      mode: "BUSINESS_DATA",
      reason,
      confidence: Math.max(0.9, understanding.confidence),
      entities: input.entities,
      statePatch: this.statePatch(understanding, reason, input),
      metadata: {
        ...metadata,
        effectiveMessage: this.effectiveMessage(
          input.message,
          understanding,
          input.state,
        ),
      },
    };
  }

  private direct(
    answer: string,
    reason: string,
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    return {
      action: "DIRECT_ANSWER",
      tool: "none",
      mode: "HELP",
      reason,
      confidence: Math.max(0.92, understanding.confidence),
      answer,
      entities: input.entities,
      statePatch: this.statePatch(understanding, reason, input),
      metadata,
    };
  }

  private clarification(
    question: string,
    options: string[],
    reason: string,
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
    pending?: Partial<AiPendingClarification>,
  ): AiRuntimePlan {
    return {
      action: "ASK_CLARIFICATION",
      tool: "none",
      mode: "HELP",
      reason,
      confidence: Math.max(0.88, understanding.confidence),
      clarification: [
        question,
        "",
        ...options.map((option, index) => `${index + 1}. ${option}`),
      ].join("\n"),
      options,
      entities: input.entities,
      statePatch: {
        ...this.statePatch(understanding, reason, input),
        pendingClarification: {
          type: pending?.type || "GENERAL_CHOICE",
          domain: pending?.domain ?? understanding.domain,
          speechAct: pending?.speechAct ?? understanding.speechAct,
          dateReference:
            pending?.dateReference ?? understanding.dateReference ?? null,
          missingEntities: pending?.missingEntities || [],
          sourceReason: pending?.sourceReason || reason,
          entity: pending?.entity,
          normalizedEntity: pending?.normalizedEntity,
          options,
          question,
          createdAt: new Date().toISOString(),
        },
      },
      metadata,
    };
  }

  private statePatch(
    understanding: AiUnderstanding,
    reason: string,
    input: AiUnifiedUnderstandingInput,
  ): Partial<AiRuntimeState> {
    return {
      lastSpeechAct: understanding.speechAct,
      lastDomain: understanding.domain,
      lastDateReference:
        understanding.dateReference || input.state.lastDateReference || null,
      lastIntent: reason,
      lastModule:
        input.entities.moduleName ||
        this.moduleLabel(this.domainModuleKey(understanding.domain)) ||
        input.state.lastModule ||
        null,
      lastConversationTopic: understanding.domain.toLowerCase(),
      lastUserMessage: input.originalMessage,
      pendingClarification: null,
    };
  }

  private effectiveMessage(
    message: string,
    understanding: AiUnderstanding,
    state: AiRuntimeState,
  ) {
    const inheritedDate =
      understanding.isFollowUp &&
      understanding.dateReference &&
      !String(message || "")
        .toLowerCase()
        .includes(understanding.dateReference.toLowerCase());
    if (!inheritedDate) return message;
    return `${message} ${understanding.dateReference}`.trim();
  }

  private enrichWithResolvedEntities(
    understanding: AiUnderstanding,
    entities: AiResolvedEntities,
  ): AiUnderstanding {
    if (understanding.domain !== "UNKNOWN") return understanding;
    if (entities.tableName)
      return {
        ...understanding,
        domain: "TABLES",
        confidence: Math.max(understanding.confidence, 0.9),
      };
    if (entities.inventoryItemName)
      return {
        ...understanding,
        domain: "INVENTORY",
        confidence: Math.max(understanding.confidence, 0.88),
      };
    if (entities.moduleKey) {
      const domain = this.moduleDomain(entities.moduleKey);
      if (domain)
        return {
          ...understanding,
          domain,
          explicitModuleKey: entities.moduleKey,
          confidence: Math.max(understanding.confidence, 0.9),
        };
    }
    return understanding;
  }

  private metadata(
    input: AiUnifiedUnderstandingInput,
    understanding: AiUnderstanding,
    reference: AiConversationReferenceResolution,
  ): Record<string, unknown> {
    return {
      unifiedUnderstanding: {
        version: "v3.1",
        originalMessage: input.originalMessage,
        normalizedMessage: understanding.normalizedText,
        effectiveMessage: reference.effectiveMessage,
        corrections: input.corrections || [],
        speechAct: understanding.speechAct,
        domain: understanding.domain,
        confidence: understanding.confidence,
        dateReference: understanding.dateReference,
        wantsList: understanding.wantsList,
        hasSpecificIdentifier: understanding.hasSpecificIdentifier,
        isFollowUp: understanding.isFollowUp,
        isCorrection: understanding.isCorrection,
        isElliptical: understanding.isElliptical,
        referenceSource: reference.referenceSource,
        resolvedPendingClarification: reference.resolvedPendingClarification,
        correctionApplied: reference.correctionApplied,
        correctionText: reference.correctionText,
      },
    };
  }

  private isClarificationHelpMessage(textValue: string) {
    const text = String(textValue || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return /^(?:i )?(?:need|want|give me|show me|tell me)?\s*(?:more|additional|further)\s+(?:information|details|help)(?: please)?$/.test(
      text,
    );
  }

  private repeatPendingClarification(
    pending: AiPendingClarification,
    understanding: AiUnderstanding,
    input: AiUnifiedUnderstandingInput,
    metadata: Record<string, unknown>,
  ) {
    const question =
      pending.question || "Please choose one of the available options.";
    const options = pending.options?.length
      ? pending.options
      : ["Explain the options", "Cancel this request"];

    const repeatedUnderstanding: AiUnderstanding = {
      ...understanding,
      domain: pending.domain || understanding.domain,
      speechAct: "UNKNOWN",
      confidence: Math.max(understanding.confidence, 0.95),
    };
    const repeatedMetadata = {
      ...metadata,
      unifiedUnderstanding: {
        ...((metadata.unifiedUnderstanding as Record<string, unknown>) || {}),
        speechAct: "UNKNOWN",
        domain: repeatedUnderstanding.domain,
      },
    };

    return this.clarification(
      question,
      options,
      "repeat_pending_clarification",
      repeatedUnderstanding,
      input,
      repeatedMetadata,
      pending,
    );
  }

  private isGuidanceAct(speechAct: AiAgentSpeechAct) {
    return (
      speechAct === "HOW_TO" ||
      speechAct === "EXPLAIN" ||
      speechAct === "NAVIGATE"
    );
  }

  private isAmbiguousDateQuestion(understanding: AiUnderstanding) {
    if (!understanding.hasDateExpression || understanding.domain !== "UNKNOWN")
      return false;
    return /\b(what happened|show me|tell me|check that date|check this date|what was there)\b/.test(
      understanding.normalizedText,
    );
  }

  private businessDayKind(text: string): "DAY_IN" | "DAY_OUT" | "BOTH" {
    const dayIn =
      /\b(day in|dayin|open new day|start new day|start the day|start day|open business day|start business day)\b/.test(
        text,
      );
    const dayOut =
      /\b(day out|dayout|close day|close the day|end day|end the day|finish day|finish the day|close business day|end business day|finish business day)\b/.test(
        text,
      );
    if (dayIn && !dayOut) return "DAY_IN";
    if (dayOut && !dayIn) return "DAY_OUT";
    return "BOTH";
  }

  private domainModuleKey(domain: AiAgentDomain) {
    const keys: Partial<Record<AiAgentDomain, string>> = {
      BUSINESS_DAY: "operations",
      BILLS: "bill-archive",
      PAYMENTS: "payments",
      ORDERS: "orders",
      TABLES: "tables",
      INVENTORY: "inventory",
      MENU: "menu",
      LEDGER: "ledger",
      REPORTS: "reports",
      POS: "pos",
      IRD: "ird",
      SETTINGS: "settings",
      SALES: "reports",
      CURRENT_PAGE: "",
      GENERAL_HELP: "",
      UNKNOWN: "",
    };
    return keys[domain] || "";
  }

  private moduleDomain(moduleKey: string): AiAgentDomain | null {
    const domains: Record<string, AiAgentDomain> = {
      operations: "BUSINESS_DAY",
      "bill-archive": "BILLS",
      payments: "PAYMENTS",
      orders: "ORDERS",
      tables: "TABLES",
      inventory: "INVENTORY",
      menu: "MENU",
      ledger: "LEDGER",
      reports: "REPORTS",
      pos: "POS",
      ird: "IRD",
      settings: "SETTINGS",
    };
    return domains[String(moduleKey || "").toLowerCase()] || null;
  }

  private moduleLabel(moduleKey: string) {
    const labels: Record<string, string> = {
      operations: "Operations",
      "bill-archive": "Bill Archive",
      payments: "Payments",
      orders: "Orders",
      tables: "Tables",
      inventory: "Inventory",
      menu: "Menu",
      ledger: "Ledger",
      reports: "Reports",
      pos: "POS",
      ird: "IRD",
      settings: "Settings",
    };
    return labels[moduleKey] || "";
  }

  private role(user: SoftzenoAiUser) {
    return String(user.role || "USER").toUpperCase();
  }
}
