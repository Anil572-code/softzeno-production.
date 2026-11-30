import { Injectable } from "@nestjs/common";
import type { AiRuntimePlan } from "./ai-runtime-types";
import type { AiBusinessQuery, AiResultEvaluation } from "./ai-reasoning-types";

@Injectable()
export class AiResultEvaluatorService {
  evaluate(plan: AiRuntimePlan, output: unknown): AiResultEvaluation {
    if (plan.tool !== "business_query") {
      return { answersQuestion: true, missingEvidence: [] };
    }

    const query = plan.metadata?.businessQuery as AiBusinessQuery | undefined;
    const value = output as Record<string, unknown> | null;
    if (!query || !value) {
      return {
        answersQuestion: false,
        missingEvidence: ["businessQuery", "toolOutput"],
        answerOverride:
          "I understood the question, but the business query did not return usable evidence.",
      };
    }

    const missing: string[] = [];
    if (query.operation === "COUNT" && typeof value.count !== "number") {
      missing.push("count");
    }
    if (query.operation === "LIST" && !Array.isArray(value.rows)) {
      missing.push("rows");
    }
    if (["DETAIL", "RANK"].includes(query.operation) && !("record" in value)) {
      missing.push("record");
    }
    if (query.domain === "IRD" && typeof value.invoiceCount !== "number") {
      missing.push("invoiceCount");
    }

    const explicitlyAnswerable = value.answersQuestion !== false;
    return {
      answersQuestion: explicitlyAnswerable && missing.length === 0,
      missingEvidence: missing,
      answerOverride:
        missing.length > 0
          ? `I understood the request, but the current capability did not return ${missing.join(
              ", ",
            )}. I will not substitute an unrelated summary.`
          : undefined,
    };
  }
}
