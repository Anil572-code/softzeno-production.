import { Injectable } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import { AiConversationReferenceService } from "./ai-conversation-reference.service";
import { understandSoftzenoMessage } from "./ai-understanding-engine";
import { AiBusinessQueryCompilerService } from "./ai-business-query-compiler.service";
import { AiCapabilityRegistryService } from "./ai-capability-registry.service";
import { AiPlanValidatorService } from "./ai-plan-validator.service";
import type {
  AiResolvedEntities,
  AiRuntimePlan,
  AiRuntimeState,
} from "./ai-runtime-types";

export type AiReasoningOrchestratorInput = {
  message: string;
  pageContext?: string;
  user: SoftzenoAiUser;
  state: AiRuntimeState;
  entities: AiResolvedEntities;
};

@Injectable()
export class AiReasoningOrchestratorService {
  constructor(
    private readonly references: AiConversationReferenceService,
    private readonly compiler: AiBusinessQueryCompilerService,
    private readonly capabilities: AiCapabilityRegistryService,
    private readonly validator: AiPlanValidatorService,
  ) {}

  plan(input: AiReasoningOrchestratorInput): AiRuntimePlan | null {
    const detected = understandSoftzenoMessage({
      message: input.message,
      state: input.state,
    });
    const reference = this.references.resolve({
      message: input.message,
      state: input.state,
      detected,
    });
    const query = this.compiler.compile({
      message: reference.effectiveMessage,
      understanding: reference.understanding,
      state: input.state,
    });
    if (!query) return null;

    const capability = this.capabilities.resolve(query);
    const validation = this.validator.validate(query, capability);
    if (!validation.valid || !capability) {
      return {
        action: "ASK_CLARIFICATION",
        tool: "none",
        mode: "HELP",
        reason: "reasoning_plan_validation_failed",
        confidence: query.confidence,
        clarification:
          "I understood the request, but I need a more specific scope before I can query it safely.",
        options: [
          "Specify the date or period",
          "Specify whether you want a count or a list",
        ],
        statePatch: {
          lastBusinessQuery: query,
          pendingClarification: {
            type: "GENERAL_CHOICE",
            domain: reference.understanding.domain,
            speechAct: reference.understanding.speechAct,
            dateReference: query.filters.dateReference || null,
            missingEntities: ["RESULT_SCOPE"],
            sourceReason: validation.issues.join(" "),
          },
        },
        metadata: {
          reasoningVersion: "v4.0",
          businessQuery: query,
          validation,
          effectiveMessage: reference.effectiveMessage,
        },
      };
    }

    return {
      action: "RUN_TOOL",
      tool: "business_query",
      mode: "BUSINESS_DATA",
      reason: `reasoning_${capability.name}`,
      confidence: Math.max(query.confidence, 0.9),
      entities: input.entities,
      statePatch: {
        lastDomain: reference.understanding.domain,
        lastSpeechAct: reference.understanding.speechAct,
        lastDateReference: query.filters.dateReference || null,
        lastBusinessQuery: query,
        pendingClarification: null,
      },
      metadata: {
        reasoningVersion: "v4.0",
        businessQuery: query,
        capability: capability.name,
        permissionTool: capability.permissionTool,
        expectedEvidence: capability.expectedEvidence,
        effectiveMessage: reference.effectiveMessage,
        referenceSource: reference.referenceSource,
      },
    };
  }
}
