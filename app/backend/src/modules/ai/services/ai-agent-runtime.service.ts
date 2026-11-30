import { Injectable } from "@nestjs/common";
import { AiProviderService } from "./ai-provider.service";
import { AiSmalltalkService } from "./ai-smalltalk.service";
import { AiRuntimeSafetyService } from "./ai-runtime-safety.service";
import { AiRuntimeMemoryService } from "./ai-runtime-memory.service";
import { AiEntityResolverService } from "./ai-entity-resolver.service";
import { AiRuntimePlannerService } from "./ai-runtime-planner.service";
import { AiRuntimeToolExecutorService } from "./ai-runtime-tool-executor.service";
import { AiRuntimeAnswerComposerService } from "./ai-runtime-answer-composer.service";
import { AiConversationKnowledgeService } from "./ai-conversation-knowledge.service";
import { AiSecurityPolicyService } from "./ai-security-policy.service";
import { AiAgentDecisionPlannerService } from "./ai-agent-decision-planner.service";
import { AiFuzzyNormalizerService } from "./ai-fuzzy-normalizer.service";
import { AiUnifiedUnderstandingService } from "./ai-unified-understanding.service";
import { AiReasoningOrchestratorService } from "./ai-reasoning-orchestrator.service";
import { AiResultEvaluatorService } from "./ai-result-evaluator.service";
import { AiGroundingVerifierService } from "./ai-grounding-verifier.service";
import { AiCanonicalRuntimeBridgeService } from "./ai-canonical-runtime-bridge.service";
import type {
  AiRuntimeInput,
  AiRuntimePlan,
  AiRuntimeResponse,
  AiRuntimeState,
} from "./ai-runtime-types";

@Injectable()
export class AiAgentRuntimeService {
  constructor(
    private readonly smalltalk: AiSmalltalkService,
    private readonly safety: AiRuntimeSafetyService,
    private readonly memory: AiRuntimeMemoryService,
    private readonly entities: AiEntityResolverService,
    private readonly planner: AiRuntimePlannerService,
    private readonly executor: AiRuntimeToolExecutorService,
    private readonly composer: AiRuntimeAnswerComposerService,
    private readonly provider: AiProviderService,
    private readonly conversationKnowledge: AiConversationKnowledgeService,
    private readonly securityPolicy: AiSecurityPolicyService,
    private readonly decisionPlanner: AiAgentDecisionPlannerService,
    private readonly normalizer: AiFuzzyNormalizerService,
    private readonly understanding: AiUnifiedUnderstandingService,
    private readonly reasoning: AiReasoningOrchestratorService,
    private readonly resultEvaluator: AiResultEvaluatorService,
    private readonly groundingVerifier: AiGroundingVerifierService,
    private readonly canonicalBridge: AiCanonicalRuntimeBridgeService,
  ) {}

  async handle(input: AiRuntimeInput): Promise<AiRuntimeResponse> {
    if (this.canonicalBridge.mode() === "OFF") {
      return this.handleLegacy(input);
    }

    const startedAt = Date.now();
    const state = await this.memory.load(input.businessId, input.conversationId);
    const actorUserId = String(input.user.userId || input.user.id || "").trim();
    const v41State = actorUserId
      ? await this.memory.loadV41({
          businessId: input.businessId,
          actorUserId,
          conversationId: input.conversationId,
        })
      : null;
    const normalization = this.normalizer.normalize(input.message);
    const message = normalization.normalizedText || input.message;
    const resolved = await this.entities.resolve(input.businessId, message);
    const canonicalContext = this.canonicalBridge.prepare({
      runtimeInput: input,
      normalizedMessage: message,
      resolvedEntities: resolved,
      previousState: v41State,
    });

    if (this.canonicalBridge.shouldEnforce(canonicalContext)) {
      const response = await this.resolvePlan({
        input,
        message,
        plan: canonicalContext!.legacyPlan!,
        state,
        startedAt,
        origin:
          canonicalContext!.mode === "PILOT"
            ? "ai_canonical_v41_pilot"
            : "ai_canonical_v41_enforce",
      });
      return this.canonicalBridge.attach(response, canonicalContext);
    }

    const response = await this.handleLegacy(input, {
      startedAt,
      state,
      normalization,
      message,
      resolved,
    });
    return this.canonicalBridge.attach(response, canonicalContext);
  }

  private async handleLegacy(
    input: AiRuntimeInput,
    prepared?: {
      startedAt: number;
      state: AiRuntimeState;
      normalization: ReturnType<AiFuzzyNormalizerService["normalize"]>;
      message: string;
      resolved: Awaited<ReturnType<AiEntityResolverService["resolve"]>>;
    },
  ): Promise<AiRuntimeResponse> {
    const startedAt = prepared?.startedAt ?? Date.now();
    const state =
      prepared?.state ??
      (await this.memory.load(input.businessId, input.conversationId));
    const normalization =
      prepared?.normalization ?? this.normalizer.normalize(input.message);
    const message = prepared?.message || normalization.normalizedText || input.message;

    const safetyPlan = this.safety.restrictedActionPlan(message);
    if (safetyPlan) {
      return this.fromPlan(
        safetyPlan,
        state,
        startedAt,
        true,
        "restricted_action_guard",
        "DENIED",
      );
    }

    const resolved =
      prepared?.resolved ??
      (await this.entities.resolve(input.businessId, message));

    const reasoningPlan = this.reasoning.plan({
      message,
      pageContext: input.pageContext,
      user: input.user,
      state,
      entities: resolved,
    });
    if (reasoningPlan) {
      return this.resolvePlan({
        input,
        message,
        plan: reasoningPlan,
        state,
        startedAt,
        origin: "ai_reasoning_orchestrator",
      });
    }

    const understandingPlan = this.understanding.plan({
      originalMessage: input.message,
      message,
      pageContext: input.pageContext,
      user: input.user,
      state,
      entities: resolved,
      corrections: normalization.corrections,
    });
    if (understandingPlan) {
      return this.resolvePlan({
        input,
        message,
        plan: understandingPlan,
        state,
        startedAt,
        origin: "ai_unified_understanding",
      });
    }

    const criticalConversation = this.conversationKnowledge.tryCriticalAnswer(
      message,
      input.user,
      input.pageContext,
      state,
    );
    if (criticalConversation) {
      return this.fromPlan(
        criticalConversation,
        state,
        startedAt,
        false,
        "ai_conversation_critical",
        "SUCCESS",
      );
    }

    const agentDecisionPlan = await this.decisionPlanner.plan({
      message,
      user: input.user,
      pageContext: input.pageContext,
      state,
      entities: resolved,
    });
    if (agentDecisionPlan) {
      return this.resolvePlan({
        input,
        message,
        plan: agentDecisionPlan,
        state,
        startedAt,
        origin: "ai_agent_decision_planner",
      });
    }

    const canUseConversationBrain =
      !this.isWorkflowQuestion(message) &&
      this.securityPolicy.shouldUseProviderForConversation(
        message,
        input.user,
        resolved,
        state,
      );

    if (canUseConversationBrain) {
      const safeContext = [
        this.securityPolicy.providerContext({
          user: input.user,
          pageContext: input.pageContext,
          state,
          entities: resolved,
        }),
        this.conversationKnowledge.buildSafeProviderKnowledge(
          message,
          input.user,
          input.pageContext,
          state,
          resolved,
        ),
      ].join("\n\n");

      const providerAnswer = await this.provider.generateConversationAnswer({
        message,
        user: input.user,
        pageContext: input.pageContext,
        suggestedQuestions: this.conversationSuggestions(),
        safeContext,
      });

      if (providerAnswer) {
        const providerPlan: AiRuntimePlan = {
          action: "DIRECT_ANSWER",
          tool: "none",
          mode: "GENERAL",
          reason: "provider-conversation-brain",
          confidence: 0.93,
          answer: providerAnswer,
          entities: resolved,
          statePatch: {
            pendingClarification: null,
            lastConversationTopic:
              resolved.moduleName ||
              state.lastConversationTopic ||
              "conversation",
            lastModule: resolved.moduleName || state.lastModule || null,
            lastIntent: "provider_conversation",
          },
          metadata: {
            provider: String(process.env.SOFTZENO_AI_PROVIDER || "nvidia"),
            model: String(
              process.env.SOFTZENO_AI_MODEL ||
                "nvidia/nemotron-3-ultra-550b-a55b",
            ),
            safeProviderMode: true,
            businessDataSentToProvider: false,
            normalizedMessage: message,
            corrections: normalization.corrections,
          },
        };
        return this.fromPlan(
          providerPlan,
          state,
          startedAt,
          false,
          "ai_provider_conversation",
          "SUCCESS",
        );
      }

      const fallbackKnowledge = this.conversationKnowledge.tryFallbackAnswer(
        message,
        input.user,
        input.pageContext,
        state,
        resolved,
      );
      if (fallbackKnowledge) {
        return this.fromPlan(
          fallbackKnowledge,
          state,
          startedAt,
          false,
          "ai_conversation_knowledge",
          "SUCCESS",
        );
      }
    }

    const localKnowledge = this.conversationKnowledge.tryFallbackAnswer(
      message,
      input.user,
      input.pageContext,
      state,
      resolved,
    );
    if (localKnowledge) {
      return this.fromPlan(
        localKnowledge,
        state,
        startedAt,
        false,
        "ai_conversation_knowledge",
        "SUCCESS",
      );
    }

    const smalltalkPlan = this.smalltalk.tryAnswer(
      message,
      input.user,
      input.pageContext,
    );
    if (smalltalkPlan) {
      return this.fromPlan(
        smalltalkPlan,
        state,
        startedAt,
        false,
        "ai_runtime_smalltalk",
        "SUCCESS",
      );
    }

    const localPlan = this.planner.plan(message, resolved, state);
    return this.resolvePlan({
      input,
      message,
      plan: localPlan,
      state,
      startedAt,
      origin: "ai_runtime_planner",
    });
  }

  private async resolvePlan(args: {
    input: AiRuntimeInput;
    message: string;
    plan: AiRuntimePlan;
    state: AiRuntimeState;
    startedAt: number;
    origin: string;
  }): Promise<AiRuntimeResponse> {
    const { input, message, plan, state, startedAt, origin } = args;

    if (plan.action === "SAFETY_BLOCK") {
      return this.fromPlan(plan, state, startedAt, true, origin, "DENIED");
    }

    if (
      plan.action === "DIRECT_ANSWER" ||
      plan.action === "ASK_CLARIFICATION" ||
      plan.action === "FALLBACK"
    ) {
      return this.fromPlan(
        plan,
        state,
        startedAt,
        false,
        origin,
        plan.action === "FALLBACK" ? "SKIPPED" : "SUCCESS",
      );
    }

    if (plan.action !== "RUN_TOOL") {
      return this.fromPlan(
        {
          action: "FALLBACK",
          tool: "none",
          mode: "HELP",
          reason: "unsupported_runtime_action",
          confidence: 0.2,
          answer: "I need a little more detail to help correctly.",
          statePatch: { pendingClarification: null },
        },
        state,
        startedAt,
        false,
        origin,
        "SKIPPED",
      );
    }

    if (!this.safety.canRunRuntimePlan(input.user, plan)) {
      const deniedPlan: AiRuntimePlan = {
        action: "SAFETY_BLOCK",
        tool: plan.tool,
        mode: plan.mode,
        reason: "permission-denied",
        confidence: 1,
        answer: this.safety.deniedAnswerForPlan(plan),
        statePatch: { pendingClarification: null },
      };
      return this.fromPlan(
        deniedPlan,
        state,
        startedAt,
        true,
        String(plan.tool),
        "DENIED",
      );
    }

    const effectiveMessage =
      typeof plan.metadata?.effectiveMessage === "string"
        ? plan.metadata.effectiveMessage
        : message;
    const output = await this.executor.execute(
      input.businessId,
      effectiveMessage,
      plan,
    );
    const evaluation = this.resultEvaluator.evaluate(plan, output);
    const composedAnswer = evaluation.answersQuestion
      ? this.composer.composeToolAnswer(plan, output, effectiveMessage)
      : evaluation.answerOverride ||
        "I understood the question, but the current result did not answer it exactly.";
    const grounding = this.groundingVerifier.verify(plan, composedAnswer);
    const answer = grounding.answer;
    const nextState = this.memory.merge(state, {
      ...(plan.statePatch || {}),
      lastTool: plan.tool,
      lastIntent: plan.reason,
      lastResultTool: plan.tool,
      lastResultDomain: plan.statePatch?.lastDomain || state.lastDomain || null,
      lastResultSpeechAct:
        plan.statePatch?.lastSpeechAct || state.lastSpeechAct || null,
      lastResultDateReference:
        plan.statePatch?.lastDateReference || state.lastDateReference || null,
      pendingClarification: null,
    });

    return {
      answer,
      mode: plan.mode,
      restricted: false,
      sources: this.composer.sourcesFor(plan),
      suggestedQuestions: this.composer.suggestedQuestions(),
      metadata: this.metadata(
        plan,
        state,
        nextState,
        { output, evaluation, grounding },
        Date.now() - startedAt,
      ),
      toolLogName: String(plan.tool),
      toolLogStatus: "SUCCESS",
      rawToolOutput: output,
    };
  }

  private fromPlan(
    plan: AiRuntimePlan,
    state: AiRuntimeState,
    startedAt: number,
    restricted: boolean,
    toolLogName: string,
    toolLogStatus: "SUCCESS" | "DENIED" | "FAILED" | "SKIPPED",
  ): AiRuntimeResponse {
    const answer =
      plan.answer ||
      plan.clarification ||
      "I need a little more detail to help correctly.";
    const nextState = this.memory.merge(
      state,
      plan.statePatch || { pendingClarification: null },
    );
    return {
      answer,
      mode: plan.mode,
      restricted,
      sources: this.composer.sourcesFor(plan),
      suggestedQuestions: plan.options?.length
        ? plan.options
        : this.composer.suggestedQuestions(),
      metadata: this.metadata(
        plan,
        state,
        nextState,
        plan.metadata || null,
        Date.now() - startedAt,
      ),
      toolLogName,
      toolLogStatus,
      rawToolOutput: plan.metadata || null,
    };
  }

  private metadata(
    plan: AiRuntimePlan,
    previousState: AiRuntimeState,
    nextState: AiRuntimeState,
    output: unknown,
    durationMs: number,
  ) {
    return {
      aiRuntime: {
        version: "v12.0-reasoning-planning",
        plan: {
          action: plan.action,
          tool: plan.tool,
          reason: plan.reason,
          confidence: plan.confidence,
          options: plan.options || [],
          entities: plan.entities || {},
          metadata: plan.metadata || {},
        },
        security: {
          providerSafeMode: plan.reason === "provider-conversation-brain",
          businessDataSentToProvider: false,
        },
        previousState,
        state: nextState,
        durationMs,
        outputPreview: this.preview(output),
      },
    };
  }

  private isWorkflowQuestion(message: string) {
    const text = String(message || "")
      .toLowerCase()
      .replace(/[–—-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const asksForSteps =
      /\b(how to|how do i|how can i|guide me|steps|process|teach me|show me how)\b/.test(
        text,
      );
    const domain =
      /\b(day in|day out|business day|pos|order|kot|bot|bill|invoice|payment|cash|inventory|stock|ledger|report|settings|ird|fiscal|table|menu)\b/.test(
        text,
      );
    return asksForSteps && domain;
  }

  private preview(output: unknown) {
    if (!output) return null;
    try {
      return JSON.parse(JSON.stringify(output).slice(0, 2000));
    } catch {
      return null;
    }
  }

  private conversationSuggestions() {
    return [
      "How do I start Day In?",
      "How many bills are there today?",
      "What were yesterday's sales?",
      "What can we do to improve sales?",
      "What is this page?",
      "Show low-stock items.",
    ];
  }
}
