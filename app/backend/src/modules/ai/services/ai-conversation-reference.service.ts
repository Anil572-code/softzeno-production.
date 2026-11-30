import { Injectable } from "@nestjs/common";
import {
  detectDateReference,
  detectDomain,
  detectSpeechAct,
  normalizeUnderstandingText,
  understandSoftzenoMessage,
  type AiReferenceSource,
  type AiUnderstanding,
} from "./ai-understanding-engine";
import type {
  AiAgentDomain,
  AiAgentSpeechAct,
  AiPendingClarification,
  AiRuntimeState,
} from "./ai-runtime-types";

export type AiConversationReferenceInput = {
  message: string;
  state: AiRuntimeState;
  detected: AiUnderstanding;
};

export type AiConversationReferenceResolution = {
  understanding: AiUnderstanding;
  effectiveMessage: string;
  referenceSource: AiReferenceSource;
  resolvedPendingClarification: boolean;
  correctionApplied: boolean;
  correctionText: string | null;
};

@Injectable()
export class AiConversationReferenceService {
  resolve(
    input: AiConversationReferenceInput,
  ): AiConversationReferenceResolution {
    const originalText = normalizeUnderstandingText(input.message);
    const correctionText = this.stripCorrectionPrefix(originalText);
    const correctionApplied = correctionText !== originalText;
    const pending = input.state.pendingClarification || null;

    let understanding = correctionApplied
      ? understandSoftzenoMessage({
          message: correctionText,
          state: input.state,
        })
      : { ...input.detected };

    let referenceSource: AiReferenceSource =
      understanding.referenceSource || "EXPLICIT";
    let resolvedPendingClarification = false;

    if (
      pending &&
      this.canResolvePending(correctionText, understanding, pending)
    ) {
      understanding = this.resolvePending(
        correctionText,
        understanding,
        input.state,
        pending,
      );
      referenceSource = "PENDING_CLARIFICATION";
      resolvedPendingClarification = true;
    } else {
      understanding = this.resolveConversationReference(
        correctionText,
        understanding,
        input.state,
        correctionApplied,
      );
      if (
        understanding.referenceSource === "CONVERSATION" ||
        correctionApplied
      ) {
        referenceSource = "CONVERSATION";
      }
    }

    const effectiveMessage = this.buildEffectiveMessage(
      correctionText,
      understanding,
      input.state,
      resolvedPendingClarification,
    );

    const effectiveNormalizedText =
      normalizeUnderstandingText(effectiveMessage);

    return {
      understanding: {
        ...understanding,
        normalizedText: effectiveNormalizedText,
        wantsList:
          understanding.wantsList ||
          /\b(show|list|display|give me|view|see|all|every|records?|names?|which)\b/.test(
            effectiveNormalizedText,
          ),
        isCorrection: correctionApplied || understanding.isCorrection,
        resolvedPendingClarification,
        referenceSource,
      },
      effectiveMessage,
      referenceSource,
      resolvedPendingClarification,
      correctionApplied,
      correctionText: correctionApplied ? correctionText : null,
    };
  }

  private resolvePending(
    text: string,
    understanding: AiUnderstanding,
    state: AiRuntimeState,
    pending: AiPendingClarification,
  ): AiUnderstanding {
    const optionResolution = this.resolveOption(text, pending);
    const explicitDomain = understanding.hasExplicitDomain
      ? understanding.domain
      : null;
    const domain =
      explicitDomain ||
      optionResolution.domain ||
      this.normalizeDomain(pending.domain) ||
      this.normalizeDomain(state.lastDomain) ||
      "UNKNOWN";

    const speechAct =
      (understanding.hasExplicitSpeechAct ? understanding.speechAct : null) ||
      optionResolution.speechAct ||
      this.normalizeSpeechAct(pending.speechAct) ||
      this.defaultSpeechAct(domain, text);

    const dateReference =
      (understanding.hasExplicitDateReference
        ? understanding.dateReference
        : null) ||
      optionResolution.dateReference ||
      pending.dateReference ||
      detectDateReference(text) ||
      state.lastDateReference ||
      null;

    return {
      ...understanding,
      domain,
      speechAct,
      dateReference,
      hasDateExpression:
        understanding.hasDateExpression || Boolean(dateReference),
      confidence: Math.max(understanding.confidence, 0.94),
      isFollowUp: true,
      isElliptical: true,
      resolvedPendingClarification: true,
      referenceSource: "PENDING_CLARIFICATION",
    };
  }

  private resolveConversationReference(
    text: string,
    understanding: AiUnderstanding,
    state: AiRuntimeState,
    correctionApplied: boolean,
  ): AiUnderstanding {
    const genericReference = this.isGenericReference(text);
    const lastDomain =
      this.normalizeDomain(state.lastResultDomain) ||
      this.normalizeDomain(state.lastDomain);

    let domain = understanding.domain;
    if (
      !understanding.hasExplicitDomain &&
      lastDomain &&
      (genericReference || correctionApplied || understanding.isFollowUp)
    ) {
      domain = lastDomain;
    }

    let speechAct = understanding.speechAct;
    if (
      speechAct === "UNKNOWN" &&
      (genericReference || correctionApplied || understanding.isFollowUp)
    ) {
      speechAct =
        this.inferSpeechAct(text) ||
        this.normalizeSpeechAct(state.lastResultSpeechAct) ||
        this.normalizeSpeechAct(state.lastSpeechAct) ||
        "SHOW";
    }

    let dateReference = understanding.dateReference;
    const ownDate = detectDateReference(text);
    const stateDomain =
      this.normalizeDomain(state.lastResultDomain) ||
      this.normalizeDomain(state.lastDomain);
    const canInheritDate =
      !understanding.hasExplicitDomain ||
      Boolean(stateDomain && understanding.domain === stateDomain);
    if (ownDate) {
      dateReference = ownDate;
    } else if (
      canInheritDate &&
      (genericReference || correctionApplied || understanding.isFollowUp) &&
      (state.lastResultDateReference || state.lastDateReference)
    ) {
      dateReference =
        state.lastResultDateReference || state.lastDateReference || null;
    } else if (!canInheritDate) {
      dateReference = null;
    }

    const usedConversation =
      domain !== understanding.domain ||
      speechAct !== understanding.speechAct ||
      dateReference !== understanding.dateReference;

    return {
      ...understanding,
      domain,
      speechAct,
      dateReference,
      hasDateExpression: understanding.hasDateExpression || Boolean(ownDate),
      confidence: usedConversation
        ? Math.max(understanding.confidence, 0.9)
        : understanding.confidence,
      isFollowUp: understanding.isFollowUp || usedConversation,
      isElliptical: understanding.isElliptical || genericReference,
      referenceSource: usedConversation ? "CONVERSATION" : "EXPLICIT",
    };
  }

  private canResolvePending(
    text: string,
    understanding: AiUnderstanding,
    pending: AiPendingClarification,
  ) {
    if (!pending) return false;
    if (
      understanding.hasExplicitDomain ||
      understanding.hasExplicitDateReference
    )
      return true;
    if (understanding.hasExplicitSpeechAct) return true;
    if (/^\d+$/.test(text)) return true;
    if (this.isGenericReference(text)) return true;
    return this.resolveOption(text, pending).matched;
  }

  private resolveOption(text: string, pending: AiPendingClarification) {
    const normalized = normalizeUnderstandingText(text);
    const optionIndex = /^\d+$/.test(normalized) ? Number(normalized) - 1 : -1;
    const selected =
      optionIndex >= 0 && Array.isArray(pending.options)
        ? pending.options[optionIndex] || ""
        : "";
    const candidate = normalizeUnderstandingText(selected || normalized);

    let domain: AiAgentDomain | null = null;
    if (/\bsale|sales\b/.test(candidate)) domain = "SALES";
    else if (/\bbill|bills|invoice|invoices\b/.test(candidate))
      domain = "BILLS";
    else if (/\bcash|payment|payments\b/.test(candidate)) domain = "PAYMENTS";
    else if (/\border|orders\b/.test(candidate)) domain = "ORDERS";
    else if (/\blow stock|stock|inventory\b/.test(candidate))
      domain = "INVENTORY";
    else if (/\btable|tables\b/.test(candidate)) domain = "TABLES";

    let speechAct: AiAgentSpeechAct | null = null;
    if (/\b(explain|how to|guide|workflow)\b/.test(candidate))
      speechAct = "HOW_TO";
    else if (/\b(find|specific)\b/.test(candidate)) speechAct = "FIND";
    else if (/\b(compare)\b/.test(candidate)) speechAct = "COMPARE";
    else if (/\b(show|list|current|today|yesterday|all)\b/.test(candidate))
      speechAct = "SHOW";

    const dateReference = detectDateReference(candidate);

    return {
      matched: Boolean(selected || domain || speechAct || dateReference),
      domain,
      speechAct,
      dateReference,
    };
  }

  private defaultSpeechAct(
    domain: AiAgentDomain,
    text: string,
  ): AiAgentSpeechAct {
    const inferred = this.inferSpeechAct(text);
    if (inferred) return inferred;
    if (domain === "CURRENT_PAGE") return "EXPLAIN";
    return "SHOW";
  }

  private inferSpeechAct(text: string): AiAgentSpeechAct | null {
    const explicit = detectSpeechAct(text);
    if (explicit !== "UNKNOWN") return explicit;
    if (
      /\b(only|all|all of them|view all|see all|show all|the previous one)\b/.test(
        text,
      )
    )
      return "SHOW";
    if (
      /^(today|yesterday|all time|this week|last week|this month|last month)$/.test(
        text,
      )
    )
      return "SHOW";
    if (/^(yes|okay|ok|sure|please do|go ahead)$/.test(text)) return "SHOW";
    return null;
  }

  private isGenericReference(text: string) {
    return (
      /^(today|yesterday|all time|this week|last week|this month|last month)$/.test(
        text,
      ) ||
      /^(all|all of them|show all|view all|see all|only those|only low stock|the previous one|same date|same period)$/.test(
        text,
      ) ||
      /\b(i want to|i need to|can i|please)\s+(?:see|view|show|list)\s+(?:all|them|those)\b/.test(
        text,
      ) ||
      /^(what about|how about|and what about)\b/.test(text) ||
      /\b(those|them|it|same date|same period|previous result|previous one)\b/.test(
        text,
      )
    );
  }

  private stripCorrectionPrefix(text: string) {
    return text
      .replace(
        /^(?:no(?:pe)?(?:\s+i mean)?|actually(?:\s+i mean)?|instead|not that|i mean|i meant|sorry(?:\s+i mean)?)\s+/,
        "",
      )
      .trim();
  }

  private buildEffectiveMessage(
    text: string,
    understanding: AiUnderstanding,
    state: AiRuntimeState,
    resolvedPendingClarification: boolean,
  ) {
    const parts = [text];
    const normalized = normalizeUnderstandingText(text);

    const domainTerm = this.domainTerm(understanding.domain);
    if (
      domainTerm &&
      !this.hasDomainTerm(normalized, understanding.domain) &&
      (understanding.isFollowUp ||
        understanding.isCorrection ||
        resolvedPendingClarification)
    ) {
      parts.push(domainTerm);
    }

    if (
      understanding.dateReference &&
      !this.messageContainsDate(normalized, understanding.dateReference)
    ) {
      parts.push(understanding.dateReference);
    }

    const pendingEntity =
      resolvedPendingClarification &&
      state.pendingClarification?.normalizedEntity
        ? normalizeUnderstandingText(
            state.pendingClarification.normalizedEntity,
          )
        : "";

    if (pendingEntity && !normalized.includes(pendingEntity)) {
      parts.push(pendingEntity);
    }

    if (
      understanding.domain === "INVENTORY" &&
      understanding.speechAct === "SHOW" &&
      /\b(all|view all|see all|show all|list all)\b/.test(normalized) &&
      !/\b(low stock|low stocks|zero stock)\b/.test(
        `${normalized} ${pendingEntity}`,
      )
    ) {
      parts.push("show all stock");
    }

    if (
      understanding.domain === "BILLS" &&
      understanding.speechAct === "SHOW" &&
      understanding.dateReference === "all time"
    ) {
      parts.push("show all time bills");
    }

    if (
      understanding.domain === "BILLS" &&
      understanding.speechAct === "SHOW" &&
      !understanding.dateReference &&
      state.lastResultDateReference
    ) {
      parts.push(state.lastResultDateReference);
    }

    return Array.from(new Set(parts.filter(Boolean)))
      .join(" ")
      .trim();
  }

  private domainTerm(domain: AiAgentDomain) {
    const terms: Partial<Record<AiAgentDomain, string>> = {
      BUSINESS_DAY: "business day",
      BILLS: "bills",
      SALES: "sales",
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
      CURRENT_PAGE: "current page",
    };
    return terms[domain] || "";
  }

  private hasDomainTerm(text: string, domain: AiAgentDomain) {
    return detectDomain(text) === domain;
  }

  private messageContainsDate(text: string, dateReference: string) {
    const ownDate = detectDateReference(text);
    if (!ownDate) return false;
    return ownDate === dateReference;
  }

  private normalizeDomain(value: unknown): AiAgentDomain | null {
    const normalized = String(value || "").toUpperCase() as AiAgentDomain;
    const allowed = new Set<AiAgentDomain>([
      "BUSINESS_DAY",
      "BILLS",
      "SALES",
      "PAYMENTS",
      "ORDERS",
      "TABLES",
      "INVENTORY",
      "MENU",
      "LEDGER",
      "REPORTS",
      "POS",
      "IRD",
      "SETTINGS",
      "CURRENT_PAGE",
      "GENERAL_HELP",
    ]);
    return allowed.has(normalized) ? normalized : null;
  }

  private normalizeSpeechAct(value: unknown): AiAgentSpeechAct | null {
    const normalized = String(value || "").toUpperCase() as AiAgentSpeechAct;
    const allowed = new Set<AiAgentSpeechAct>([
      "EXPLAIN",
      "HOW_TO",
      "SHOW",
      "COUNT",
      "FIND",
      "COMPARE",
      "ANALYZE",
      "NAVIGATE",
      "EXECUTE",
    ]);
    return allowed.has(normalized) ? normalized : null;
  }
}
