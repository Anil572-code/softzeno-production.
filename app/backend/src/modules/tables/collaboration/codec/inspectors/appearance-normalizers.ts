import type {
  AssetAppearance,
  AssetIndicatorSide,
  AssetIndicatorVisibility,
  AssetInspectorId,
} from "./appearance-types";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const DEFAULT_COUNTER_VARIANTS: Readonly<Record<string, string>> = {
  "cash-counter": "single-pos-checkout",
  "bar-counter": "cocktail-service-bar",
  "service-counter": "order-pickup",
  "host-stand": "classic-podium",
  "buffet-station": "hot-buffet",
  "coffee-station": "espresso-bar",
  "bakery-display": "straight-glass-case",
  "condiment-station": "compact-condiment-bar",
  "water-station": "water-dispenser",
};

function getDefaultCounterVariant(assetId: string) {
  return DEFAULT_COUNTER_VARIANTS[assetId] ?? "single-pos-checkout";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readString(value: unknown, fallback: string, maxLength = 80) {
  const normalized = value === undefined || value === null ? fallback : String(value).trim();
  return (normalized || fallback).slice(0, maxLength);
}

function readBoolean(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return fallback;
}

function readNumber(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  const normalized = Number.isFinite(parsed) ? parsed : fallback;
  return Math.max(min, Math.min(max, normalized));
}

function readInteger(value: unknown, fallback: number, min: number, max: number) {
  return Math.round(readNumber(value, fallback, min, max));
}

function readColor(value: unknown, fallback: string) {
  const normalized = readString(value, fallback, 16);
  return HEX_COLOR.test(normalized) ? normalized.toLowerCase() : fallback;
}

function readIndicatorVisibility(
  value: unknown,
  fallback: AssetIndicatorVisibility,
  legacyVisible?: unknown,
): AssetIndicatorVisibility {
  if (
    value === "hidden" ||
    value === "selected" ||
    value === "always" ||
    value === "overlay"
  ) return value;
  if (readBoolean(legacyVisible, false)) return "selected";
  return fallback;
}

function readIndicatorSide(
  value: unknown,
  fallback: AssetIndicatorSide = "auto",
): AssetIndicatorSide {
  if (
    value === "auto" ||
    value === "top" ||
    value === "right" ||
    value === "bottom" ||
    value === "left"
  ) return value;
  return fallback;
}


export function createStableAppearanceSeed(assetId: string) {
  let hash = 2166136261;
  for (let index = 0; index < assetId.length; index += 1) {
    hash ^= assetId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0) % 100000;
}

export function getAssetInspectorId(assetId: string): AssetInspectorId {
  if (assetId === "plant" || assetId === "planter-box") return "plant";
  if (assetId === "waiting-sofa" || assetId === "booth-seat") return "furniture";
  if ([
    "cash-counter",
    "bar-counter",
    "service-counter",
    "host-stand",
    "buffet-station",
    "coffee-station",
    "bakery-display",
    "condiment-station",
    "water-station",
  ].includes(assetId)) return "counter";
  if ([
    "kitchen",
    "fridge",
    "handwash",
    "grill-station",
    "pizza-oven",
    "waste-bin",
  ].includes(assetId)) return "kitchen-equipment";
  if ([
    "wall",
    "partition",
    "window",
    "door",
    "entrance",
    "exit",
    "pillar",
    "queue-divider",
    "stairs",
    "elevator",
  ].includes(assetId)) return "architecture";
  if ([
    "tv-screen",
    "stage",
    "dj-booth",
    "projector-screen",
    "menu-stand",
    "umbrella-table",
  ].includes(assetId)) return "decor";
  if (assetId === "washroom" || assetId === "fire-extinguisher") return "facility";
  return "generic";
}

export function getAssetSearchKeywords(assetId: string, label: string, category: string) {
  const mapped: Record<string, string[]> = {
    plant: ["plant", "greenery", "indoor", "decor", "pot", "monstera", "palm", "fern", "bonsai", "snake plant", "flowering", "succulent", "bamboo"],
    "planter-box": ["planter", "plant divider", "greenery", "decor", "long planter", "plant box"],
    "waiting-sofa": ["sofa", "lounge", "waiting", "seating", "furniture"],
    "booth-seat": ["booth", "banquette", "seat", "furniture"],
    "bar-counter": ["bar", "counter", "service", "drinks"],
    "cash-counter": ["cash", "billing", "checkout", "counter"],
    kitchen: ["kitchen", "cooking", "back of house", "equipment"],
    door: ["door", "entry", "swing", "architecture"],
    window: ["window", "glass", "architecture"],
    washroom: ["washroom", "restroom", "toilet", "facility"],
    "fire-extinguisher": ["fire", "safety", "extinguisher", "emergency"],
  };
  const source = [label, category, assetId.replace(/-/g, " "), ...(mapped[assetId] || [])];
  return Array.from(new Set(source.map((value) => value.trim().toLowerCase()).filter(Boolean)));
}

export function createDefaultAssetAppearance(assetId: string, _seedSource?: string): AssetAppearance {
  void _seedSource;
  const seed = createStableAppearanceSeed(`global-catalogue:${assetId}`);
  const inspectorId = getAssetInspectorId(assetId);

  if (inspectorId === "plant") {
    return {
      version: 1,
      seed,
      kind: "plant",
      variant: assetId === "planter-box" ? "long-planter" : "monstera",
      leafColor: "#2f8f5b",
      secondaryLeafColor: "#14532d",
      variegated: false,
      flowersEnabled: false,
      flowerVariant: "small-bloom",
      flowerColor: "#f9a8d4",
      potVariant: assetId === "planter-box" ? "long-planter" : "ceramic",
      potColor: assetId === "planter-box" ? "#6b4a32" : "#8b6f5a",
      density: assetId === "planter-box" ? 78 : 70,
      spread: assetId === "planter-box" ? 72 : 62,
    };
  }

  if (inspectorId === "furniture") {
    return {
      version: 1,
      seed,
      kind: "furniture",
      variant: assetId === "booth-seat" ? "high-back" : "straight",
      upholstery: "fabric",
      primaryColor: "#6b4f3a",
      accentColor: "#d6c3a5",
      frameMaterial: "wood",
      frameColor: "#4a2f23",
      armrests: assetId !== "booth-seat",
      cushionCount: assetId === "booth-seat" ? 2 : 3,
      backStyle: assetId === "booth-seat" ? "channelled" : "plain",
    };
  }

  if (inspectorId === "counter") {
    return {
      version: 1,
      seed,
      kind: "counter",
      variant: getDefaultCounterVariant(assetId),
      shape: "straight",
      countertopMaterial: "wood",
      countertopColor: "#6f4226",
      frontMaterial: "wood-panel",
      frontColor: "#4b2d1d",
      frameColor: "#3a2419",
      equipmentColor: "#94a3b8",
      accentEnabled: false,
      serviceSide: "bottom",
      moduleCount: assetId === "host-stand" ? 1 : 3,
      displayEnabled: ["host-stand", "buffet-station", "coffee-station", "bakery-display"].includes(assetId),
      indicatorVisibility: "selected",
      indicatorSide: "auto",
    };
  }

  if (inspectorId === "kitchen-equipment") {
    return {
      version: 1,
      seed,
      kind: "kitchen-equipment",
      variant: assetId,
      metalTone: "brushed-steel",
      primaryColor: "#94a3b8",
      equipmentColor: "#334155",
      moduleCount: assetId === "kitchen" ? 3 : 1,
      labelVisible: false,
      serviceSide: "bottom",
      sinkEnabled: assetId === "kitchen" || assetId === "handwash",
      cookingEnabled: assetId === "kitchen" || assetId === "grill-station" || assetId === "pizza-oven",
      prepEnabled: assetId === "kitchen",
      displayEnabled: assetId === "fridge" || assetId === "waste-bin",
      indicatorVisibility: "selected",
      indicatorSide: "auto",
    };
  }

  if (inspectorId === "architecture") {
    return {
      version: 1,
      seed,
      kind: "architecture",
      variant: assetId,
      material: assetId === "window" ? "glass" : "painted-wood",
      primaryColor: assetId === "window" ? "#94a3b8" : "#475569",
      secondaryColor: "#cbd5e1",
      transparency: assetId === "window" ? 48 : 0,
      direction: "right",
      hingeSide: "right",
      paneCount: assetId === "window" || assetId === "partition" ? 2 : 1,
      handrailEnabled: assetId === "stairs",
      ...(assetId === "door"
        ? {
            doorGuideVisible: true,
            doorGuideColor: "#d6a15a",
            doorGuideWidth: 2.6,
            doubleDoorSwingMode: "paired" as const,
            doorTravelSide: "right" as const,
          }
        : {}),
      indicatorVisible: false,
      indicatorVisibility: ["door", "entrance", "exit", "stairs", "elevator", "queue-divider"].includes(assetId)
        ? "selected"
        : "hidden",
      indicatorSide: "auto",
    };
  }

  if (inspectorId === "decor") {
    return {
      version: 1,
      seed,
      kind: "decor",
      variant: assetId,
      primaryColor: "#334155",
      secondaryColor: "#a78bfa",
      pattern: "plain",
      glowEnabled: false,
      glowIntensity: 24,
      orientation: "landscape",
      standVisible: true,
    };
  }

  if (inspectorId === "facility") {
    return {
      version: 1,
      seed,
      kind: "facility",
      variant: assetId,
      primaryColor: assetId === "fire-extinguisher" ? "#dc2626" : "#2563eb",
      secondaryColor: "#f8fafc",
      labelVisible: false,
      direction: "right",
      signVisible: true,
      mountSide: assetId === "fire-extinguisher" ? "wall" : "floor",
      indicatorVisibility: "selected",
      indicatorSide: "auto",
    };
  }

  return {
    version: 1,
    seed,
    kind: "generic",
    variant: assetId,
    primaryColor: "#475569",
    secondaryColor: "#cbd5e1",
    material: "standard",
    panelCount: 3,
    borderThickness: 2,
    cornerRadius: 8,
  };
}

export function normalizeAssetAppearance(assetId: string, value: unknown): AssetAppearance {
  const fallback = createDefaultAssetAppearance(assetId);
  const raw = isRecord(value) ? value : {};

  if (fallback.kind === "plant") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      leafColor: readColor(raw.leafColor, fallback.leafColor),
      secondaryLeafColor: readColor(raw.secondaryLeafColor, fallback.secondaryLeafColor),
      variegated: readBoolean(raw.variegated, fallback.variegated),
      flowersEnabled: readBoolean(raw.flowersEnabled, fallback.flowersEnabled),
      flowerVariant: readString(raw.flowerVariant, fallback.flowerVariant),
      flowerColor: readColor(raw.flowerColor, fallback.flowerColor),
      potVariant: readString(raw.potVariant, fallback.potVariant),
      potColor: readColor(raw.potColor, fallback.potColor),
      density: readInteger(raw.density, fallback.density, 10, 100),
      spread: readInteger(raw.spread, fallback.spread, 10, 100),
    };
  }

  if (fallback.kind === "furniture") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      upholstery: readString(raw.upholstery, fallback.upholstery),
      primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
      accentColor: readColor(raw.accentColor, fallback.accentColor),
      frameMaterial: readString(raw.frameMaterial, fallback.frameMaterial),
      frameColor: readColor(raw.frameColor, fallback.frameColor),
      armrests: readBoolean(raw.armrests, fallback.armrests),
      cushionCount: readInteger(raw.cushionCount, fallback.cushionCount, 0, 12),
      backStyle: readString(raw.backStyle, fallback.backStyle),
    };
  }

  if (fallback.kind === "counter") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      shape: readString(raw.shape, fallback.shape),
      countertopMaterial: readString(raw.countertopMaterial, fallback.countertopMaterial),
      countertopColor: readColor(raw.countertopColor, fallback.countertopColor),
      frontMaterial: readString(raw.frontMaterial, fallback.frontMaterial),
      frontColor: readColor(raw.frontColor, fallback.frontColor),
      frameColor: readColor(raw.frameColor, fallback.frameColor),
      equipmentColor: readColor(raw.equipmentColor, fallback.equipmentColor),
      accentEnabled: readBoolean(raw.accentEnabled, fallback.accentEnabled),
      serviceSide: readString(raw.serviceSide, fallback.serviceSide),
      moduleCount: readInteger(raw.moduleCount, fallback.moduleCount, 1, 12),
      displayEnabled: readBoolean(raw.displayEnabled, fallback.displayEnabled),
      indicatorVisibility: readIndicatorVisibility(
        raw.indicatorVisibility,
        fallback.indicatorVisibility,
        raw.indicatorVisible,
      ),
      indicatorSide: readIndicatorSide(raw.indicatorSide, fallback.indicatorSide),
    };
  }

  if (fallback.kind === "kitchen-equipment") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      metalTone: readString(raw.metalTone, fallback.metalTone),
      primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
      equipmentColor: readColor(raw.equipmentColor, fallback.equipmentColor),
      moduleCount: readInteger(raw.moduleCount, fallback.moduleCount, 1, 12),
      labelVisible: readBoolean(raw.labelVisible, fallback.labelVisible),
      serviceSide: readString(raw.serviceSide, fallback.serviceSide),
      sinkEnabled: readBoolean(raw.sinkEnabled, fallback.sinkEnabled),
      cookingEnabled: readBoolean(raw.cookingEnabled, fallback.cookingEnabled),
      prepEnabled: readBoolean(raw.prepEnabled, fallback.prepEnabled),
      displayEnabled: readBoolean(raw.displayEnabled, fallback.displayEnabled),
      indicatorVisibility: readIndicatorVisibility(
        raw.indicatorVisibility,
        fallback.indicatorVisibility,
        raw.indicatorVisible,
      ),
      indicatorSide: readIndicatorSide(raw.indicatorSide, fallback.indicatorSide),
    };
  }

  if (fallback.kind === "architecture") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      material: readString(raw.material, fallback.material),
      primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
      secondaryColor: readColor(raw.secondaryColor, fallback.secondaryColor),
      transparency: readInteger(raw.transparency, fallback.transparency, 0, 100),
      direction: readString(raw.direction, fallback.direction),
      hingeSide: readString(raw.hingeSide, fallback.hingeSide),
      paneCount: readInteger(raw.paneCount, fallback.paneCount, 1, 12),
      handrailEnabled: readBoolean(raw.handrailEnabled, fallback.handrailEnabled),
      ...(assetId === "door"
        ? {
            doorGuideVisible: readBoolean(raw.doorGuideVisible, fallback.doorGuideVisible ?? true),
            doorGuideColor: readColor(raw.doorGuideColor, fallback.doorGuideColor ?? "#d6a15a"),
            doorGuideWidth: readNumber(raw.doorGuideWidth, fallback.doorGuideWidth ?? 2.6, 1, 6),
            doubleDoorSwingMode:
              raw.doubleDoorSwingMode === "opposed" ? "opposed" as const : "paired" as const,
            doorTravelSide:
              raw.doorTravelSide === "left" ? "left" as const : "right" as const,
          }
        : {}),
      indicatorVisible: false,
      indicatorVisibility: readIndicatorVisibility(
        raw.indicatorVisibility,
        fallback.indicatorVisibility,
        raw.indicatorVisible,
      ),
      indicatorSide: readIndicatorSide(raw.indicatorSide, fallback.indicatorSide),
    };
  }

  if (fallback.kind === "decor") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
      secondaryColor: readColor(raw.secondaryColor, fallback.secondaryColor),
      pattern: readString(raw.pattern, fallback.pattern),
      glowEnabled: readBoolean(raw.glowEnabled, fallback.glowEnabled),
      glowIntensity: readInteger(raw.glowIntensity, fallback.glowIntensity, 0, 100),
      orientation: readString(raw.orientation, fallback.orientation),
      standVisible: readBoolean(raw.standVisible, fallback.standVisible),
    };
  }

  if (fallback.kind === "facility") {
    return {
      ...fallback,
      seed: fallback.seed,
      variant: readString(raw.variant, fallback.variant),
      primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
      secondaryColor: readColor(raw.secondaryColor, fallback.secondaryColor),
      labelVisible: readBoolean(raw.labelVisible, fallback.labelVisible),
      direction: readString(raw.direction, fallback.direction),
      signVisible: readBoolean(raw.signVisible, fallback.signVisible),
      mountSide: readString(raw.mountSide, fallback.mountSide),
      indicatorVisibility: readIndicatorVisibility(
        raw.indicatorVisibility,
        fallback.indicatorVisibility,
        raw.indicatorVisible,
      ),
      indicatorSide: readIndicatorSide(raw.indicatorSide, fallback.indicatorSide),
    };
  }

  return {
    ...fallback,
    seed: fallback.seed,
    variant: readString(raw.variant, fallback.variant),
    primaryColor: readColor(raw.primaryColor, fallback.primaryColor),
    secondaryColor: readColor(raw.secondaryColor, fallback.secondaryColor),
    material: readString(raw.material, fallback.material),
    panelCount: readInteger(raw.panelCount, fallback.panelCount, 1, 12),
    borderThickness: readInteger(raw.borderThickness, fallback.borderThickness, 1, 8),
    cornerRadius: readInteger(raw.cornerRadius, fallback.cornerRadius, 0, 30),
  };
}
