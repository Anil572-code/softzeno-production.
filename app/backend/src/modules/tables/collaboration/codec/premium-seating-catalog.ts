import {
  PREMIUM_SEATING_MODELS,
  getDefaultPremiumSeatingModel,
  getPremiumSeatingDesignForModel,
  getPremiumSeatingModelDefinition,
  getPremiumSeatingModelsForDesign,
  isContinuousPremiumSeatingModel,
  normalizePremiumSeatingDesign,
  type PremiumSeatingDesign,
} from "./seating-design-catalog";

export type PremiumSeatingCategory =
  | "Chair"
  | "Stool"
  | "Sofa"
  | "Long Sofa"
  | "Lounge"
  | "Bench";

export type PremiumSeatingCatalogItem = {
  value: string;
  label: string;
  category: PremiumSeatingCategory;
  design: PremiumSeatingDesign;
  keywords: readonly string[];
  description: string;
};

const DESIGN_CATEGORY_LABELS: Record<PremiumSeatingDesign, PremiumSeatingCategory> = {
  chair: "Chair",
  stool: "Stool",
  sofa: "Sofa",
  "long-sofa": "Long Sofa",
  lounge: "Lounge",
  bench: "Bench",
};

export const PREMIUM_SEATING_CATALOG = PREMIUM_SEATING_MODELS.map((item) => ({
  value: item.value,
  label: item.label,
  category: DESIGN_CATEGORY_LABELS[item.design],
  design: item.design,
  keywords: item.keywords,
  description: item.description,
})) satisfies readonly PremiumSeatingCatalogItem[];

export const PREMIUM_SEATING_STYLE_OPTIONS = PREMIUM_SEATING_CATALOG.map((item) => item.value);

const PREMIUM_SEATING_LABELS = new Map<string, string>(
  PREMIUM_SEATING_CATALOG.map((item) => [item.value, item.label]),
);

const ACTIVE_MODELS = new Set<string>(PREMIUM_SEATING_STYLE_OPTIONS);

// SOFTZENO_PREMIUM_SEATING_V37_LEGACY_MIGRATION
// Every historical seating key maps into the final 23-model premium design system.
const LEGACY_SEATING_ALIASES: Readonly<Record<string, string>> = {
  none: "none",
  dot: "round-stool",
  stool: "round-stool",
  chair: "dining-chair",
  dining: "dining-chair",
  sofa: "box-sofa",
  bench: "wooden-bench",
  banquette: "banquette-sofa",

  // Final/current chair aliases
  "dining-chair": "dining-chair",
  "cafe-chair": "cafe-chair",
  "curved-back-chair": "curved-back-chair",
  "arched-back-chair": "arched-back-chair",
  "arm-chair": "arm-chair",
  "slim-chair": "slim-chair",
  "wood-back-chair": "wood-back-chair",
  "soft-chair": "soft-chair",

  // Previous chair model aliases
  "bistro-chair": "cafe-chair",
  "arm-dining-chair": "arm-chair",
  "barrel-chair": "curved-back-chair",
  "minimal-wood-chair": "wood-back-chair",
  "upholstered-side-chair": "soft-chair",
  "dining-side-chair": "dining-chair",
  "bentwood-chair": "cafe-chair",
  "upholstered-dining-chair": "soft-chair",
  "dining-armchair": "arm-chair",
  "modern-chair": "curved-back-chair",
  modern: "curved-back-chair",
  minimal: "slim-chair",
  metal: "slim-chair",
  "classic-chair": "dining-chair",
  classic: "dining-chair",
  "wooden-chair": "wood-back-chair",
  "wooden-dining-chair": "wood-back-chair",
  wooden: "wood-back-chair",
  "cushioned-chair": "soft-chair",
  upholstered: "soft-chair",
  leather: "soft-chair",
  "premium-chair": "arm-chair",
  "compact-chair": "cafe-chair",
  "rattan-chair": "cafe-chair",
  armchair: "arm-chair",
  "modern-dining-chair": "curved-back-chair",
  "shell-chair": "curved-back-chair",
  "wishbone-chair": "curved-back-chair",
  "ladder-back-chair": "wood-back-chair",
  "slat-back-chair": "wood-back-chair",
  "spindle-back-chair": "cafe-chair",
  "cane-rattan-chair": "cafe-chair",
  "industrial-metal-chair": "slim-chair",
  "compact-stacking-chair": "dining-chair",

  // Stools
  "round-stool": "round-stool",
  "square-stool": "square-stool",
  "bistro-stool": "bistro-stool",
  "backless-stool": "round-stool",
  "low-back-stool": "square-stool",
  "bar-stool": "bistro-stool",
  "backless-bar-stool": "bistro-stool",
  "upholstered-bar-stool": "bistro-stool",
  "low-back-bar-stool": "bistro-stool",

  // Sofa
  "box-sofa": "box-sofa",
  "club-sofa": "club-sofa",
  "soft-sofa": "soft-sofa",
  "single-sofa-classic": "club-sofa",
  "single-sofa-square-arm": "box-sofa",
  "single-sofa-curved-back": "soft-sofa",
  "single-sofa-slim-arm": "box-sofa",
  "dining-sofa": "box-sofa",
  "waiting-sofa": "soft-sofa",
  "reception-sofa": "club-sofa",
  "single-sofa": "box-sofa",
  "single-sofa-seat": "box-sofa",
  "sofa-seat": "box-sofa",
  "premium-sofa": "club-sofa",
  "left-arm-sofa": "box-sofa",
  "right-arm-sofa": "box-sofa",

  // Long sofa
  "banquette-sofa": "banquette-sofa",
  "channel-sofa": "channel-sofa",
  "track-arm-long-sofa": "track-arm-long-sofa",
  "slim-banquette": "banquette-sofa",
  "channel-back-banquette": "channel-sofa",
  "wood-frame-banquette": "track-arm-long-sofa",
  "long-sofa-two-seater": "banquette-sofa",
  "long-sofa-three-seater": "channel-sofa",
  "long-dining-sofa": "banquette-sofa",
  "waiting-long-sofa": "banquette-sofa",
  "wall-long-sofa": "channel-sofa",
  "reception-long-sofa": "track-arm-long-sofa",
  "long-sofa": "banquette-sofa",
  "double-sofa-seat": "banquette-sofa",
  "triple-sofa-seat": "channel-sofa",
  "wall-sofa": "channel-sofa",
  "straight-banquette-sofa": "banquette-sofa",
  "corner-sofa": "channel-sofa",
  "back-to-back-sofa": "channel-sofa",
  "compact-booth-sofa": "banquette-sofa",
  "lounge-bench": "banquette-sofa",

  // Lounge
  "cube-lounge": "cube-lounge",
  "club-lounge": "club-lounge",
  "barrel-lounge": "barrel-lounge",
  "compact-lounge-chair": "cube-lounge",
  "relaxed-lounge-seat": "barrel-lounge",
  "club-chair": "club-lounge",
  "lounge-chair": "barrel-lounge",
  "executive-chair": "cube-lounge",
  "vip-chair": "club-lounge",
  "vip-seating": "club-lounge",
  "reception-seating": "club-lounge",

  // Bench
  "wooden-bench": "wooden-bench",
  "upholstered-bench": "upholstered-bench",
  "slim-frame-bench": "slim-frame-bench",
  "backed-bench": "slim-frame-bench",
  "straight-dining-bench": "wooden-bench",
  "upholstered-dining-bench": "upholstered-bench",
  "waiting-bench": "slim-frame-bench",
  "wall-banquette": "slim-frame-bench",

  // Removed specialty models remain readable.
  booth: "slim-frame-bench",
  "corner-booth": "slim-frame-bench",
  "single-booth": "banquette-sofa",
  "double-booth": "channel-sofa",
  "corner-banquette": "slim-frame-bench",
  "u-shaped-booth": "channel-sofa",
  "curved-booth": "channel-sofa",
  "half-circle-booth": "channel-sofa",
  "vip-enclosed-booth": "track-arm-long-sofa",
  "modular-sectional-sofa": "channel-sofa",
};

export function normalizePremiumSeatingStyle(value?: unknown) {
  const raw = String(value || "dining-chair").trim().toLowerCase();
  if (raw === "none") return "none";
  const canonical = LEGACY_SEATING_ALIASES[raw] ?? raw;
  return ACTIVE_MODELS.has(canonical) ? canonical : "dining-chair";
}

export function getPremiumSeatingLabel(value: string) {
  const normalized = normalizePremiumSeatingStyle(value);
  if (normalized === "none") return "No Seating";
  return PREMIUM_SEATING_LABELS.get(normalized) ?? "Dining Chair";
}

export function getPremiumSeatingItem(value: string) {
  const normalized = normalizePremiumSeatingStyle(value);
  return PREMIUM_SEATING_CATALOG.find((item) => item.value === normalized) ?? PREMIUM_SEATING_CATALOG[0];
}

export function getPremiumSeatingDesign(value?: unknown) {
  const normalized = normalizePremiumSeatingStyle(value);
  if (normalized === "none") return "chair" as PremiumSeatingDesign;
  return getPremiumSeatingDesignForModel(normalized);
}

export function getPremiumSeatingModels(value?: unknown) {
  return getPremiumSeatingModelsForDesign(normalizePremiumSeatingDesign(value));
}

export function getPremiumSeatingDefaultModel(value?: unknown) {
  return getDefaultPremiumSeatingModel(normalizePremiumSeatingDesign(value));
}

export function isStoolSeatingStyle(value: string) {
  return getPremiumSeatingDesign(value) === "stool";
}

export function isLinearSeatingStyle(value: string) {
  const normalized = normalizePremiumSeatingStyle(value);
  return normalized !== "none" && isContinuousPremiumSeatingModel(normalized);
}

export function isDeepChairSeatingStyle(value: string) {
  const design = getPremiumSeatingDesign(value);
  return design === "sofa" || design === "lounge" || value === "arm-chair" || value === "curved-back-chair";
}

export function isLongSideOnlySeatingStyle(value: string) {
  return isLinearSeatingStyle(value);
}

export function isSimpleSofaSeatingStyle(value: string) {
  const design = getPremiumSeatingDesign(value);
  return design === "sofa" || design === "long-sofa" || design === "bench";
}

export function getPremiumSeatingSeatLimit(value: string) {
  const normalized = normalizePremiumSeatingStyle(value);
  if (normalized === "none") return 0;
  return getPremiumSeatingModelDefinition(normalized).maxCount;
}

export function getPremiumSeatingMinimumCount(value: string) {
  const normalized = normalizePremiumSeatingStyle(value);
  if (normalized === "none") return 0;
  return getPremiumSeatingModelDefinition(normalized).minCount;
}

export function getPremiumSeatingCountLabel(value: string) {
  return isLinearSeatingStyle(value) ? "Capacity" : "Units";
}
