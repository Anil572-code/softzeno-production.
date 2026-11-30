import { Injectable } from "@nestjs/common";
import type { AiRuntimeState } from "./ai-runtime-types";
import type { AiUnderstanding } from "./ai-understanding-engine";
import type {
  AiBusinessQuery,
  AiBusinessQueryDomain,
  AiBusinessQueryOperation,
} from "./ai-reasoning-types";

export type AiBusinessQueryCompilerInput = {
  message: string;
  understanding: AiUnderstanding;
  state: AiRuntimeState;
};

@Injectable()
export class AiBusinessQueryCompilerService {
  compile(input: AiBusinessQueryCompilerInput): AiBusinessQuery | null {
    const text = input.understanding.normalizedText;
    const speechAct = input.understanding.speechAct;
    const temporalRecordQuery =
      /\b(first|earliest|oldest|latest|most recent|last)\b.*\b(order|item sold|bill|invoice)\b/.test(
        text,
      );

    if (
      speechAct === "FIND" ||
      input.understanding.hasSpecificIdentifier ||
      ["HOW_TO", "NAVIGATE", "EXECUTE"].includes(speechAct) ||
      (speechAct === "EXPLAIN" && !temporalRecordQuery)
    ) {
      return null;
    }

    const previous = this.previousQuery(input.state);
    const domain = this.resolveDomain(text, input.understanding.domain);
    if (!domain) return null;

    if (!this.hasBusinessQuerySignal(text, domain, speechAct, previous)) {
      return null;
    }

    const operation = this.resolveOperation(text, speechAct, domain);
    const currentDate = input.understanding.dateReference || null;
    const canInherit = Boolean(
      input.understanding.isFollowUp && previous && previous.domain === domain,
    );
    const dateOnlyFollowUp = Boolean(
      canInherit &&
      input.understanding.hasExplicitDateReference &&
      !input.understanding.hasExplicitDomain &&
      !input.understanding.hasExplicitSpeechAct,
    );

    const query: AiBusinessQuery = {
      domain,
      operation: dateOnlyFollowUp && previous ? previous.operation : operation,
      filters: {
        dateReference:
          currentDate ||
          (canInherit && previous
            ? previous.filters.dateReference || null
            : null),
        statuses: this.resolveStatuses(text, domain),
        accountType: this.resolveAccountType(text),
        corrected: domain === "BILLS" && this.isCorrectedBillRequest(text),
        metric: this.resolveFiscalMetric(text),
      },
      sort: this.resolveSort(text, domain),
      limit: this.resolveLimit(text, operation),
      requestedFields: this.resolveRequestedFields(text),
      sourceText: text,
      confidence: input.understanding.confidence,
    };

    if (canInherit && previous) {
      query.filters.statuses = query.filters.statuses?.length
        ? query.filters.statuses
        : previous.filters.statuses;
      query.filters.accountType =
        query.filters.accountType || previous.filters.accountType;
      query.filters.corrected =
        query.filters.corrected || previous.filters.corrected;
      query.filters.metric = query.filters.metric || previous.filters.metric;
      query.sort = query.sort || previous.sort;
    }

    this.applyDefaults(query, text);
    return query;
  }

  private resolveDomain(
    text: string,
    detectedDomain: string,
  ): AiBusinessQueryDomain | null {
    if (/\b(first|earliest|oldest|latest|last)\b.*\bitem sold\b/.test(text)) {
      return "ORDER_ITEMS";
    }
    if (/\b(customer|supplier) accounts?\b/.test(text)) return "LEDGER";
    if (
      /\b(vat|taxable sales|non taxable sales|fiscal invoices?)\b/.test(text)
    ) {
      return "IRD";
    }
    if (detectedDomain === "ORDERS") return "ORDERS";
    if (detectedDomain === "BILLS") return "BILLS";
    if (detectedDomain === "LEDGER") return "LEDGER";
    if (detectedDomain === "IRD") return "IRD";
    return null;
  }

  private resolveOperation(
    text: string,
    speechAct: string,
    domain: AiBusinessQueryDomain,
  ): AiBusinessQueryOperation {
    if (speechAct === "COUNT" || /\bhow many\b/.test(text)) return "COUNT";
    if (/\b(first|earliest|oldest|latest|most recent|last)\b/.test(text)) {
      return "DETAIL";
    }
    if (speechAct === "COMPARE") return "COMPARE";
    if (speechAct === "ANALYZE") return "ANALYZE";
    if (/\b(show|list|display|give me|all|which)\b/.test(text)) return "LIST";
    if (domain === "IRD") return "SUMMARY";
    return "SUMMARY";
  }

  private resolveStatuses(text: string, domain: AiBusinessQueryDomain) {
    const statuses: string[] = [];
    if (domain === "ORDERS" || domain === "ORDER_ITEMS") {
      if (
        /\b(cancelled|canceled|cancellation|cancelled orders?)\b/.test(text)
      ) {
        statuses.push("CANCELLED");
      }
      if (/\bopen orders?\b/.test(text)) statuses.push("OPEN");
      if (/\bbilled orders?\b/.test(text)) statuses.push("BILLED");
      if (/\bsettled orders?\b/.test(text)) statuses.push("SETTLED");
      if (/\bcompleted orders?\b/.test(text)) statuses.push("COMPLETED");
      if (/\bsent to kitchen\b/.test(text)) statuses.push("SENT_TO_KITCHEN");
    }
    if (domain === "BILLS" && /\bvoided\b/.test(text)) {
      statuses.push("VOIDED");
    }
    return statuses.length ? statuses : undefined;
  }

  private resolveAccountType(text: string) {
    if (/\bcustomer accounts?\b/.test(text)) return "CUSTOMER" as const;
    if (/\bsupplier accounts?\b/.test(text)) return "SUPPLIER" as const;
    return null;
  }

  private resolveFiscalMetric(text: string) {
    if (/\bvat\b/.test(text)) return "VAT_COLLECTED" as const;
    if (/\bnon taxable sales\b/.test(text)) {
      return "NON_TAXABLE_SALES" as const;
    }
    if (/\btaxable sales\b/.test(text)) return "TAXABLE_SALES" as const;
    if (/\bfiscal invoices?\b/.test(text)) {
      return "FISCAL_INVOICE_COUNT" as const;
    }
    return null;
  }

  private resolveSort(
    text: string,
    domain: AiBusinessQueryDomain,
  ): AiBusinessQuery["sort"] {
    const field: "finalizedAt" | "createdAt" =
      domain === "BILLS" || domain === "IRD" ? "finalizedAt" : "createdAt";
    if (/\b(first|earliest|oldest)\b/.test(text)) {
      return { field, direction: "ASC" };
    }
    if (/\b(latest|most recent|last)\b/.test(text)) {
      return { field, direction: "DESC" };
    }
    if (domain === "LEDGER" && /\b(highest|largest|most due)\b/.test(text)) {
      return { field: "currentBalance", direction: "DESC" };
    }
    return undefined;
  }

  private resolveLimit(text: string, operation: AiBusinessQueryOperation) {
    const explicit = /\b(?:top|first|last)\s+(\d{1,2})\b/.exec(text);
    if (explicit) return Math.max(1, Math.min(50, Number(explicit[1])));
    if (operation === "DETAIL") return 1;
    if (operation === "LIST") return 20;
    return 1;
  }

  private resolveRequestedFields(text: string) {
    const fields: string[] = [];
    if (/\b(date|when)\b/.test(text)) fields.push("date");
    if (/\b(amount|total|value)\b/.test(text)) fields.push("amount");
    return fields;
  }

  private applyDefaults(query: AiBusinessQuery, text: string) {
    if (!query.filters.dateReference) {
      if (query.domain === "BILLS" || query.domain === "IRD") {
        query.filters.dateReference = "today";
      } else if (query.domain === "ORDER_ITEMS") {
        query.filters.dateReference = "all time";
      } else if (/\b(till now|until now|so far)\b/.test(text)) {
        query.filters.dateReference = "today so far";
      }
    }

    if (query.domain === "BILLS" && query.filters.corrected) {
      query.operation = query.operation === "COUNT" ? "COUNT" : "LIST";
    }
  }

  private isCorrectedBillRequest(text: string) {
    return /\b(corrected bills?|bill corrections?|credit notes?|sales returns?)\b/.test(
      text,
    );
  }

  private hasBusinessQuerySignal(
    text: string,
    domain: AiBusinessQueryDomain,
    speechAct: string,
    previous: AiBusinessQuery | null,
  ) {
    if (speechAct !== "UNKNOWN") return true;
    if (previous && this.isDateOnly(text)) return true;
    if (
      domain === "ORDERS" &&
      /\b(cancelled|canceled|first|latest|oldest)\b/.test(text)
    ) {
      return true;
    }
    if (domain === "ORDER_ITEMS") return true;
    if (
      domain === "BILLS" &&
      /\b(corrected|credit note|sales return)\b/.test(text)
    ) {
      return true;
    }
    if (domain === "LEDGER" && /\b(customer|supplier) accounts?\b/.test(text)) {
      return true;
    }
    if (domain === "IRD" && /\b(vat|taxable|fiscal invoice)\b/.test(text)) {
      return true;
    }
    return false;
  }

  private isDateOnly(text: string) {
    return /^(today|today so far|yesterday|all time|this week|previous week|this month|previous month|till now|until now|so far)$/.test(
      text,
    );
  }

  private previousQuery(state: AiRuntimeState) {
    const value = state.lastBusinessQuery;
    if (!value || typeof value !== "object") return null;
    return value as AiBusinessQuery;
  }
}
