export type SoftzenoFloorCanvas = {
  width: number;
  height: number;
  gridSize: number;
  background: string;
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
  chairStyle: string;
  chairVisible: boolean;
  chairLayout?: string;
  chairMaterial?: string;
  chairSize?: number;
  chairOffset?: number;
  seatingMode?: string;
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
  appearance?: unknown;
  style?: unknown;
  metadata?: unknown;
  createdAt?: string;
  updatedAt?: string;
};

export type SoftzenoFloorLayoutV1 = {
  version: 1;
  canvas: SoftzenoFloorCanvas;
  zones: SoftzenoFloorZone[];
  tableVisuals: SoftzenoTableVisualConfig[];
  tables: SoftzenoTableVisualConfig[];
  objects: SoftzenoFloorObject[];
  /**
   * Exact editor-item compatibility copy. Canonical renderers still use
   * zones/tableVisuals/objects, but keeping this prevents new visual fields
   * from being lost while all frontend/backend hydration paths migrate.
   */
  layoutObjects?: unknown[];
  metadata?: unknown;
};
