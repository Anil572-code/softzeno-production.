import type { TableVisualStyleV2 } from "./table-design-contract";

export type TableStatus = "Free" | "Occupied" | "Reserved" | "Billed";
export type TableShape = "round" | "square" | "rectangle" | "oval" | "capsule" | "semi-circle";
export type TableMaterial =
  // V43 curated premium tabletop materials.
  | "natural-oak"
  | "smoked-oak"
  | "walnut"
  | "dark-walnut"
  | "teak"
  | "ash"
  | "carrara-marble"
  | "calacatta-marble"
  | "nero-marquina"
  | "travertine"
  | "black-granite"
  | "slate"
  | "warm-concrete"
  | "charcoal-concrete"
  | "ivory-laminate"
  | "taupe-laminate"
  | "olive-laminate"
  | "charcoal-laminate"
  | "clear-glass"
  | "smoked-glass"
  | "frosted-glass"
  // Legacy aliases retained so saved layouts normalize safely.
  | "premium-walnut"
  | "rosewood"
  | "oak-wood"
  | "dark-wood"
  | "charcoal-wood"
  | "light-wood"
  | "white-marble"
  | "black-marble"
  | "marble"
  | "stone"
  | "blue-glass"
  | "glass"
  | "matte-black"
  | "bronze-metal"
  | "premium-gold"
  | "soft-ivory"
  | "custom-color";
export type TableChairStyle =
  // Active V28 premium seating models.
  | "cafe-chair"
  | "bistro-chair"
  | "dining-chair"
  | "curved-back-chair"
  | "arm-dining-chair"
  | "barrel-chair"
  | "minimal-wood-chair"
  | "upholstered-side-chair"
  | "backless-stool"
  | "low-back-stool"
  | "bar-stool"
  | "single-sofa-classic"
  | "single-sofa-square-arm"
  | "single-sofa-curved-back"
  | "single-sofa-slim-arm"
  | "long-sofa-two-seater"
  | "long-sofa-three-seater"
  | "banquette-sofa"
  | "compact-lounge-chair"
  | "relaxed-lounge-seat"
  | "wooden-bench"
  | "upholstered-bench"
  | "backed-bench"
  | "dining-side-chair"
  | "modern-dining-chair"
  | "classic-dining-chair"
  | "wooden-dining-chair"
  | "bentwood-chair"
  | "cafe-chair"
  | "wishbone-chair"
  | "shell-chair"
  | "ladder-back-chair"
  | "slat-back-chair"
  | "spindle-back-chair"
  | "cane-rattan-chair"
  | "industrial-metal-chair"
  | "compact-stacking-chair"
  | "upholstered-dining-chair"
  | "dining-armchair"
  | "club-chair"
  | "lounge-chair"
  | "executive-chair"
  | "vip-chair"
  | "round-stool"
  | "square-stool"
  | "backless-bar-stool"
  | "low-back-bar-stool"
  | "upholstered-bar-stool"
  | "straight-dining-bench"
  | "upholstered-dining-bench"
  | "lounge-bench"
  | "dining-sofa"
  | "long-dining-sofa"
  | "waiting-long-sofa"
  | "wall-long-sofa"
  | "reception-long-sofa"
  | "waiting-sofa"
  | "waiting-bench"
  | "reception-sofa"
  | "modular-sectional-sofa"
  | "single-booth"
  | "double-booth"
  | "wall-banquette"
  | "corner-banquette"
  | "u-shaped-booth"
  | "curved-booth"
  | "half-circle-booth"
  | "vip-enclosed-booth"
  // Legacy aliases retained so old FloorLayout.layoutJson records remain valid.
  | "dot"
  | "stool"
  | "bar-stool"
  | "dining-chair"
  | "classic-chair"
  | "wooden-chair"
  | "cushioned-chair"
  | "modern-chair"
  | "compact-chair"
  | "arm-chair"
  | "rattan-chair"
  | "premium-chair"
  | "reception-seating"
  | "vip-seating"
  | "bench"
  | "sofa"
  | "long-sofa"
  | "banquette"
  | "booth"
  | "corner-booth"
  | "wooden"
  | "classic"
  | "modern"
  | "minimal"
  | "metal"
  | "leather"
  | "upholstered"
  | "none";
export type TableChairLayout =
  | "auto"
  | "balanced"
  | "top-bottom"
  | "all-sides"
  | "left-right"
  | "one-side"
  | "none";
export type TableChairMaterial =
  | "match-table"
  | "walnut"
  | "oak"
  | "rosewood"
  | "dark-wood"
  | "light-wood"
  | "matte-black"
  | "charcoal"
  | "white"
  | "cream-fabric"
  | "beige-fabric"
  | "taupe-fabric"
  | "stone-linen"
  | "ivory-boucle"
  | "grey-fabric"
  | "charcoal-fabric"
  | "navy-fabric"
  | "olive-fabric"
  | "terracotta-fabric"
  | "sage-fabric"
  | "sand-fabric"
  | "linen-white"
  | "black-leather"
  | "brown-leather"
  | "tan-leather"
  | "cognac-leather"
  | "mocha-leather"
  | "camel-leather"
  | "espresso-leather"
  | "chrome-metal"
  | "bronze-metal"
  | "wood"
  | "dark-leather"
  | "slate"
  | "steel"
  | "black"
  | "bronze"
  | "fabric"
  | "fabric-beige"
  | "fabric-blue"
  | "custom-color";

export type TableSeatingDesign = "chair" | "stool" | "sofa" | "long-sofa" | "lounge" | "bench";
export type TableSeatingMode = "simple" | "per-side";
export type TableSeatSide = "top" | "right" | "bottom" | "left";
export type TableSeatTurn = "auto" | "face-table" | "rotate-left" | "rotate-right" | "flip";
export type TableSideSeatingConfig = {
  enabled?: boolean;
  family?: TableSeatingDesign | string;
  model?: TableChairStyle | string;
  // Legacy renderer key retained for compatibility with older saved layouts.
  design?: TableChairStyle | string;
  style?: TableChairMaterial | string;
  customColor?: string;
  count?: number;
  size?: number;
  distance?: number;
  turn?: TableSeatTurn | string;
};
export type TableSideSeatingMap = Partial<Record<TableSeatSide, TableSideSeatingConfig>>;

export type TableSurfacePattern =
  // V43 compatible pattern catalog.
  | "straight-grain"
  | "wide-plank"
  | "herringbone"
  | "cross-grain"
  | "radial-grain"
  | "fine-vein"
  | "bold-vein"
  | "travertine-lines"
  | "speckled-stone"
  | "natural-stone"
  | "solid"
  | "terrazzo"
  | "micro-speckle"
  | "brushed"
  | "fine-texture"
  | "clear"
  | "smoked"
  | "frosted"
  | "fine-tint"
  // Legacy aliases retained for migration.
  | "auto"
  | "plain"
  | "subtle-grain"
  | "rich-grain"
  | "plank"
  | "fine-plank"
  | "marble-vein"
  | "glass-shine"
  | "soft-leather"
  | "woven";
export type TableEdgeStyle =
  | "soft-bevel"
  | "thin-border"
  | "premium-rim"
  | "flat"
  | "glass-edge";
export type TableStatusStyle =
  | "boundary"
  | "subtle-boundary"
  // Legacy aliases are accepted on load and normalize to boundary-only rendering.
  | "border"
  | "border-glow"
  | "dot"
  | "dot-ring"
  | "none";
export type TableLabelWeight = "medium" | "semibold" | "bold" | "black";
export type TableLabelColor = "auto" | "light" | "dark" | "gold" | "emerald" | "sky" | "custom";
export type TableLabelShadow = "auto" | "soft" | "strong" | "none";
export type TableLabelPosition = "center" | "top" | "bottom";
export type TableLabelCase = "normal" | "uppercase" | "lowercase" | "capitalize";
export type FloorCanvasSize =
  | "square"
  | "standard"
  | "wide"
  | "tall"
  | "custom";
export type RestaurantTable = {
  id: string;
  areaId: string;
  areaName: string;
  name: string;
  seats: number;
  status: TableStatus;
  shape: TableShape;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  labelFontSize?: number;
  labelVisible?: boolean;
  labelWeight?: TableLabelWeight | string;
  labelColor?: TableLabelColor | string;
  labelCustomColor?: string;
  labelShadow?: TableLabelShadow | string;
  labelLetterSpacing?: number;
  labelPosition?: TableLabelPosition | string;
  labelCase?: TableLabelCase | string;
  style?: unknown;
  /** Normalized V2 visual contract. Existing legacy fields remain authoritative until V41+ renderers adopt it. */
  visualStyle?: TableVisualStyleV2;
  material?: TableMaterial | string;
  chairStyle?: TableChairStyle | string;
  chairVisible?: boolean;
  chairLayout?: TableChairLayout | string;
  chairMaterial?: TableChairMaterial | string;
  /** Independent seating tint. Tabletop tint lives in visualStyle.surface.color. */
  chairCustomColor?: string;
  chairSize?: number;
  chairOffset?: number;
  /** Global seating facing used by automatic seating and inherited by per-side seating. */
  chairTurn?: TableSeatTurn | string;
  seatingMode?: TableSeatingMode | string;
  seatingDesign?: TableSeatingDesign | string;
  seatingModel?: TableChairStyle | string;
  sideSeating?: TableSideSeatingMap;
  edgeStyle?: TableEdgeStyle | string;
  surfacePattern?: TableSurfacePattern | string;
  grainIntensity?: number;
  statusStyle?: TableStatusStyle | string;
  customColor?: string;
  zIndex?: number;
  locked?: boolean;
};
export type CanvasCornerStyle = "rounded" | "sharp" | "soft-rounded" | "large-rounded" | "chamfered";
export type CanvasBorderStyle = "soft" | "thin" | "none";
export type CanvasShadowStyle = "soft" | "elevated" | "flat";
export type CanvasSurfaceMode = "auto" | "light" | "dark";
export type CanvasStyleConfig = {
  cornerStyle?: CanvasCornerStyle;
  cornerRadius?: number;
  borderStyle?: CanvasBorderStyle;
  shadowStyle?: CanvasShadowStyle;
  /** R56 presentation authority: board tone follows theme unless explicitly overridden. */
  surfaceMode?: CanvasSurfaceMode;
  /** Visual grid is presentation-only and opens OFF for a clean professional canvas. */
  gridVisible?: boolean;
  /** Normalized 0..1 visual grid intensity. */
  gridOpacity?: number;
};
export type AreaGroup = {
  id: string;
  name: string;
  tables: RestaurantTable[];
  canvasSize?: FloorCanvasSize;
  canvasWidth?: number;
  canvasHeight?: number;
  canvasStyle?: CanvasStyleConfig;
  layoutObjects?: unknown[];
};
