import { Injectable } from "@nestjs/common";
import type {
  AiBusinessQuery,
  AiCapabilityDefinition,
  AiPlanValidation,
} from "./ai-reasoning-types";

@Injectable()
export class AiPlanValidatorService {
  validate(
    query: AiBusinessQuery,
    capability: AiCapabilityDefinition | null,
  ): AiPlanValidation {
    const issues: string[] = [];
    if (!capability) {
      issues.push("No registered capability supports this business query.");
      return { valid: false, issues };
    }
    if (capability.domain !== query.domain) {
      issues.push("Capability domain does not match the compiled query.");
    }
    if (!capability.operations.includes(query.operation)) {
      issues.push("Capability does not support the requested operation.");
    }
    for (const [key, value] of Object.entries(query.filters)) {
      if (value === null || value === undefined) continue;
      if (Array.isArray(value) && value.length === 0) continue;
      if (!capability.supportedFilters.includes(key as never)) {
        issues.push(`Capability does not support filter ${key}.`);
      }
    }
    return { valid: issues.length === 0, issues };
  }
}
