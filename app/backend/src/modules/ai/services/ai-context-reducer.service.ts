import { Injectable } from "@nestjs/common";
import {
  AI_CONVERSATION_STATE_VERSION,
  type AiCanonicalDateRange,
  type AiCanonicalFilters,
  type AiCanonicalOperation,
  type AiCanonicalSort,
  type AiClarificationField,
  type AiContextProvenance,
  type AiContextReductionInput,
  type AiContextReductionResult,
  type AiConversationReferenceResolution,
  type AiConversationSemanticState,
  type AiCorrectionInstruction,
  type AiPendingSemanticClarification,
  type AiResolvedEntity,
  type AiSelectedRecord,
  type AiTrustedPageId,
  type AiTypedClarificationValue,
} from "./ai-canonical-plan.types";
import type { AiAgentDomain } from "./ai-runtime-types";
import { AiDateRangeResolverService } from "./ai-date-range-resolver.service";

const PAGE_DOMAIN: Readonly<Record<AiTrustedPageId, AiAgentDomain>> =
  Object.freeze({
    dashboard: "CURRENT_PAGE",
    orders: "ORDERS",
    tables: "TABLES",
    inventory: "INVENTORY",
    "bill-archive": "BILLS",
    payments: "PAYMENTS",
    ledger: "LEDGER",
    reports: "REPORTS",
    ird: "IRD",
    operations: "BUSINESS_DAY",
    pos: "POS",
    menu: "MENU",
    settings: "SETTINGS",
  });

const HISTORICAL_DATE_DOMAINS = new Set<AiAgentDomain>([
  "ORDERS",
  "BILLS",
  "PAYMENTS",
  "SALES",
  "REPORTS",
  "IRD",
]);

const SNAPSHOT_DOMAINS = new Set<AiAgentDomain>([
  "INVENTORY",
  "TABLES",
  "MENU",
  "SETTINGS",
  "POS",
  "BUSINESS_DAY",
]);

@Injectable()
export class AiContextReducerService {
  constructor(private readonly dateResolver: AiDateRangeResolverService) {}

  reduce(input: AiContextReductionInput): AiContextReductionResult {
    const previous = this.cloneState(input.previousState);
    const text = this.normalize(
      input.understanding.normalizedText || input.understanding.message,
    );
    const provenance: Record<string, AiContextProvenance> = {};
    const pageContext = input.trustedPageContext
      ? Object.freeze({ ...input.trustedPageContext })
      : previous.pageContext;

    if (input.trustedPageContext) {
      provenance.pageContext = input.trustedPageContext.provenance;
    } else if (previous.pageContext) {
      provenance.pageContext = "INHERITED_CONVERSATION";
    }

    const priorBusinessDomain = this.priorBusinessDomain(previous);
    const bareModifier = this.isBareModifier(text);
    const rawExplicitDomain =
      bareModifier && priorBusinessDomain !== "UNKNOWN"
        ? null
        : this.explicitDomain(input.understanding.domain, text);
    const isPageQuestion = this.isCurrentPageQuestion(text);
    const pageDomain = pageContext ? PAGE_DOMAIN[pageContext.pageId] : null;
    const inferredExplicitDomain = this.isContextualDomainMention(
      rawExplicitDomain,
      priorBusinessDomain,
      text,
    )
      ? null
      : rawExplicitDomain;
    const explicitDomain = isPageQuestion
      ? "CURRENT_PAGE"
      : inferredExplicitDomain;
    let currentDomain: AiAgentDomain =
      explicitDomain ||
      (priorBusinessDomain !== "UNKNOWN" ? priorBusinessDomain : null) ||
      (pageDomain && pageDomain !== "CURRENT_PAGE" ? pageDomain : null) ||
      "UNKNOWN";

    if (explicitDomain) {
      provenance.currentDomain = "EXPLICIT_CURRENT_TURN";
    } else if (priorBusinessDomain !== "UNKNOWN") {
      provenance.currentDomain = "INHERITED_CONVERSATION";
    } else if (pageDomain && pageDomain !== "CURRENT_PAGE") {
      provenance.currentDomain = pageContext?.provenance || "CLIENT_PAGE_HINT";
    } else {
      provenance.currentDomain = "DEFAULT";
    }

    const domainSwitch = Boolean(
      explicitDomain &&
      explicitDomain !== "CURRENT_PAGE" &&
      priorBusinessDomain !== "UNKNOWN" &&
      explicitDomain !== priorBusinessDomain,
    );
    const previousSummary = this.businessSummary(previous);
    const sameQueryTransfer = this.isSameQueryTransfer(
      text,
      explicitDomain,
      priorBusinessDomain,
    );
    let referenceResolution = this.emptyReferenceResolution(
      text,
      currentDomain,
    );

    let statuses = domainSwitch ? [] : [...previous.statuses];
    let orderTypes = domainSwitch ? [] : [...previous.orderTypes];
    let filters: AiCanonicalFilters = domainSwitch
      ? {}
      : this.cloneFilters(previous.filters);
    let sort: AiCanonicalSort[] = domainSwitch
      ? sameQueryTransfer
        ? this.remapSortForDomain(
            previousSummary?.sort || previous.sort,
            currentDomain,
          )
        : []
      : previous.sort.map((item) => ({ ...item }));
    let selectedRecord = domainSwitch
      ? null
      : this.cloneSelected(previous.selectedRecord);
    let entities = domainSwitch
      ? []
      : previous.entities.map((item) => ({ ...item }));
    let pendingClarification = domainSwitch
      ? null
      : this.clonePending(previous.pendingClarification);
    let limit =
      input.understanding.limit ??
      (sameQueryTransfer ? previousSummary?.limit ?? null : null);
    const corrections: AiCorrectionInstruction[] = [];

    if (sameQueryTransfer && previousSummary) {
      referenceResolution = this.referenceResolution({
        kind: "DOMAIN_TRANSFER",
        status: "RESOLVED",
        sourceText: text,
        targetDomain: currentDomain,
        publicReference: null,
        requestedPosition: null,
        resolvedPosition: null,
        resultSetSize: previousSummary.resultSet.length,
        reason: `Reused the previous ${previousSummary.operation} request in ${currentDomain}.`,
        provenance: "RESOLVED_REFERENCE",
      });
      provenance.referenceResolution = "RESOLVED_REFERENCE";
      if (limit !== null) provenance.limit = "RESOLVED_REFERENCE";
      if (sort.length) provenance.sort = "RESOLVED_REFERENCE";
    }

    if (input.understanding.statuses?.length) {
      statuses = this.uniqueUpper(input.understanding.statuses);
      provenance.statuses = "EXPLICIT_CURRENT_TURN";
    } else {
      const explicitStatuses = this.statusesFromText(text);
      if (explicitStatuses.length) {
        statuses = /\bcompare\b/.test(text)
          ? this.uniqueUpper([...statuses, ...explicitStatuses])
          : explicitStatuses;
        provenance.statuses = "EXPLICIT_CURRENT_TURN";
      } else if (statuses.length) {
        provenance.statuses = "INHERITED_CONVERSATION";
      }
    }

    if (input.understanding.orderTypes?.length) {
      orderTypes = this.uniqueUpper(input.understanding.orderTypes);
      provenance.orderTypes = "EXPLICIT_CURRENT_TURN";
    } else if (/\b(takeaway|take away|takeout|take out)\b/.test(text)) {
      orderTypes = ["TAKEAWAY"];
      provenance.orderTypes = "EXPLICIT_CURRENT_TURN";
    } else if (/\b(dine in|dine-in|table service)\b/.test(text)) {
      orderTypes = ["DINE_IN"];
      provenance.orderTypes = "EXPLICIT_CURRENT_TURN";
    } else if (orderTypes.length) {
      provenance.orderTypes = "INHERITED_CONVERSATION";
    }

    if (input.understanding.filters) {
      filters = {
        ...filters,
        ...this.cloneFilters(input.understanding.filters),
      };
      provenance.filters = "EXPLICIT_CURRENT_TURN";
    }
    if (/\bkitchen only\b|\bonly kitchen\b/.test(text)) {
      filters = { ...filters, section: "KITCHEN" };
      provenance["filters.section"] = "EXPLICIT_CURRENT_TURN";
    }
    if (/\bwith vat\b|\binclude vat\b/.test(text)) {
      filters = { ...filters, include: "VAT" };
      provenance["filters.include"] = "EXPLICIT_CURRENT_TURN";
    }
    if (/\bcorrected only\b|\bcorrected bills?\b/.test(text)) {
      filters = { ...filters, corrected: true };
      provenance["filters.corrected"] = "EXPLICIT_CURRENT_TURN";
    }
    if (/\b(credit note|sales return|latest return)\b/.test(text)) {
      filters = {
        ...filters,
        corrected: true,
        correctionType: /\bcredit note\b/.test(text)
          ? "CREDIT_NOTE"
          : "SALES_RETURN",
      };
      provenance["filters.corrected"] = "EXPLICIT_CURRENT_TURN";
    }
    if (Object.keys(filters).length && !provenance.filters) {
      provenance.filters = "INHERITED_CONVERSATION";
    }

    const correction = this.correctionFromText(text);
    const ordinalReference = this.ordinalReferenceFromText(text);
    const deferredSameTurnOrdinal = Boolean(
      ordinalReference && this.isDeferredSameTurnOrdinal(text),
    );
    const relativeReference = this.relativeReferenceFromText(text);
    const bareTemporalReference = this.bareTemporalReferenceFromText(text);
    const explicitEarliest =
      /\b(earliest|oldest)\b/.test(text) ||
      /\bfirst\s+(?:order|bill|invoice|record)\b/.test(text);
    const explicitLatest =
      /\b(latest|most recent)\s+(?:order|bill|invoice|record|return)\b/.test(
        text,
      ) ||
      /\blast\s+(?:order|bill|invoice|record|return)\b/.test(text);

    if (correction) {
      corrections.push(correction);
      sort = [
        {
          field: this.temporalSortField(currentDomain),
          direction: "DESC",
          provenance: "CORRECTION",
        },
      ];
      selectedRecord = selectedRecord
        ? {
            ...selectedRecord,
            selection: "LATEST",
            position: selectedRecord.position,
            provenance: "CORRECTION",
          }
        : null;
      referenceResolution = this.referenceResolution({
        kind: "CORRECTION",
        status: selectedRecord ? "RESOLVED" : "NONE",
        sourceText: text,
        targetDomain: currentDomain,
        publicReference: selectedRecord?.publicReference || null,
        requestedPosition: selectedRecord?.position || null,
        resolvedPosition: selectedRecord?.position || null,
        resultSetSize: previousSummary?.resultSet.length || 0,
        reason: "Applied an explicit correction to the prior temporal selection.",
        provenance: "CORRECTION",
      });
      provenance.sort = "CORRECTION";
      provenance.selectedRecord = "CORRECTION";
      provenance.referenceResolution = "CORRECTION";
    } else if (input.understanding.sort?.length) {
      sort = input.understanding.sort.map((item) => ({ ...item }));
      provenance.sort = "EXPLICIT_CURRENT_TURN";
    } else if (explicitEarliest) {
      sort = [
        {
          field: this.temporalSortField(currentDomain),
          direction: "ASC",
          provenance: "EXPLICIT_CURRENT_TURN",
        },
      ];
      selectedRecord =
        this.selectTemporalFromSummary(previousSummary, "EARLIEST") ||
        selectedRecord;
      provenance.sort = "EXPLICIT_CURRENT_TURN";
      if (selectedRecord) {
        provenance.selectedRecord = "RESOLVED_REFERENCE";
        referenceResolution = this.resolvedRecordReference(
          "TEMPORAL",
          text,
          currentDomain,
          selectedRecord,
          previousSummary?.resultSet.length || 0,
          "Resolved the earliest record from the active result set.",
        );
      }
    } else if (explicitLatest) {
      sort = [
        {
          field: this.temporalSortField(currentDomain),
          direction: "DESC",
          provenance: "EXPLICIT_CURRENT_TURN",
        },
      ];
      selectedRecord =
        this.selectTemporalFromSummary(previousSummary, "LATEST") ||
        selectedRecord;
      provenance.sort = "EXPLICIT_CURRENT_TURN";
      if (selectedRecord) {
        provenance.selectedRecord = "RESOLVED_REFERENCE";
        referenceResolution = this.resolvedRecordReference(
          "TEMPORAL",
          text,
          currentDomain,
          selectedRecord,
          previousSummary?.resultSet.length || 0,
          "Resolved the latest record from the active result set.",
        );
      }
    } else if (sort.length) {
      provenance.sort = sameQueryTransfer
        ? "RESOLVED_REFERENCE"
        : "INHERITED_CONVERSATION";
    }

    if (input.understanding.selectedRecord !== undefined) {
      selectedRecord = this.cloneSelected(
        input.understanding.selectedRecord || null,
      );
      provenance.selectedRecord = "EXPLICIT_CURRENT_TURN";
      if (selectedRecord) {
        referenceResolution = this.resolvedRecordReference(
          "SELECTED_RECORD",
          text,
          currentDomain,
          selectedRecord,
          previousSummary?.resultSet.length || 0,
          "Used the explicitly supplied selected record.",
          "EXPLICIT_CURRENT_TURN",
        );
      }
    }

    const singularReference =
      /\b(it|this one|that one|its|show it|open it)\b/.test(text);
    const pluralReference =
      /\b(them|those|those ones|show them|list them)\b/.test(text);

    if (ordinalReference) {
      const ordinalResult = this.selectOrdinalFromSummary(
        previousSummary,
        ordinalReference.position,
      );
      if (ordinalResult) {
        selectedRecord = ordinalResult;
        entities = this.mergeEntity(
          entities,
          this.entityFromRecord(ordinalResult, text),
        );
        provenance.selectedRecord = "RESOLVED_REFERENCE";
        provenance.entities = "RESOLVED_REFERENCE";
        referenceResolution = this.resolvedRecordReference(
          "ORDINAL",
          text,
          currentDomain,
          ordinalResult,
          previousSummary?.resultSet.length || 0,
          `Resolved displayed result position ${ordinalReference.position}.`,
        );
      } else if (deferredSameTurnOrdinal) {
        referenceResolution = this.referenceResolution({
          kind: "ORDINAL",
          status: "DEFERRED",
          sourceText: text,
          targetDomain: currentDomain,
          publicReference: null,
          requestedPosition: ordinalReference.position,
          resolvedPosition: null,
          resultSetSize: 0,
          reason:
            "Resolve the ordinal after completing the earlier evidence-producing obligation in the same turn.",
          provenance: "RESOLVED_REFERENCE",
        });
      } else {
        referenceResolution = this.referenceResolution({
          kind: "ORDINAL",
          status: previousSummary?.resultSet.length
            ? "OUT_OF_RANGE"
            : "CLARIFICATION_REQUIRED",
          sourceText: text,
          targetDomain: currentDomain,
          publicReference: null,
          requestedPosition: ordinalReference.position,
          resolvedPosition: null,
          resultSetSize: previousSummary?.resultSet.length || 0,
          reason: previousSummary?.resultSet.length
            ? "The requested position is outside the active result set."
            : "No active result set is available for the ordinal reference.",
          provenance: "RESOLVED_REFERENCE",
        });
      }
    } else if (relativeReference) {
      const relativeResult = this.selectRelativeFromSummary(
        previousSummary,
        previous.selectedRecord,
        relativeReference.delta,
      );
      if (relativeResult) {
        selectedRecord = relativeResult;
        entities = this.mergeEntity(
          entities,
          this.entityFromRecord(relativeResult, text),
        );
        provenance.selectedRecord = "RESOLVED_REFERENCE";
        provenance.entities = "RESOLVED_REFERENCE";
        referenceResolution = this.resolvedRecordReference(
          "RELATIVE",
          text,
          currentDomain,
          relativeResult,
          previousSummary?.resultSet.length || 0,
          relativeReference.delta < 0
            ? "Resolved the previous record in the active result set."
            : "Resolved the next record in the active result set.",
        );
      } else {
        referenceResolution = this.referenceResolution({
          kind: "RELATIVE",
          status: "CLARIFICATION_REQUIRED",
          sourceText: text,
          targetDomain: currentDomain,
          publicReference: null,
          requestedPosition: null,
          resolvedPosition: null,
          resultSetSize: previousSummary?.resultSet.length || 0,
          reason:
            "A selected record with a valid result-set position is required.",
          provenance: "RESOLVED_REFERENCE",
        });
      }
    } else if (bareTemporalReference) {
      sort = [
        {
          field: this.temporalSortField(currentDomain),
          direction: bareTemporalReference === "LATEST" ? "DESC" : "ASC",
          provenance: "RESOLVED_REFERENCE",
        },
      ];
      provenance.sort = "RESOLVED_REFERENCE";
      const temporalResult = this.selectTemporalFromSummary(
        previousSummary,
        bareTemporalReference,
      );
      if (temporalResult) {
        selectedRecord = temporalResult;
        entities = this.mergeEntity(
          entities,
          this.entityFromRecord(temporalResult, text),
        );
        provenance.selectedRecord = "RESOLVED_REFERENCE";
        provenance.entities = "RESOLVED_REFERENCE";
        referenceResolution = this.resolvedRecordReference(
          "TEMPORAL",
          text,
          currentDomain,
          temporalResult,
          previousSummary?.resultSet.length || 0,
          `Resolved the ${bareTemporalReference.toLowerCase()} record in the active result set.`,
        );
      } else {
        referenceResolution = this.referenceResolution({
          kind: "TEMPORAL",
          status: "CLARIFICATION_REQUIRED",
          sourceText: text,
          targetDomain: currentDomain,
          publicReference: null,
          requestedPosition: null,
          resolvedPosition: null,
          resultSetSize: previousSummary?.resultSet.length || 0,
          reason:
            "A prior result set is required before a bare temporal reference can be resolved.",
          provenance: "RESOLVED_REFERENCE",
        });
      }
    } else if (singularReference && previous.selectedRecord) {
      selectedRecord = this.cloneSelected(previous.selectedRecord);
      entities = this.mergeEntity(
        entities,
        this.entityFromRecord(previous.selectedRecord, text),
      );
      provenance.selectedRecord = "RESOLVED_REFERENCE";
      provenance.entities = "RESOLVED_REFERENCE";
      referenceResolution = this.resolvedRecordReference(
        "SELECTED_RECORD",
        text,
        currentDomain,
        previous.selectedRecord,
        previousSummary?.resultSet.length || 0,
        "Resolved the singular reference to the selected record.",
      );
    }

    if (pluralReference && previousSummary?.resultSet.length) {
      entities = this.mergeEntities(
        entities,
        previousSummary.resultSet.map((record) =>
          this.entityFromRecord(record, text, "RESULT_SET"),
        ),
      );
      provenance.entities = "RESOLVED_REFERENCE";
      if (!Object.keys(filters).length) {
        filters = this.cloneFilters(previousSummary.filters);
        provenance.filters = "RESOLVED_REFERENCE";
      }
      if (!statuses.length) statuses = [...previousSummary.statuses];
      if (!orderTypes.length) orderTypes = [...previousSummary.orderTypes];
      referenceResolution = this.referenceResolution({
        kind: "RESULT_SET",
        status: "RESOLVED",
        sourceText: text,
        targetDomain: currentDomain,
        publicReference: null,
        requestedPosition: null,
        resolvedPosition: null,
        resultSetSize: previousSummary.resultSet.length,
        reason: "Resolved the plural reference to the active result set.",
        provenance: "RESOLVED_REFERENCE",
      });
      provenance.referenceResolution = "RESOLVED_REFERENCE";
    }

    if (referenceResolution.status !== "NONE") {
      provenance.referenceResolution = referenceResolution.provenance;
    }

    if (input.understanding.entities?.length) {
      entities = this.mergeEntities(
        entities,
        input.understanding.entities.map((entity) => ({ ...entity })),
      );
      provenance.entities = "EXPLICIT_CURRENT_TURN";
    } else if (entities.length && !provenance.entities) {
      provenance.entities = "INHERITED_CONVERSATION";
    }

    const dateExpression =
      input.understanding.dateExpression || this.dateExpressionFromText(text);
    let dateRange: AiCanonicalDateRange | null = null;
    if (dateExpression) {
      dateRange = this.dateResolver.resolve({
        expression: dateExpression,
        requestTimestamp: input.requestTimestamp,
        timezone: input.timezone,
        cutoffTime: input.cutoffTime,
        provenance:
          correction && /\b(latest|first|earliest)\b/.test(dateExpression)
            ? "CORRECTION"
            : "EXPLICIT_CURRENT_TURN",
      });
      provenance.dateRange = correction
        ? "CORRECTION"
        : "EXPLICIT_CURRENT_TURN";
    } else if (!domainSwitch && previous.dateRange) {
      dateRange = Object.freeze({ ...previous.dateRange });
      provenance.dateRange = "INHERITED_CONVERSATION";
    } else if (
      domainSwitch &&
      previous.dateRange &&
      this.canInheritDate(priorBusinessDomain, currentDomain) &&
      (this.indicatesPeriodContinuation(text) || sameQueryTransfer)
    ) {
      dateRange = Object.freeze({
        ...previous.dateRange,
        provenance: "INHERITED_CONVERSATION",
      });
      provenance.dateRange = "INHERITED_CONVERSATION";
    } else if (
      domainSwitch &&
      previous.dateRange &&
      this.isAmbiguousHistoricalSwitch(priorBusinessDomain, currentDomain)
    ) {
      pendingClarification = this.makePending(
        ["dateExpression"],
        "CLARIFY_DATE_INHERITANCE",
        currentDomain,
        "DETAIL",
        filters,
        input.requestTimestamp,
      );
    }

    if (
      !dateRange &&
      ["ORDERS", "BILLS", "IRD"].includes(currentDomain) &&
      /\b(first|earliest|oldest|latest|most recent|last one)\b/.test(text)
    ) {
      dateRange = this.dateResolver.resolve({
        expression: "all time",
        requestTimestamp: input.requestTimestamp,
        timezone: input.timezone,
        cutoffTime: input.cutoffTime,
        provenance: "DEFAULT",
      });
      provenance.dateRange = "DEFAULT";
    }

    if (/\bthis week\b/.test(text) && /\b(?:last|previous) week\b/.test(text)) {
      filters = {
        ...filters,
        comparisonDateExpressions: ["this week", "last week"],
      };
      provenance["filters.comparisonDateExpressions"] = "EXPLICIT_CURRENT_TURN";
    }

    let operation = this.operationFromTurn(
      input.understanding.operation || null,
      text,
      domainSwitch ? null : previousSummary?.operation || null,
      currentDomain,
    );
    if (
      sameQueryTransfer &&
      !input.understanding.operation &&
      previousSummary?.operation
    ) {
      operation = previousSummary.operation;
      provenance.operation = "RESOLVED_REFERENCE";
    } else {
      provenance.operation = input.understanding.operation
        ? "EXPLICIT_CURRENT_TURN"
        : this.isEllipticalFilterOrDate(text)
          ? "INHERITED_CONVERSATION"
          : "INFERRED";
    }

    if (pendingClarification && input.understanding.clarificationValues) {
      const remaining: AiClarificationField[] = [];
      for (const missing of pendingClarification.missingFields) {
        const clarification = this.findClarification(
          input.understanding.clarificationValues,
          missing,
        );
        if (!clarification) {
          remaining.push(missing);
          continue;
        }
        let accepted = false;
        switch (clarification.field) {
          case "currentDomain":
            if (clarification.value !== "UNKNOWN") {
              currentDomain = clarification.value;
              provenance.currentDomain = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "operation":
            operation = clarification.value;
            provenance.operation = "EXPLICIT_CURRENT_TURN";
            accepted = true;
            break;
          case "selectedRecord":
            if (this.isValidSelectedRecord(clarification.value)) {
              selectedRecord = this.cloneSelected(clarification.value);
              provenance.selectedRecord = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "dateExpression": {
            const resolved = this.dateResolver.resolve({
              expression: clarification.value,
              requestTimestamp: input.requestTimestamp,
              timezone: input.timezone,
              cutoffTime: input.cutoffTime,
              provenance: "EXPLICIT_CURRENT_TURN",
            });
            if (resolved && resolved.resolutionStatus !== "UNRECOGNIZED") {
              dateRange = resolved;
              provenance.dateRange = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          }
          case "dateRange":
            if (this.isValidDateRange(clarification.value)) {
              dateRange = Object.freeze({ ...clarification.value });
              provenance.dateRange = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "statuses":
            if (clarification.value.length) {
              statuses = this.uniqueUpper(clarification.value);
              provenance.statuses = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "orderTypes":
            if (clarification.value.length) {
              orderTypes = this.uniqueUpper(clarification.value);
              provenance.orderTypes = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "limit":
            if (
              Number.isInteger(clarification.value) &&
              clarification.value > 0 &&
              clarification.value <= 100
            ) {
              limit = clarification.value;
              provenance.limit = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "sort":
            if (clarification.value.length) {
              sort = clarification.value.map((item) => ({ ...item }));
              provenance.sort = "EXPLICIT_CURRENT_TURN";
              accepted = true;
            }
            break;
          case "filter":
            filters = { ...filters, [clarification.key]: clarification.value };
            provenance[`filters.${clarification.key}`] =
              "EXPLICIT_CURRENT_TURN";
            accepted = true;
            break;
        }
        if (!accepted) remaining.push(missing);
      }
      pendingClarification = remaining.length
        ? Object.freeze({
            ...pendingClarification,
            missingFields: Object.freeze(remaining),
            retainedDomain: currentDomain,
            retainedOperation: operation,
            retainedFilters: Object.freeze({ ...filters }),
          })
        : null;
    }

    const unresolvedReference = this.unresolvedReference(
      text,
      currentDomain,
      selectedRecord,
      previousSummary,
    );
    if (
      referenceResolution.status === "OUT_OF_RANGE" ||
      referenceResolution.status === "CLARIFICATION_REQUIRED"
    ) {
      pendingClarification = this.makePending(
        ["selectedRecord"],
        referenceResolution.status === "OUT_OF_RANGE"
          ? "CLARIFY_RESULT_POSITION"
          : "CLARIFY_RECORD_REFERENCE",
        currentDomain,
        operation,
        filters,
        input.requestTimestamp,
      );
    } else if (
      referenceResolution.status !== "DEFERRED" &&
      unresolvedReference.length
    ) {
      pendingClarification = this.makePending(
        unresolvedReference,
        "CLARIFY_RECORD_REFERENCE",
        currentDomain,
        operation,
        filters,
        input.requestTimestamp,
      );
      referenceResolution = this.referenceResolution({
        kind: "SELECTED_RECORD",
        status: "CLARIFICATION_REQUIRED",
        sourceText: text,
        targetDomain: currentDomain,
        publicReference: null,
        requestedPosition: null,
        resolvedPosition: null,
        resultSetSize: previousSummary?.resultSet.length || 0,
        reason: "The record reference cannot be resolved without guessing.",
        provenance: "RESOLVED_REFERENCE",
      });
      provenance.referenceResolution = "RESOLVED_REFERENCE";
    }

    const stateForBusinessTopic = isPageQuestion
      ? previous
      : this.deepFreeze({
          stateVersion: AI_CONVERSATION_STATE_VERSION,
          currentDomain,
          activeBusinessDomain:
            currentDomain === "UNKNOWN" || currentDomain === "CURRENT_PAGE"
              ? priorBusinessDomain
              : currentDomain,
          dateRange,
          statuses: [...statuses],
          orderTypes: [...orderTypes],
          filters: { ...filters },
          sort: sort.map((item) => ({ ...item })),
          selectedRecord: selectedRecord ? { ...selectedRecord } : null,
          entities: entities.map((item) => ({ ...item })),
          pendingClarification,
          pageContext,
          lastCorrection: corrections.length
            ? { ...corrections[corrections.length - 1] }
            : previous.lastCorrection,
          lastCompletedPlanSummary: previous.lastCompletedPlanSummary,
          lastBusinessPlanSummary: previous.lastBusinessPlanSummary,
          lastReferenceResolution:
            referenceResolution.status === "NONE"
              ? previous.lastReferenceResolution || null
              : referenceResolution,
          updatedAt: input.requestTimestamp,
        } satisfies AiConversationSemanticState);

    const proposedState: AiConversationSemanticState = isPageQuestion
      ? this.deepFreeze({
          ...stateForBusinessTopic,
          pageContext,
          updatedAt: input.requestTimestamp,
        })
      : stateForBusinessTopic;

    const planStatuses = isPageQuestion ? [] : statuses;
    const planOrderTypes = isPageQuestion ? [] : orderTypes;
    const planFilters = isPageQuestion ? {} : filters;
    const planSort = isPageQuestion ? [] : sort;
    const planSelected = isPageQuestion ? null : selectedRecord;
    const planEntities = isPageQuestion ? [] : entities;
    const planDate = isPageQuestion ? null : dateRange;

    return this.deepFreeze({
      currentDomain,
      operation,
      dateRange: planDate,
      statuses: [...planStatuses],
      orderTypes: [...planOrderTypes],
      filters: { ...planFilters },
      sort: planSort.map((item) => ({ ...item })),
      limit,
      selectedRecord: planSelected,
      referenceResolution,
      entities: planEntities,
      pageContext,
      corrections,
      pendingClarification: isPageQuestion ? null : pendingClarification,
      provenance,
      proposedNextState: proposedState,
    });
  }

  emptyState(requestTimestamp: string): AiConversationSemanticState {
    return this.deepFreeze({
      stateVersion: AI_CONVERSATION_STATE_VERSION,
      currentDomain: "UNKNOWN",
      activeBusinessDomain: "UNKNOWN",
      dateRange: null,
      statuses: [],
      orderTypes: [],
      filters: {},
      sort: [],
      selectedRecord: null,
      entities: [],
      pendingClarification: null,
      pageContext: null,
      lastCorrection: null,
      lastCompletedPlanSummary: null,
      lastBusinessPlanSummary: null,
      lastReferenceResolution: null,
      updatedAt: requestTimestamp,
    });
  }

  private operationFromTurn(
    explicit: AiCanonicalOperation | null,
    text: string,
    previous: AiCanonicalOperation | null,
    domain: AiAgentDomain,
  ): AiCanonicalOperation {
    // Strong deterministic language wins over an upstream hint. This keeps
    // obvious ranking, detail, and domain-summary requests stable when the
    // legacy understanding layer supplies a coarse operation.
    if (this.isCurrentPageQuestion(text)) return "CURRENT_PAGE";
    if (/\b(compare|versus|vs|same time yesterday)\b/.test(text))
      return "COMPARISON";
    if (this.isRankingLanguage(text)) return "RANKING";
    if (/\b(why|are you sure|cause|because|analy[sz]e|analysis)\b/.test(text))
      return "ANALYSIS";
    if (/\b(current business day)\b/.test(text)) return "EXACT_VALUE";
    if (
      /\b(exact|exactly|cash summary|cash total|sales summary|total|vat)\b/.test(
        text,
      )
    )
      return "EXACT_VALUE";
    if (
      domain === "MENU" &&
      /\b(show|list|display)\b/.test(text) &&
      /\bsummary\b/.test(text)
    )
      return "LIST";
    if (/\bsummary\b/.test(text)) return "EXACT_VALUE";
    if (/\b(how to|how do i|how can i|workflow|steps|where can i)\b/.test(text))
      return "WORKFLOW";
    if (/\bdetails?\b/.test(text)) return "DETAIL";
    if (explicit) return explicit;
    if (
      /\b(what is|what does|define|meaning of)\b/.test(text) &&
      !/\b(current business day|first|latest|order|bill|invoice|total|vat|cash|count|number|summary)\b/.test(
        text,
      )
    )
      return "DEFINITION";
    if (/\b(how many|count|number of)\b/.test(text)) return "COUNT";
    if (
      /\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2}(?:st|nd|rd|th)|last|previous|prior|next)\s+(?:one|item|record|row)\b/.test(
        text,
      )
    )
      return "DETAIL";
    if (
      /\b(?:earliest|oldest|latest|most recent|first (?:order|bill|invoice|record|item)|last (?:order|bill|invoice|record|item))\b/.test(
        text,
      )
    )
      return "DETAIL";
    if (
      /\b(items? (?:are )?in (?:it|this one)|show its items|was it dine|linked to)\b/.test(
        text,
      )
    )
      return "DETAIL";
    if (/\b(show|list|display|give me)\b/.test(text)) return "LIST";
    if (this.isEllipticalFilterOrDate(text) && previous) return previous;
    if (domain === "CURRENT_PAGE") return "CURRENT_PAGE";
    return previous || "DETAIL";
  }

  private explicitDomain(
    value: AiAgentDomain | null | undefined,
    text: string,
  ): AiAgentDomain | null {
    // Strong, unambiguous domain phrases override a coarse upstream domain.
    // "Fiscal invoice" must never be swallowed by the generic invoice rule,
    // and cash totals belong to Payments even after a Menu conversation.
    if (/\b(ird|fiscal|tax invoice)\b/.test(text)) return "IRD";
    if (
      /\b(payment|payments|cash summary|cash total|cash drawer|cash collection)\b/.test(
        text,
      )
    )
      return "PAYMENTS";
    if (value && value !== "UNKNOWN") return value;
    if (/\b(bill|bills|invoice|invoices|credit note|sales return)\b/.test(text))
      return "BILLS";
    if (/\b(inventory|stock|restock)\b/.test(text)) return "INVENTORY";
    if (/\b(order|orders|kot|bot)\b/.test(text)) return "ORDERS";
    if (
      /\b(ledger|customer dues?|customer balances?|customer accounts?|supplier dues?|supplier balances?|supplier accounts?)\b/.test(
        text,
      )
    )
      return "LEDGER";
    if (/\b(report|reports)\b/.test(text)) return "REPORTS";
    if (/\b(ird|fiscal|vat|tax invoice)\b/.test(text)) return "IRD";
    if (
      /\b(table|tables|floor area)\b/.test(text) &&
      !this.containsCalendarDate(text)
    )
      return "TABLES";
    if (/\b(menu|menu item|category)\b/.test(text)) return "MENU";
    if (/\b(settings|operation rules|outlet settings)\b/.test(text))
      return "SETTINGS";
    if (/\b(business day|day in|day out)\b/.test(text)) return "BUSINESS_DAY";
    if (/\b(sales|revenue)\b/.test(text)) return "SALES";
    return null;
  }

  private isContextualDomainMention(
    candidate: AiAgentDomain | null,
    priorDomain: AiAgentDomain,
    text: string,
  ) {
    if (
      candidate === "IRD" &&
      priorDomain === "BILLS" &&
      /\bvat\b/.test(text) &&
      !/\b(ird|fiscal|tax invoice)\b/.test(text)
    )
      return true;
    if (
      priorDomain === "REPORTS" &&
      /\b(are you sure|because|cause|caused|correlation)\b/.test(text)
    )
      return true;
    return false;
  }

  private dateExpressionFromText(text: string) {
    const patterns = [
      /\bsame time yesterday\b/,
      /\bprevious business day\b/,
      /\b(?:till now|until now|up to now|so far)\b/,
      /\byesterday\b/,
      /\btoday\b/,
      /\bthis week\b/,
      /\b(?:last|previous) week\b/,
      /\bthis month\b/,
      /\ball time\b/,
      /\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/,
      /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/,
      /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+20\d{2})?\b/,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (match) return match[0];
    }
    return null;
  }

  private statusesFromText(text: string) {
    const statuses: string[] = [];
    if (/\b(cancelled|canceled)\b/.test(text)) statuses.push("CANCELLED");
    if (/\bopen orders?\b/.test(text)) statuses.push("OPEN");
    if (/\bcompleted orders?\b/.test(text)) statuses.push("COMPLETED");
    if (/\bbilled orders?\b/.test(text)) statuses.push("BILLED");
    if (/\bsettled orders?\b/.test(text)) statuses.push("SETTLED");
    return statuses;
  }

  private correctionFromText(text: string): AiCorrectionInstruction | null {
    if (
      /\bi meant (?:the )?latest(?: bill)?,? not (?:the )?first(?: one)?\b/.test(
        text,
      )
    ) {
      return Object.freeze({
        field: "sort.direction",
        replaceWith: "DESC",
        rejectedValue: "ASC",
        sourceText: text,
        provenance: "CORRECTION",
      });
    }
    return null;
  }

  private unresolvedReference(
    text: string,
    domain: AiAgentDomain,
    selectedRecord: AiSelectedRecord | null,
    summary: AiConversationSemanticState["lastBusinessPlanSummary"],
  ): AiClarificationField[] {
    if (
      !/\b(it|this one|that|that one|the first one|the latest one|latest one|show it|which one)\b/.test(
        text,
      )
    )
      return [];
    const missing: AiClarificationField[] = [];
    if (domain === "UNKNOWN") missing.push("currentDomain");
    const canSelectByDomain =
      domain !== "UNKNOWN" &&
      /\b(first|latest|earliest|most recent)\b/.test(text);
    const canResolveDeferredSelection = Boolean(
      summary &&
        summary.domain === domain &&
        summary.operation === "DETAIL" &&
        summary.sort.length &&
        /\b(it|this one|that one|its)\b/.test(text),
    );
    if (
      !selectedRecord &&
      !summary?.resultSet.length &&
      !canSelectByDomain &&
      !canResolveDeferredSelection
    )
      missing.push("selectedRecord");
    return missing;
  }

  private findClarification(
    values: readonly AiTypedClarificationValue[],
    missing: AiClarificationField,
  ) {
    if (missing.startsWith("filter.")) {
      const key = missing.slice("filter.".length);
      return values.find(
        (
          value,
        ): value is Extract<AiTypedClarificationValue, { field: "filter" }> =>
          value.field === "filter" && value.key === key,
      );
    }
    return values.find((value) => value.field === missing);
  }

  private isValidSelectedRecord(value: AiSelectedRecord) {
    return Boolean(
      value &&
      value.domain !== "UNKNOWN" &&
      typeof value.publicReference === "string" &&
      value.publicReference.trim(),
    );
  }

  private isValidDateRange(value: AiCanonicalDateRange) {
    if (!value || value.resolutionStatus === "UNRECOGNIZED") return false;
    if (!value.from || !value.to) return value.kind === "ALL_TIME";
    return (
      Number.isFinite(Date.parse(value.from)) &&
      Number.isFinite(Date.parse(value.to)) &&
      Date.parse(value.from) <= Date.parse(value.to)
    );
  }

  private makePending(
    missingFields: readonly AiClarificationField[],
    questionKey: string,
    domain: AiAgentDomain,
    operation: AiCanonicalOperation,
    filters: AiCanonicalFilters,
    createdAt: string,
  ): AiPendingSemanticClarification {
    return Object.freeze({
      missingFields: Object.freeze([...missingFields]),
      questionKey,
      retainedDomain: domain,
      retainedOperation: operation,
      retainedFilters: Object.freeze({ ...filters }),
      createdAt,
    });
  }

  private emptyReferenceResolution(
    text: string,
    domain: AiAgentDomain,
  ): AiConversationReferenceResolution {
    return this.referenceResolution({
      kind: "NONE",
      status: "NONE",
      sourceText: text,
      targetDomain: domain,
      publicReference: null,
      requestedPosition: null,
      resolvedPosition: null,
      resultSetSize: 0,
      reason: "No conversation reference was detected.",
      provenance: "INFERRED",
    });
  }

  private referenceResolution(
    value: AiConversationReferenceResolution,
  ): AiConversationReferenceResolution {
    return Object.freeze({ ...value });
  }

  private resolvedRecordReference(
    kind: AiConversationReferenceResolution["kind"],
    text: string,
    domain: AiAgentDomain,
    record: AiSelectedRecord,
    resultSetSize: number,
    reason: string,
    provenance: AiContextProvenance = "RESOLVED_REFERENCE",
  ) {
    return this.referenceResolution({
      kind,
      status: "RESOLVED",
      sourceText: text,
      targetDomain: domain,
      publicReference: record.publicReference,
      requestedPosition: record.position,
      resolvedPosition: record.position,
      resultSetSize,
      reason,
      provenance,
    });
  }

  private ordinalReferenceFromText(text: string) {
    const named: Readonly<Record<string, number>> = Object.freeze({
      first: 1,
      second: 2,
      third: 3,
      fourth: 4,
      fifth: 5,
      sixth: 6,
      seventh: 7,
      eighth: 8,
      ninth: 9,
      tenth: 10,
    });
    const namedMatch =
      /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(?:one|item|record|row)\b/.exec(
        text,
      );
    if (namedMatch) return { position: named[namedMatch[1]] };
    const numericMatch =
      /\b(\d{1,2})(?:st|nd|rd|th)\s+(?:one|item|record|row)\b/.exec(
        text,
      );
    if (numericMatch) return { position: Number(numericMatch[1]) };
    if (/\b(?:the )?last\s+(?:one|item|record|row)\b/.test(text))
      return { position: -1 };
    return null;
  }

  private isDeferredSameTurnOrdinal(text: string) {
    return /\b(?:and then|and|then|also)\s+(?:show|open|display|give)(?:\s+me)?\s+(?:the\s+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|\d{1,2}(?:st|nd|rd|th))\s+(?:one|item|record|row)\b/.test(
      text,
    );
  }

  private relativeReferenceFromText(text: string) {
    if (/\b(previous|prior)\s+(?:one|item|record|row)\b/.test(text))
      return { delta: -1 };
    if (/\bnext\s+(?:one|item|record|row)\b/.test(text))
      return { delta: 1 };
    return null;
  }

  private bareTemporalReferenceFromText(
    text: string,
  ): "EARLIEST" | "LATEST" | null {
    if (
      /\b(?:latest|most recent)\s+one\b/.test(text) ||
      /\bone\s+(?:is|was)\s+(?:the\s+)?(?:latest|most recent)\b/.test(
        text,
      )
    )
      return "LATEST";
    if (
      /\b(?:earliest|oldest)\s+one\b/.test(text) ||
      /\bone\s+(?:is|was)\s+(?:the\s+)?(?:earliest|oldest)\b/.test(text)
    )
      return "EARLIEST";
    return null;
  }

  private selectOrdinalFromSummary(
    summary: AiConversationSemanticState["lastBusinessPlanSummary"],
    requestedPosition: number,
  ) {
    const rows = summary?.resultSet || [];
    if (!rows.length) return null;
    const position =
      requestedPosition === -1 ? rows.length : requestedPosition;
    if (position < 1 || position > rows.length) return null;
    return Object.freeze({
      ...rows[position - 1],
      position,
      selection: null,
      provenance: "RESOLVED_REFERENCE" as const,
    });
  }

  private selectRelativeFromSummary(
    summary: AiConversationSemanticState["lastBusinessPlanSummary"],
    selected: AiSelectedRecord | null,
    delta: number,
  ) {
    const rows = summary?.resultSet || [];
    if (!rows.length || !selected) return null;
    let currentPosition = selected.position;
    if (!currentPosition) {
      const index = rows.findIndex(
        (row) => row.publicReference === selected.publicReference,
      );
      currentPosition = index >= 0 ? index + 1 : null;
    }
    if (!currentPosition) return null;
    return this.selectOrdinalFromSummary(summary, currentPosition + delta);
  }

  private selectTemporalFromSummary(
    summary: AiConversationSemanticState["lastBusinessPlanSummary"],
    selection: "EARLIEST" | "LATEST",
  ) {
    const rows = summary?.resultSet || [];
    if (!rows.length) return null;
    const markedIndex = rows.findIndex(
      (row) => row.selection === selection,
    );
    const temporalSort = summary?.sort.find((item) =>
      ["createdAt", "finalizedAt", "issuedAt", "businessDate"].includes(
        item.field,
      ),
    );
    const direction = temporalSort?.direction || "DESC";
    const latestIndex = direction === "DESC" ? 0 : rows.length - 1;
    const earliestIndex = direction === "ASC" ? 0 : rows.length - 1;
    const index =
      markedIndex >= 0
        ? markedIndex
        : selection === "LATEST"
          ? latestIndex
          : earliestIndex;
    return Object.freeze({
      ...rows[index],
      position: index + 1,
      selection,
      provenance: "RESOLVED_REFERENCE" as const,
    });
  }

  private isSameQueryTransfer(
    text: string,
    explicitDomain: AiAgentDomain | null,
    priorDomain: AiAgentDomain,
  ) {
    if (
      !explicitDomain ||
      explicitDomain === "CURRENT_PAGE" ||
      priorDomain === "UNKNOWN" ||
      explicitDomain === priorDomain
    )
      return false;
    return /^(?:(?:do|show|give me)\s+)?(?:the\s+)?same(?:\s+(?:thing|query|request))?\s+(?:for|with)\b|^(?:what|how)\s+about\b|^and\s+/.test(
      text,
    );
  }

  private remapSortForDomain(
    values: readonly AiCanonicalSort[],
    domain: AiAgentDomain,
  ) {
    return values.map((item) => ({
      ...item,
      field: [
        "createdAt",
        "finalizedAt",
        "issuedAt",
        "businessDate",
      ].includes(item.field)
        ? this.temporalSortField(domain)
        : item.field,
      provenance: "RESOLVED_REFERENCE" as const,
    }));
  }

  private entityFromRecord(
    record: AiSelectedRecord,
    text: string,
    kind: AiResolvedEntity["kind"] = "RECORD_REFERENCE",
  ): AiResolvedEntity {
    return Object.freeze({
      kind,
      domain: record.domain,
      publicReference: record.publicReference,
      sourceText: text,
      provenance: "RESOLVED_REFERENCE",
    });
  }

  private mergeEntity(entities: AiResolvedEntity[], entity: AiResolvedEntity) {
    return this.mergeEntities(entities, [entity]);
  }

  private mergeEntities(
    entities: AiResolvedEntity[],
    additions: readonly AiResolvedEntity[],
  ) {
    const map = new Map(
      entities.map((entity) => [
        `${entity.kind}:${entity.domain}:${entity.publicReference}`,
        entity,
      ]),
    );
    for (const entity of additions)
      map.set(
        `${entity.kind}:${entity.domain}:${entity.publicReference}`,
        entity,
      );
    return [...map.values()];
  }

  private temporalSortField(domain: AiAgentDomain): AiCanonicalSort["field"] {
    return domain === "BILLS" || domain === "IRD" ? "finalizedAt" : "createdAt";
  }

  private isRankingLanguage(text: string) {
    return /\b(highest|lowest|top|top[- ]selling|slow[- ]selling|most sold|least sold|largest|smallest|best[- ]performing|worst[- ]performing|performing best|performing worst|restock(?:ed)? first|reorder first)\b/.test(
      text,
    );
  }

  private isBareModifier(text: string) {
    return /^(?:kitchen only|only kitchen|takeaway only|only takeaway ones?|dine in only|dine-in only|with vat|corrected only)$/.test(
      text,
    );
  }

  private isEllipticalFilterOrDate(text: string) {
    return /^(?:what about |how about )?(?:today|yesterday|till now|so far|kitchen only|only kitchen|only takeaway ones?|takeaway only|dine in only|dine-in only|with vat|corrected only|show them|list them|the first one|the second one|the third one|the last one|the latest one|the previous one|the next one)[ ?]*$/.test(
      text,
    );
  }

  private isCurrentPageQuestion(text: string) {
    return /\b(what page|this page|current page|page should i inspect|inspect first on this page)\b/.test(
      text,
    );
  }

  private priorBusinessDomain(state: AiConversationSemanticState) {
    if (
      state.activeBusinessDomain &&
      state.activeBusinessDomain !== "UNKNOWN" &&
      state.activeBusinessDomain !== "CURRENT_PAGE"
    )
      return state.activeBusinessDomain;
    return state.currentDomain === "CURRENT_PAGE"
      ? "UNKNOWN"
      : state.currentDomain;
  }

  private businessSummary(state: AiConversationSemanticState) {
    if (state.lastBusinessPlanSummary) return state.lastBusinessPlanSummary;
    return state.lastCompletedPlanSummary?.domain !== "CURRENT_PAGE"
      ? state.lastCompletedPlanSummary
      : null;
  }

  private canInheritDate(from: AiAgentDomain, to: AiAgentDomain) {
    return HISTORICAL_DATE_DOMAINS.has(from) && HISTORICAL_DATE_DOMAINS.has(to);
  }

  private isAmbiguousHistoricalSwitch(from: AiAgentDomain, to: AiAgentDomain) {
    return this.canInheritDate(from, to) && !SNAPSHOT_DOMAINS.has(to);
  }

  private indicatesPeriodContinuation(text: string) {
    return /\b(same period|that period|for then|what about|how about|also|and now|now show|for those dates?)\b/.test(
      text,
    );
  }

  private containsCalendarDate(text: string) {
    return Boolean(this.dateExpressionFromText(text));
  }

  private uniqueUpper(values: readonly string[]) {
    return [
      ...new Set(
        values
          .map((value) => String(value).trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
  }

  private normalize(value: string) {
    return String(value || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9\s'/-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private cloneState(
    value: AiConversationSemanticState | null,
  ): AiConversationSemanticState {
    if (!value) return this.emptyState("1970-01-01T00:00:00.000Z");
    const cloned = JSON.parse(
      JSON.stringify(value),
    ) as AiConversationSemanticState;
    return {
      ...cloned,
      lastReferenceResolution: cloned.lastReferenceResolution || null,
    };
  }

  private cloneFilters(value: AiCanonicalFilters): AiCanonicalFilters {
    return JSON.parse(JSON.stringify(value || {})) as AiCanonicalFilters;
  }

  private cloneSelected(value: AiSelectedRecord | null) {
    return value ? ({ ...value } as AiSelectedRecord) : null;
  }

  private clonePending(value: AiPendingSemanticClarification | null) {
    return value
      ? ({
          ...value,
          missingFields: [...value.missingFields],
          retainedFilters: this.cloneFilters(value.retainedFilters),
        } as AiPendingSemanticClarification)
      : null;
  }

  private deepFreeze<T>(value: T): T {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const item of Object.values(value as object)) this.deepFreeze(item);
    }
    return value;
  }
}
