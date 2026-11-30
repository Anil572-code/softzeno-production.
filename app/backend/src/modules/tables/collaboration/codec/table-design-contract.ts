import {
  TABLE_LABEL_SIZE_PERCENT_DEFAULT,
  TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT,
  normalizeTableLabelSizePercent,
  normalizeTableStatusBoundaryPercent,
} from "./table-relative-sizing-contract";

import {
  TABLE_SURFACE_MATERIAL_IDS,
  TABLE_SURFACE_PATTERN_IDS,
  getCompatibleTableSurfacePatterns as getCatalogCompatiblePatterns,
  getDefaultTableSurfacePattern,
  getDefaultTableSurfacePatternIntensity,
  getTableSurfaceMaterialCategory,
  getTableSurfaceMaterialFamily,
  getTableSurfaceMaterialGroupLabel,
  getTableSurfaceMaterialLabel,
  getTableSurfacePatternLabel as getCatalogPatternLabel,
  normalizeTableSurfaceMaterial,
  normalizeTableSurfacePattern,
  type TableSurfaceMaterialId,
  type TableSurfacePatternId,
} from "./table-surface-catalog";

export const TABLE_VISUAL_STYLE_VERSION = 2 as const;

export type TableVisualShape =
  "round" | "square" | "rectangle" | "oval" | "capsule" | "semi-circle";

export type TableDesignModel =
  | "classic-dining"
  | "modern-edge"
  | "wood-slab"
  | "marble-bistro"
  | "industrial-frame"
  | "glass-top"
  | "banquet-table"
  | "booth-table";

export type TableSurfaceFinish =
  "natural" | "matte" | "satin" | "polished" | "textured";
export type TableSurfacePatternV2 = TableSurfacePatternId;

export type TableSurfacePresetId =
  | "natural-oak"
  | "walnut-satin"
  | "smoked-oak"
  | "white-marble"
  | "nero-marble"
  | "travertine-honed"
  | "concrete-matte"
  | "black-laminate"
  | "brushed-steel"
  | "smoked-glass";

export type TableSurfacePresetDefinition = {
  id: TableSurfacePresetId;
  label: string;
  summary: string;
  material: TableSurfaceMaterialId;
  finish: TableSurfaceFinish;
  pattern: TableSurfacePatternV2;
  patternScale: number;
  patternRotation: number;
  patternIntensity: number;
};

export type TableEdgeProfile =
  | "none"
  | "square"
  | "eased"
  | "rounded"
  | "beveled"
  | "chamfered"
  | "bullnose"
  | "live-edge"
  | "metal-rim";

export type TableDepthStyle =
  "flat" | "soft" | "elevated" | "deep" | "floating";

export type TableBaseModel =
  | "none"
  | "pedestal"
  | "twin-pedestal"
  | "four-leg"
  | "trestle"
  | "sled-frame"
  | "cross-frame"
  | "a-frame"
  | "box-frame"
  | "plinth"
  | "wall-mounted";

export type TableLabelContrast =
  "automatic" | "light" | "dark" | "surface-badge";
export type TableLabelPlacement = "center" | "top" | "bottom" | "auto";
export type TableStatusIndicator = "boundary" | "subtle-boundary";

export const TABLE_STATUS_BOUNDARY_THICKNESS_MIN = 1;
export const TABLE_STATUS_BOUNDARY_THICKNESS_MAX = 12;

export function getDefaultTableStatusBoundaryThickness(
  indicator: TableStatusIndicator,
) {
  return indicator === "subtle-boundary" ? 1 : 3;
}

export type TableEdgeMaterial =
  "match-surface" | "matte-black" | "brushed-steel" | "brushed-brass";

// Optional presentation-only label settings. Missing settings retain legacy rendering.
export const NEW_TABLE_STATUS_BOUNDARY_PERCENT = 18;
export const TABLE_LABEL_FONTS = {
  "sans": "Inter, Arial, sans-serif",
  "system": "system-ui, Segoe UI, sans-serif",
  "arial": "Arial, sans-serif",
  "verdana": "Verdana, sans-serif",
  "tahoma": "Tahoma, sans-serif",
  "trebuchet": "Trebuchet MS, sans-serif",
  "serif": "Georgia, serif",
  "georgia": "Georgia, serif",
  "times": "Times New Roman, serif",
  "palatino": "Palatino Linotype, Palatino, serif",
  "garamond": "Garamond, Georgia, serif",
  "mono": "ui-monospace, monospace",
  "consolas": "Consolas, monospace",
  "courier": "Courier New, monospace",
  "impact": "Impact, sans-serif",
  "devanagari": "Noto Sans Devanagari, Mangal, sans-serif"
} as const;
export const TABLE_LABEL_FONT_WEIGHTS = ["300", "400", "500", "600", "700", "800", "900"] as const;
export type TableLabelFrameStyle = {
  fontFamily: keyof typeof TABLE_LABEL_FONTS;
  fontWeight: string;
  align: "left" | "center" | "right";
  verticalAlign: "top" | "middle" | "bottom";
  backgroundEnabled: boolean;
  backgroundColor: string;
  backgroundOpacity: number;
  widthPercent: number;
  heightPercent: number;
  borderEnabled: boolean;
  borderStyle: "solid" | "dashed" | "dotted";
  borderColor: string;
  borderWidth: number;
  radius: number;
  paddingX: number;
  paddingY: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
};
export const DEFAULT_TABLE_LABEL_FRAME: Readonly<TableLabelFrameStyle> = {
  fontFamily: "sans", fontWeight: "600", align: "center", verticalAlign: "middle",
  backgroundEnabled: false, backgroundColor: "#27262d", backgroundOpacity: 100,
  widthPercent: 85, heightPercent: 80, borderEnabled: false, borderStyle: "solid",
  borderColor: "#c5bfb4", borderWidth: 1, radius: 6, paddingX: 3, paddingY: 2,
  shadowEnabled: false, shadowColor: "#121827", shadowOpacity: 17, shadowBlur: 3,
  shadowOffsetX: 0, shadowOffsetY: 1,
};
export function normalizeTableLabelFrame(value: unknown): TableLabelFrameStyle {
  const raw = isRecord(value) ? value : {};
  const d = DEFAULT_TABLE_LABEL_FRAME;
  const num = (key: keyof TableLabelFrameStyle, min: number, max: number) =>
    Math.round(clampNumber(raw[key], Number(d[key]), min, max) * 10) / 10;
  const color = (key: "backgroundColor" | "borderColor" | "shadowColor") =>
    typeof raw[key] === "string" && /^#[0-9a-f]{6}$/i.test(raw[key] as string) ? String(raw[key]) : d[key];
  return {
    fontFamily: readEnum(raw.fontFamily, Object.keys(TABLE_LABEL_FONTS) as (keyof typeof TABLE_LABEL_FONTS)[], d.fontFamily),
    fontWeight: readEnum(raw.fontWeight, TABLE_LABEL_FONT_WEIGHTS, "600"),
    align: readEnum(raw.align, ["left", "center", "right"] as const, d.align),
    verticalAlign: readEnum(raw.verticalAlign, ["top", "middle", "bottom"] as const, d.verticalAlign),
    backgroundEnabled: raw.backgroundEnabled === true, backgroundColor: color("backgroundColor"),
    backgroundOpacity: num("backgroundOpacity", 0, 100), widthPercent: num("widthPercent", 15, 100),
    heightPercent: num("heightPercent", 15, 100), borderEnabled: raw.borderEnabled === true,
    borderStyle: readEnum(raw.borderStyle, ["solid", "dashed", "dotted"] as const, d.borderStyle),
    borderColor: color("borderColor"), borderWidth: num("borderWidth", 0, 8), radius: num("radius", 0, 40),
    paddingX: num("paddingX", 0, 30), paddingY: num("paddingY", 0, 30),
    shadowEnabled: raw.shadowEnabled === true, shadowColor: color("shadowColor"),
    shadowOpacity: num("shadowOpacity", 0, 100), shadowBlur: num("shadowBlur", 0, 20),
    shadowOffsetX: num("shadowOffsetX", -10, 10), shadowOffsetY: num("shadowOffsetY", -10, 10),
  };
}

export type TableVisualStyleV2 = {
  version: typeof TABLE_VISUAL_STYLE_VERSION;
  shape: TableVisualShape;
  designModel: TableDesignModel;
  surface: {
    material: TableSurfaceMaterialId | string;
    color?: string;
    finish: TableSurfaceFinish;
    pattern: TableSurfacePatternV2;
    patternScale: number;
    patternRotation: number;
    patternIntensity: number;
  };
  edge: {
    profile: TableEdgeProfile;
    material: TableEdgeMaterial | string;
    color?: string;
    thickness: number;
  };
  depth: {
    style: TableDepthStyle;
    amount: number;
  };
  base: {
    model: TableBaseModel;
    material: string;
    color?: string;
    visibility: number;
    /** Percentage scale of the canonical support footprint. */
    size: number;
    /** Inset from the tabletop perimeter, expressed as a compact 0-30 design value. */
    inset: number;
  };
  label: {
    position: TableLabelPlacement;
    contrast: TableLabelContrast;
    /** Table-relative label scale. Rendering resolves this percentage against the tabletop short side. */
    sizePercent: number;
    showStatus: boolean;
    showCapacity: boolean;
    frame?: TableLabelFrameStyle;
  };
  statusAppearance: {
    indicator: TableStatusIndicator;
    /** Legacy world-pixel fallback retained for old saved layouts and compatibility exports. */
    thickness: number;
    /** Table-relative status boundary scale resolved against the tabletop short side. */
    thicknessPercent: number;
    showText: boolean;
    showIcon: boolean;
  };
};

export type LegacyTableVisualInput = {
  shape?: unknown;
  material?: unknown;
  customColor?: unknown;
  edgeStyle?: unknown;
  surfacePattern?: unknown;
  grainIntensity?: unknown;
  statusStyle?: unknown;
  labelPosition?: unknown;
  labelColor?: unknown;
};

export const TABLE_VISUAL_SHAPES: readonly TableVisualShape[] = [
  "round",
  "square",
  "rectangle",
  "oval",
  "capsule",
  "semi-circle",
] as const;

export const TABLE_DESIGN_MODELS: readonly TableDesignModel[] = [
  "classic-dining",
  "modern-edge",
  "wood-slab",
  "marble-bistro",
  "industrial-frame",
  "glass-top",
  "banquet-table",
  "booth-table",
] as const;

export const TABLE_SURFACE_FINISHES: readonly TableSurfaceFinish[] = [
  "natural",
  "matte",
  "satin",
  "polished",
  "textured",
] as const;

export const TABLE_SURFACE_PRESETS: readonly TableSurfacePresetDefinition[] = [
  { id: "natural-oak", label: "Natural Oak", summary: "Warm hospitality oak with calm straight grain.", material: "natural-oak", finish: "natural", pattern: "straight-grain", patternScale: 100, patternRotation: 0, patternIntensity: 30 },
  { id: "walnut-satin", label: "Walnut Satin", summary: "Rich walnut with a controlled satin sheen.", material: "walnut", finish: "satin", pattern: "straight-grain", patternScale: 96, patternRotation: 0, patternIntensity: 32 },
  { id: "smoked-oak", label: "Smoked Oak", summary: "Dark contemporary oak with wider restrained grain.", material: "smoked-oak", finish: "matte", pattern: "wide-plank", patternScale: 110, patternRotation: 0, patternIntensity: 28 },
  { id: "white-marble", label: "White Marble", summary: "Bright Carrara stone with refined fine veining.", material: "carrara-marble", finish: "polished", pattern: "fine-vein", patternScale: 112, patternRotation: 18, patternIntensity: 22 },
  { id: "nero-marble", label: "Nero Marble", summary: "Deep black marble with confident premium veining.", material: "nero-marquina", finish: "polished", pattern: "bold-vein", patternScale: 118, patternRotation: 22, patternIntensity: 22 },
  { id: "travertine-honed", label: "Travertine Honed", summary: "Natural linear travertine with a quiet honed surface.", material: "travertine", finish: "matte", pattern: "travertine-lines", patternScale: 100, patternRotation: 0, patternIntensity: 26 },
  { id: "concrete-matte", label: "Concrete Matte", summary: "Architectural warm concrete with fine aggregate detail.", material: "warm-concrete", finish: "matte", pattern: "micro-speckle", patternScale: 92, patternRotation: 0, patternIntensity: 24 },
  { id: "black-laminate", label: "Black Laminate", summary: "Minimal charcoal laminate with a clean matte finish.", material: "charcoal-laminate", finish: "matte", pattern: "solid", patternScale: 100, patternRotation: 0, patternIntensity: 0 },
  { id: "brushed-steel", label: "Brushed Steel", summary: "Cool architectural steel with directional brushing.", material: "steel-top", finish: "satin", pattern: "brushed", patternScale: 92, patternRotation: 0, patternIntensity: 24 },
  { id: "smoked-glass", label: "Smoked Glass", summary: "Dark translucent glass with restrained reflection.", material: "smoked-glass", finish: "satin", pattern: "smoked", patternScale: 100, patternRotation: 0, patternIntensity: 14 },
] as const;

export const TABLE_SURFACE_PRESET_IDS = TABLE_SURFACE_PRESETS.map(
  (preset) => preset.id,
) as TableSurfacePresetId[];
export const TABLE_SURFACE_PATTERNS_V2: readonly TableSurfacePatternV2[] =
  TABLE_SURFACE_PATTERN_IDS;
export const TABLE_PREMIUM_SURFACE_MATERIALS: readonly TableSurfaceMaterialId[] =
  TABLE_SURFACE_MATERIAL_IDS;
export const TABLE_EDGE_PROFILES: readonly TableEdgeProfile[] = [
  "none",
  "square",
  "eased",
  "rounded",
  "beveled",
  "chamfered",
  "bullnose",
  "live-edge",
  "metal-rim",
] as const;
export const TABLE_EDGE_MATERIALS: readonly TableEdgeMaterial[] = [
  "match-surface",
  "matte-black",
  "brushed-steel",
  "brushed-brass",
] as const;
export const TABLE_DEPTH_STYLES: readonly TableDepthStyle[] = [
  "flat",
  "soft",
  "elevated",
  "deep",
  "floating",
];

// The visual contract keeps legacy deep/floating values loadable, while the
// normal inspector presents the three clear operational choices requested for
// day-to-day table design.
export const TABLE_INSPECTOR_DEPTH_STYLES: readonly TableDepthStyle[] = [
  "flat",
  "soft",
  "elevated",
] as const;
export const TABLE_BASE_MODELS: readonly TableBaseModel[] = [
  "none",
  "pedestal",
  "twin-pedestal",
  "four-leg",
  "trestle",
  "sled-frame",
  "cross-frame",
  "a-frame",
  "box-frame",
  "plinth",
  "wall-mounted",
];

const LABEL_POSITIONS: readonly TableLabelPlacement[] = [
  "center",
  "top",
  "bottom",
  "auto",
];
const LABEL_CONTRASTS: readonly TableLabelContrast[] = [
  "automatic",
  "light",
  "dark",
  "surface-badge",
];
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, numeric));
}

function readString(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function readEnum<T extends string>(
  value: unknown,
  values: readonly T[],
  fallback: T,
): T {
  const candidate = String(value || "") as T;
  return values.includes(candidate) ? candidate : fallback;
}

function normalizeEdgeMaterial(value: unknown): TableEdgeMaterial {
  const raw = String(value || "match-surface")
    .trim()
    .toLowerCase();
  if (raw === "match-surface") return "match-surface";
  if (
    raw.includes("steel") ||
    raw.includes("chrome") ||
    raw === "brushed-metal"
  )
    return "brushed-steel";
  if (raw.includes("brass") || raw.includes("bronze") || raw.includes("gold"))
    return "brushed-brass";
  if (raw.includes("black")) return "matte-black";
  return "match-surface";
}

function normalizeBaseMaterial(value: unknown, surfaceMaterial: unknown) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (raw.includes("steel") || raw.includes("metal") || raw.includes("chrome"))
    return "brushed-steel";
  if (raw.includes("brass") || raw.includes("bronze") || raw.includes("gold"))
    return "brushed-brass";
  if (raw.includes("black")) return "matte-black";
  if (raw === "match-surface") return raw;
  const family = getTableSurfaceMaterialFamily(surfaceMaterial);
  return family === "stone" || family === "glass"
    ? "brushed-steel"
    : family === "modern"
      ? "matte-black"
      : "match-surface";
}

export function getTableSurfacePatternLabel(value: string) {
  return getCatalogPatternLabel(value);
}

export function getTableSurfaceMaterialOptionLabel(value: string) {
  return getTableSurfaceMaterialLabel(value);
}

export function getTableSurfaceMaterialOptionGroup(value: string) {
  return getTableSurfaceMaterialGroupLabel(value);
}

export function getCompatibleTableSurfacePatterns(
  materialValue: string,
): TableSurfacePatternV2[] {
  return getCatalogCompatiblePatterns(materialValue);
}

export function getCompatibleTableEdgeProfiles(
  materialValue: string,
): TableEdgeProfile[] {
  const family = getTableSurfaceMaterialFamily(materialValue);
  if (family === "wood")
    return [
      "none",
      "square",
      "eased",
      "rounded",
      "beveled",
      "chamfered",
      "bullnose",
      "live-edge",
      "metal-rim",
    ];
  if (family === "glass")
    return ["none", "eased", "rounded", "chamfered", "bullnose", "metal-rim"];
  return [
    "none",
    "square",
    "eased",
    "rounded",
    "beveled",
    "chamfered",
    "bullnose",
    "metal-rim",
  ];
}

export function getCompatibleTableEdgeMaterials(
  profile: TableEdgeProfile,
): TableEdgeMaterial[] {
  if (profile === "none") return ["match-surface"];
  return profile === "live-edge"
    ? ["match-surface"]
    : ["match-surface", "matte-black", "brushed-steel", "brushed-brass"];
}

export function normalizeTableVisualShape(value: unknown): TableVisualShape {
  return readEnum(value, TABLE_VISUAL_SHAPES, "rectangle");
}

export function deriveTableDesignModel(
  materialValue: unknown,
): TableDesignModel {
  const family = getTableSurfaceMaterialFamily(materialValue);
  if (family === "neutral") return "modern-edge";
  if (family === "stone") return "marble-bistro";
  if (family === "glass") return "glass-top";
  if (family === "modern") return "modern-edge";
  return "classic-dining";
}

export function mapLegacySurfacePattern(
  value: unknown,
  materialValue: unknown,
): TableSurfacePatternV2 {
  return normalizeTableSurfacePattern(value, materialValue);
}

export function mapLegacyEdgeProfile(
  value: unknown,
  materialValue: unknown,
): TableEdgeProfile {
  const edge = readString(value, "standard").toLowerCase();
  const mapping: Record<string, TableEdgeProfile> = {
    "soft-bevel": "beveled",
    "thin-border": "eased",
    "premium-rim": "metal-rim",
    flat: "square",
    "glass-edge": "eased",
    thin: "eased",
    standard: "square",
  };
  const candidate =
    mapping[edge] ?? readEnum(edge, TABLE_EDGE_PROFILES, "square");
  const compatible = getCompatibleTableEdgeProfiles(
    String(materialValue || "walnut"),
  );
  return compatible.includes(candidate) ? candidate : compatible[0];
}

export function mapLegacyStatusIndicator(value: unknown): TableStatusIndicator {
  const raw = String(value || "boundary").toLowerCase();
  if (raw === "border" || raw === "subtle-boundary") return "subtle-boundary";
  return "boundary";
}

export function deriveDefaultBase(
  shapeValue: unknown,
  designValue: unknown,
): TableBaseModel {
  const shape = normalizeTableVisualShape(shapeValue);
  const design = readEnum(designValue, TABLE_DESIGN_MODELS, "classic-dining");
  if (shape === "semi-circle") return "wall-mounted";
  if (design === "booth-table" || design === "marble-bistro") return "plinth";
  if (design === "wood-slab" || design === "banquet-table") return "trestle";
  if (design === "modern-edge" || design === "industrial-frame")
    return "sled-frame";
  if (shape === "round" || shape === "oval") return "pedestal";
  return "four-leg";
}

export function getCompatibleTableSurfaceFinishes(
  materialValue: unknown,
): TableSurfaceFinish[] {
  const category = getTableSurfaceMaterialCategory(materialValue);
  if (category === "neutral") return ["natural", "matte", "satin", "polished"];
  if (category === "wood") return ["natural", "matte", "satin", "polished", "textured"];
  if (category === "stone") return ["matte", "satin", "polished", "textured"];
  if (category === "glass") return ["natural", "matte", "satin", "polished"];
  if (category === "metal") return ["matte", "satin", "polished", "textured"];
  if (category === "concrete") return ["natural", "matte", "textured"];
  return ["matte", "satin", "polished", "textured"];
}

export function getDefaultTableSurfaceFinish(
  materialValue: unknown,
): TableSurfaceFinish {
  const category = getTableSurfaceMaterialCategory(materialValue);
  if (category === "neutral") return "matte";
  if (category === "glass") return "polished";
  if (category === "stone") return "satin";
  if (category === "metal") return "satin";
  if (category === "concrete" || category === "laminate") return "matte";
  return "natural";
}

function getDefaultFinish(materialValue: unknown): TableSurfaceFinish {
  return getDefaultTableSurfaceFinish(materialValue);
}

export function createTableVisualStyleV2(
  legacy: LegacyTableVisualInput = {},
): TableVisualStyleV2 {
  const shape = normalizeTableVisualShape(legacy.shape);
  const material = normalizeTableSurfaceMaterial(legacy.material);
  const designModel = deriveTableDesignModel(material);
  const patternIntensity =
    legacy.grainIntensity === undefined || legacy.grainIntensity === null
      ? getDefaultTableSurfacePatternIntensity(material)
      : Math.round((clampNumber(legacy.grainIntensity, 72, 0, 160) / 160) * 100);
  const edgeProfile = mapLegacyEdgeProfile(legacy.edgeStyle, material);
  const statusIndicator = mapLegacyStatusIndicator(legacy.statusStyle);
  return {
    version: TABLE_VISUAL_STYLE_VERSION,
    shape,
    designModel,
    surface: {
      material,
      color:
        typeof legacy.customColor === "string" && legacy.customColor.trim()
          ? legacy.customColor.trim()
          : undefined,
      finish: getDefaultFinish(material),
      pattern: mapLegacySurfacePattern(legacy.surfacePattern, material),
      patternScale: 100,
      patternRotation: 0,
      patternIntensity,
    },
    edge: {
      profile: edgeProfile,
      material: edgeProfile === "metal-rim" ? "brushed-steel" : "match-surface",
      color: undefined,
      thickness: getTableSurfaceMaterialFamily(material) === "glass" ? 1 : 2,
    },
    depth: {
      style: designModel === "modern-edge" ? "soft" : "elevated",
      amount: designModel === "wood-slab" ? 70 : 45,
    },
    base: {
      model: deriveDefaultBase(shape, designModel),
      material: normalizeBaseMaterial(undefined, material),
      color: undefined,
      visibility: 65,
      size: 76,
      inset: 12,
    },
    label: {
      position: readEnum(legacy.labelPosition, LABEL_POSITIONS, "center"),
      contrast:
        readString(legacy.labelColor, "auto") === "light"
          ? "light"
          : readString(legacy.labelColor, "auto") === "dark"
            ? "dark"
            : "automatic",
      sizePercent: TABLE_LABEL_SIZE_PERCENT_DEFAULT,
      showStatus: true,
      showCapacity: false,
    },
    statusAppearance: {
      indicator: statusIndicator,
      thickness: getDefaultTableStatusBoundaryThickness(statusIndicator),
      thicknessPercent:
        statusIndicator === "subtle-boundary"
          ? 1
          : TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT,
      showText: false,
      showIcon: false,
    },
  };
}

function normalizeStyleCompatibility(
  style: TableVisualStyleV2,
): TableVisualStyleV2 {
  const material = normalizeTableSurfaceMaterial(style.surface.material);
  const compatiblePatterns = getCompatibleTableSurfacePatterns(material);
  const pattern = compatiblePatterns.includes(style.surface.pattern)
    ? style.surface.pattern
    : getDefaultTableSurfacePattern(material);
  const compatibleFinishes = getCompatibleTableSurfaceFinishes(material);
  const finish = compatibleFinishes.includes(style.surface.finish)
    ? style.surface.finish
    : getDefaultTableSurfaceFinish(material);
  const compatibleEdges = getCompatibleTableEdgeProfiles(material);
  const edgeProfile = compatibleEdges.includes(style.edge.profile)
    ? style.edge.profile
    : compatibleEdges[0];
  const compatibleEdgeMaterials = getCompatibleTableEdgeMaterials(edgeProfile);
  const edgeMaterial = compatibleEdgeMaterials.includes(
    normalizeEdgeMaterial(style.edge.material),
  )
    ? normalizeEdgeMaterial(style.edge.material)
    : compatibleEdgeMaterials[0];
  const compatibleBases = getCompatibleTableBaseModels(
    style.shape,
    style.designModel,
  );
  return {
    ...style,
    surface: { ...style.surface, material, pattern, finish },
    edge: { ...style.edge, profile: edgeProfile, material: edgeMaterial },
    base: {
      ...style.base,
      model: compatibleBases.includes(style.base.model)
        ? style.base.model
        : compatibleBases[0],
      material: normalizeBaseMaterial(style.base.material, material),
    },
    label: {
      ...style.label,
      sizePercent: normalizeTableLabelSizePercent(style.label.sizePercent),
      ...(style.label.frame ? { frame: normalizeTableLabelFrame(style.label.frame) } : {}),
    },
    statusAppearance: {
      ...style.statusAppearance,
      indicator: mapLegacyStatusIndicator(style.statusAppearance.indicator),
      thickness: Math.round(
        clampNumber(
          style.statusAppearance.thickness,
          getDefaultTableStatusBoundaryThickness(
            mapLegacyStatusIndicator(style.statusAppearance.indicator),
          ),
          TABLE_STATUS_BOUNDARY_THICKNESS_MIN,
          TABLE_STATUS_BOUNDARY_THICKNESS_MAX,
        ),
      ),
      thicknessPercent: normalizeTableStatusBoundaryPercent(
        style.statusAppearance.thicknessPercent,
        mapLegacyStatusIndicator(style.statusAppearance.indicator) ===
          "subtle-boundary"
          ? 1
          : TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT,
      ),
      showIcon: false,
    },
  };
}

export function normalizeTableVisualStyleV2(
  raw: unknown,
  legacy: LegacyTableVisualInput = {},
): TableVisualStyleV2 {
  const fallback = createTableVisualStyleV2(legacy);
  if (!isRecord(raw)) return fallback;

  const surface = isRecord(raw.surface) ? raw.surface : {};
  const edge = isRecord(raw.edge) ? raw.edge : {};
  const depth = isRecord(raw.depth) ? raw.depth : {};
  const base = isRecord(raw.base) ? raw.base : {};
  const label = isRecord(raw.label) ? raw.label : {};
  const statusAppearance = isRecord(raw.statusAppearance)
    ? raw.statusAppearance
    : {};

  const shape = readEnum(raw.shape, TABLE_VISUAL_SHAPES, fallback.shape);
  const rawDesignModel = readEnum(
    raw.designModel,
    TABLE_DESIGN_MODELS,
    fallback.designModel,
  );
  const designModel = isTableDesignCompatible(shape, rawDesignModel)
    ? rawDesignModel
    : (getCompatibleTableDesignModels(shape)[0] ?? "classic-dining");
  const material = normalizeTableSurfaceMaterial(
    surface.material ?? fallback.surface.material,
  );
  const requestedPattern = normalizeTableSurfacePattern(
    surface.pattern ?? fallback.surface.pattern,
    material,
  );
  const requestedEdge = mapLegacyEdgeProfile(
    edge.profile ?? legacy.edgeStyle,
    material,
  );

  return normalizeStyleCompatibility({
    version: TABLE_VISUAL_STYLE_VERSION,
    shape,
    designModel,
    surface: {
      material,
      color:
        typeof surface.color === "string" && surface.color.trim()
          ? surface.color.trim()
          : fallback.surface.color,
      finish: readEnum(
        surface.finish,
        TABLE_SURFACE_FINISHES,
        fallback.surface.finish,
      ),
      pattern: requestedPattern,
      patternScale: Math.round(
        clampNumber(
          surface.patternScale,
          fallback.surface.patternScale,
          50,
          200,
        ),
      ),
      patternRotation: Math.round(
        clampNumber(
          surface.patternRotation,
          fallback.surface.patternRotation,
          0,
          359,
        ),
      ),
      patternIntensity: Math.round(
        clampNumber(
          surface.patternIntensity,
          fallback.surface.patternIntensity,
          0,
          100,
        ),
      ),
    },
    edge: {
      profile: requestedEdge,
      material: normalizeEdgeMaterial(edge.material ?? fallback.edge.material),
      color:
        typeof edge.color === "string" && edge.color.trim()
          ? edge.color.trim()
          : fallback.edge.color,
      thickness: Math.round(
        clampNumber(edge.thickness, fallback.edge.thickness, 1, 8),
      ),
    },
    depth: {
      style: readEnum(depth.style, TABLE_DEPTH_STYLES, fallback.depth.style),
      amount: Math.round(
        clampNumber(depth.amount, fallback.depth.amount, 0, 100),
      ),
    },
    base: {
      model: readEnum(
        base.model,
        TABLE_BASE_MODELS,
        deriveDefaultBase(shape, designModel),
      ),
      material: normalizeBaseMaterial(
        base.material ?? fallback.base.material,
        material,
      ),
      color:
        typeof base.color === "string" && base.color.trim()
          ? base.color.trim()
          : fallback.base.color,
      visibility: Math.round(
        clampNumber(base.visibility, fallback.base.visibility, 0, 100),
      ),
      size: Math.round(
        clampNumber(base.size, fallback.base.size, 40, 120),
      ),
      inset: Math.round(
        clampNumber(base.inset, fallback.base.inset, 0, 30),
      ),
    },
    label: {
      position: readEnum(
        label.position,
        LABEL_POSITIONS,
        fallback.label.position,
      ),
      contrast: readEnum(
        label.contrast,
        LABEL_CONTRASTS,
        fallback.label.contrast,
      ),
      sizePercent: normalizeTableLabelSizePercent(
        label.sizePercent,
        fallback.label.sizePercent,
      ),
      showStatus:
        typeof label.showStatus === "boolean"
          ? label.showStatus
          : fallback.label.showStatus,
      ...(isRecord(label.frame) ? { frame: normalizeTableLabelFrame(label.frame) } : {}),
      showCapacity:
        typeof label.showCapacity === "boolean"
          ? label.showCapacity
          : fallback.label.showCapacity,
    },
    statusAppearance: (() => {
      const indicator = mapLegacyStatusIndicator(
        statusAppearance.indicator ?? legacy.statusStyle,
      );
      return {
        indicator,
        thickness: Math.round(
          clampNumber(
            statusAppearance.thickness,
            getDefaultTableStatusBoundaryThickness(indicator),
            TABLE_STATUS_BOUNDARY_THICKNESS_MIN,
            TABLE_STATUS_BOUNDARY_THICKNESS_MAX,
          ),
        ),
        thicknessPercent: normalizeTableStatusBoundaryPercent(
          statusAppearance.thicknessPercent,
          indicator === "subtle-boundary"
            ? 1
            : TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT,
        ),
        showText:
          typeof statusAppearance.showText === "boolean"
            ? statusAppearance.showText
            : false,
        showIcon: false,
      };
    })(),
  });
}

export const TABLE_DESIGN_COMPATIBILITY: Readonly<
  Record<TableDesignModel, readonly TableVisualShape[]>
> = {
  "classic-dining": ["round", "square", "rectangle", "oval", "capsule"],
  "modern-edge": [
    "round",
    "square",
    "rectangle",
    "oval",
    "capsule",
    "semi-circle",
  ],
  "wood-slab": ["square", "rectangle", "oval", "capsule"],
  "marble-bistro": ["round", "square", "oval", "capsule"],
  "industrial-frame": ["square", "rectangle", "capsule"],
  "glass-top": ["round", "square", "rectangle", "oval", "capsule"],
  "banquet-table": ["rectangle", "oval", "capsule"],
  "booth-table": ["rectangle", "oval", "capsule", "semi-circle"],
};

export function isTableDesignCompatible(
  shape: TableVisualShape,
  designModel: TableDesignModel,
) {
  return TABLE_DESIGN_COMPATIBILITY[designModel].includes(shape);
}

export const TABLE_VISUAL_SHAPE_LABELS: Readonly<
  Record<TableVisualShape, string>
> = {
  round: "Round",
  square: "Square",
  rectangle: "Rectangle",
  oval: "Oval",
  capsule: "Capsule",
  "semi-circle": "Semi-Circle",
};

export const TABLE_DESIGN_MODEL_LABELS: Readonly<
  Record<TableDesignModel, string>
> = {
  "classic-dining": "Classic Dining",
  "modern-edge": "Modern Floating",
  "wood-slab": "Solid Wood Slab",
  "marble-bistro": "Marble Bistro",
  "industrial-frame": "Industrial Frame",
  "glass-top": "Glass Lounge",
  "banquet-table": "Banquet Professional",
  "booth-table": "Booth Table",
};

export const TABLE_DESIGN_MODEL_SUMMARIES: Readonly<
  Record<TableDesignModel, string>
> = {
  "classic-dining": "Balanced hospitality top with a restrained inset and universal construction.",
  "modern-edge": "Thin floating top, recessed support and a clean minimal shadow gap.",
  "wood-slab": "Thick believable timber slab with strong edge depth and trestle support.",
  "marble-bistro": "Refined stone top, polished metal rim and compact pedestal construction.",
  "industrial-frame": "Architectural dark frame with a structured base for wood or concrete surfaces.",
  "glass-top": "Translucent lounge top with a fine rim, visible support and controlled reflection.",
  "banquet-table": "Slim durable long-span construction with low visual clutter and trestle support.",
  "booth-table": "Compact hospitality proportions with a controlled plinth or wall-compatible base.",
};

export const TABLE_BASE_MODEL_LABELS: Readonly<Record<TableBaseModel, string>> =
  {
    none: "None",
    pedestal: "Pedestal",
    "twin-pedestal": "Twin Pedestal",
    "four-leg": "Four Leg",
    trestle: "Trestle",
    "sled-frame": "Sled Frame",
    "cross-frame": "Cross Frame",
    "a-frame": "A-Frame",
    "box-frame": "Box Frame",
    plinth: "Plinth",
    "wall-mounted": "Wall Mounted",
  };

export const TABLE_DEPTH_STYLE_LABELS: Readonly<
  Record<TableDepthStyle, string>
> = {
  flat: "Flat",
  soft: "Soft",
  elevated: "Elevated",
  deep: "Deep",
  floating: "Floating",
};

export const TABLE_SURFACE_FINISH_LABELS: Readonly<
  Record<TableSurfaceFinish, string>
> = {
  natural: "Natural",
  matte: "Matte",
  satin: "Satin",
  polished: "Polished",
  textured: "Textured",
};

export const TABLE_EDGE_PROFILE_LABELS: Readonly<
  Record<TableEdgeProfile, string>
> = {
  none: "None",
  square: "Square",
  eased: "Eased",
  rounded: "Rounded",
  beveled: "Bevel",
  chamfered: "Chamfer",
  bullnose: "Bullnose",
  "live-edge": "Live Edge",
  "metal-rim": "Metal Rim",
};

export const TABLE_EDGE_MATERIAL_LABELS: Readonly<
  Record<TableEdgeMaterial, string>
> = {
  "match-surface": "Match Surface",
  "matte-black": "Matte Black",
  "brushed-steel": "Brushed Steel",
  "brushed-brass": "Brushed Brass",
};

export function getTableVisualShapeLabel(value: string) {
  return TABLE_VISUAL_SHAPE_LABELS[value as TableVisualShape] ?? value;
}
export function getTableDesignModelLabel(value: string) {
  return TABLE_DESIGN_MODEL_LABELS[value as TableDesignModel] ?? value;
}
export function getTableBaseModelLabel(value: string) {
  return TABLE_BASE_MODEL_LABELS[value as TableBaseModel] ?? value;
}
export function getTableDepthStyleLabel(value: string) {
  return TABLE_DEPTH_STYLE_LABELS[value as TableDepthStyle] ?? value;
}
export function getTableSurfaceFinishLabel(value: string) {
  return TABLE_SURFACE_FINISH_LABELS[value as TableSurfaceFinish] ?? value;
}

export function getTableSurfaceFinishOptionLabel(
  value: string,
  materialValue: unknown,
) {
  const finish = value as TableSurfaceFinish;
  const category = getTableSurfaceMaterialCategory(materialValue);

  if (category === "wood") {
    if (finish === "polished") return "Gloss";
    if (finish === "textured") return "Weathered";
  }
  if (category === "stone") {
    if (finish === "matte") return "Honed";
    if (finish === "textured") return "Leathered";
  }
  if (category === "glass") {
    if (finish === "natural") return "Clear";
    if (finish === "matte") return "Diffuse";
    if (finish === "polished") return "High Gloss";
  }
  if (category === "metal") {
    if (finish === "matte") return "Powder Matte";
    if (finish === "satin") return "Brushed Satin";
    if (finish === "textured") return "Texture";
  }
  if (category === "concrete") {
    if (finish === "natural") return "Raw";
    if (finish === "matte") return "Smooth Matte";
    if (finish === "textured") return "Fine Aggregate";
  }
  if (category === "laminate") {
    if (finish === "satin") return "Soft-touch";
    if (finish === "polished") return "High Gloss";
  }
  return getTableSurfaceFinishLabel(value);
}
export function getTableSurfacePatternScaleLabel(value: number) {
  if (value <= 70) return "Fine";
  if (value >= 145) return "Large";
  return "Balanced";
}

export function getTableSurfacePatternDirectionLabel(value: number) {
  const normalized = ((Math.round(value) % 360) + 360) % 360;
  if (normalized === 0) return "0°";
  if (normalized === 45) return "45°";
  if (normalized === 90) return "90°";
  if (normalized === 135) return "135°";
  return `${normalized}°`;
}
export function getTableEdgeProfileLabel(value: string) {
  return TABLE_EDGE_PROFILE_LABELS[value as TableEdgeProfile] ?? value;
}
export function getTableEdgeMaterialLabel(value: string) {
  return TABLE_EDGE_MATERIAL_LABELS[value as TableEdgeMaterial] ?? value;
}

export function getCompatibleTableDesignModels(
  shape: TableVisualShape,
): TableDesignModel[] {
  return TABLE_DESIGN_MODELS.filter((model) =>
    isTableDesignCompatible(shape, model),
  );
}

export function getCompatibleTableBaseModels(
  shape: TableVisualShape,
  designModel: TableDesignModel,
): TableBaseModel[] {
  const withNone = (models: readonly TableBaseModel[]) =>
    ["none", ...models.filter((model) => model !== "none")] as TableBaseModel[];

  if (shape === "semi-circle")
    return withNone(["wall-mounted", "plinth", "pedestal"]);
  if (designModel === "booth-table")
    return withNone(["plinth", "wall-mounted", "pedestal", "box-frame"]);
  if (designModel === "marble-bistro")
    return withNone(["pedestal", "twin-pedestal", "cross-frame", "plinth", "four-leg"]);
  if (designModel === "wood-slab" || designModel === "banquet-table")
    return withNone(["trestle", "a-frame", "four-leg", "sled-frame", "twin-pedestal"]);
  if (designModel === "modern-edge" || designModel === "industrial-frame")
    return withNone(["sled-frame", "cross-frame", "box-frame", "pedestal", "four-leg", "plinth"]);
  if (designModel === "glass-top")
    return withNone(["pedestal", "twin-pedestal", "cross-frame", "sled-frame", "plinth"]);

  return shape === "round" || shape === "oval"
    ? withNone(["pedestal", "cross-frame", "plinth", "four-leg"])
    : withNone([
        "four-leg",
        "pedestal",
        "twin-pedestal",
        "trestle",
        "sled-frame",
        "cross-frame",
        "a-frame",
        "box-frame",
        "plinth",
      ]);
}

export function getTableSurfacePresetDefinition(value: string) {
  return TABLE_SURFACE_PRESETS.find((preset) => preset.id === value) ?? null;
}

export function getMatchingTableSurfacePresetId(
  style: TableVisualStyleV2,
): TableSurfacePresetId | null {
  const material = normalizeTableSurfaceMaterial(style.surface.material);
  const match = TABLE_SURFACE_PRESETS.find(
    (preset) =>
      preset.material === material &&
      preset.finish === style.surface.finish &&
      preset.pattern === style.surface.pattern &&
      Math.round(preset.patternScale) === Math.round(style.surface.patternScale) &&
      Math.round(preset.patternRotation) === Math.round(style.surface.patternRotation) &&
      Math.round(preset.patternIntensity) === Math.round(style.surface.patternIntensity) &&
      !style.surface.color,
  );
  return match?.id ?? null;
}

export function applyTableSurfacePreset(
  style: TableVisualStyleV2,
  presetId: TableSurfacePresetId,
): TableVisualStyleV2 {
  const preset = getTableSurfacePresetDefinition(presetId);
  if (!preset) return style;
  return normalizeStyleCompatibility({
    ...style,
    surface: {
      ...style.surface,
      material: preset.material,
      color: undefined,
      finish: preset.finish,
      pattern: preset.pattern,
      patternScale: preset.patternScale,
      patternRotation: preset.patternRotation,
      patternIntensity: preset.patternIntensity,
    },
  });
}

export function tableSurfacePatternSupportsDirection(
  pattern: TableSurfacePatternV2,
) {
  return ![
    "solid",
    "terrazzo",
    "micro-speckle",
    "speckled-stone",
    "hammered",
    "clear",
    "smoked",
    "frosted",
  ].includes(pattern);
}

type TableDesignPreset = {
  material: TableSurfaceMaterialId;
  pattern: TableSurfacePatternV2;
  finish: TableSurfaceFinish;
  edge: {
    profile: TableEdgeProfile;
    material: TableEdgeMaterial;
    thickness: number;
  };
  depth: {
    style: TableDepthStyle;
    amount: number;
  };
  base: {
    model: TableBaseModel;
    material: string;
    visibility: number;
    size: number;
    inset: number;
  };
};

const TABLE_DESIGN_PRESETS: Readonly<
  Record<TableDesignModel, TableDesignPreset>
> = {
  "classic-dining": {
    material: "natural-oak",
    pattern: "straight-grain",
    finish: "satin",
    edge: { profile: "square", material: "match-surface", thickness: 2 },
    depth: { style: "elevated", amount: 44 },
    base: { model: "four-leg", material: "match-surface", visibility: 66, size: 76, inset: 13 },
  },
  "modern-edge": {
    material: "taupe-laminate",
    pattern: "fine-texture",
    finish: "matte",
    edge: { profile: "eased", material: "match-surface", thickness: 1 },
    depth: { style: "soft", amount: 34 },
    base: { model: "sled-frame", material: "matte-black", visibility: 58, size: 82, inset: 10 },
  },
  "wood-slab": {
    material: "walnut",
    pattern: "wide-plank",
    finish: "natural",
    edge: { profile: "live-edge", material: "match-surface", thickness: 5 },
    depth: { style: "elevated", amount: 78 },
    base: { model: "trestle", material: "matte-black", visibility: 80, size: 88, inset: 16 },
  },
  "marble-bistro": {
    material: "carrara-marble",
    pattern: "fine-vein",
    finish: "polished",
    edge: { profile: "metal-rim", material: "brushed-brass", thickness: 2 },
    depth: { style: "elevated", amount: 42 },
    base: { model: "pedestal", material: "brushed-steel", visibility: 74, size: 72, inset: 10 },
  },
  "industrial-frame": {
    material: "smoked-oak",
    pattern: "straight-grain",
    finish: "matte",
    edge: { profile: "square", material: "matte-black", thickness: 4 },
    depth: { style: "elevated", amount: 64 },
    base: { model: "sled-frame", material: "matte-black", visibility: 84, size: 92, inset: 8 },
  },
  "glass-top": {
    material: "smoked-glass",
    pattern: "smoked",
    finish: "satin",
    edge: { profile: "metal-rim", material: "brushed-steel", thickness: 1 },
    depth: { style: "soft", amount: 28 },
    base: { model: "pedestal", material: "brushed-steel", visibility: 90, size: 74, inset: 8 },
  },
  "banquet-table": {
    material: "ivory-laminate",
    pattern: "solid",
    finish: "matte",
    edge: { profile: "eased", material: "match-surface", thickness: 2 },
    depth: { style: "soft", amount: 30 },
    base: { model: "trestle", material: "matte-black", visibility: 70, size: 86, inset: 15 },
  },
  "booth-table": {
    material: "dark-walnut",
    pattern: "straight-grain",
    finish: "satin",
    edge: { profile: "rounded", material: "match-surface", thickness: 3 },
    depth: { style: "soft", amount: 46 },
    base: { model: "plinth", material: "matte-black", visibility: 76, size: 70, inset: 12 },
  },
};

export function applyTableDesignDefaults(
  style: TableVisualStyleV2,
  designModel: TableDesignModel,
  options: { preserveSurface?: boolean } = {},
): TableVisualStyleV2 {
  const preset = TABLE_DESIGN_PRESETS[designModel];
  const preserveSurface = Boolean(options.preserveSurface);
  const nextMaterial = preserveSurface
    ? normalizeTableSurfaceMaterial(style.surface.material)
    : preset.material;
  const compatiblePatterns = getCompatibleTableSurfacePatterns(nextMaterial);
  const nextPattern = preserveSurface && compatiblePatterns.includes(style.surface.pattern)
    ? style.surface.pattern
    : normalizeTableSurfacePattern(
        preserveSurface ? style.surface.pattern : preset.pattern,
        nextMaterial,
      );

  const next: TableVisualStyleV2 = {
    ...style,
    designModel,
    surface: {
      ...style.surface,
      material: nextMaterial,
      color: preserveSurface ? style.surface.color : undefined,
      pattern: nextPattern,
      finish: preserveSurface ? style.surface.finish : preset.finish,
      patternScale: preserveSurface ? style.surface.patternScale : 100,
      patternRotation: preserveSurface ? style.surface.patternRotation : 0,
      patternIntensity: preserveSurface
        ? style.surface.patternIntensity
        : getDefaultTableSurfacePatternIntensity(nextMaterial),
    },
    edge: {
      ...style.edge,
      profile: preset.edge.profile,
      material: preset.edge.material,
      color: undefined,
      thickness: preset.edge.thickness,
    },
    depth: { ...preset.depth },
    base: {
      ...style.base,
      model:
        designModel === "booth-table" && style.shape === "semi-circle"
          ? "wall-mounted"
          : designModel === "classic-dining"
            ? deriveDefaultBase(style.shape, designModel)
            : preset.base.model,
      material: preset.base.material,
      color: undefined,
      visibility: preset.base.visibility,
      size: preset.base.size,
      inset: preset.base.inset,
    },
    label: { ...style.label },
    statusAppearance: { ...style.statusAppearance, showIcon: false },
  };

  return normalizeStyleCompatibility(next);
}

export function applyTableShape(
  style: TableVisualStyleV2,
  shape: TableVisualShape,
): TableVisualStyleV2 {
  const preserveNoBase = style.base.model === "none";
  let designModel = style.designModel;
  if (!isTableDesignCompatible(shape, designModel)) {
    designModel = getCompatibleTableDesignModels(shape)[0] ?? "classic-dining";
  }
  const next = applyTableDesignDefaults(
    {
      ...style,
      shape,
      surface: { ...style.surface },
      edge: { ...style.edge },
      depth: { ...style.depth },
      base: { ...style.base },
      label: { ...style.label },
      statusAppearance: { ...style.statusAppearance, showIcon: false },
    },
    designModel,
    { preserveSurface: true },
  );
  if (preserveNoBase) {
    next.base.model = "none";
  } else {
    if (shape === "round" || shape === "oval") next.base.model = "pedestal";
    if (shape === "semi-circle") next.base.model = "wall-mounted";
  }
  return normalizeStyleCompatibility(next);
}
