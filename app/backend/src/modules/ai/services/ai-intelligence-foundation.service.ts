import { Injectable } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import { AiGroundedKnowledgeService } from "./ai-grounded-knowledge.service";
import type {
  AiResolvedEntities,
  AiRuntimePlan,
  AiRuntimeState,
  AiRuntimeToolName,
} from "./ai-runtime-types";

export type AiFoundationInput = {
  originalMessage: string;
  message: string;
  pageContext?: string;
  user: SoftzenoAiUser;
  state: AiRuntimeState;
  entities: AiResolvedEntities;
  corrections?: Array<{ from: string; to: string; reason: string }>;
};

@Injectable()
export class AiIntelligenceFoundationService {
  constructor(private readonly knowledge: AiGroundedKnowledgeService) {}

  plan(input: AiFoundationInput): AiRuntimePlan | null {
    const text = this.normalize(input.message);
    if (!text) return null;

    const metadata = {
      intelligenceFoundation: {
        version: "v1",
        originalMessage: input.originalMessage,
        normalizedMessage: text,
        corrections: input.corrections || [],
      },
    };

    if (this.isAmbiguousDateQuestion(text)) {
      return {
        action: "ASK_CLARIFICATION",
        tool: "none",
        mode: "HELP",
        reason: "ambiguous_date_intent",
        confidence: 0.98,
        clarification: [
          "What would you like to check for that date?",
          "",
          "1. Sales summary",
          "2. Bills",
          "3. Cash summary",
          "4. Orders",
        ].join("\n"),
        options: ["Sales summary", "Bills", "Cash summary", "Orders"],
        entities: input.entities,
        statePatch: {
          pendingClarification: {
            type: "GENERAL_CHOICE",
            options: ["Sales summary", "Bills", "Cash summary", "Orders"],
            question: "What would you like to check for that date?",
            createdAt: new Date().toISOString(),
          },
          lastIntent: "ambiguous_date_intent",
        },
        metadata,
      };
    }

    if (this.isCurrentPageQuestion(text)) {
      return this.direct(
        this.knowledge.pageAnswer(input.pageContext, this.role(input.user)),
        "grounded_page_explanation",
        input.entities,
        {
          lastIntent: "grounded_page_explanation",
          lastModule:
            input.entities.moduleName || input.state.lastModule || null,
          pendingClarification: null,
        },
        metadata,
      );
    }

    const businessDayIntent = this.businessDayIntent(text);
    if (businessDayIntent) {
      return this.direct(
        this.knowledge.businessDayAnswer(
          businessDayIntent,
          this.role(input.user),
        ),
        `grounded_business_day_${businessDayIntent.toLowerCase()}`,
        input.entities,
        {
          lastIntent: `business_day_${businessDayIntent.toLowerCase()}`,
          lastModule: "Operations",
          lastConversationTopic: "operations",
          pendingClarification: null,
        },
        metadata,
      );
    }

    if (this.isBusinessReasoningQuestion(text)) {
      return this.run(
        "business_reasoning",
        "business_reasoning",
        0.98,
        input,
        metadata,
      );
    }

    const billPlan = this.billPlan(text, input, metadata);
    if (billPlan) return billPlan;

    if (this.isSalesSummaryQuestion(text)) {
      return this.run("sales_summary", "sales_summary", 0.96, input, metadata);
    }

    return null;
  }

  private billPlan(
    text: string,
    input: AiFoundationInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan | null {
    if (!/\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text))
      return null;
    if (this.isDefinitionOrWorkflow(text)) return null;

    const hasSpecificIdentifier =
      /\b(invoice|bill)\s*(number|no|code)?\s*[#:-]?\s*[a-z0-9-]{3,}\b/.test(
        text,
      ) || /\b(customer|phone|pan|vat|table)\b/.test(text);
    const explicitlySearches =
      /\b(find|search|locate|reprint|copy|open)\b/.test(text);
    const aggregateOrDateRequest =
      this.hasDateExpression(text) ||
      /\b(show|list|check|view|see|all|every|total|count|number of|how many|summary|records?|till now|until now|up to now|so far|all time|lifetime|overall)\b/.test(
        text,
      );

    if (
      (explicitlySearches || hasSpecificIdentifier) &&
      !/\b(how many|count|summary|all|every)\b/.test(text)
    ) {
      return this.run("bill_search", "bill_search", 0.96, input, metadata);
    }

    if (aggregateOrDateRequest) {
      return this.run("bill_summary", "bill_summary", 0.98, input, metadata);
    }

    return {
      action: "ASK_CLARIFICATION",
      tool: "none",
      mode: "HELP",
      reason: "bill_intent_clarification",
      confidence: 0.9,
      clarification: [
        "What would you like to do with bills?",
        "",
        "1. Count or summarize bills",
        "2. List bills for a date",
        "3. Find one specific bill",
        "4. Explain Bill Archive",
      ].join("\n"),
      options: [
        "Count or summarize bills",
        "List bills for a date",
        "Find one specific bill",
        "Explain Bill Archive",
      ],
      entities: input.entities,
      statePatch: {
        pendingClarification: {
          type: "GENERAL_CHOICE",
          options: [
            "Count or summarize bills",
            "List bills for a date",
            "Find one specific bill",
            "Explain Bill Archive",
          ],
          question: "What would you like to do with bills?",
          createdAt: new Date().toISOString(),
        },
        lastIntent: "bill_intent_clarification",
      },
      metadata,
    };
  }

  private businessDayIntent(
    text: string,
  ): "DAY_IN" | "DAY_OUT" | "BOTH" | null {
    const dayIn =
      /\b(day in|dayin|open (the )?(a )?(business )?day|start (the )?(a )?(business|operating) day|begin (the )?(a )?(business|operating) day|start operations?)\b/.test(
        text,
      );
    const dayOut =
      /\b(day out|dayout|close (the )?(a )?(business )?day|end (the )?(a )?(business|operating) day|finish (the )?(a )?(business|operating) day|close operations?)\b/.test(
        text,
      );

    if (dayIn && dayOut) return "BOTH";
    if (dayIn) return "DAY_IN";
    if (dayOut) return "DAY_OUT";
    if (
      /\b(day in and day out|day in or day out|business day workflow|business day control)\b/.test(
        text,
      )
    )
      return "BOTH";
    return null;
  }

  private isCurrentPageQuestion(text: string) {
    return /\b(what is this page|what does this page do|explain this page|tell me about this page|where am i|what can i do here|what can we do here|how do i use this page)\b/.test(
      text,
    );
  }

  private isBusinessReasoningQuestion(text: string) {
    return (
      /\b(improve|increase|grow|boost|promote|promotion|recommend|suggest)\b.*\b(sale|sales|revenue|business)\b/.test(
        text,
      ) ||
      /\b(why|reason)\b.*\b(sale|sales|revenue)\b.*\b(down|lower|drop|decrease|slow)\b/.test(
        text,
      ) ||
      /\bwhat (can|should) we do\b.*\b(sale|sales|revenue)\b/.test(text)
    );
  }

  private isSalesSummaryQuestion(text: string) {
    if (this.isDefinitionOrWorkflow(text)) return false;
    return (
      /\b(sale|sales|revenue|earning|earnings|income)\b/.test(text) &&
      (this.hasDateExpression(text) ||
        /\b(show|check|view|total|summary|how much|amount|till now|until now|up to now|so far|all time)\b/.test(
          text,
        ))
    );
  }

  private isAmbiguousDateQuestion(text: string) {
    if (!this.hasDateExpression(text)) return false;
    if (
      /\b(sale|sales|revenue|bill|bills|invoice|invoices|cash|payment|payments|order|orders|stock|inventory|staff|table|tables|report|reports)\b/.test(
        text,
      )
    )
      return false;
    return /\b(what happened|show me|tell me|what was there|what is there|check that date|check this date)\b/.test(
      text,
    );
  }

  private hasDateExpression(text: string) {
    return (
      /\b(today|yesterday|this week|last week|previous week|this month|last month|previous month|all time|till now|until now|up to now|so far)\b/.test(
        text,
      ) ||
      /\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/.test(text) ||
      /\b\d{1,2}(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/.test(
        text,
      ) ||
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+20\d{2})?\b/.test(
        text,
      )
    );
  }

  private isDefinitionOrWorkflow(text: string) {
    return /\b(what is|what are|meaning|define|explain|tell me about|teach me|learn|how to|how do i|how can i|guide me|steps|process)\b/.test(
      text,
    );
  }

  private run(
    tool: AiRuntimeToolName,
    reason: string,
    confidence: number,
    input: AiFoundationInput,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    return {
      action: "RUN_TOOL",
      tool,
      mode: "BUSINESS_DATA",
      reason,
      confidence,
      entities: input.entities,
      statePatch: {
        lastTool: tool,
        lastIntent: reason,
        pendingClarification: null,
      },
      metadata,
    };
  }

  private direct(
    answer: string,
    reason: string,
    entities: AiResolvedEntities,
    statePatch: Partial<AiRuntimeState>,
    metadata: Record<string, unknown>,
  ): AiRuntimePlan {
    return {
      action: "DIRECT_ANSWER",
      tool: "none",
      mode: "HELP",
      reason,
      confidence: 0.99,
      answer,
      entities,
      statePatch,
      metadata,
    };
  }

  private role(user: SoftzenoAiUser) {
    return String(user.role || "USER").toUpperCase();
  }

  private normalize(message: string) {
    return String(message || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[–—]/g, "-")
      .replace(/[-_/]+/g, " ")
      .replace(/[^a-z0-9\s']+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
}
