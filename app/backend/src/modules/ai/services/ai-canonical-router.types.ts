import type { AiAgentDomain } from "./ai-runtime-types";
import type {
  AiAnswerObligation,
  AiCanonicalOperation,
} from "./ai-canonical-plan.types";

export type AiCanonicalRouteStatus =
  | "ROUTABLE"
  | "PARTIALLY_ROUTABLE"
  | "LOCAL_KNOWLEDGE"
  | "SAFE_GUIDANCE"
  | "CLARIFICATION"
  | "UNSUPPORTED";

export type AiCanonicalCapabilityKind =
  | "REGISTERED_READ"
  | "LEGACY_READ_ADAPTER"
  | "LOCAL_KNOWLEDGE"
  | "SAFE_GUIDANCE";

export type AiCanonicalCapabilityProposal = Readonly<{
  capabilityId: string;
  kind: AiCanonicalCapabilityKind;
  domain: AiAgentDomain;
  operation: AiCanonicalOperation;
  readOnly: true;
  permissionTool: string | null;
  requiredEvidenceKeys: readonly string[];
  reason: string;
}>;

export type AiCanonicalObligationRoute = Readonly<{
  obligationId: string;
  operation: AiCanonicalOperation;
  subject: string;
  capabilityId: string | null;
  supported: boolean;
  reason: string;
}>;

export type AiCanonicalRouteDecision = Readonly<{
  routeVersion: "4.1-phase2a";
  status: AiCanonicalRouteStatus;
  domain: AiAgentDomain;
  primaryOperation: AiCanonicalOperation;
  capabilities: readonly AiCanonicalCapabilityProposal[];
  obligationRoutes: readonly AiCanonicalObligationRoute[];
  unsupportedReasons: readonly string[];
  /** Phase 2A is diagnostics-only. This must remain false. */
  executionAllowed: false;
}>;

export type AiCanonicalRouteInput = Readonly<{
  domain: AiAgentDomain;
  operation: AiCanonicalOperation;
  obligations: readonly AiAnswerObligation[];
}>;
