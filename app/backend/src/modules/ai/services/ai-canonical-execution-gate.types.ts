import type {
  AiCanonicalOperation,
  AiCanonicalTurnPlan,
} from "./ai-canonical-plan.types";
import type { AiCanonicalRouteDecision } from "./ai-canonical-router.types";
import type { AiRuntimePlan } from "./ai-runtime-types";

export type AiCanonicalExecutionMode =
  | "OFF"
  | "SHADOW"
  | "PILOT"
  | "ENFORCE";

export type AiCanonicalExecutionGuardSummary = Readonly<{
  activeMode: boolean;
  allowlistConfigured: boolean;
  routeFullySupported: boolean;
  singleObligation: boolean;
  singleRegisteredRead: boolean;
  readOnlyIntent: boolean;
  noClarification: boolean;
  minimumConfidenceMet: boolean;
  supportedPilotOperation: boolean;
  boundedListLimit: boolean;
  temporalDetailSelection: boolean;
  adapterCoversCanonicalFilters: boolean;
  adapterMatchesRoute: boolean;
}>;

export type AiCanonicalExecutionDecision = Readonly<{
  decisionVersion: "4.1-phase2d";
  mode: AiCanonicalExecutionMode;
  eligible: boolean;
  selected: boolean;
  executionAllowed: boolean;
  capabilityId: string | null;
  operation: AiCanonicalOperation;
  allowlistToken: string | null;
  effectiveAllowlist: readonly string[];
  reason: string;
  guards: AiCanonicalExecutionGuardSummary;
}>;

export type AiCanonicalExecutionGateInput = Readonly<{
  mode: AiCanonicalExecutionMode;
  plan: AiCanonicalTurnPlan;
  route: AiCanonicalRouteDecision;
  legacyPlan: AiRuntimePlan | null;
  allowlistValue?: string | null;
}>;
