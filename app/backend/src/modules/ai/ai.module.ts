import { Module } from "@nestjs/common";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { AiController } from "./controllers/ai.controller";
import { AiService } from "./services/ai.service";
import { AiAuditService } from "./services/ai-audit.service";
import { AiPermissionService } from "./services/ai-permission.service";
import { AiToolsService } from "./services/ai-tools.service";
import { AiHelpDocsService } from "./services/ai-help-docs.service";
import { AiProviderService } from "./services/ai-provider.service";
import { AiDomainKnowledgeService } from "./services/ai-domain-knowledge.service";
import { AiEntityExtractorService } from "./services/ai-entity-extractor.service";
import { AiIntentClassifierService } from "./services/ai-intent-classifier.service";
import { AiToolRegistryService } from "./services/ai-tool-registry.service";
import { AiAnswerComposerService } from "./services/ai-answer-composer.service";
import { AiEvaluationService } from "./services/ai-evaluation.service";
import { AiConversationStateService } from "./services/ai-conversation-state.service";
import { AiContextSnapshotService } from "./services/ai-context-snapshot.service";
import { AiClarificationService } from "./services/ai-clarification.service";
import { AiSuggestionService } from "./services/ai-suggestion.service";
import { AiReadonlyDecisionService } from "./services/ai-readonly-decision.service";
import { AiAgentOrchestratorService } from "./services/ai-agent-orchestrator.service";
import { AiSemanticPlannerService } from "./services/ai-semantic-planner.service";
import { AiFuzzyNormalizerService } from "./services/ai-fuzzy-normalizer.service";
import { AiAgentRuntimeService } from "./services/ai-agent-runtime.service";
import { AiSmalltalkService } from "./services/ai-smalltalk.service";
import { AiRuntimeSafetyService } from "./services/ai-runtime-safety.service";
import { AiRuntimeMemoryService } from "./services/ai-runtime-memory.service";
import { AiEntityResolverService } from "./services/ai-entity-resolver.service";
import { AiRuntimePlannerService } from "./services/ai-runtime-planner.service";
import { AiRuntimeToolExecutorService } from "./services/ai-runtime-tool-executor.service";
import { AiRuntimeAnswerComposerService } from "./services/ai-runtime-answer-composer.service";
import { AiConversationKnowledgeService } from "./services/ai-conversation-knowledge.service";
import { AiSecurityPolicyService } from "./services/ai-security-policy.service";
import { AiAgentDecisionPlannerService } from "./services/ai-agent-decision-planner.service";
import { AiGroundedKnowledgeService } from "./services/ai-grounded-knowledge.service";
import { AiUnifiedUnderstandingService } from "./services/ai-unified-understanding.service";
import { AiConversationReferenceService } from "./services/ai-conversation-reference.service";
import { AiReasoningOrchestratorService } from "./services/ai-reasoning-orchestrator.service";
import { AiBusinessQueryCompilerService } from "./services/ai-business-query-compiler.service";
import { AiCapabilityRegistryService } from "./services/ai-capability-registry.service";
import { AiPlanValidatorService } from "./services/ai-plan-validator.service";
import { AiResultEvaluatorService } from "./services/ai-result-evaluator.service";
import { AiGroundingVerifierService } from "./services/ai-grounding-verifier.service";
import { AiCanonicalPlanService } from "./services/ai-canonical-plan.service";
import { AiContextReducerService } from "./services/ai-context-reducer.service";
import { AiDateRangeResolverService } from "./services/ai-date-range-resolver.service";
import { AiCanonicalRuntimeBridgeService } from "./services/ai-canonical-runtime-bridge.service";
import { AiCanonicalRouterService } from "./services/ai-canonical-router.service";
import { AiCanonicalExecutionGateService } from "./services/ai-canonical-execution-gate.service";

@Module({
  imports: [PrismaModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiPermissionService,
    AiToolsService,
    AiHelpDocsService,
    AiAuditService,
    AiProviderService,
    AiDomainKnowledgeService,
    AiEntityExtractorService,
    AiIntentClassifierService,
    AiToolRegistryService,
    AiAnswerComposerService,
    AiEvaluationService,
    AiConversationStateService,
    AiContextSnapshotService,
    AiClarificationService,
    AiSuggestionService,
    AiReadonlyDecisionService,
    AiAgentOrchestratorService,
    AiFuzzyNormalizerService,
    AiSemanticPlannerService,
    AiAgentRuntimeService,
    AiSmalltalkService,
    AiRuntimeSafetyService,
    AiRuntimeMemoryService,
    AiEntityResolverService,
    AiRuntimePlannerService,
    AiRuntimeToolExecutorService,
    AiRuntimeAnswerComposerService,
    AiConversationKnowledgeService,
    AiSecurityPolicyService,
    AiAgentDecisionPlannerService,
    AiGroundedKnowledgeService,
    AiConversationReferenceService,
    AiUnifiedUnderstandingService,
    AiReasoningOrchestratorService,
    AiBusinessQueryCompilerService,
    AiCapabilityRegistryService,
    AiPlanValidatorService,
    AiResultEvaluatorService,
    AiGroundingVerifierService,
    // v4.1 canonical bridge. OFF by default; PILOT requires an explicit allowlist.
    AiCanonicalPlanService,
    AiContextReducerService,
    AiDateRangeResolverService,
    AiCanonicalRuntimeBridgeService,
    AiCanonicalRouterService,
    AiCanonicalExecutionGateService,
  ],
  exports: [AiService],
})
export class AiModule {}
