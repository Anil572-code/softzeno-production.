import { Injectable } from "@nestjs/common";
import type { AiRuntimePlan } from "./ai-runtime-types";

@Injectable()
export class AiGroundingVerifierService {
  verify(plan: AiRuntimePlan, answer: string) {
    const unsafeTokens = ["undefined", "NaN", "Infinity"];
    const hasUnsafeToken = unsafeTokens.some((token) => answer.includes(token));
    if (!hasUnsafeToken) {
      return { answer, grounded: true, warnings: [] as string[] };
    }
    return {
      answer:
        "I retrieved the data, but the result contained an invalid value. I am not presenting an unreliable answer.",
      grounded: false,
      warnings: ["invalid_numeric_or_missing_value"],
    };
  }
}
