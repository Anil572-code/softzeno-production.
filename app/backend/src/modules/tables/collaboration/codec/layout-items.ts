import { RestaurantTable } from "./table-types";
import type { AssetAppearance } from "./inspectors/appearance-types";
import type { PremiumSeatingDesign } from "./seating-design-catalog";

export type LayoutObjectTone =
  | "slate"
  | "warm-wood"
  | "dark-wood"
  | "light-wood"
  | "steel"
  | "glass"
  | "stone"
  | "fabric"
  | "leather"
  | "gold-accent"
  | "black"
  | "white"
  | "custom-color";
export type LayoutItemColor =
  | "emerald"
  | "green"
  | "sky"
  | "blue"
  | "violet"
  | "amber"
  | "orange"
  | "red"
  | "slate"
  | "zinc";
export type LayoutBlockType =
  | "counter"
  | "kitchen"
  | "bar"
  | "door"
  | "wall"
  | "pillar"
  | "plant"
  | "cashier"
  | "service"
  | "washroom"
  | "waiting"
  | "window"
  | "sofa"
  | "custom";
export type LayoutLineType =
  | "boundary"
  | "divider"
  | "walkway"
  | "service"
  | "queue"
  | "entrance-flow"
  | "exit-flow"
  | "emergency-exit"
  | "staff-only"
  | "no-entry"
  | "pickup-route"
  | "washroom-direction"
  | "stage-view"
  | "custom";
export type LayoutLineStyle = "solid" | "dashed" | "dotted" | "double" | "glow";
export type LayoutArrowStyle = "none" | "start" | "end" | "both";
export type LayoutTextWeight = "medium" | "bold" | "black";
export type LayoutTextAlign = "left" | "center" | "right";
export type LayoutZoneType =
  | "main-dining"
  | "vip-lounge"
  | "family"
  | "bar"
  | "cafe"
  | "outdoor"
  | "private-cabin"
  | "waiting"
  | "kitchen"
  | "service"
  | "staff-only"
  | "washroom"
  | "cash-billing"
  | "buffet"
  | "stage-event"
  | "smoking"
  | "takeaway-pickup"
  | "banquet"
  | "rooftop"
  | "custom"
  | "dining"
  | "vip";
export type LayoutZoneFloorStyle =
  | "transparent"
  | "premium-wood"
  | "dark-wood"
  | "light-wood"
  | "classic-oak"
  | "dark-walnut"
  | "smoked-oak"
  | "walnut"
  | "rosewood"
  | "european-oak"
  | "espresso-timber"
  | "charred-timber"
  | "teak-wood"
  | "weathered-teak"
  | "premium-decking"
  | "herringbone-wood"
  | "chevron-wood"
  | "parquet-wood"
  | "white-marble"
  | "black-marble"
  | "grey-marble"
  | "calacatta-marble"
  | "nero-marquina"
  | "travertine"
  | "warm-limestone"
  | "slate-stone"
  | "granite"
  | "stone-paver"
  | "kitchen-tile"
  | "ceramic-tile"
  | "porcelain-tile"
  | "anti-slip-tile"
  | "mosaic-tile"
  | "hexagon-tile"
  | "checker-tile"
  | "outdoor-tile"
  | "matte-stone-tile"
  | "heritage-tile"
  | "geometric-inlay-tile"
  | "diagonal-inlay-tile"
  | "basketweave-tile"
  | "encaustic-tile"
  | "marble-checker"
  | "terrazzo-luxe"
  | "walnut-brass-parquet"
  | "premium-carpet"
  | "vip-carpet"
  | "pattern-carpet"
  | "charcoal-carpet"
  | "burgundy-carpet"
  | "navy-carpet"
  | "concrete"
  | "microcement"
  | "warm-microcement"
  | "dark-concrete"
  | "epoxy-floor"
  | "graphite-resin"
  | "terrazzo"
  | "garden"
  | "decking-wood"
  | "stone-path"
  | "rooftop-concrete"
  | "event-floor"
  | "stage-black"
  | "brass-inlay-floor"
  | "custom-color";
export type LayoutZoneFloorPattern =
  | "auto"
  | "plain"
  | "wide-plank"
  | "narrow-plank"
  | "herringbone"
  | "chevron"
  | "parquet"
  | "diagonal-plank"
  | "grid-tile"
  | "large-tile"
  | "small-tile"
  | "hexagon"
  | "mosaic"
  | "checker"
  | "terrazzo-chips"
  | "concrete-noise"
  | "carpet-weave"
  | "geometric"
  | "diamond"
  | "stripe"
  | "fine-pinstripe"
  | "crosshatch"
  | "dot-lattice"
  | "ribbed-panel"
  | "art-deco-fan"
  | "luxe-wave"
  | "cane-weave"
  | "moroccan-tile"
  | "arabesque"
  | "scallop"
  | "velvet-weave"
  | "smoked-glass-lines"
  | "border-inlay"
  | "center-medallion";
export type LayoutZonePatternScale = "small" | "medium" | "large";
export type LayoutZoneFloorTone = "light" | "balanced" | "dark" | "warm" | "cool";
export type LayoutZoneLabelPosition = "center" | "top-left" | "top" | "bottom-left" | "bottom";
export type LayoutZoneShapeStyle = "rectangle" | "rounded" | "chamfered" | "circle" | "ellipse" | "triangle";
export type LayoutZoneCornerMode = "uniform" | "independent";

export type FloorLayoutItemBase = {
  id: string;
  areaId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  locked?: boolean;
  zIndex?: number;
};

export type LayoutBlock = FloorLayoutItemBase & {
  type: "block";
  label: string;
  blockType: LayoutBlockType;
  color: LayoutItemColor;
  showLabel: boolean;
  icon?: string;
  tone?: LayoutObjectTone;
  labelSize?: number;
  customColor?: string;
  lockAspect?: boolean;
  appearance?: AssetAppearance;
};

export type LayoutZone = FloorLayoutItemBase & {
  type: "zone";
  name: string;
  zoneType: LayoutZoneType;
  color: LayoutItemColor;
  opacity: number;
  showLabel: boolean;
  floorStyle?: LayoutZoneFloorStyle;
  floorPattern?: LayoutZoneFloorPattern;
  patternIntensity?: number;
  patternScale?: LayoutZonePatternScale;
  patternDirection?: number;
  patternColor?: string;
  patternAccentColor?: string;
  patternDensity?: number;
  patternStrokeWidth?: number;
  materialPrimaryColor?: string;
  materialSecondaryColor?: string;
  floorTone?: LayoutZoneFloorTone;
  floorBrightness?: number;
  floorContrast?: number;
  borderStyle?: "none" | "solid" | "dashed" | "dotted" | "double" | "gold" | "purple" | "glass" | "glow" | "restricted" | "staff" | "vip";
  borderWidth?: number;
  borderColor?: LayoutItemColor;
  cornerRadius?: number;
  shapeStyle?: LayoutZoneShapeStyle;
  cornerMode?: LayoutZoneCornerMode;
  cornerTopLeft?: number;
  cornerTopRight?: number;
  cornerBottomRight?: number;
  cornerBottomLeft?: number;
  softShadow?: boolean;
  zonePreset?: string;
  customColor?: string;
  labelSize?: number;
  labelPosition?: LayoutZoneLabelPosition;
  labelRotation?: number;
};

export type LayoutOperationalTextPreset = "neutral" | "midnight" | "violet" | "botanical" | "safety";
export type LayoutOperationalTextStyle = Readonly<{
  preset?: LayoutOperationalTextPreset;
  fontFamily?: "sans" | "system" | "arial" | "verdana" | "tahoma" | "trebuchet" | "serif" | "georgia" | "times" | "palatino" | "garamond" | "mono" | "consolas" | "courier" | "impact" | "devanagari";
  fontWeightValue?: number;
  textVisible?: boolean;
  borderEnabled?: boolean;
  borderStyle?: "none" | "solid" | "dashed" | "dotted";
  verticalAlign?: "top" | "middle" | "bottom";
  lineSpacing?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOpacity?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  textColor?: string;
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  cornerRadius?: number;
  padding?: number;
  backgroundOpacity?: number;
  shadow?: boolean;
}>;

export type LayoutText = FloorLayoutItemBase & {
  type: "text";
  text: string;
  fontSize: number;
  fontWeight: LayoutTextWeight;
  align: LayoutTextAlign;
  color: LayoutItemColor;
  background: boolean;
  operationalTextStyle?: LayoutOperationalTextStyle;
};

/**
 * Native V2 standalone furniture. This is intentionally separate from table-
 * connected seating and from generic floor blocks so it can preserve its
 * model identity, premium geometry, command history and save/reload contract.
 */
export type LayoutSeating = FloorLayoutItemBase & {
  type: "seating";
  label: string;
  seatingModel: string;
  seatingFamily: PremiumSeatingDesign;
  material: string;
  customColor?: string;
  showLabel: boolean;
  labelSize?: number;
};

export type LayoutLine = {
  id: string;
  areaId: string;
  type: "line";
  label: string;
  lineType: LayoutLineType;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  style: LayoutLineStyle;
  color: LayoutItemColor;
  opacity?: number;
  showLabel?: boolean;
  labelSize?: number;
  arrowStyle?: LayoutArrowStyle;
  locked?: boolean;
  zIndex?: number;
};

export type FloorLayoutItem = LayoutBlock | LayoutZone | LayoutText | LayoutSeating | LayoutLine;

export const LAYOUT_ITEM_Z_INDEX_DEFAULTS: Record<FloorLayoutItem["type"], number> = {
  zone: 100,
  line: 200,
  block: 300,
  seating: 320,
  text: 400,
};

export function getDefaultLayoutItemZIndex(type: FloorLayoutItem["type"], offset = 0) {
  return LAYOUT_ITEM_Z_INDEX_DEFAULTS[type] + offset;
}

export function normalizeLayoutItemZIndex(
  value: unknown,
  type: FloorLayoutItem["type"],
  offset = 0,
) {
  const parsed = Number(value);
  const fallback = getDefaultLayoutItemZIndex(type, offset);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.round(Math.max(0, Math.min(99999, parsed)));
}

export function compareLayoutItemsByZIndex(a: FloorLayoutItem, b: FloorLayoutItem) {
  const diff = normalizeLayoutItemZIndex(a.zIndex, a.type) - normalizeLayoutItemZIndex(b.zIndex, b.type);
  if (diff !== 0) return diff;
  return String(a.id).localeCompare(String(b.id));
}

export type AddItemCategory = "tables" | "zones" | "text" | "markings" | "items";
export type AddItemPreset = {
  id: string;
  category: AddItemCategory;
  title: string;
  description: string;
  tone: "emerald" | "sky" | "violet" | "slate" | "amber" | "green";
  icon: "table" | "block" | "line" | "kitchen" | "door" | "cashier" | "plant" | "wall" | "zone" | "text";
  kind: "table" | "block" | "line" | "text" | "zone";
  table?: Partial<RestaurantTable>;
  block?: Partial<LayoutBlock>;
  line?: Partial<LayoutLine>;
  text?: Partial<LayoutText>;
  zone?: Partial<LayoutZone>;
};

export const ADD_ITEM_CATEGORIES: Array<{
  id: AddItemCategory;
  label: string;
  description: string;
}> = [
  { id: "tables", label: "Tables", description: "Dining seats" },
  { id: "zones", label: "Zone", description: "Custom floor section" },
  { id: "items", label: "Objects", description: "Restaurant assets" },
  { id: "text", label: "Text", description: "Labels and notes" },
  { id: "markings", label: "Markings", description: "Lines and paths" },
];

export const ADD_ITEM_PRESETS: AddItemPreset[] = [
  {
    id: "round-table",
    category: "tables",
    title: "Circle Table",
    description: "Round table with balanced chair placement.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "round", seats: 4, width: 9, height: 10.5, status: "Free", labelFontSize: 16, material: "natural-oak", chairStyle: "wooden-dining-chair", chairLayout: "auto", chairMaterial: "match-table", chairSize: 100, chairOffset: 5, edgeStyle: "soft-bevel", surfacePattern: "straight-grain", grainIntensity: 54, statusStyle: "boundary", labelVisible: true, chairVisible: true },
  },
  {
    id: "rectangular-table",
    category: "tables",
    title: "Rectangle Table",
    description: "Premium rectangular dining table for groups.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "rectangle", seats: 6, width: 14, height: 8, status: "Free", labelFontSize: 16, material: "natural-oak", chairStyle: "wooden-dining-chair", chairLayout: "auto", chairMaterial: "match-table", chairSize: 100, chairOffset: 5, edgeStyle: "soft-bevel", surfacePattern: "straight-grain", grainIntensity: 54, statusStyle: "boundary", labelVisible: true, chairVisible: true },
  },
  {
    id: "square-table",
    category: "tables",
    title: "Square Table",
    description: "Compact square table for two to four guests.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "square", seats: 4, width: 9.5, height: 9.5, status: "Free", labelFontSize: 16, material: "natural-oak", chairStyle: "wooden-dining-chair", chairLayout: "auto", chairMaterial: "match-table", chairSize: 100, chairOffset: 5, edgeStyle: "soft-bevel", surfacePattern: "straight-grain", grainIntensity: 54, statusStyle: "boundary", labelVisible: true, chairVisible: true },
  },
  {
    id: "custom-zone",
    category: "zones",
    title: "Custom Zone",
    description: "Flexible floor section. Rename and style it from properties.",
    tone: "violet",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Custom Zone",
      zoneType: "custom",
      color: "violet",
      opacity: 38,
      width: 34,
      height: 22,
      floorStyle: "premium-wood",
      floorPattern: "wide-plank",
      patternIntensity: 22,
      patternScale: "medium",
      patternDirection: 0,
      patternDensity: 100,
      patternStrokeWidth: 100,
      floorTone: "balanced",
      floorBrightness: 50,
      floorContrast: 50,
      borderStyle: "glow",
      borderWidth: 1,
      borderColor: "violet",
      cornerRadius: 28,
      shapeStyle: "rounded",
      cornerMode: "uniform",
      softShadow: true,
      zonePreset: "custom",
      labelSize: 12,
      labelPosition: "center",
      showLabel: true,
    },
  },
  {
    id: "circle-zone",
    category: "zones",
    title: "Circle Zone",
    description: "Premium circular floor section for VIP, lounge, or decor areas.",
    tone: "violet",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Circle Zone",
      zoneType: "vip-lounge",
      color: "violet",
      opacity: 34,
      width: 22,
      height: 22,
      floorStyle: "vip-carpet",
      floorPattern: "center-medallion",
      patternIntensity: 16,
      patternScale: "medium",
      patternDirection: 0,
      patternDensity: 100,
      patternStrokeWidth: 100,
      floorTone: "balanced",
      floorBrightness: 50,
      floorContrast: 48,
      borderStyle: "vip",
      borderWidth: 2,
      borderColor: "amber",
      cornerRadius: 50,
      shapeStyle: "circle",
      cornerMode: "uniform",
      softShadow: true,
      zonePreset: "vip-lounge",
      labelSize: 12,
      labelPosition: "center",
      showLabel: true,
    },
  },
  {
    id: "triangle-zone",
    category: "zones",
    title: "Triangle Zone",
    description: "Angled triangular section for corners, stage view, or directional areas.",
    tone: "amber",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Triangle Zone",
      zoneType: "stage-event",
      color: "amber",
      opacity: 34,
      width: 26,
      height: 22,
      floorStyle: "event-floor",
      floorPattern: "geometric",
      patternIntensity: 12,
      patternScale: "large",
      patternDirection: 0,
      patternDensity: 100,
      patternStrokeWidth: 100,
      floorTone: "dark",
      floorBrightness: 46,
      floorContrast: 52,
      borderStyle: "gold",
      borderWidth: 2,
      borderColor: "amber",
      cornerRadius: 0,
      shapeStyle: "triangle",
      cornerMode: "uniform",
      softShadow: true,
      zonePreset: "stage-event",
      labelSize: 11,
      labelPosition: "center",
      showLabel: true,
    },
  },
  {
    id: "cash-counter",
    category: "items",
    title: "Cash Counter",
    description: "Architectural billing/POS counter with terminal detail.",
    tone: "slate",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Cash Counter",
      blockType: "cashier",
      color: "slate",
      icon: "cash-counter",
      tone: "warm-wood",
      width: 12.5,
      height: 4.8,
      showLabel: false,
    },
  },
  {
    id: "kitchen",
    category: "items",
    title: "Kitchen",
    description: "Stainless prep counter with sink and burner symbols.",
    tone: "slate",
    icon: "kitchen",
    kind: "block",
    block: {
      type: "block",
      label: "Kitchen",
      blockType: "kitchen",
      color: "slate",
      icon: "kitchen",
      tone: "steel",
      width: 17,
      height: 6.8,
      showLabel: false,
    },
  },
  {
    id: "bar-counter",
    category: "items",
    title: "Bar Counter",
    description: "Top-view bar counter with subtle stool markers.",
    tone: "slate",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Bar",
      blockType: "bar",
      color: "slate",
      icon: "bar-counter",
      tone: "dark-wood",
      width: 18.5,
      height: 5.3,
      showLabel: false,
    },
  },
  {
    id: "service-counter",
    category: "items",
    title: "Service Counter",
    description: "Waiter pickup or cutlery station.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Service",
      blockType: "service",
      color: "slate",
      icon: "service-counter",
      tone: "warm-wood",
      width: 12.5,
      height: 4.6,
      showLabel: false,
    },
  },
  {
    id: "host-stand",
    category: "items",
    title: "Host Stand",
    description: "Compact welcome/reception stand near entrance.",
    tone: "slate",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Host Stand",
      blockType: "custom",
      color: "slate",
      icon: "host-stand",
      tone: "warm-wood",
      width: 7.5,
      height: 5.4,
      showLabel: false,
    },
  },
  {
    id: "buffet-station",
    category: "items",
    title: "Buffet Station",
    description: "Premium buffet or food display counter.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Buffet",
      blockType: "custom",
      color: "slate",
      icon: "buffet-station",
      tone: "steel",
      width: 14,
      height: 4.9,
      showLabel: false,
    },
  },
  {
    id: "fridge",
    category: "items",
    title: "Fridge / Display",
    description: "Cold display, drinks fridge, or dessert showcase.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Display",
      blockType: "custom",
      color: "sky",
      icon: "fridge",
      tone: "glass",
      width: 8,
      height: 5.5,
      showLabel: false,
    },
  },
  {
    id: "handwash",
    category: "items",
    title: "Hand Wash",
    description: "Sink or hand-wash basin marker.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Hand Wash",
      blockType: "custom",
      color: "sky",
      icon: "handwash",
      tone: "steel",
      width: 6.5,
      height: 5.2,
      showLabel: false,
    },
  },
  {
    id: "wall",
    category: "items",
    title: "Wall",
    description: "Thin architectural wall or partition segment.",
    tone: "slate",
    icon: "wall",
    kind: "block",
    block: {
      type: "block",
      label: "Wall",
      blockType: "wall",
      color: "slate",
      icon: "wall",
      tone: "black",
      width: 22,
      height: 1.35,
      showLabel: false,
    },
  },
  {
    id: "partition",
    category: "items",
    title: "Partition",
    description: "Low divider or decorative partition wall.",
    tone: "slate",
    icon: "wall",
    kind: "block",
    block: {
      type: "block",
      label: "Partition",
      blockType: "wall",
      color: "slate",
      icon: "partition",
      tone: "slate",
      width: 14,
      height: 1.25,
      showLabel: false,
    },
  },
  {
    id: "window",
    category: "items",
    title: "Window",
    description: "Window symbol fitted into a wall line.",
    tone: "sky",
    icon: "wall",
    kind: "block",
    block: {
      type: "block",
      label: "Window",
      blockType: "window",
      color: "sky",
      icon: "window",
      tone: "glass",
      width: 22,
      height: 1.8,
      showLabel: false,
    },
  },
  {
    id: "door",
    category: "items",
    title: "Door",
    description: "Door panel with clean swing arc.",
    tone: "slate",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Door",
      blockType: "door",
      color: "slate",
      icon: "door",
      tone: "warm-wood",
      width: 7,
      height: 7,
      showLabel: false,
    },
  },
  {
    id: "entrance",
    category: "items",
    title: "Entrance",
    description: "Guest entrance marker with floor-plan arrow.",
    tone: "green",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Entrance",
      blockType: "door",
      color: "emerald",
      icon: "entrance",
      tone: "warm-wood",
      width: 8,
      height: 7,
      showLabel: false,
    },
  },
  {
    id: "exit",
    category: "items",
    title: "Exit",
    description: "Exit marker with directional arrow.",
    tone: "amber",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Exit",
      blockType: "door",
      color: "amber",
      icon: "exit",
      tone: "warm-wood",
      width: 8,
      height: 7,
      showLabel: false,
    },
  },
  {
    id: "plant",
    category: "items",
    title: "Plant",
    description: "Top-view planter for decor and spacing.",
    tone: "green",
    icon: "plant",
    kind: "block",
    block: {
      type: "block",
      label: "Plant",
      blockType: "plant",
      color: "green",
      icon: "plant",
      tone: "stone",
      width: 4.4,
      height: 4.4,
      showLabel: false,
    },
  },
  {
    id: "pillar",
    category: "items",
    title: "Pillar",
    description: "Structural column symbol.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Pillar",
      blockType: "pillar",
      color: "slate",
      icon: "pillar",
      tone: "stone",
      width: 4.4,
      height: 4.4,
      showLabel: false,
    },
  },
  {
    id: "washroom",
    category: "items",
    title: "Washroom",
    description: "Restroom block with subtle male/female symbols.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Washroom",
      blockType: "washroom",
      color: "slate",
      icon: "washroom",
      tone: "slate",
      width: 9.5,
      height: 5.8,
      showLabel: false,
    },
  },
  {
    id: "waiting-sofa",
    category: "items",
    title: "Waiting Sofa",
    description: "Top-view sofa/waiting furniture.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Waiting Sofa",
      blockType: "sofa",
      color: "slate",
      icon: "waiting-sofa",
      tone: "dark-wood",
      width: 12.5,
      height: 6.1,
      showLabel: false,
    },
  },
  {
    id: "booth-seat",
    category: "items",
    title: "Booth Seat",
    description: "Lounge booth seating with cushion blocks.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Booth Seat",
      blockType: "sofa",
      color: "slate",
      icon: "booth-seat",
      tone: "dark-wood",
      width: 11,
      height: 6.7,
      showLabel: false,
    },
  },
  {
    id: "tv-screen",
    category: "items",
    title: "TV / Display",
    description: "Wall display, match screen, or menu board.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "TV",
      blockType: "custom",
      color: "slate",
      icon: "tv-screen",
      tone: "black",
      width: 8.5,
      height: 3.6,
      showLabel: false,
    },
  },

  {
    id: "coffee-station",
    category: "items",
    title: "Coffee Station",
    description: "Cafe coffee machine station with cup and machine details.",
    tone: "slate",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Coffee",
      blockType: "custom",
      color: "slate",
      icon: "coffee-station",
      tone: "warm-wood",
      width: 10.5,
      height: 5.4,
      showLabel: false,
    },
  },
  {
    id: "grill-station",
    category: "items",
    title: "Grill / Tandoor",
    description: "Cooking grill, tandoor, or live-fire station.",
    tone: "slate",
    icon: "kitchen",
    kind: "block",
    block: {
      type: "block",
      label: "Grill",
      blockType: "custom",
      color: "slate",
      icon: "grill-station",
      tone: "steel",
      width: 10.5,
      height: 5.8,
      showLabel: false,
    },
  },
  {
    id: "pizza-oven",
    category: "items",
    title: "Pizza / Oven",
    description: "Round stone oven or tandoor style cooking point.",
    tone: "slate",
    icon: "kitchen",
    kind: "block",
    block: {
      type: "block",
      label: "Oven",
      blockType: "custom",
      color: "slate",
      icon: "pizza-oven",
      tone: "stone",
      width: 7.4,
      height: 7.4,
      showLabel: false,
    },
  },
  {
    id: "bakery-display",
    category: "items",
    title: "Bakery Display",
    description: "Glass display case for bakery, dessert, or snacks.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Bakery",
      blockType: "custom",
      color: "sky",
      icon: "bakery-display",
      tone: "glass",
      width: 12,
      height: 5.2,
      showLabel: false,
    },
  },
  {
    id: "condiment-station",
    category: "items",
    title: "Condiment Station",
    description: "Sauce, napkin, cutlery, or self-service condiment area.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Condiments",
      blockType: "custom",
      color: "slate",
      icon: "condiment-station",
      tone: "warm-wood",
      width: 9.5,
      height: 4.8,
      showLabel: false,
    },
  },
  {
    id: "water-station",
    category: "items",
    title: "Water Station",
    description: "Water dispenser or drink refill station.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Water",
      blockType: "custom",
      color: "sky",
      icon: "water-station",
      tone: "glass",
      width: 6.4,
      height: 5.8,
      showLabel: false,
    },
  },
  {
    id: "waste-bin",
    category: "items",
    title: "Waste Bin",
    description: "Dustbin or waste collection marker.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Bin",
      blockType: "custom",
      color: "slate",
      icon: "waste-bin",
      tone: "black",
      width: 5.8,
      height: 5.2,
      showLabel: false,
    },
  },
  {
    id: "menu-stand",
    category: "items",
    title: "Menu Stand",
    description: "Standing menu, offer board, or information sign.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Menu",
      blockType: "custom",
      color: "slate",
      icon: "menu-stand",
      tone: "black",
      width: 5.8,
      height: 6.8,
      showLabel: false,
    },
  },
  {
    id: "queue-divider",
    category: "items",
    title: "Queue Divider",
    description: "Rope barrier or queue management divider.",
    tone: "amber",
    icon: "line",
    kind: "block",
    block: {
      type: "block",
      label: "Queue Divider",
      blockType: "custom",
      color: "amber",
      icon: "queue-divider",
      tone: "gold-accent",
      width: 13,
      height: 3.6,
      showLabel: false,
    },
  },
  {
    id: "stage",
    category: "items",
    title: "Stage / Music",
    description: "Live music, performance, or small event stage.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Stage",
      blockType: "custom",
      color: "violet",
      icon: "stage",
      tone: "black",
      width: 14,
      height: 7,
      showLabel: false,
    },
  },
  {
    id: "dj-booth",
    category: "items",
    title: "DJ Booth",
    description: "DJ console or control booth for lounge/night events.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "DJ Booth",
      blockType: "custom",
      color: "violet",
      icon: "dj-booth",
      tone: "black",
      width: 10.5,
      height: 5.8,
      showLabel: false,
    },
  },
  {
    id: "projector-screen",
    category: "items",
    title: "Projector Screen",
    description: "Large screen for match nights, events, or presentation display.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Screen",
      blockType: "custom",
      color: "slate",
      icon: "projector-screen",
      tone: "black",
      width: 15,
      height: 3.8,
      showLabel: false,
    },
  },
  {
    id: "fire-extinguisher",
    category: "items",
    title: "Fire Extinguisher",
    description: "Safety marker for extinguisher location.",
    tone: "amber",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Fire Extinguisher",
      blockType: "custom",
      color: "red",
      icon: "fire-extinguisher",
      tone: "slate",
      width: 3.6,
      height: 5.8,
      showLabel: false,
    },
  },
  {
    id: "stairs",
    category: "items",
    title: "Stairs",
    description: "Architectural stair marker.",
    tone: "slate",
    icon: "wall",
    kind: "block",
    block: {
      type: "block",
      label: "Stairs",
      blockType: "custom",
      color: "slate",
      icon: "stairs",
      tone: "slate",
      width: 8.5,
      height: 6.6,
      showLabel: false,
    },
  },
  {
    id: "elevator",
    category: "items",
    title: "Elevator",
    description: "Elevator/lift marker for multi-floor venues.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Lift",
      blockType: "custom",
      color: "slate",
      icon: "elevator",
      tone: "steel",
      width: 6.5,
      height: 6.5,
      showLabel: false,
    },
  },
  {
    id: "umbrella-table",
    category: "items",
    title: "Outdoor Umbrella",
    description: "Outdoor umbrella or patio marker for garden seating.",
    tone: "green",
    icon: "plant",
    kind: "block",
    block: {
      type: "block",
      label: "Umbrella",
      blockType: "custom",
      color: "green",
      icon: "umbrella-table",
      tone: "fabric",
      width: 7,
      height: 7,
      showLabel: false,
    },
  },
  {
    id: "planter-box",
    category: "items",
    title: "Planter Box",
    description: "Long planter divider for premium lounge or outdoor sections.",
    tone: "green",
    icon: "plant",
    kind: "block",
    block: {
      type: "block",
      label: "Planter",
      blockType: "plant",
      color: "green",
      icon: "planter-box",
      tone: "stone",
      width: 11,
      height: 3.8,
      showLabel: false,
    },
  },
  {
    id: "custom-object",
    category: "items",
    title: "Custom Object",
    description: "Neutral editable object for special layout needs.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Custom",
      blockType: "custom",
      color: "slate",
      icon: "custom",
      tone: "slate",
      width: 9,
      height: 5.5,
      showLabel: false,
    },
  },
  {
    id: "text-label",
    category: "text",
    title: "Text Label",
    description: "Small editable label for the floor plan.",
    tone: "slate",
    icon: "text",
    kind: "text",
    text: {
      type: "text",
      text: "Label",
      fontSize: 13,
      fontWeight: "bold",
      align: "center",
      color: "slate",
      background: false,
      width: 16,
      height: 5,
    },
  },
  {
    id: "section-title",
    category: "text",
    title: "Section Title",
    description: "Large title for VIP, family, or outdoor sections.",
    tone: "violet",
    icon: "text",
    kind: "text",
    text: {
      type: "text",
      text: "Section Title",
      fontSize: 18,
      fontWeight: "black",
      align: "center",
      color: "violet",
      background: true,
      width: 24,
      height: 7,
    },
  },
  {
    id: "divider-line",
    category: "markings",
    title: "Divider Line",
    description: "Separate dining zones or internal sections.",
    tone: "slate",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Divider",
      lineType: "divider",
      thickness: 2,
      style: "solid",
      color: "slate",
      opacity: 72,
      showLabel: false,
      labelSize: 10,
      arrowStyle: "none",
    },
  },
  {
    id: "boundary-line",
    category: "markings",
    title: "Boundary Line",
    description: "Mark walls, restricted edges, or section limits.",
    tone: "slate",
    icon: "wall",
    kind: "line",
    line: {
      type: "line",
      label: "Boundary",
      lineType: "boundary",
      thickness: 3,
      style: "double",
      color: "slate",
      opacity: 76,
      showLabel: false,
      labelSize: 10,
      arrowStyle: "none",
    },
  },
  {
    id: "walkway",
    category: "markings",
    title: "Walkway",
    description: "Mark customer movement paths.",
    tone: "violet",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Walkway",
      lineType: "walkway",
      thickness: 3,
      style: "dashed",
      color: "sky",
      opacity: 80,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "queue-path",
    category: "markings",
    title: "Queue Path",
    description: "Show where customers should line up.",
    tone: "violet",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Queue",
      lineType: "queue",
      thickness: 3,
      style: "dotted",
      color: "amber",
      opacity: 82,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },

  {
    id: "entrance-flow",
    category: "markings",
    title: "Entrance Flow",
    description: "Premium directional path for guest entry.",
    tone: "green",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Entrance",
      lineType: "entrance-flow",
      thickness: 3,
      style: "glow",
      color: "emerald",
      opacity: 86,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "exit-flow",
    category: "markings",
    title: "Exit Flow",
    description: "Clean exit direction with subtle arrow.",
    tone: "amber",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Exit",
      lineType: "exit-flow",
      thickness: 3,
      style: "glow",
      color: "amber",
      opacity: 86,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "emergency-exit-path",
    category: "markings",
    title: "Emergency Exit Path",
    description: "Safety route for emergency evacuation.",
    tone: "green",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Emergency",
      lineType: "emergency-exit",
      thickness: 3,
      style: "dashed",
      color: "green",
      opacity: 88,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "staff-only-route",
    category: "markings",
    title: "Staff Only Route",
    description: "Internal route for servers and staff movement.",
    tone: "sky",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Staff",
      lineType: "staff-only",
      thickness: 3,
      style: "dashed",
      color: "blue",
      opacity: 80,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "restricted-boundary",
    category: "markings",
    title: "No Entry Boundary",
    description: "Restricted area or no-entry divider.",
    tone: "amber",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "No Entry",
      lineType: "no-entry",
      thickness: 3,
      style: "double",
      color: "red",
      opacity: 80,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "none",
    },
  },
  {
    id: "pickup-route",
    category: "markings",
    title: "Pickup Counter Route",
    description: "Guide guests toward order pickup or billing.",
    tone: "violet",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Pickup",
      lineType: "pickup-route",
      thickness: 3,
      style: "dashed",
      color: "violet",
      opacity: 84,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "washroom-direction",
    category: "markings",
    title: "Washroom Direction",
    description: "Subtle route toward restroom area.",
    tone: "sky",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Washroom",
      lineType: "washroom-direction",
      thickness: 3,
      style: "dotted",
      color: "sky",
      opacity: 82,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "stage-view-direction",
    category: "markings",
    title: "Stage / View Direction",
    description: "Show viewing direction for stage, TV, or projector.",
    tone: "violet",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "View",
      lineType: "stage-view",
      thickness: 3,
      style: "dashed",
      color: "amber",
      opacity: 78,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
  {
    id: "service-path",
    category: "markings",
    title: "Service Path",
    description: "Mark staff movement route.",
    tone: "violet",
    icon: "line",
    kind: "line",
    line: {
      type: "line",
      label: "Service",
      lineType: "service",
      thickness: 3,
      style: "dashed",
      color: "violet",
      opacity: 82,
      showLabel: true,
      labelSize: 10,
      arrowStyle: "end",
    },
  },
];

export function clampLayoutPercent(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

export function roundLayoutPercent(value: number) {
  return Math.round(value * 100) / 100;
}
