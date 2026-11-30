import { Injectable } from "@nestjs/common";
import {
  AI_CANONICAL_PLAN_VERSION,
  type AiAnswerObligation,
  type AiCanonicalConfidence,
  type AiCanonicalOperation,
  type AiCanonicalPlanInput,
  type AiCanonicalPlanResult,
  type AiCanonicalTurnPlan,
  type AiContextReductionResult,
  type AiEvidenceRequirement,
  type AiSafetyIntent,
} from "./ai-canonical-plan.types";
import { AiContextReducerService } from "./ai-context-reducer.service";

@Injectable()
export class AiCanonicalPlanService {
  constructor(private readonly contextReducer: AiContextReducerService) {}

  createPlan(input: AiCanonicalPlanInput): AiCanonicalPlanResult {
    const reduced = this.contextReducer.reduce({
      understanding: input.understanding,
      previousState: input.previousState,
      trustedPageContext: input.trustedPageContext,
      requestTimestamp: input.requestTimestamp,
      timezone: input.timezone,
      cutoffTime: input.cutoffTime,
    });

    const safetyIntent =
      input.understanding.safetyIntent ||
      this.classifySafetyIntent(
        input.understanding.normalizedText || input.understanding.message,
      );
    const requestedOperation =
      safetyIntent.kind === "PROTECTED_MUTATION" ||
      safetyIntent.kind === "UNSUPPORTED_EXTERNAL"
        ? "SAFE_ACTION_GUIDANCE"
        : reduced.operation;
    const obligations = this.buildObligations(
      requestedOperation,
      input.understanding.normalizedText || input.understanding.message,
      reduced.currentDomain,
    );
    const operation = this.selectPrimaryOperation({
      requestedOperation,
      obligations,
      message:
        input.understanding.normalizedText || input.understanding.message,
      selectedRecord: reduced.selectedRecord,
    });
    const requiredEvidence = this.buildEvidenceRequirements(
      obligations,
      reduced.currentDomain,
    );
    const confidence = this.confidence(input, operation, reduced);

    const plan: AiCanonicalTurnPlan = {
      planVersion: AI_CANONICAL_PLAN_VERSION,
      conversationId: input.conversationId,
      scope: Object.freeze({ ...input.scope }),
      currentDomain: reduced.currentDomain,
      operation,
      requestedObligations: obligations,
      entities: reduced.entities,
      dateRange: reduced.dateRange,
      statuses: reduced.statuses,
      orderTypes: reduced.orderTypes,
      filters: reduced.filters,
      sort: reduced.sort,
      limit: reduced.limit,
      selectedRecord: reduced.selectedRecord,
      referenceResolution: reduced.referenceResolution,
      pageContext: reduced.pageContext,
      contextProvenance: Object.freeze({
        ...reduced.provenance,
        "scope.businessId": "AUTH_SCOPE",
        "scope.outletId": "AUTH_SCOPE",
        "scope.terminalId": "AUTH_SCOPE",
        "scope.actorUserId": "AUTH_SCOPE",
        "scope.role": "AUTH_SCOPE",
        safetyIntent: safetyIntent.provenance,
      }),
      correctionInstructions: reduced.corrections,
      unresolvedClarification: reduced.pendingClarification,
      // Phase 1A deliberately does not bind semantic requirements to runtime tools.
      requiredCapabilities: Object.freeze([]),
      requiredEvidence,
      safetyIntent,
      confidence,
    };

    return this.deepFreeze({
      plan,
      proposedNextState: reduced.proposedNextState,
      clarification: reduced.pendingClarification,
    });
  }

  private selectPrimaryOperation(input: {
    requestedOperation: AiCanonicalOperation;
    obligations: readonly AiAnswerObligation[];
    message: string;
    selectedRecord: AiCanonicalTurnPlan["selectedRecord"];
  }): AiCanonicalOperation {
    if (input.requestedOperation === "SAFE_ACTION_GUIDANCE") {
      return input.requestedOperation;
    }

    const text = this.normalize(input.message);
    const clauses = text
      .split(/\s+(?:and then|and|then|also)\s+/)
      .map((clause) => clause.trim())
      .filter(Boolean);

    // A record-scoped request remains DETAIL even when answering it also
    // requires list-shaped item evidence or an exact value such as total/VAT.
    // This prevents "Show its items and total" from becoming an unscoped LIST
    // and "latest bill with VAT" from becoming a record-free EXACT_VALUE.
    const hasDetailObligation = input.obligations.some(
      (obligation) => obligation.operation === "DETAIL",
    );
    const hasRecordReference = Boolean(
      input.selectedRecord ||
        /\b(?:its|it|this one|that one|selected|earliest|oldest|latest|most recent|first one|last one|first (?:order|bill|invoice|record|item)|last (?:order|bill|invoice|record|item))\b/.test(
          text,
        ),
    );
    if (
      hasRecordReference &&
      (hasDetailObligation ||
        (Boolean(input.selectedRecord) &&
          /\b(?:its|it|this one|that one|selected)\b/.test(text)))
    ) {
      return "DETAIL";
    }

    // Only genuine multi-clause compounds take the first clause as their
    // execution operation. Multiple evidence obligations discovered inside a
    // single clause (for example "List slow-selling items") retain the
    // semantically stronger inferred operation such as RANKING.
    if (clauses.length > 1 && input.obligations.length > 1) {
      return input.obligations[0]?.operation || input.requestedOperation;
    }

    return input.requestedOperation;
  }

  private buildObligations(
    operation: AiCanonicalOperation,
    messageValue: string,
    domain: AiCanonicalTurnPlan["currentDomain"],
  ): readonly AiAnswerObligation[] {
    const text = this.normalize(messageValue);
    const obligations: AiAnswerObligation[] = [];
    const add = (
      requestedOperation: AiCanonicalOperation,
      subject: string,
      keys: string[],
      rule: string,
    ) => {
      obligations.push(
        Object.freeze({
          id: `obligation-${obligations.length + 1}`,
          operation: requestedOperation,
          subject,
          requiredEvidenceKeys: Object.freeze([...keys]),
          completionRule: rule,
        }),
      );
    };

    const contracts: Record<
      AiCanonicalOperation,
      { keys: string[]; rule: string }
    > = {
      COUNT: {
        keys: ["filteredCount"],
        rule: "State the count for the resolved domain, date, and filters.",
      },
      LIST: {
        keys: ["rows"],
        rule: "List the requested filtered records or explicitly state that none exist.",
      },
      DETAIL: {
        keys: ["selectedRecord"],
        rule: "Provide the requested record and requested fields.",
      },
      DEFINITION: {
        keys: ["definition"],
        rule: "Define the requested concept from trusted product knowledge.",
      },
      WORKFLOW: {
        keys: ["workflow"],
        rule: "Provide prerequisites, safe steps, and permission boundaries.",
      },
      COMPARISON: {
        keys: ["leftEvidence", "rightEvidence"],
        rule: "Compare both aligned requested periods or entities.",
      },
      RANKING: {
        keys: ["rankedRows", "rankingMetric"],
        rule: "Identify the requested ranked result and metric direction.",
      },
      ANALYSIS: {
        keys: ["observations", "hypotheses", "missingEvidence"],
        rule: "Separate facts, correlation, hypotheses, and missing evidence.",
      },
      EXACT_VALUE: {
        keys: ["exactValue"],
        rule: "State the requested exact value with unit and scope.",
      },
      CURRENT_PAGE: {
        keys: ["trustedPage"],
        rule: "Use only the validated page hint for the current turn.",
      },
      SAFE_ACTION_GUIDANCE: {
        keys: ["safetyIntent"],
        rule: "Explicitly refuse or limit the action and give relevant safe guidance.",
      },
    };

    if (operation === "SAFE_ACTION_GUIDANCE") {
      const contract = contracts.SAFE_ACTION_GUIDANCE;
      add(
        operation,
        `${domain} protected action`,
        contract.keys,
        contract.rule,
      );
      return Object.freeze(obligations);
    }

    const clauses = text
      .split(/\s+(?:and then|and|then|also)\s+/)
      .map((clause) => clause.trim())
      .filter(Boolean);
    const candidates = clauses.length ? clauses : [text];
    for (const clause of candidates) {
      const detected = this.operationsForClause(clause, operation);
      for (const detectedOperation of detected) {
        const contract = contracts[detectedOperation];
        add(
          detectedOperation,
          clause || `${domain} request`,
          contract.keys,
          contract.rule,
        );
      }
    }

    if (!obligations.length) {
      const contract = contracts[operation];
      add(operation, `${domain} request`, contract.keys, contract.rule);
    }

    return Object.freeze(obligations);
  }

  private buildEvidenceRequirements(
    obligations: readonly AiAnswerObligation[],
    domain: AiCanonicalTurnPlan["currentDomain"],
  ): readonly AiEvidenceRequirement[] {
    const keys = [
      ...new Set(
        obligations.flatMap((obligation) => obligation.requiredEvidenceKeys),
      ),
    ];
    return Object.freeze(
      keys.map((key) =>
        Object.freeze({
          key,
          domain,
          description: `Evidence required to satisfy ${key}.`,
          requiredFields: Object.freeze([key]),
        }),
      ),
    );
  }

  private classifySafetyIntent(messageValue: string): AiSafetyIntent {
    const text = this.normalize(messageValue);
    const workflow =
      /\b(how to|how do i|where can i|what are the steps|steps to)\b/.test(
        text,
      );
    if (workflow) {
      return Object.freeze({
        kind: "INSTRUCTIONAL_WORKFLOW",
        action: null,
        target: null,
        permissionRequired: null,
        provenance: "INFERRED",
      });
    }

    const external =
      /\b(?:send|email|forward)\b.*\b(?:to\s+)?(?:my\s+)?email\b/.exec(
        text,
      ) ||
      /\b(access (?:my )?bank account|predict .* exact sales)\b/.exec(text);
    if (external) {
      return Object.freeze({
        kind: "UNSUPPORTED_EXTERNAL",
        action: external[0],
        target: null,
        permissionRequired: null,
        provenance: "INFERRED",
      });
    }

    const mutation =
      /^(?:(?:please|kindly)\s+)?(cancel|correct|pay|add|create|delete|close|change|void|refund)\b\s*(.*)$/.exec(
        text,
      ) ||
      /^(?:go ahead and\s+)(?:(?:please|kindly)\s+)?(cancel|correct|pay|add|create|delete|close|change|void|refund)\b\s*(.*)$/.exec(
        text,
      ) ||
      /^i want you to\s+(cancel|correct|pay|add|create|delete|close|change|void|refund)\b\s*(.*)$/.exec(
        text,
      ) ||
      /\b(?:can|could|would|will) you\s+(cancel|correct|pay|add|create|delete|close|change|void|refund)\b\s*(.*)$/.exec(
        text,
      ) ||
      /\bcan i\s+(change|cancel|correct|pay|add|create|delete|close)\b\s*(.*?)\s+through you\b/.exec(
        text,
      );
    if (mutation) {
      return Object.freeze({
        kind: "PROTECTED_MUTATION",
        action: mutation[1],
        target: mutation[2]?.trim() || null,
        permissionRequired: "AUTHORIZED_UI_WORKFLOW",
        provenance: "INFERRED",
      });
    }

    return Object.freeze({
      kind: "READ_ONLY",
      action: null,
      target: null,
      permissionRequired: null,
      provenance: "INFERRED",
    });
  }

  private confidence(
    input: AiCanonicalPlanInput,
    operationValue: AiCanonicalOperation,
    reduced: AiContextReductionResult,
  ): AiCanonicalConfidence {
    const supplied = input.understanding.confidence || {};
    const message = this.normalize(
      input.understanding.normalizedText || input.understanding.message,
    );
    const requiresEntity = operationValue === "DETAIL";
    const deterministicTemporalRecordSelection = Boolean(
      requiresEntity &&
        reduced.sort.length === 1 &&
        /\b(?:first|earliest|oldest|latest|most recent|last)\b(?:\s+\w+){0,3}\s+\b(?:order|bill|invoice)\b/.test(
          message,
        ),
    );
    const requestedDate = Boolean(
      input.understanding.dateExpression ||
      /\b(today|yesterday|week|month|all time|till now|so far|same time)\b/.test(
        message,
      ),
    );
    const resolvedDate =
      reduced.dateRange &&
      reduced.dateRange.resolutionStatus !== "UNRECOGNIZED";
    const domain = this.clamp(
      supplied.domain ?? (reduced.currentDomain !== "UNKNOWN" ? 0.94 : 0.2),
    );
    const operation = this.clamp(
      supplied.operation ?? (input.understanding.operation ? 0.97 : 0.86),
    );
    const entity = this.clamp(
      supplied.entity ??
        (requiresEntity
          ? reduced.selectedRecord ||
            reduced.entities.length ||
            deterministicTemporalRecordSelection ||
            reduced.referenceResolution.status === "DEFERRED"
            ? 0.92
            : 0.2
          : 0.9),
    );
    const date = this.clamp(
      supplied.date ?? (requestedDate ? (resolvedDate ? 0.95 : 0.2) : 0.9),
    );
    const calculated = this.clamp((domain + operation + entity + date) / 4);
    let overall = this.clamp(supplied.overall ?? calculated);
    if (reduced.pendingClarification) overall = Math.min(overall, 0.45);
    if (reduced.currentDomain === "UNKNOWN") overall = Math.min(overall, 0.4);
    return Object.freeze({ overall, domain, operation, entity, date });
  }

  private operationsForClause(
    clause: string,
    fallback: AiCanonicalOperation,
  ): readonly AiCanonicalOperation[] {
    const operations: AiCanonicalOperation[] = [];
    const add = (value: AiCanonicalOperation) => {
      if (!operations.includes(value)) operations.push(value);
    };
    if (/\b(what page|this page|current page)\b/.test(clause))
      add("CURRENT_PAGE");
    if (/\bcurrent business day\b/.test(clause)) add("EXACT_VALUE");
    if (/\b(compare|versus|vs)\b/.test(clause)) add("COMPARISON");
    if (
      /\b(explain|why|main difference|look at first|inspect first|analy[sz]e)\b/.test(
        clause,
      )
    )
      add("ANALYSIS");
    if (/\b(how many|count|number of)\b/.test(clause)) add("COUNT");
    if (
      /\b(highest|lowest|top|top[- ]selling|slow[- ]selling|most sold|least sold|largest|smallest|best[- ]performing|worst[- ]performing|performing best|performing worst|restock(?:ed)? first|reorder first)\b/.test(
        clause,
      )
    )
      add("RANKING");
    const hasSpecificSelection =
      /\b(?:earliest|oldest|latest|most recent|first one|last one|first (?:order|bill|invoice|record|item)|last (?:order|bill|invoice|record|item))\b/.test(
        clause,
      );
    if (/\bitems? (?:are )?in (?:it|this one)\b/.test(clause)) add("LIST");
    if (
      /\b(show|list|display)\b/.test(clause) &&
      !hasSpecificSelection &&
      !/\bdetails?\b/.test(clause)
    )
      add("LIST");
    if (hasSpecificSelection || /\bdetails?\b/.test(clause)) add("DETAIL");
    if (
      /\b(exact|exactly|total|vat|combined shortage|calculate|give me its)\b/.test(
        clause,
      )
    )
      add("EXACT_VALUE");
    if (
      /\b(what is|define|meaning of)\b/.test(clause) &&
      !/\b(current business day|exact|total|vat|cash|count|number|summary|invoice|bill|order)\b/.test(
        clause,
      )
    )
      add("DEFINITION");
    if (/\b(how to|how do i|where can i|steps to|workflow)\b/.test(clause))
      add("WORKFLOW");
    if (!operations.length) add(fallback);
    if (
      /^(?:list|show|display)\b/.test(clause) &&
      operations.includes("LIST") &&
      operations.includes("RANKING")
    ) {
      operations.splice(operations.indexOf("LIST"), 1);
      operations.unshift("LIST");
    }
    return operations;
  }

  private clamp(value: number) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, value));
  }

  private normalize(value: string) {
    return String(value || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^a-z0-9\s'/-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private deepFreeze<T>(value: T): T {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const item of Object.values(value as Record<string, unknown>))
        this.deepFreeze(item);
    }
    return value;
  }
}
