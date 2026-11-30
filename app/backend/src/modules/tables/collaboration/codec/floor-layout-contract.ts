import type { FloorLayoutItem } from "./layout-items";
import { compareLayoutItemsByZIndex, normalizeLayoutItemZIndex } from "./layout-items";
import { getFloorAssetDefinition, resolveFloorAssetId } from "./floor-assets";
import { normalizeAssetAppearance } from "./inspectors/appearance-normalizers";
import type { AssetAppearance } from "./inspectors/appearance-types";
import type { FloorCanvasSize, RestaurantTable, CanvasStyleConfig } from "./table-types";
import { normalizeTableVisualStyleV2 } from "./table-design-contract";
import {
  getPremiumSeatingDesign,
  normalizePremiumSeatingStyle,
} from "./premium-seating-catalog";
import type { TableVisualStyleV2 } from "./table-design-contract";
import { getPremiumSeatingModelDefinition } from "./seating-design-catalog";

export type SoftzenoFloorCanvasConfig = {
  width: number;
  height: number;
  gridSize: number;
  background: string;
  canvasSize?: FloorCanvasSize;
  style?: CanvasStyleConfig;
};

export type SoftzenoFloorZone = {
  id: string;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  zIndex: number;
  locked: boolean;
  color: string;
  floorStyle: string;
  floorPattern?: string;
  patternIntensity?: number;
  patternScale?: string;
  patternDirection?: number;
  patternColor?: string;
  patternAccentColor?: string;
  patternDensity?: number;
  patternStrokeWidth?: number;
  materialPrimaryColor?: string;
  materialSecondaryColor?: string;
  floorTone?: string;
  floorBrightness?: number;
  floorContrast?: number;
  labelVisible: boolean;
  borderStyle?: string;
  borderWidth?: number;
  borderColor?: string;
  cornerRadius?: number;
  shapeStyle?: string;
  cornerMode?: string;
  cornerTopLeft?: number;
  cornerTopRight?: number;
  cornerBottomRight?: number;
  cornerBottomLeft?: number;
  softShadow?: boolean;
  zonePreset?: string;
  customColor?: string;
  labelSize?: number;
  labelPosition?: string;
  labelRotation?: number;
  style?: unknown;
  metadata?: unknown;
};

export type SoftzenoTableVisualConfig = {
  tableId: string;
  material: string;
  visualStyle?: TableVisualStyleV2;
  chairStyle: string;
  chairVisible: boolean;
  chairLayout?: string;
  chairMaterial?: string;
  chairCustomColor?: string;
  chairSize?: number;
  chairOffset?: number;
  chairTurn?: string;
  seatingMode?: string;
  seatingDesign?: string;
  seatingModel?: string;
  sideSeating?: unknown;
  edgeStyle: string;
  surfacePattern?: string;
  grainIntensity?: number;
  labelSize: number;
  showSeats: boolean;
  labelVisible: boolean;
  statusStyle: string;
  customColor?: string;
  style?: unknown;
  metadata?: unknown;
  zIndex: number;
  locked: boolean;
};

export type SoftzenoFloorObject = {
  id: string;
  type: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  zIndex: number;
  locked: boolean;
  appearance?: AssetAppearance;
  style?: unknown;
  metadata?: unknown;
  createdAt?: string;
  updatedAt?: string;
};

export type SoftzenoFloorLayoutV1 = {
  version: 1;
  canvas: SoftzenoFloorCanvasConfig;
  zones: SoftzenoFloorZone[];
  tableVisuals: SoftzenoTableVisualConfig[];
  tables: SoftzenoTableVisualConfig[];
  objects: SoftzenoFloorObject[];
  /**
   * Legacy/editor-compatible copy of the exact editor items.
   * The canonical contract remains zones/tableVisuals/objects, but this makes
   * older preview/editor hydration paths preserve new visual fields such as
   * zone shape/corner settings until every backend response path is upgraded.
   */
  layoutObjects?: FloorLayoutItem[];
  metadata?: unknown;
};

type LayoutFallback = {
  areaId: string;
  canvasWidth?: number;
  canvasHeight?: number;
  background?: string;
  legacyObjects?: unknown[];
};

const DEFAULT_CANVAS: SoftzenoFloorCanvasConfig = {
  width: 1200,
  height: 720,
  gridSize: 24,
  background: "clean-light",
  canvasSize: "standard",
  style: {
    cornerStyle: "rounded",
    cornerRadius: 30,
    borderStyle: "soft",
    shadowStyle: "elevated",
    surfaceMode: "auto",
    gridVisible: false,
    gridOpacity: 0.16,
  },
};

const VALID_CANVAS_CORNER_STYLES = ["rounded", "sharp", "soft-rounded", "large-rounded", "chamfered"] as const;
const VALID_CANVAS_BORDER_STYLES = ["soft", "thin", "none"] as const;
const VALID_CANVAS_SHADOW_STYLES = ["soft", "elevated", "flat"] as const;
const VALID_CANVAS_SURFACE_MODES = ["auto", "light", "dark"] as const;

function isAllowedString<T extends string>(values: readonly T[], value: string): value is T {
  return (values as readonly string[]).includes(value);
}

const VALID_CANVAS_SIZES: FloorCanvasSize[] = [
  "square",
  "standard",
  "wide",
  "tall",
  "custom",
];

const VALID_COLORS = [
  "emerald",
  "green",
  "sky",
  "blue",
  "violet",
  "amber",
  "orange",
  "red",
  "slate",
  "zinc",
];

const VALID_ZONE_TYPES = [
  "main-dining",
  "vip-lounge",
  "family",
  "bar",
  "cafe",
  "outdoor",
  "private-cabin",
  "waiting",
  "kitchen",
  "service",
  "staff-only",
  "washroom",
  "cash-billing",
  "buffet",
  "stage-event",
  "smoking",
  "takeaway-pickup",
  "banquet",
  "rooftop",
  "custom",
  "dining",
  "vip",
];

const VALID_BLOCK_TYPES = [
  "counter",
  "kitchen",
  "bar",
  "door",
  "wall",
  "pillar",
  "plant",
  "cashier",
  "service",
  "washroom",
  "waiting",
  "window",
  "sofa",
  "custom",
];

const VALID_LINE_TYPES = ["boundary", "divider", "walkway", "service", "queue", "entrance-flow", "exit-flow", "emergency-exit", "staff-only", "no-entry", "pickup-route", "washroom-direction", "stage-view", "custom"];
const VALID_LINE_STYLES = ["solid", "dashed", "dotted", "double", "glow"];
const VALID_TEXT_WEIGHTS = ["medium", "bold", "black"];
const VALID_TEXT_ALIGNS = ["left", "center", "right"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function readString(value: unknown, fallback: string, maxLength = 120) {
  const raw = value === undefined || value === null ? fallback : String(value);
  const trimmed = raw.trim() || fallback;
  return trimmed.slice(0, maxLength);
}

function readNumber(value: unknown, fallback: number, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY) {
  const parsed = Number(value);
  const safe = Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(max, Math.max(min, safe));
}

function readBoolean(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  if (value === undefined || value === null) return fallback;
  return Boolean(value);
}

function readOptionalHexColor(value: unknown) {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return /^#[0-9a-f]{6}$/i.test(normalized)
    ? normalized.toLowerCase()
    : undefined;
}

function readEmbeddedTableSurfaceColor(value: unknown) {
  if (!isRecord(value) || !isRecord(value.surface)) return undefined;
  return readOptionalHexColor(value.surface.color);
}

function readTableLabelStyle(style: unknown) {
  const source = isRecord(style) && isRecord(style.label) ? style.label : {};
  return {
    labelWeight: readString(source.weight, "semibold", 24),
    labelColor: readString(source.color, "auto", 24),
    labelCustomColor: source.customColor === undefined || source.customColor === null ? undefined : readString(source.customColor, "", 24),
    labelShadow: readString(source.shadow, "auto", 24),
    labelLetterSpacing: Math.round(readNumber(source.letterSpacing, -1, -4, 12)),
    labelPosition: readString(source.position, "center", 24),
    labelCase: readString(source.case, "normal", 24),
  } satisfies Partial<RestaurantTable>;
}

function mergeTableVisualStyle(
  style: unknown,
  label: Record<string, unknown>,
  visualStyle?: TableVisualStyleV2,
) {
  const current = isRecord(style) ? { ...style } : {};
  return {
    ...current,
    label,
    ...(visualStyle ? { tableVisualV2: visualStyle } : {}),
  };
}

function readCanvasSize(value: unknown): FloorCanvasSize {
  const canvasSize = String(value || "standard") as FloorCanvasSize;
  return VALID_CANVAS_SIZES.includes(canvasSize) ? canvasSize : "standard";
}

function readColor(value: unknown, fallback = "slate") {
  const color = String(value || fallback);
  return VALID_COLORS.includes(color) ? color : fallback;
}

function readZoneType(value: unknown) {
  const zoneType = String(value || "custom");
  return VALID_ZONE_TYPES.includes(zoneType) ? zoneType : "custom";
}

function readBlockType(value: unknown) {
  const blockType = String(value || "custom");
  return VALID_BLOCK_TYPES.includes(blockType) ? blockType : "custom";
}

function readLineType(value: unknown) {
  const lineType = String(value || "divider");
  return VALID_LINE_TYPES.includes(lineType) ? lineType : "divider";
}

function readLineStyle(value: unknown) {
  const lineStyle = String(value || "solid");
  return VALID_LINE_STYLES.includes(lineStyle) ? lineStyle : "solid";
}

function readTextWeight(value: unknown) {
  const weight = String(value || "bold");
  return VALID_TEXT_WEIGHTS.includes(weight) ? weight : "bold";
}

function readTextAlign(value: unknown) {
  const align = String(value || "center");
  return VALID_TEXT_ALIGNS.includes(align) ? align : "center";
}

function normalizeCanvasStyle(raw: unknown): CanvasStyleConfig {
  const item = isRecord(raw) ? raw : {};
  const fallback = DEFAULT_CANVAS.style as Required<CanvasStyleConfig>;
  const cornerStyleRaw = String(item.cornerStyle || fallback.cornerStyle);
  const borderStyleRaw = String(item.borderStyle || fallback.borderStyle);
  const shadowStyleRaw = String(item.shadowStyle || fallback.shadowStyle);
  const surfaceModeRaw = String(item.surfaceMode || fallback.surfaceMode);
  const cornerStyle = isAllowedString(VALID_CANVAS_CORNER_STYLES, cornerStyleRaw)
    ? (cornerStyleRaw as CanvasStyleConfig["cornerStyle"])
    : fallback.cornerStyle;
  return {
    cornerStyle,
    cornerRadius: Math.round(readNumber(item.cornerRadius, fallback.cornerRadius, 0, 64)),
    borderStyle: isAllowedString(VALID_CANVAS_BORDER_STYLES, borderStyleRaw)
      ? (borderStyleRaw as CanvasStyleConfig["borderStyle"])
      : fallback.borderStyle,
    shadowStyle: isAllowedString(VALID_CANVAS_SHADOW_STYLES, shadowStyleRaw)
      ? (shadowStyleRaw as CanvasStyleConfig["shadowStyle"])
      : fallback.shadowStyle,
    surfaceMode: isAllowedString(VALID_CANVAS_SURFACE_MODES, surfaceModeRaw)
      ? (surfaceModeRaw as CanvasStyleConfig["surfaceMode"])
      : fallback.surfaceMode,
    gridVisible: readBoolean(item.gridVisible, fallback.gridVisible),
    gridOpacity: readNumber(item.gridOpacity, fallback.gridOpacity, 0.04, 0.4),
  };
}

function normalizeCanvas(raw: unknown, fallback?: LayoutFallback): SoftzenoFloorCanvasConfig {
  const item = isRecord(raw) ? raw : {};
  return {
    width: Math.round(readNumber(item.width, fallback?.canvasWidth ?? DEFAULT_CANVAS.width, 300, 5000)),
    height: Math.round(readNumber(item.height, fallback?.canvasHeight ?? DEFAULT_CANVAS.height, 300, 5000)),
    gridSize: Math.round(readNumber(item.gridSize, DEFAULT_CANVAS.gridSize, 4, 120)),
    background: readString(item.background ?? fallback?.background, DEFAULT_CANVAS.background, 80),
    canvasSize: readCanvasSize(item.canvasSize ?? fallback?.background),
    style: normalizeCanvasStyle(item.style ?? item.canvasStyle),
  };
}

function normalizeZone(raw: unknown, index: number, areaId: string): SoftzenoFloorZone | null {
  if (!isRecord(raw)) return null;
  const metadata = isRecord(raw.metadata) ? raw.metadata : {};
  return {
    id: readString(raw.id, `zone-${areaId}-${index}`, 80),
    name: readString(raw.name ?? raw.label, `Zone ${index + 1}`, 80),
    type: readString(raw.zoneType ?? raw.type, "custom", 40),
    x: readNumber(raw.x, 8 + index * 2, -5000, 5000),
    y: readNumber(raw.y, 8 + index * 2, -5000, 5000),
    width: readNumber(raw.width, 34, 2, 5000),
    height: readNumber(raw.height, 24, 2, 5000),
    rotation: readNumber(raw.rotation, 0, -360, 360),
    opacity: readNumber(raw.opacity, 35, 0, 100),
    zIndex: normalizeLayoutItemZIndex(raw.zIndex, "zone", index),
    locked: readBoolean(raw.locked, false),
    color: readColor(raw.color, "emerald"),
    floorStyle: readString(raw.floorStyle ?? metadata.floorStyle ?? raw.background ?? raw.backgroundStyle, "premium-wood", 80),
    floorPattern: raw.floorPattern === undefined && metadata.floorPattern === undefined ? undefined : readString(raw.floorPattern ?? metadata.floorPattern, "auto", 80),
    patternIntensity: raw.patternIntensity === undefined && metadata.patternIntensity === undefined ? undefined : Math.round(readNumber(raw.patternIntensity ?? metadata.patternIntensity, 10, 0, 100)),
    patternScale: raw.patternScale === undefined && metadata.patternScale === undefined ? undefined : readString(raw.patternScale ?? metadata.patternScale, "medium", 40),
    patternDirection: raw.patternDirection === undefined && metadata.patternDirection === undefined ? undefined : Math.round(readNumber(raw.patternDirection ?? metadata.patternDirection, 0, 0, 359)),
    patternColor: readOptionalHexColor(raw.patternColor ?? metadata.patternColor),
    patternAccentColor: readOptionalHexColor(raw.patternAccentColor ?? metadata.patternAccentColor),
    patternDensity: raw.patternDensity === undefined && metadata.patternDensity === undefined ? undefined : Math.round(readNumber(raw.patternDensity ?? metadata.patternDensity, 100, 50, 180)),
    patternStrokeWidth: raw.patternStrokeWidth === undefined && metadata.patternStrokeWidth === undefined ? undefined : Math.round(readNumber(raw.patternStrokeWidth ?? metadata.patternStrokeWidth, 100, 40, 220)),
    materialPrimaryColor: readOptionalHexColor(raw.materialPrimaryColor ?? metadata.materialPrimaryColor),
    materialSecondaryColor: readOptionalHexColor(raw.materialSecondaryColor ?? metadata.materialSecondaryColor),
    floorTone: raw.floorTone === undefined && metadata.floorTone === undefined ? undefined : readString(raw.floorTone ?? metadata.floorTone, "balanced", 40),
    floorBrightness: raw.floorBrightness === undefined && metadata.floorBrightness === undefined ? undefined : Math.round(readNumber(raw.floorBrightness ?? metadata.floorBrightness, 50, 0, 100)),
    floorContrast: raw.floorContrast === undefined && metadata.floorContrast === undefined ? undefined : Math.round(readNumber(raw.floorContrast ?? metadata.floorContrast, 50, 0, 100)),
    labelVisible: readBoolean(raw.labelVisible ?? raw.showLabel, true),
    borderStyle: raw.borderStyle === undefined || raw.borderStyle === null ? undefined : readString(raw.borderStyle, "solid", 40),
    borderWidth: raw.borderWidth === undefined || raw.borderWidth === null ? undefined : Math.round(readNumber(raw.borderWidth, 1, 0, 8)),
    borderColor: raw.borderColor === undefined || raw.borderColor === null ? undefined : readColor(raw.borderColor, "violet"),
    cornerRadius: raw.cornerRadius === undefined || raw.cornerRadius === null ? undefined : Math.round(readNumber(raw.cornerRadius, 26, 0, 80)),
    shapeStyle: raw.shapeStyle === undefined || raw.shapeStyle === null ? undefined : readString(raw.shapeStyle, "rounded", 40),
    cornerMode: raw.cornerMode === undefined || raw.cornerMode === null ? undefined : readString(raw.cornerMode, "uniform", 40),
    cornerTopLeft: raw.cornerTopLeft === undefined || raw.cornerTopLeft === null ? undefined : Math.round(readNumber(raw.cornerTopLeft, 26, 0, 80)),
    cornerTopRight: raw.cornerTopRight === undefined || raw.cornerTopRight === null ? undefined : Math.round(readNumber(raw.cornerTopRight, 26, 0, 80)),
    cornerBottomRight: raw.cornerBottomRight === undefined || raw.cornerBottomRight === null ? undefined : Math.round(readNumber(raw.cornerBottomRight, 26, 0, 80)),
    cornerBottomLeft: raw.cornerBottomLeft === undefined || raw.cornerBottomLeft === null ? undefined : Math.round(readNumber(raw.cornerBottomLeft, 26, 0, 80)),
    softShadow: raw.softShadow === undefined || raw.softShadow === null ? undefined : readBoolean(raw.softShadow, true),
    zonePreset: raw.zonePreset === undefined || raw.zonePreset === null ? undefined : readString(raw.zonePreset, "custom", 80),
    customColor: readOptionalHexColor(raw.customColor),
    labelSize: raw.labelSize === undefined && metadata.labelSize === undefined ? undefined : Math.round(readNumber(raw.labelSize ?? metadata.labelSize, 12, 8, 32)),
    labelPosition: raw.labelPosition === undefined || raw.labelPosition === null ? undefined : readString(raw.labelPosition, "center", 40),
    labelRotation: raw.labelRotation === undefined && metadata.labelRotation === undefined ? undefined : Math.round(readNumber(raw.labelRotation ?? metadata.labelRotation, 0, 0, 359)),
    style: raw.style,
    metadata: raw.metadata,
  };
}

function normalizeTableVisual(raw: unknown, index = 0): SoftzenoTableVisualConfig | null {
  if (!isRecord(raw)) return null;
  const tableId = readString(raw.tableId ?? raw.id, "", 80);
  if (!tableId) return null;
  const material = readString(raw.material, "walnut", 60);
  const edgeStyle = readString(raw.edgeStyle, "soft-bevel", 60);
  const surfacePattern = raw.surfacePattern === undefined || raw.surfacePattern === null
    ? undefined
    : readString(raw.surfacePattern, "auto", 60);
  const grainIntensity = raw.grainIntensity === undefined || raw.grainIntensity === null
    ? undefined
    : Math.round(readNumber(raw.grainIntensity, 100, 0, 160));
  const statusStyle = readString(raw.statusStyle, "boundary", 60);
  const embeddedVisualStyle = isRecord(raw.style) ? raw.style.tableVisualV2 : undefined;
  const rawVisualStyle = raw.visualStyle ?? embeddedVisualStyle;
  const chairMaterial = readString(raw.chairMaterial, "match-table", 60);
  const explicitSurfaceColor = readEmbeddedTableSurfaceColor(rawVisualStyle);
  const legacyCustomColor = readOptionalHexColor(raw.customColor);
  const chairCustomColor =
    readOptionalHexColor(raw.chairCustomColor) ??
    (chairMaterial === "custom-color" && !explicitSurfaceColor
      ? legacyCustomColor
      : undefined);
  const legacySurfaceColor =
    chairMaterial === "custom-color" && !explicitSurfaceColor
      ? undefined
      : legacyCustomColor;
  // Old tableVisual records do not carry table geometry, so defer V2 creation
  // until buildSoftzenoFloorLayoutV1 has access to the actual table shape.
  const visualStyle = rawVisualStyle === undefined || rawVisualStyle === null
    ? undefined
    : normalizeTableVisualStyleV2(rawVisualStyle, {
        material,
        customColor: legacySurfaceColor,
        edgeStyle,
        surfacePattern,
        grainIntensity,
        statusStyle,
      });
  const normalizedMaterial = visualStyle?.surface.material ?? material;
  const normalizedPattern = visualStyle?.surface.pattern ?? surfacePattern;
  const normalizedStatusStyle = visualStyle?.statusAppearance.indicator ?? statusStyle;
  return {
    tableId,
    material: normalizedMaterial,
    visualStyle,
    chairStyle: readString(raw.chairStyle, "wooden-dining-chair", 80),
    chairVisible: readBoolean(raw.chairVisible, true),
    chairLayout: raw.chairLayout === undefined || raw.chairLayout === null ? undefined : readString(raw.chairLayout, "auto", 60),
    chairMaterial: raw.chairMaterial === undefined || raw.chairMaterial === null ? undefined : chairMaterial,
    chairCustomColor,
    chairSize: raw.chairSize === undefined || raw.chairSize === null ? undefined : Math.round(readNumber(raw.chairSize, 100, 55, 180)),
    chairOffset: raw.chairOffset === undefined || raw.chairOffset === null ? undefined : Math.round(readNumber(raw.chairOffset, 5, 0, 28)),
    chairTurn: raw.chairTurn === undefined || raw.chairTurn === null ? undefined : readString(raw.chairTurn, "auto", 40),
    seatingMode: raw.seatingMode === undefined || raw.seatingMode === null ? undefined : readString(raw.seatingMode, "simple", 40),
    seatingDesign: raw.seatingDesign === undefined || raw.seatingDesign === null ? undefined : readString(raw.seatingDesign, "chair", 40),
    seatingModel: raw.seatingModel === undefined || raw.seatingModel === null ? undefined : readString(raw.seatingModel, readString(raw.chairStyle, "cafe-chair", 80), 80),
    sideSeating: raw.sideSeating === undefined || raw.sideSeating === null ? undefined : raw.sideSeating,
    edgeStyle,
    surfacePattern: normalizedPattern,
    grainIntensity,
    labelSize: Math.round(readNumber(raw.labelSize ?? raw.labelFontSize, 18, 12, 42)),
    showSeats: readBoolean(raw.showSeats, true),
    labelVisible: readBoolean(raw.labelVisible, true),
    statusStyle: normalizedStatusStyle,
    customColor: visualStyle?.surface.color ?? legacySurfaceColor,
    zIndex: Math.round(readNumber(raw.zIndex, 500 + index, 0, 99999)),
    locked: readBoolean(raw.locked, false),
    style: raw.style,
    metadata: raw.metadata,
  };
}


function normalizeFloorObject(raw: unknown, index: number, areaId: string): SoftzenoFloorObject | null {
  if (!isRecord(raw)) return null;
  const objectType = readString(raw.type, "block", 60);
  const objectLayoutType =
    objectType === "line"
      ? "line"
      : objectType === "text"
        ? "text"
        : objectType === "seating"
          ? "seating"
          : "block";
  return {
    id: readString(raw.id, `object-${areaId}-${index}`, 80),
    type: objectType,
    label: raw.label === undefined || raw.label === null ? undefined : readString(raw.label, "", 120),
    x: readNumber(raw.x, 8 + index * 2, -5000, 5000),
    y: readNumber(raw.y, 8 + index * 2, -5000, 5000),
    width: readNumber(
      raw.width,
      14,
      objectLayoutType === "seating" ? 0.25 : 2,
      5000,
    ),
    height: readNumber(
      raw.height,
      10,
      objectLayoutType === "seating" ? 0.25 : 2,
      5000,
    ),
    rotation: readNumber(raw.rotation, 0, -360, 360),
    opacity: readNumber(raw.opacity, 100, 0, 100),
    zIndex: normalizeLayoutItemZIndex(raw.zIndex, objectLayoutType, index),
    locked: readBoolean(raw.locked, false),
    appearance: objectLayoutType === "block"
      ? normalizeAssetAppearance(
          resolveFloorAssetId({
            blockType: raw.type,
            icon: isRecord(raw.metadata) ? raw.metadata.icon : undefined,
            label: raw.label,
          }),
          raw.appearance ?? (isRecord(raw.metadata) ? raw.metadata.appearance : undefined),
        )
      : undefined,
    style: raw.style,
    metadata: raw.metadata,
    createdAt: raw.createdAt === undefined || raw.createdAt === null ? undefined : readString(raw.createdAt, "", 80),
    updatedAt: raw.updatedAt === undefined || raw.updatedAt === null ? undefined : readString(raw.updatedAt, "", 80),
  };
}

export function normalizeSoftzenoFloorLayout(
  value: unknown,
  fallback: LayoutFallback,
): SoftzenoFloorLayoutV1 {
  const parsed = parseJson(value);
  const raw = isRecord(parsed) ? parsed : {};
  const canvas = normalizeCanvas(raw.canvas, {
    ...fallback,
    background: readString(raw.background ?? raw.backgroundStyle, fallback.background ?? DEFAULT_CANVAS.background, 80),
  });
  const legacyObjectSource = Array.isArray(raw.objects)
    ? raw.objects
    : Array.isArray(raw.layoutObjects)
      ? raw.layoutObjects
      : Array.isArray(fallback.legacyObjects)
        ? fallback.legacyObjects
        : [];
  const rawZones = Array.isArray(raw.zones)
    ? raw.zones
    : legacyObjectSource.filter((item) => isRecord(item) && item.type === "zone");
  const zones = rawZones
    .map((zone, index) => normalizeZone(zone, index, fallback.areaId))
    .filter(Boolean) as SoftzenoFloorZone[];
  const tableVisualSource = Array.isArray(raw.tableVisuals)
    ? raw.tableVisuals
    : Array.isArray(raw.tables)
      ? raw.tables
      : [];
  const tableVisuals = tableVisualSource
    .map((visual, index) => normalizeTableVisual(visual, index))
    .filter(Boolean) as SoftzenoTableVisualConfig[];
  const objectSource = legacyObjectSource.filter((item) => {
    return !(isRecord(item) && item.type === "zone");
  });
  const objects = objectSource
    .map((object, index) => normalizeFloorObject(object, index, fallback.areaId))
    .filter(Boolean) as SoftzenoFloorObject[];

  return {
    version: 1,
    canvas,
    zones,
    tableVisuals,
    tables: tableVisuals,
    objects,
    metadata: raw.metadata,
  };
}

export function canvasConfigFromSoftzenoLayout(layout: SoftzenoFloorLayoutV1) {
  return {
    canvasSize: layout.canvas.canvasSize ?? "custom" as FloorCanvasSize,
    canvasWidth: layout.canvas.width,
    canvasHeight: layout.canvas.height,
    canvasStyle: normalizeCanvasStyle(layout.canvas.style),
  };
}

export function canvasStyleFromSoftzenoLayout(layout: SoftzenoFloorLayoutV1): CanvasStyleConfig {
  return normalizeCanvasStyle(layout.canvas.style);
}

function getOriginalLayoutItem(object: SoftzenoFloorObject): FloorLayoutItem | null {
  const metadata = isRecord(object.metadata) ? object.metadata : null;
  const original = metadata && isRecord(metadata.editorLayoutItem)
    ? metadata.editorLayoutItem
    : null;
  if (!original) return null;
  return normalizeLegacyLayoutItem(original as unknown as FloorLayoutItem);
}

function normalizeLegacyLayoutItem(item: FloorLayoutItem): FloorLayoutItem {
  if (item.type === "seating") {
    const seatingModel = normalizePremiumSeatingStyle(item.seatingModel);
    const definition = getPremiumSeatingModelDefinition(seatingModel);
    return {
      ...item,
      label: item.label || definition.label,
      seatingModel,
      seatingFamily: definition.design,
      material: String(item.material || "match-table"),
      showLabel: item.showLabel ?? false,
      labelSize: Math.round(readNumber(item.labelSize, 10, 7, 24)),
    };
  }
  if (item.type !== "block") return item;
  const assetId = resolveFloorAssetId(item);
  if (assetId === "custom") return item;
  const asset = getFloorAssetDefinition(assetId);
  return {
    ...item,
    blockType: asset.blockType,
    icon: asset.icon,
    color: item.color ?? asset.color,
    showLabel: item.showLabel ?? asset.labelVisibleByDefault,
    appearance: normalizeAssetAppearance(assetId, item.appearance),
  } as FloorLayoutItem;
}

function zoneToLayoutItem(zone: SoftzenoFloorZone, areaId: string): FloorLayoutItem {
  return {
    id: zone.id,
    areaId,
    type: "zone",
    name: zone.name,
    zoneType: readZoneType(zone.type) as FloorLayoutItem & string,
    x: zone.x,
    y: zone.y,
    width: zone.width,
    height: zone.height,
    rotation: zone.rotation,
    opacity: zone.opacity,
    locked: zone.locked,
    zIndex: normalizeLayoutItemZIndex(zone.zIndex, "zone"),
    color: readColor(zone.color, "emerald") as FloorLayoutItem & string,
    showLabel: zone.labelVisible,
    floorStyle: zone.floorStyle as FloorLayoutItem & string,
    floorPattern: zone.floorPattern as FloorLayoutItem & string,
    patternIntensity: zone.patternIntensity,
    patternScale: zone.patternScale as FloorLayoutItem & string,
    patternDirection: zone.patternDirection,
    patternColor: zone.patternColor,
    patternAccentColor: zone.patternAccentColor,
    patternDensity: zone.patternDensity,
    patternStrokeWidth: zone.patternStrokeWidth,
    materialPrimaryColor: zone.materialPrimaryColor,
    materialSecondaryColor: zone.materialSecondaryColor,
    floorTone: zone.floorTone as FloorLayoutItem & string,
    floorBrightness: zone.floorBrightness,
    floorContrast: zone.floorContrast,
    borderStyle: zone.borderStyle as FloorLayoutItem & string,
    borderWidth: zone.borderWidth,
    borderColor: zone.borderColor as FloorLayoutItem & string,
    cornerRadius: zone.cornerRadius,
    shapeStyle: zone.shapeStyle,
    cornerMode: zone.cornerMode,
    cornerTopLeft: zone.cornerTopLeft,
    cornerTopRight: zone.cornerTopRight,
    cornerBottomRight: zone.cornerBottomRight,
    cornerBottomLeft: zone.cornerBottomLeft,
    softShadow: zone.softShadow,
    zonePreset: zone.zonePreset,
    customColor: zone.customColor,
    labelSize: zone.labelSize,
    labelPosition: zone.labelPosition as FloorLayoutItem & string,
    labelRotation: zone.labelRotation,
  } as FloorLayoutItem;
}

function objectToLayoutItem(object: SoftzenoFloorObject, areaId: string): FloorLayoutItem | null {
  const original = getOriginalLayoutItem(object);
  if (original) {
    if (original.type === "block") {
      const assetId = resolveFloorAssetId(original);
      return {
        ...original,
        id: object.id || original.id,
        areaId,
        appearance: normalizeAssetAppearance(assetId, original.appearance ?? object.appearance),
        zIndex: normalizeLayoutItemZIndex(object.zIndex, original.type),
      } as FloorLayoutItem;
    }
    return {
      ...original,
      id: object.id || original.id,
      areaId,
      zIndex: normalizeLayoutItemZIndex(object.zIndex, original.type),
    } as FloorLayoutItem;
  }

  if (object.type === "seating") {
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    const seatingModel = normalizePremiumSeatingStyle(
      metadata.seatingModel ?? metadata.model ?? object.label,
    );
    const definition = getPremiumSeatingModelDefinition(seatingModel);
    return {
      id: object.id,
      areaId,
      type: "seating",
      label: object.label || definition.label,
      seatingModel,
      seatingFamily: definition.design,
      material: readString(metadata.material, "match-table", 64),
      customColor: readOptionalHexColor(metadata.customColor),
      showLabel: readBoolean(metadata.showLabel, false),
      labelSize: Math.round(readNumber(metadata.labelSize, 10, 7, 24)),
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
      rotation: object.rotation,
      opacity: object.opacity,
      locked: object.locked,
      zIndex: normalizeLayoutItemZIndex(object.zIndex, "seating"),
    };
  }

  if (object.type === "line") {
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    return {
      id: object.id,
      areaId,
      type: "line",
      label: object.label || "Line",
      lineType: readLineType(metadata.lineType) as FloorLayoutItem & string,
      x1: readNumber(metadata.x1, object.x, 0, 100),
      y1: readNumber(metadata.y1, object.y, 0, 100),
      x2: readNumber(metadata.x2, object.x + object.width, 0, 100),
      y2: readNumber(metadata.y2, object.y, 0, 100),
      thickness: readNumber(metadata.thickness, object.height || 3, 1, 12),
      style: readLineStyle(metadata.style) as FloorLayoutItem & string,
      color: readColor(metadata.color, "slate") as FloorLayoutItem & string,
      opacity: readNumber(metadata.opacity, object.opacity || 86, 0, 100),
      showLabel: readBoolean(metadata.showLabel, false),
      labelSize: Math.round(readNumber(metadata.labelSize, 10, 7, 24)),
      arrowStyle: readString(metadata.arrowStyle, "none", 20) as FloorLayoutItem & string,
      locked: object.locked,
      zIndex: normalizeLayoutItemZIndex(object.zIndex, "line"),
    } as FloorLayoutItem;
  }

  if (object.type === "text") {
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    return {
      id: object.id,
      areaId,
      type: "text",
      text: object.label === "" && metadata.text === "" ? "" : object.label || readString(metadata.text, "Label"),
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
      rotation: object.rotation,
      opacity: object.opacity,
      locked: object.locked,
      fontSize: Math.round(readNumber(metadata.fontSize, 14, 6, 160)),
      fontWeight: readTextWeight(metadata.fontWeight) as FloorLayoutItem & string,
      align: readTextAlign(metadata.align) as FloorLayoutItem & string,
      color: readColor(metadata.color, "slate") as FloorLayoutItem & string,
      background: readBoolean(metadata.background, false),
      ...(isRecord(metadata.operationalTextStyle)
        ? { operationalTextStyle: metadata.operationalTextStyle }
        : {}),
      zIndex: normalizeLayoutItemZIndex(object.zIndex, "text"),
    } as FloorLayoutItem;
  }

  const metadata = isRecord(object.metadata) ? object.metadata : {};
  const asset = getFloorAssetDefinition(resolveFloorAssetId({
    blockType: metadata.blockType ?? object.type,
    icon: metadata.icon,
    label: object.label,
  }));
  const metadataBlockType = readBlockType(metadata.blockType ?? object.type);
  const normalizedBlockType = metadataBlockType === "custom" ? asset.blockType : metadataBlockType;
  return {
    id: object.id,
    areaId,
    type: "block",
    label: object.label || asset.label || "Item",
    x: object.x,
    y: object.y,
    width: object.width,
    height: object.height,
    rotation: object.rotation,
    opacity: object.opacity,
    locked: object.locked,
    blockType: normalizedBlockType as FloorLayoutItem & string,
    color: readColor(metadata.color, asset.color) as FloorLayoutItem & string,
    zIndex: normalizeLayoutItemZIndex(object.zIndex, "block"),
    showLabel: readBoolean(metadata.showLabel, asset.labelVisibleByDefault),
    icon: typeof metadata.icon === "string" && metadata.icon !== "custom" ? metadata.icon : asset.icon,
    tone: metadata.tone === undefined || metadata.tone === null
      ? undefined
      : readString(metadata.tone, "slate", 40) as FloorLayoutItem & string,
    labelSize: metadata.labelSize === undefined || metadata.labelSize === null
      ? undefined
      : Math.round(readNumber(metadata.labelSize, 10, 7, 32)),
    customColor: readOptionalHexColor(metadata.customColor),
    lockAspect: metadata.lockAspect === undefined || metadata.lockAspect === null
      ? undefined
      : readBoolean(metadata.lockAspect, false),
    appearance: normalizeAssetAppearance(asset.assetId, metadata.appearance ?? object.appearance),
  } as FloorLayoutItem;
}

export function layoutItemsFromSoftzenoLayout(
  layout: SoftzenoFloorLayoutV1,
  areaId: string,
): FloorLayoutItem[] {
  return [
    ...layout.zones.map((zone) => zoneToLayoutItem(zone, areaId)),
    ...layout.objects.map((object) => objectToLayoutItem(object, areaId)).filter(Boolean) as FloorLayoutItem[],
  ].sort(compareLayoutItemsByZIndex);
}

export function tableLabelSizesFromSoftzenoLayout(layout: SoftzenoFloorLayoutV1) {
  return Object.fromEntries(
    layout.tableVisuals
      .filter((visual) => visual.tableId && Number.isFinite(visual.labelSize))
      .map((visual) => [visual.tableId, Math.round(visual.labelSize)] as const),
  );
}

export function tableVisualSettingsFromSoftzenoLayout(layout: SoftzenoFloorLayoutV1): Record<string, Partial<RestaurantTable>> {
  return Object.fromEntries(
    layout.tableVisuals
      .filter((visual) => visual.tableId)
      .map((visual) => [
        visual.tableId,
        {
          labelFontSize: Math.round(visual.labelSize),
          labelVisible: visual.labelVisible,
          material: visual.material,
          shape: visual.visualStyle?.shape,
          visualStyle: visual.visualStyle,
          chairStyle: visual.chairStyle,
          chairVisible: visual.chairVisible,
          chairLayout: visual.chairLayout,
          chairMaterial: visual.chairMaterial,
          chairCustomColor: visual.chairCustomColor,
          chairSize: visual.chairSize,
          chairOffset: visual.chairOffset,
          chairTurn: visual.chairTurn,
          seatingMode: visual.seatingMode,
          seatingDesign: visual.seatingDesign,
          seatingModel: visual.seatingModel,
          sideSeating: visual.sideSeating as RestaurantTable["sideSeating"],
          edgeStyle: visual.edgeStyle,
          surfacePattern: visual.surfacePattern,
          grainIntensity: visual.grainIntensity,
          statusStyle: visual.statusStyle,
          customColor: visual.customColor,
          zIndex: visual.zIndex,
          locked: visual.locked,
          ...readTableLabelStyle(visual.style),
          style: visual.style,
        } satisfies Partial<RestaurantTable>,
      ] as const),
  );
}

function layoutZoneToContract(item: FloorLayoutItem, index: number): SoftzenoFloorZone | null {
  if (item.type !== "zone") return null;
  return {
    id: item.id,
    name: item.name,
    type: item.zoneType,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    rotation: item.rotation ?? 0,
    opacity: item.opacity ?? 35,
    zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
    locked: Boolean(item.locked),
    color: item.color,
    floorStyle: item.floorStyle ?? "premium-wood",
    floorPattern: item.floorPattern,
    patternIntensity: item.patternIntensity,
    patternScale: item.patternScale,
    patternDirection: item.patternDirection,
    patternColor: item.patternColor,
    patternAccentColor: item.patternAccentColor,
    patternDensity: item.patternDensity,
    patternStrokeWidth: item.patternStrokeWidth,
    materialPrimaryColor: item.materialPrimaryColor,
    materialSecondaryColor: item.materialSecondaryColor,
    floorTone: item.floorTone,
    floorBrightness: item.floorBrightness,
    floorContrast: item.floorContrast,
    labelVisible: item.showLabel,
    borderStyle: item.borderStyle,
    borderWidth: item.borderWidth,
    borderColor: item.borderColor,
    cornerRadius: item.cornerRadius,
    shapeStyle: item.shapeStyle,
    cornerMode: item.cornerMode,
    cornerTopLeft: item.cornerTopLeft,
    cornerTopRight: item.cornerTopRight,
    cornerBottomRight: item.cornerBottomRight,
    cornerBottomLeft: item.cornerBottomLeft,
    softShadow: item.softShadow,
    zonePreset: item.zonePreset,
    customColor: item.customColor,
    labelSize: item.labelSize,
    labelPosition: item.labelPosition,
    labelRotation: item.labelRotation,
    style: undefined,
    metadata: {
      editorLayoutItem: item,
      floorStyle: item.floorStyle ?? "premium-wood",
      floorPattern: item.floorPattern,
      patternIntensity: item.patternIntensity,
      patternScale: item.patternScale,
      patternDirection: item.patternDirection,
      patternColor: item.patternColor,
      patternAccentColor: item.patternAccentColor,
      patternDensity: item.patternDensity,
      patternStrokeWidth: item.patternStrokeWidth,
      materialPrimaryColor: item.materialPrimaryColor,
      materialSecondaryColor: item.materialSecondaryColor,
      floorTone: item.floorTone,
      floorBrightness: item.floorBrightness,
      floorContrast: item.floorContrast,
      labelSize: item.labelSize,
      labelRotation: item.labelRotation,
    },
  };
}

function layoutObjectToContract(item: FloorLayoutItem, index: number): SoftzenoFloorObject | null {
  if (item.type === "zone") return null;
  if (item.type === "line") {
    return {
      id: item.id,
      type: "line",
      label: item.label,
      x: Math.min(item.x1, item.x2),
      y: Math.min(item.y1, item.y2),
      width: Math.abs(item.x2 - item.x1) || 2,
      height: item.thickness || 3,
      rotation: 0,
      opacity: item.opacity ?? 86,
      zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
      locked: Boolean(item.locked),
      metadata: {
        editorLayoutItem: item,
        x1: item.x1,
        y1: item.y1,
        x2: item.x2,
        y2: item.y2,
        lineType: item.lineType,
        thickness: item.thickness,
        style: item.style,
        color: item.color,
        opacity: item.opacity ?? 86,
        showLabel: item.showLabel ?? false,
        labelSize: item.labelSize ?? 10,
        arrowStyle: item.arrowStyle,
      },
    };
  }

  if (item.type === "seating") {
    const seatingModel = normalizePremiumSeatingStyle(item.seatingModel);
    const definition = getPremiumSeatingModelDefinition(seatingModel);
    return {
      id: item.id,
      type: "seating",
      label: item.label || definition.label,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation ?? 0,
      opacity: item.opacity ?? 100,
      zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
      locked: Boolean(item.locked),
      metadata: {
        editorLayoutItem: item,
        seatingModel,
        seatingFamily: definition.design,
        material: item.material || "match-table",
        customColor: item.customColor,
        showLabel: item.showLabel,
        labelSize: item.labelSize ?? 10,
      },
    };
  }

  if (item.type === "text") {
    return {
      id: item.id,
      type: "text",
      label: item.text,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation ?? 0,
      opacity: item.opacity ?? 100,
      zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
      locked: Boolean(item.locked),
      metadata: {
        editorLayoutItem: item,
        text: item.text,
        fontSize: item.fontSize,
        fontWeight: item.fontWeight,
        align: item.align,
        color: item.color,
        background: item.background,
        ...(item.operationalTextStyle ? { operationalTextStyle: item.operationalTextStyle } : {}),
      },
    };
  }

  return {
    id: item.id,
    type: "block",
    label: item.label,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    rotation: item.rotation ?? 0,
    opacity: item.opacity ?? 100,
    zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
    locked: Boolean(item.locked),
    appearance: item.type === "block"
      ? normalizeAssetAppearance(resolveFloorAssetId(item), item.appearance)
      : undefined,
    metadata: {
      editorLayoutItem: item,
      blockType: item.blockType,
      color: item.color,
      showLabel: item.showLabel,
      icon: item.icon,
      tone: item.type === "block" ? item.tone : undefined,
      labelSize: item.type === "block" ? item.labelSize : undefined,
      customColor: item.type === "block" ? item.customColor : undefined,
      lockAspect: item.type === "block" ? item.lockAspect : undefined,
      assetId: item.type === "block" ? resolveFloorAssetId(item) : undefined,
      appearance: item.type === "block"
        ? normalizeAssetAppearance(resolveFloorAssetId(item), item.appearance)
        : undefined,
    },
  };
}

const CANONICAL_SEAT_SIDES = ["top", "right", "bottom", "left"] as const;

function canonicalizeSideSeatingForSave(
  value: RestaurantTable["sideSeating"],
  fallbackModel: string,
): RestaurantTable["sideSeating"] {
  if (!value) return undefined;
  const next: NonNullable<RestaurantTable["sideSeating"]> = {};
  CANONICAL_SEAT_SIDES.forEach((side) => {
    const config = value[side];
    if (!config) return;
    const model = normalizePremiumSeatingStyle(
      config.model ?? config.design ?? fallbackModel,
    );
    next[side] = {
      ...config,
      family: getPremiumSeatingDesign(model),
      model,
      design: model,
    };
  });
  return Object.keys(next).length > 0 ? next : undefined;
}

export function buildSoftzenoFloorLayoutV1(input: {
  areaId: string;
  canvas: {
    canvasSize: FloorCanvasSize;
    canvasWidth: number;
    canvasHeight: number;
    gridSize?: number;
    canvasStyle?: CanvasStyleConfig;
  };
  layoutItems: FloorLayoutItem[];
  tables: RestaurantTable[];
}): SoftzenoFloorLayoutV1 {
  const zones = input.layoutItems
    .map((item, index) => layoutZoneToContract(item, index))
    .filter(Boolean) as SoftzenoFloorZone[];
  const objects = input.layoutItems
    .map((item, index) => layoutObjectToContract(item, index))
    .filter(Boolean) as SoftzenoFloorObject[];
  const tableVisuals = input.tables.map((table, index) => {
    const seatingModel = normalizePremiumSeatingStyle(
      table.seatingModel ?? table.chairStyle ?? "dining-chair",
    );
    const sideSeating = canonicalizeSideSeatingForSave(
      table.sideSeating,
      seatingModel,
    );
    const material = String(table.material ?? "walnut");
    const embeddedVisualStyle = isRecord(table.style) ? table.style.tableVisualV2 : undefined;
    const explicitSurfaceColor =
      readEmbeddedTableSurfaceColor(table.visualStyle) ??
      readEmbeddedTableSurfaceColor(embeddedVisualStyle);
    const legacyCustomColor = readOptionalHexColor(table.customColor);
    const legacySurfaceColor =
      String(table.chairMaterial || "match-table") === "custom-color" &&
      !explicitSurfaceColor
        ? undefined
        : legacyCustomColor;
    const visualStyle = normalizeTableVisualStyleV2(table.visualStyle ?? embeddedVisualStyle, {
      shape: table.shape,
      material,
      customColor: legacySurfaceColor,
      edgeStyle: table.edgeStyle,
      surfacePattern: table.surfacePattern,
      grainIntensity: table.grainIntensity,
      statusStyle: table.statusStyle,
      labelPosition: table.labelPosition,
      labelColor: table.labelColor,
    });
    return {
    tableId: table.id,
    material: visualStyle.surface.material,
    visualStyle,
    chairStyle: seatingModel,
    chairVisible: table.chairVisible !== false,
    chairLayout: String(table.chairLayout ?? "auto"),
    chairMaterial: String(table.chairMaterial ?? "match-table"),
    chairCustomColor:
      readOptionalHexColor(table.chairCustomColor) ??
      (String(table.chairMaterial ?? "match-table") === "custom-color" &&
      !visualStyle.surface.color
        ? legacyCustomColor
        : undefined),
    chairSize: Math.round(Math.max(55, Math.min(180, table.chairSize ?? 100))),
    chairOffset: Math.round(Math.max(0, Math.min(28, table.chairOffset ?? 5))),
    chairTurn: String(table.chairTurn ?? "auto"),
    seatingMode: String(table.seatingMode ?? "simple"),
    seatingDesign: getPremiumSeatingDesign(seatingModel),
    seatingModel,
    sideSeating,
    edgeStyle: String(table.edgeStyle ?? "soft-bevel"),
    surfacePattern: visualStyle.surface.pattern,
    grainIntensity: Math.round(Math.max(0, Math.min(160, table.grainIntensity ?? 100))),
    labelSize: Math.round(Math.max(12, Math.min(42, table.labelFontSize ?? 18))),
    showSeats: true,
    labelVisible: table.labelVisible !== false,
    statusStyle: visualStyle.statusAppearance.indicator,
    customColor: visualStyle.surface.color,
    zIndex: Math.round(Math.max(0, Math.min(99999, Number.isFinite(Number(table.zIndex)) ? Number(table.zIndex) : 500 + index))),
    locked: Boolean(table.locked),
    style: mergeTableVisualStyle(table.style, {
      weight: String(table.labelWeight || "semibold"),
      color: String(table.labelColor || "auto"),
      customColor: table.labelCustomColor,
      shadow: String(table.labelShadow || "auto"),
      letterSpacing: Math.round(Math.max(-4, Math.min(12, table.labelLetterSpacing ?? -1))),
      position: String(table.labelPosition || "center"),
      case: String(table.labelCase || "normal"),
    }, visualStyle),
  };
  });

  return {
    version: 1,
    canvas: {
      width: Math.round(input.canvas.canvasWidth),
      height: Math.round(input.canvas.canvasHeight),
      gridSize: Math.round(readNumber(input.canvas.gridSize, 24, 4, 120)),
      background: input.canvas.canvasSize,
      canvasSize: input.canvas.canvasSize,
      style: normalizeCanvasStyle(input.canvas.canvasStyle),
    },
    zones,
    tableVisuals,
    tables: tableVisuals,
    objects,
    layoutObjects: input.layoutItems
      .map((item, index) => ({
        ...item,
        zIndex: normalizeLayoutItemZIndex(item.zIndex, item.type, index),
      }))
      .sort(compareLayoutItemsByZIndex),
    metadata: {
      source: "softzeno-tables-editor",
      contract: "SoftzenoFloorLayoutV1",
      savedAt: new Date().toISOString(),
    },
  };
}

export type SoftzenoFloorLayoutSavePayload = Omit<
  SoftzenoFloorLayoutV1,
  "tables" | "layoutObjects"
>;

/**
 * Produces the canonical network payload used by Save Layout.
 *
 * The editor contract historically carried three compatibility duplicates:
 * - `tables`, which duplicated `tableVisuals`
 * - `layoutObjects`, which duplicated `zones` and `objects`
 * - `metadata.editorLayoutItem`, which duplicated each object's canonical data
 *
 * The backend and current hydration path already understand the canonical
 * `zones`, `tableVisuals`, and `objects` collections. Removing only those
 * redundant copies keeps the saved layout lossless while materially reducing
 * request size for dense restaurant floors.
 */
export function compactSoftzenoFloorLayoutForSave(
  layout: SoftzenoFloorLayoutV1,
): SoftzenoFloorLayoutSavePayload {
  const zones = layout.zones.map((zone) => {
    const compactZone = { ...zone };
    if (isRecord(zone.metadata)) {
      const metadata = { ...zone.metadata };
      delete metadata.editorLayoutItem;
      compactZone.metadata =
        Object.keys(metadata).length > 0 ? metadata : undefined;
    } else {
      delete compactZone.metadata;
    }
    delete compactZone.style;
    return compactZone;
  });

  const objects = layout.objects.map((object) => {
    const compactObject = { ...object };
    if (isRecord(object.metadata)) {
      const metadata = { ...object.metadata };
      delete metadata.editorLayoutItem;
      compactObject.metadata =
        Object.keys(metadata).length > 0 ? metadata : undefined;
    }
    return compactObject;
  });

  return {
    version: layout.version,
    canvas: layout.canvas,
    zones,
    tableVisuals: layout.tableVisuals,
    objects,
    metadata: layout.metadata,
  };
}
