export type AssetInspectorId =
  | "plant"
  | "furniture"
  | "counter"
  | "kitchen-equipment"
  | "architecture"
  | "decor"
  | "facility"
  | "generic";

export type AssetIndicatorVisibility =
  | "hidden"
  | "selected"
  | "always"
  | "overlay";

export type AssetIndicatorSide =
  | "auto"
  | "top"
  | "right"
  | "bottom"
  | "left";

export type AssetAppearanceBase = {
  version: 1;
  seed: number;
};

export type PlantAppearance = AssetAppearanceBase & {
  kind: "plant";
  variant: string;
  leafColor: string;
  secondaryLeafColor: string;
  variegated: boolean;
  flowersEnabled: boolean;
  flowerVariant: string;
  flowerColor: string;
  potVariant: string;
  potColor: string;
  density: number;
  spread: number;
};

export type FurnitureAppearance = AssetAppearanceBase & {
  kind: "furniture";
  variant: string;
  upholstery: string;
  primaryColor: string;
  accentColor: string;
  frameMaterial: string;
  frameColor: string;
  armrests: boolean;
  cushionCount: number;
  backStyle: string;
};

export type CounterAppearance = AssetAppearanceBase & {
  kind: "counter";
  variant: string;
  shape: string;
  countertopMaterial: string;
  countertopColor: string;
  frontMaterial: string;
  frontColor: string;
  frameColor: string;
  equipmentColor: string;
  accentEnabled: boolean;
  serviceSide: string;
  moduleCount: number;
  displayEnabled: boolean;
  indicatorVisibility: AssetIndicatorVisibility;
  indicatorSide: AssetIndicatorSide;
};

export type KitchenEquipmentAppearance = AssetAppearanceBase & {
  kind: "kitchen-equipment";
  variant: string;
  metalTone: string;
  primaryColor: string;
  equipmentColor: string;
  moduleCount: number;
  labelVisible: boolean;
  serviceSide: string;
  sinkEnabled: boolean;
  cookingEnabled: boolean;
  prepEnabled: boolean;
  displayEnabled: boolean;
  indicatorVisibility: AssetIndicatorVisibility;
  indicatorSide: AssetIndicatorSide;
};

export type ArchitectureAppearance = AssetAppearanceBase & {
  kind: "architecture";
  variant: string;
  material: string;
  primaryColor: string;
  secondaryColor: string;
  transparency: number;
  direction: string;
  hingeSide: string;
  paneCount: number;
  handrailEnabled: boolean;
  /** Door-only: keep the architectural swing/travel guide visible after deselection. */
  doorGuideVisible?: boolean;
  /** Door-only: authoritative swing/travel guide colour. */
  doorGuideColor?: string;
  /** Door-only: visible guide stroke thickness in authored plan units. */
  doorGuideWidth?: number;
  /** Double swing only: both leaves on one side or one leaf on each side. */
  doubleDoorSwingMode?: "paired" | "opposed";
  /** Sliding/pocket only: local panel travel / pocket side. */
  doorTravelSide?: "left" | "right";
  indicatorVisible: boolean;
  indicatorVisibility: AssetIndicatorVisibility;
  indicatorSide: AssetIndicatorSide;
};

export type DecorAppearance = AssetAppearanceBase & {
  kind: "decor";
  variant: string;
  primaryColor: string;
  secondaryColor: string;
  pattern: string;
  glowEnabled: boolean;
  glowIntensity: number;
  orientation: string;
  standVisible: boolean;
};

export type FacilityAppearance = AssetAppearanceBase & {
  kind: "facility";
  variant: string;
  primaryColor: string;
  secondaryColor: string;
  labelVisible: boolean;
  direction: string;
  signVisible: boolean;
  mountSide: string;
  indicatorVisibility: AssetIndicatorVisibility;
  indicatorSide: AssetIndicatorSide;
};

export type GenericDecorationAppearance = AssetAppearanceBase & {
  kind: "generic";
  variant: string;
  primaryColor: string;
  secondaryColor: string;
  material: string;
  panelCount: number;
  borderThickness: number;
  cornerRadius: number;
};

export type AssetAppearance =
  | PlantAppearance
  | FurnitureAppearance
  | CounterAppearance
  | KitchenEquipmentAppearance
  | ArchitectureAppearance
  | DecorAppearance
  | FacilityAppearance
  | GenericDecorationAppearance;
