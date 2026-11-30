export type PremiumSeatingDesign =
  | "chair"
  | "stool"
  | "sofa"
  | "long-sofa"
  | "lounge"
  | "bench";

export type PremiumSeatingBehavior = "individual" | "continuous";

export type PremiumSeatingModelDefinition = {
  value: string;
  label: string;
  design: PremiumSeatingDesign;
  behavior: PremiumSeatingBehavior;
  minCount: number;
  maxCount: number;
  keywords: readonly string[];
  description: string;
};

export type PremiumSeatingDesignDefinition = {
  value: PremiumSeatingDesign;
  label: string;
  description: string;
  defaultModel: string;
};

export const PREMIUM_SEATING_DESIGNS = [
  {
    value: "chair",
    label: "Chair",
    description: "Premium individual restaurant and café dining chairs.",
    defaultModel: "dining-chair",
  },
  {
    value: "stool",
    label: "Stool",
    description: "Compact individual stools for café, counter, and bar seating.",
    defaultModel: "round-stool",
  },
  {
    value: "sofa",
    label: "Sofa",
    description: "One-person premium hospitality sofa units.",
    defaultModel: "box-sofa",
  },
  {
    value: "long-sofa",
    label: "Long Sofa",
    description: "Connected premium hospitality sofas with capacity configured separately.",
    defaultModel: "banquette-sofa",
  },
  {
    value: "lounge",
    label: "Lounge",
    description: "Deep one-person lounge seating for relaxed hospitality spaces.",
    defaultModel: "cube-lounge",
  },
  {
    value: "bench",
    label: "Bench",
    description: "Connected restaurant benches with a compact architectural profile.",
    defaultModel: "wooden-bench",
  },
] as const satisfies readonly PremiumSeatingDesignDefinition[];

// SOFTZENO_PREMIUM_SEATING_V37_FINAL_23_MODEL_DESIGN_SYSTEM
export const PREMIUM_SEATING_MODELS = [
  // Chairs — 8 models
  {
    value: "dining-chair",
    label: "Dining Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["dining", "restaurant", "padded", "wood"],
    description: "Balanced restaurant chair with a padded seat and a refined wood back rail.",
  },
  {
    value: "cafe-chair",
    label: "Café Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["cafe", "compact", "spindle", "wood"],
    description: "Compact café chair with a curved spindle back and a softly rounded seat.",
  },
  {
    value: "curved-back-chair",
    label: "Curved Back Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["curved", "back", "upholstered", "hospitality"],
    description: "Sculpted dining chair with a low wraparound back and inset cushion.",
  },
  {
    value: "arched-back-chair",
    label: "Arched Back Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["arched", "crown", "formal", "chair"],
    description: "Elegant dining chair with a pronounced arched back and clean open centre.",
  },
  {
    value: "arm-chair",
    label: "Arm Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 6,
    keywords: ["arm", "dining", "premium", "upholstered"],
    description: "Premium dining chair with short arms, a padded back, and a compact frame.",
  },
  {
    value: "slim-chair",
    label: "Slim Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["slim", "minimal", "metal", "chair"],
    description: "Lightweight hospitality chair with slim frame rails and a narrow upholstered body.",
  },
  {
    value: "wood-back-chair",
    label: "Wood-Back Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["wood", "back", "restaurant", "minimal"],
    description: "Clean all-wood restaurant chair with a shaped back rail and solid seat slab.",
  },
  {
    value: "soft-chair",
    label: "Soft Chair",
    design: "chair",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["soft", "padded", "side", "chair"],
    description: "Armless padded side chair with soft edges and a separate back cushion.",
  },

  // Stools — 3 models
  {
    value: "round-stool",
    label: "Round Stool",
    design: "stool",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["round", "backless", "compact", "stool"],
    description: "Premium round stool with a stitched top and subtle four-point base.",
  },
  {
    value: "square-stool",
    label: "Square Stool",
    design: "stool",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["square", "padded", "compact", "stool"],
    description: "Soft-square padded stool with a clean inset cushion and compact supports.",
  },
  {
    value: "bistro-stool",
    label: "Bistro Stool",
    design: "stool",
    behavior: "individual",
    minCount: 1,
    maxCount: 8,
    keywords: ["bistro", "bar", "back", "footrest"],
    description: "Hospitality stool with a curved low back, upholstered seat, and footrest cue.",
  },

  // Sofa — 3 one-person models
  {
    value: "box-sofa",
    label: "Box Sofa",
    design: "sofa",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["box", "single", "square", "sofa"],
    description: "One-person sofa with tailored square arms and a crisp inset cushion.",
  },
  {
    value: "club-sofa",
    label: "Club Sofa",
    design: "sofa",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["club", "single", "plush", "sofa"],
    description: "One-person club sofa with fuller arms, a deep cushion, and a premium recessed base.",
  },
  {
    value: "soft-sofa",
    label: "Soft Sofa",
    design: "sofa",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["soft", "single", "rounded", "sofa"],
    description: "One-person soft-edged sofa with a curved back, slim arms, and refined piping.",
  },

  // Long Sofa — 3 style models; capacity is separate
  {
    value: "banquette-sofa",
    label: "Banquette Sofa",
    design: "long-sofa",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["banquette", "restaurant", "channel", "sofa"],
    description: "Compact restaurant banquette with a continuous seat and low channelled back.",
  },
  {
    value: "channel-sofa",
    label: "Channel Sofa",
    design: "long-sofa",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["channel", "premium", "upholstered", "sofa"],
    description: "Premium long sofa with segmented box cushions and matching back channels.",
  },
  {
    value: "track-arm-long-sofa",
    label: "Track-Arm Long Sofa",
    design: "long-sofa",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["track", "arm", "tailored", "long sofa"],
    description: "Tailored hospitality sofa with slim track arms, a framed back, and connected cushions.",
  },

  // Lounge — 3 models
  {
    value: "cube-lounge",
    label: "Cube Lounge",
    design: "lounge",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["cube", "box", "lounge", "compact"],
    description: "Compact box lounge chair with a deep inset cushion and low padded arms.",
  },
  {
    value: "club-lounge",
    label: "Club Lounge",
    design: "lounge",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["club", "rounded", "lounge", "premium"],
    description: "Rounded hospitality lounge chair with a contained club silhouette and deep seat.",
  },
  {
    value: "barrel-lounge",
    label: "Barrel Lounge",
    design: "lounge",
    behavior: "individual",
    minCount: 1,
    maxCount: 4,
    keywords: ["barrel", "wrap", "lounge", "curved"],
    description: "Sculpted barrel lounge with a continuous curved back and open front.",
  },

  // Bench — 3 models
  {
    value: "wooden-bench",
    label: "Wooden Bench",
    design: "bench",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["wood", "backless", "bench", "slab"],
    description: "Solid hospitality bench with a shaped wood slab and compact supports.",
  },
  {
    value: "upholstered-bench",
    label: "Upholstered Bench",
    design: "bench",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["upholstered", "padded", "bench", "channel"],
    description: "Shallow premium padded bench with restrained channel stitching and a recessed base.",
  },
  {
    value: "slim-frame-bench",
    label: "Slim Frame Bench",
    design: "bench",
    behavior: "continuous",
    minCount: 2,
    maxCount: 8,
    keywords: ["slim", "frame", "modern", "bench"],
    description: "Minimal framed bench with a thin upholstered pad and visible structural rails.",
  },
] as const satisfies readonly PremiumSeatingModelDefinition[];

export type PremiumSeatingSilhouette =
  | "upright-chair"
  | "backless-stool"
  | "high-stool"
  | "single-sofa"
  | "connected-sofa"
  | "lounge-chair"
  | "connected-bench";

export type PremiumSeatingVisualProfile = {
  silhouette: PremiumSeatingSilhouette;
  longFactor: number;
  shortRatio: number;
  minimumLong: number;
  minimumShort: number;
  maximumLongFactor: number;
  maximumShortFactor: number;
  connectedDepthMultiplier?: number;
  connectedMinimumDepth?: number;
  connectedSpanBase?: number;
  connectedSpanStep?: number;
  connectedSpanMaximum?: number;
  connectedPerSideBoost?: number;
  connectedVerticalSpan?: number;
};

// Phase 4D.2E.2B.2A.4 — model geometry is centralized here so the
// editor canvas, the retained Konva renderer and the future model browser
// share one professional source of truth for real furniture proportions.
const PREMIUM_SEATING_VISUAL_PROFILES: Readonly<
  Record<string, PremiumSeatingVisualProfile>
> = {
  "dining-chair": {
    silhouette: "upright-chair",
    longFactor: 0.31,
    shortRatio: 0.72,
    minimumLong: 19,
    minimumShort: 14,
    maximumLongFactor: 0.42,
    maximumShortFactor: 0.31,
  },
  "cafe-chair": {
    silhouette: "upright-chair",
    longFactor: 0.29,
    shortRatio: 0.88,
    minimumLong: 18,
    minimumShort: 15,
    maximumLongFactor: 0.4,
    maximumShortFactor: 0.34,
  },
  "curved-back-chair": {
    silhouette: "upright-chair",
    longFactor: 0.37,
    shortRatio: 1.02,
    minimumLong: 22,
    minimumShort: 20,
    maximumLongFactor: 0.47,
    maximumShortFactor: 0.42,
  },
  "arched-back-chair": {
    silhouette: "upright-chair",
    longFactor: 0.32,
    shortRatio: 0.76,
    minimumLong: 20,
    minimumShort: 15,
    maximumLongFactor: 0.43,
    maximumShortFactor: 0.32,
  },
  "arm-chair": {
    silhouette: "upright-chair",
    longFactor: 0.42,
    shortRatio: 0.98,
    minimumLong: 25,
    minimumShort: 23,
    maximumLongFactor: 0.5,
    maximumShortFactor: 0.45,
  },
  "slim-chair": {
    silhouette: "upright-chair",
    longFactor: 0.26,
    shortRatio: 0.62,
    minimumLong: 16,
    minimumShort: 11,
    maximumLongFactor: 0.34,
    maximumShortFactor: 0.24,
  },
  "wood-back-chair": {
    silhouette: "upright-chair",
    longFactor: 0.31,
    shortRatio: 0.7,
    minimumLong: 19,
    minimumShort: 13,
    maximumLongFactor: 0.42,
    maximumShortFactor: 0.3,
  },
  "soft-chair": {
    silhouette: "upright-chair",
    longFactor: 0.37,
    shortRatio: 0.95,
    minimumLong: 23,
    minimumShort: 21,
    maximumLongFactor: 0.48,
    maximumShortFactor: 0.42,
  },
  "round-stool": {
    silhouette: "backless-stool",
    longFactor: 0.2,
    shortRatio: 1,
    minimumLong: 13,
    minimumShort: 13,
    maximumLongFactor: 0.28,
    maximumShortFactor: 0.28,
  },
  "square-stool": {
    silhouette: "backless-stool",
    longFactor: 0.22,
    shortRatio: 1,
    minimumLong: 14,
    minimumShort: 14,
    maximumLongFactor: 0.3,
    maximumShortFactor: 0.3,
  },
  "bistro-stool": {
    silhouette: "high-stool",
    longFactor: 0.25,
    shortRatio: 0.66,
    minimumLong: 16,
    minimumShort: 11,
    maximumLongFactor: 0.33,
    maximumShortFactor: 0.24,
  },
  "box-sofa": {
    silhouette: "single-sofa",
    longFactor: 0.52,
    shortRatio: 0.82,
    minimumLong: 30,
    minimumShort: 27,
    maximumLongFactor: 0.58,
    maximumShortFactor: 0.38,
  },
  "club-sofa": {
    silhouette: "single-sofa",
    longFactor: 0.56,
    shortRatio: 0.9,
    minimumLong: 33,
    minimumShort: 31,
    maximumLongFactor: 0.62,
    maximumShortFactor: 0.42,
  },
  "soft-sofa": {
    silhouette: "single-sofa",
    longFactor: 0.54,
    shortRatio: 0.86,
    minimumLong: 32,
    minimumShort: 29,
    maximumLongFactor: 0.6,
    maximumShortFactor: 0.4,
  },
  "banquette-sofa": {
    silhouette: "connected-sofa",
    longFactor: 0.56,
    shortRatio: 0.42,
    minimumLong: 30,
    minimumShort: 20,
    maximumLongFactor: 0.58,
    maximumShortFactor: 0.28,
    connectedDepthMultiplier: 1.28,
    connectedMinimumDepth: 34,
    connectedSpanBase: 0.62,
    connectedSpanStep: 0.12,
    connectedSpanMaximum: 1.2,
    connectedPerSideBoost: 0.05,
    connectedVerticalSpan: 0.92,
  },
  "channel-sofa": {
    silhouette: "connected-sofa",
    longFactor: 0.59,
    shortRatio: 0.45,
    minimumLong: 32,
    minimumShort: 22,
    maximumLongFactor: 0.61,
    maximumShortFactor: 0.3,
    connectedDepthMultiplier: 1.38,
    connectedMinimumDepth: 38,
    connectedSpanBase: 0.67,
    connectedSpanStep: 0.12,
    connectedSpanMaximum: 1.25,
    connectedPerSideBoost: 0.05,
    connectedVerticalSpan: 1,
  },
  "track-arm-long-sofa": {
    silhouette: "connected-sofa",
    longFactor: 0.62,
    shortRatio: 0.46,
    minimumLong: 34,
    minimumShort: 24,
    maximumLongFactor: 0.64,
    maximumShortFactor: 0.31,
    connectedDepthMultiplier: 1.5,
    connectedMinimumDepth: 43,
    connectedSpanBase: 0.72,
    connectedSpanStep: 0.12,
    connectedSpanMaximum: 1.3,
    connectedPerSideBoost: 0.06,
    connectedVerticalSpan: 1.08,
  },
  "cube-lounge": {
    silhouette: "lounge-chair",
    longFactor: 0.62,
    shortRatio: 0.96,
    minimumLong: 36,
    minimumShort: 35,
    maximumLongFactor: 0.66,
    maximumShortFactor: 0.44,
  },
  "club-lounge": {
    silhouette: "lounge-chair",
    longFactor: 0.68,
    shortRatio: 1.04,
    minimumLong: 40,
    minimumShort: 39,
    maximumLongFactor: 0.72,
    maximumShortFactor: 0.47,
  },
  "barrel-lounge": {
    silhouette: "lounge-chair",
    longFactor: 0.72,
    shortRatio: 1.1,
    minimumLong: 43,
    minimumShort: 43,
    maximumLongFactor: 0.76,
    maximumShortFactor: 0.5,
  },
  "wooden-bench": {
    silhouette: "connected-bench",
    longFactor: 0.46,
    shortRatio: 0.28,
    minimumLong: 25,
    minimumShort: 10,
    maximumLongFactor: 0.5,
    maximumShortFactor: 0.2,
    connectedDepthMultiplier: 0.58,
    connectedMinimumDepth: 14,
    connectedSpanBase: 0.48,
    connectedSpanStep: 0.1,
    connectedSpanMaximum: 1.02,
    connectedPerSideBoost: 0.03,
    connectedVerticalSpan: 0.7,
  },
  "upholstered-bench": {
    silhouette: "connected-bench",
    longFactor: 0.52,
    shortRatio: 0.38,
    minimumLong: 28,
    minimumShort: 14,
    maximumLongFactor: 0.54,
    maximumShortFactor: 0.26,
    connectedDepthMultiplier: 0.78,
    connectedMinimumDepth: 20,
    connectedSpanBase: 0.55,
    connectedSpanStep: 0.105,
    connectedSpanMaximum: 1.08,
    connectedPerSideBoost: 0.035,
    connectedVerticalSpan: 0.8,
  },
  "slim-frame-bench": {
    silhouette: "connected-bench",
    longFactor: 0.56,
    shortRatio: 0.34,
    minimumLong: 30,
    minimumShort: 12,
    maximumLongFactor: 0.58,
    maximumShortFactor: 0.24,
    connectedDepthMultiplier: 0.68,
    connectedMinimumDepth: 17,
    connectedSpanBase: 0.6,
    connectedSpanStep: 0.11,
    connectedSpanMaximum: 1.12,
    connectedPerSideBoost: 0.04,
    connectedVerticalSpan: 0.86,
  },
};

const DEFAULT_VISUAL_PROFILE: PremiumSeatingVisualProfile = {
  silhouette: "upright-chair",
  longFactor: 0.31,
  shortRatio: 0.72,
  minimumLong: 19,
  minimumShort: 14,
  maximumLongFactor: 0.42,
  maximumShortFactor: 0.31,
};

export function getPremiumSeatingVisualProfile(value?: unknown) {
  const model = getPremiumSeatingModelDefinition(value);
  return PREMIUM_SEATING_VISUAL_PROFILES[model.value] ?? DEFAULT_VISUAL_PROFILE;
}

export function getPremiumSeatingVisualProfiles() {
  return PREMIUM_SEATING_MODELS.map((model) => ({
    model,
    profile: getPremiumSeatingVisualProfile(model.value),
  }));
}

const DESIGN_BY_VALUE = new Map<PremiumSeatingDesign, PremiumSeatingDesignDefinition>(
  PREMIUM_SEATING_DESIGNS.map((item) => [item.value, item]),
);
const MODEL_BY_VALUE = new Map<string, PremiumSeatingModelDefinition>(
  PREMIUM_SEATING_MODELS.map((item) => [item.value, item]),
);

export function normalizePremiumSeatingDesign(value?: unknown): PremiumSeatingDesign {
  const raw = String(value || "chair").trim().toLowerCase() as PremiumSeatingDesign;
  return DESIGN_BY_VALUE.has(raw) ? raw : "chair";
}

export function getPremiumSeatingDesignDefinition(value?: unknown) {
  return DESIGN_BY_VALUE.get(normalizePremiumSeatingDesign(value)) ?? PREMIUM_SEATING_DESIGNS[0];
}

export function getPremiumSeatingModelsForDesign(value?: unknown) {
  const design = normalizePremiumSeatingDesign(value);
  return PREMIUM_SEATING_MODELS.filter((item) => item.design === design);
}

export function getPremiumSeatingModelDefinition(value?: unknown) {
  const raw = String(value || "dining-chair").trim().toLowerCase();
  return MODEL_BY_VALUE.get(raw) ?? PREMIUM_SEATING_MODELS[0];
}

export function getDefaultPremiumSeatingModel(value?: unknown) {
  return getPremiumSeatingDesignDefinition(value).defaultModel;
}

export function getPremiumSeatingDesignForModel(value?: unknown) {
  return getPremiumSeatingModelDefinition(value).design;
}

export function isContinuousPremiumSeatingModel(value?: unknown) {
  return getPremiumSeatingModelDefinition(value).behavior === "continuous";
}

export function isIndividualPremiumSeatingModel(value?: unknown) {
  return getPremiumSeatingModelDefinition(value).behavior === "individual";
}

export function getPremiumSeatingDesignLabel(value?: unknown) {
  return getPremiumSeatingDesignDefinition(value).label;
}
