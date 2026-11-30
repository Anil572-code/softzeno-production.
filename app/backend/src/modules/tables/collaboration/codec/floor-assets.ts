import type { LayoutBlockType, LayoutItemColor } from "./layout-items";
import { createDefaultAssetAppearance, getAssetInspectorId, getAssetSearchKeywords } from "./inspectors/appearance-normalizers";
import type { AssetAppearance, AssetInspectorId } from "./inspectors/appearance-types";

export type FloorAssetCategory = "counter" | "architecture" | "decor" | "facility" | "custom";

export type FloorAssetId =
  | "cash-counter"
  | "kitchen"
  | "bar-counter"
  | "service-counter"
  | "host-stand"
  | "buffet-station"
  | "fridge"
  | "handwash"
  | "wall"
  | "partition"
  | "window"
  | "door"
  | "entrance"
  | "exit"
  | "plant"
  | "pillar"
  | "washroom"
  | "waiting-sofa"
  | "booth-seat"
  | "tv-screen"
  | "coffee-station"
  | "grill-station"
  | "pizza-oven"
  | "bakery-display"
  | "condiment-station"
  | "water-station"
  | "waste-bin"
  | "menu-stand"
  | "queue-divider"
  | "stage"
  | "dj-booth"
  | "projector-screen"
  | "fire-extinguisher"
  | "stairs"
  | "elevator"
  | "umbrella-table"
  | "planter-box"
  | "custom";

export type FloorAssetDefinition = {
  assetId: FloorAssetId;
  label: string;
  category: FloorAssetCategory;
  blockType: LayoutBlockType;
  icon: string;
  color: LayoutItemColor;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  lockAspect: boolean;
  freeResize: boolean;
  labelVisibleByDefault: boolean;
  inspectorId: AssetInspectorId;
  keywords: string[];
  defaultAppearance: AssetAppearance;
};

type AssetResolveInput = {
  blockType?: unknown;
  type?: unknown;
  icon?: unknown;
  label?: unknown;
  name?: unknown;
  text?: unknown;
};

const FLOOR_ASSET_BASES: Array<Omit<FloorAssetDefinition, "inspectorId" | "keywords" | "defaultAppearance">> = [
  {
    assetId: "cash-counter",
    label: "Cash Counter",
    category: "counter",
    blockType: "cashier",
    icon: "cash-counter",
    color: "slate",
    defaultWidth: 12.5,
    defaultHeight: 4.8,
    minWidth: 8,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "kitchen",
    label: "Kitchen",
    category: "facility",
    blockType: "kitchen",
    icon: "kitchen",
    color: "slate",
    defaultWidth: 17,
    defaultHeight: 6.8,
    minWidth: 12,
    minHeight: 5.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "bar-counter",
    label: "Bar Counter",
    category: "counter",
    blockType: "bar",
    icon: "bar-counter",
    color: "slate",
    defaultWidth: 18.5,
    defaultHeight: 5.3,
    minWidth: 12,
    minHeight: 4.2,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "service-counter",
    label: "Service Counter",
    category: "counter",
    blockType: "service",
    icon: "service-counter",
    color: "slate",
    defaultWidth: 12.5,
    defaultHeight: 4.6,
    minWidth: 8,
    minHeight: 3.8,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "host-stand",
    label: "Host Stand",
    category: "counter",
    blockType: "custom",
    icon: "host-stand",
    color: "slate",
    defaultWidth: 7.5,
    defaultHeight: 5.4,
    minWidth: 5,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "buffet-station",
    label: "Buffet Station",
    category: "counter",
    blockType: "custom",
    icon: "buffet-station",
    color: "slate",
    defaultWidth: 14,
    defaultHeight: 4.9,
    minWidth: 10,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "fridge",
    label: "Fridge / Display",
    category: "facility",
    blockType: "custom",
    icon: "fridge",
    color: "sky",
    defaultWidth: 8,
    defaultHeight: 5.5,
    minWidth: 5,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "handwash",
    label: "Hand Wash",
    category: "facility",
    blockType: "custom",
    icon: "handwash",
    color: "sky",
    defaultWidth: 6.5,
    defaultHeight: 5.2,
    minWidth: 4.5,
    minHeight: 3.8,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "wall",
    label: "Wall",
    category: "architecture",
    blockType: "wall",
    icon: "wall",
    color: "slate",
    defaultWidth: 22,
    defaultHeight: 1.35,
    minWidth: 5,
    minHeight: 0.9,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "partition",
    label: "Partition",
    category: "architecture",
    blockType: "wall",
    icon: "partition",
    color: "slate",
    defaultWidth: 14,
    defaultHeight: 1.25,
    minWidth: 5,
    minHeight: 0.9,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "window",
    label: "Window",
    category: "architecture",
    blockType: "window",
    icon: "window",
    color: "sky",
    defaultWidth: 22,
    defaultHeight: 1.8,
    minWidth: 6,
    minHeight: 1,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "door",
    label: "Door",
    category: "architecture",
    blockType: "door",
    icon: "door",
    color: "slate",
    defaultWidth: 7.5,
    defaultHeight: 7.5,
    minWidth: 4.2,
    minHeight: 4.2,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "entrance",
    label: "Entrance",
    category: "architecture",
    blockType: "door",
    icon: "entrance",
    color: "emerald",
    defaultWidth: 8.5,
    defaultHeight: 7.5,
    minWidth: 5,
    minHeight: 4.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "exit",
    label: "Exit",
    category: "architecture",
    blockType: "door",
    icon: "exit",
    color: "amber",
    defaultWidth: 8.5,
    defaultHeight: 7.5,
    minWidth: 5,
    minHeight: 4.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "plant",
    label: "Plant",
    category: "decor",
    blockType: "plant",
    icon: "plant",
    color: "green",
    defaultWidth: 5.2,
    defaultHeight: 5.2,
    minWidth: 3,
    minHeight: 3,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "pillar",
    label: "Pillar",
    category: "architecture",
    blockType: "pillar",
    icon: "pillar",
    color: "slate",
    defaultWidth: 4.8,
    defaultHeight: 4.8,
    minWidth: 3,
    minHeight: 3,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "washroom",
    label: "Washroom",
    category: "facility",
    blockType: "washroom",
    icon: "washroom",
    color: "slate",
    defaultWidth: 9.5,
    defaultHeight: 5.8,
    minWidth: 7,
    minHeight: 5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "waiting-sofa",
    label: "Waiting Sofa",
    category: "decor",
    blockType: "sofa",
    icon: "waiting-sofa",
    color: "slate",
    defaultWidth: 12.5,
    defaultHeight: 6.1,
    minWidth: 8,
    minHeight: 4.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "booth-seat",
    label: "Booth Seat",
    category: "decor",
    blockType: "sofa",
    icon: "booth-seat",
    color: "slate",
    defaultWidth: 11,
    defaultHeight: 6.7,
    minWidth: 7,
    minHeight: 5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "tv-screen",
    label: "TV / Display",
    category: "decor",
    blockType: "custom",
    icon: "tv-screen",
    color: "slate",
    defaultWidth: 8.5,
    defaultHeight: 3.6,
    minWidth: 6,
    minHeight: 2.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },

  {
    assetId: "coffee-station",
    label: "Coffee Station",
    category: "counter",
    blockType: "custom",
    icon: "coffee-station",
    color: "slate",
    defaultWidth: 10.5,
    defaultHeight: 5.4,
    minWidth: 7,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "grill-station",
    label: "Grill / Tandoor",
    category: "facility",
    blockType: "custom",
    icon: "grill-station",
    color: "slate",
    defaultWidth: 10.5,
    defaultHeight: 5.8,
    minWidth: 7,
    minHeight: 4.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "pizza-oven",
    label: "Pizza / Oven",
    category: "facility",
    blockType: "custom",
    icon: "pizza-oven",
    color: "slate",
    defaultWidth: 7.4,
    defaultHeight: 7.4,
    minWidth: 5,
    minHeight: 5,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "bakery-display",
    label: "Bakery Display",
    category: "counter",
    blockType: "custom",
    icon: "bakery-display",
    color: "sky",
    defaultWidth: 12,
    defaultHeight: 5.2,
    minWidth: 8,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "condiment-station",
    label: "Condiment Station",
    category: "counter",
    blockType: "custom",
    icon: "condiment-station",
    color: "slate",
    defaultWidth: 9.5,
    defaultHeight: 4.8,
    minWidth: 6.5,
    minHeight: 3.8,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "water-station",
    label: "Water Station",
    category: "facility",
    blockType: "custom",
    icon: "water-station",
    color: "sky",
    defaultWidth: 6.4,
    defaultHeight: 5.8,
    minWidth: 4.5,
    minHeight: 4.2,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "waste-bin",
    label: "Waste Bin",
    category: "facility",
    blockType: "custom",
    icon: "waste-bin",
    color: "slate",
    defaultWidth: 5.8,
    defaultHeight: 5.2,
    minWidth: 4,
    minHeight: 4,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "menu-stand",
    label: "Menu Stand",
    category: "decor",
    blockType: "custom",
    icon: "menu-stand",
    color: "slate",
    defaultWidth: 5.8,
    defaultHeight: 6.8,
    minWidth: 4,
    minHeight: 5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "queue-divider",
    label: "Queue Divider",
    category: "architecture",
    blockType: "custom",
    icon: "queue-divider",
    color: "amber",
    defaultWidth: 13,
    defaultHeight: 3.6,
    minWidth: 7,
    minHeight: 2.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "stage",
    label: "Stage / Music",
    category: "decor",
    blockType: "custom",
    icon: "stage",
    color: "violet",
    defaultWidth: 14,
    defaultHeight: 7,
    minWidth: 9,
    minHeight: 5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "dj-booth",
    label: "DJ Booth",
    category: "decor",
    blockType: "custom",
    icon: "dj-booth",
    color: "violet",
    defaultWidth: 10.5,
    defaultHeight: 5.8,
    minWidth: 7,
    minHeight: 4.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "projector-screen",
    label: "Projector Screen",
    category: "decor",
    blockType: "custom",
    icon: "projector-screen",
    color: "slate",
    defaultWidth: 15,
    defaultHeight: 3.8,
    minWidth: 8,
    minHeight: 2.5,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "fire-extinguisher",
    label: "Fire Extinguisher",
    category: "facility",
    blockType: "custom",
    icon: "fire-extinguisher",
    color: "red",
    defaultWidth: 3.6,
    defaultHeight: 5.8,
    minWidth: 2.8,
    minHeight: 4.2,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "stairs",
    label: "Stairs",
    category: "architecture",
    blockType: "custom",
    icon: "stairs",
    color: "slate",
    defaultWidth: 8.5,
    defaultHeight: 6.6,
    minWidth: 5.5,
    minHeight: 4.2,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "elevator",
    label: "Elevator",
    category: "architecture",
    blockType: "custom",
    icon: "elevator",
    color: "slate",
    defaultWidth: 6.5,
    defaultHeight: 6.5,
    minWidth: 5,
    minHeight: 5,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "umbrella-table",
    label: "Outdoor Umbrella",
    category: "decor",
    blockType: "custom",
    icon: "umbrella-table",
    color: "green",
    defaultWidth: 7,
    defaultHeight: 7,
    minWidth: 5,
    minHeight: 5,
    lockAspect: true,
    freeResize: false,
    labelVisibleByDefault: false,
  },
  {
    assetId: "planter-box",
    label: "Planter Box",
    category: "decor",
    blockType: "plant",
    icon: "planter-box",
    color: "green",
    defaultWidth: 11,
    defaultHeight: 3.8,
    minWidth: 6,
    minHeight: 2.6,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
  {
    assetId: "custom",
    label: "Custom Object",
    category: "custom",
    blockType: "custom",
    icon: "custom",
    color: "slate",
    defaultWidth: 9,
    defaultHeight: 5.5,
    minWidth: 4,
    minHeight: 3,
    lockAspect: false,
    freeResize: true,
    labelVisibleByDefault: false,
  },
];

export const FLOOR_ASSETS: FloorAssetDefinition[] = FLOOR_ASSET_BASES.map((asset) => ({
  ...asset,
  inspectorId: getAssetInspectorId(asset.assetId),
  keywords: getAssetSearchKeywords(asset.assetId, asset.label, asset.category),
  defaultAppearance: createDefaultAssetAppearance(asset.assetId),
}));

const ASSET_BY_ID = new Map(FLOOR_ASSETS.map((asset) => [asset.assetId, asset] as const));

export function getFloorAssetDefinition(assetId?: unknown): FloorAssetDefinition {
  const normalized = normalizeAssetId(assetId);
  return ASSET_BY_ID.get(normalized) ?? ASSET_BY_ID.get("custom")!;
}

export function normalizeAssetId(value?: unknown): FloorAssetId {
  const key = normalizeToken(value);

  if (["cash", "cashier", "billing", "payment", "counter", "cash-counter", "reception", "host", "pos"].includes(key)) return "cash-counter";
  if (["kitchen", "chef", "food", "prep", "cooking", "back-kitchen"].includes(key)) return "kitchen";
  if (["bar", "wine", "drink", "drinks", "bar-counter", "barcounter"].includes(key)) return "bar-counter";
  if (["service", "waiter", "pickup", "service-counter", "station", "service-station"].includes(key)) return "service-counter";
  if (["host-stand", "hoststand", "reception-stand", "reception-desk", "welcome-desk"].includes(key)) return "host-stand";
  if (["buffet", "buffet-station", "display-counter", "food-display"].includes(key)) return "buffet-station";
  if (["fridge", "freezer", "display-fridge", "display", "cooler"].includes(key)) return "fridge";
  if (["handwash", "hand-wash", "sink", "wash-basin", "basin"].includes(key)) return "handwash";
  if (["wall", "boundary"].includes(key)) return "wall";
  if (["partition", "divider-wall", "screen"].includes(key)) return "partition";
  if (["window", "glass"].includes(key)) return "window";
  if (key === "door") return "door";
  if (["entrance", "entry", "main-entry", "main-entrance"].includes(key)) return "entrance";
  if (["exit", "logout", "emergency-exit"].includes(key)) return "exit";
  if (["plant", "leaf", "planter", "tree"].includes(key)) return "plant";
  if (["pillar", "column", "post"].includes(key)) return "pillar";
  if (["washroom", "toilet", "restroom", "bath", "bathroom", "wc"].includes(key)) return "washroom";
  if (["waiting", "sofa", "lounge", "waiting-sofa", "seat", "couch"].includes(key)) return "waiting-sofa";
  if (["booth", "booth-seat", "booth-seating"].includes(key)) return "booth-seat";
  if (["tv", "tv-screen", "screen", "display-screen", "led"].includes(key)) return "tv-screen";

  if (["coffee", "coffee-station", "espresso", "barista", "coffee-machine"].includes(key)) return "coffee-station";
  if (["grill", "tandoor", "bbq", "barbecue", "grill-station"].includes(key)) return "grill-station";
  if (["pizza", "oven", "pizza-oven", "tandoor-oven"].includes(key)) return "pizza-oven";
  if (["bakery", "bakery-display", "dessert-display", "cake-display"].includes(key)) return "bakery-display";
  if (["condiment", "condiments", "condiment-station", "cutlery", "napkin"].includes(key)) return "condiment-station";
  if (["water", "water-station", "drink-station", "refill"].includes(key)) return "water-station";
  if (["waste", "waste-bin", "dustbin", "bin", "trash"].includes(key)) return "waste-bin";
  if (["menu", "menu-stand", "offer-board", "sign-board"].includes(key)) return "menu-stand";
  if (["queue", "queue-divider", "rope", "barrier", "rope-barrier"].includes(key)) return "queue-divider";
  if (["stage", "music-stage", "live-music", "performance"].includes(key)) return "stage";
  if (["dj", "dj-booth", "booth-dj"].includes(key)) return "dj-booth";
  if (["projector", "projector-screen", "projection-screen"].includes(key)) return "projector-screen";
  if (["fire", "extinguisher", "fire-extinguisher"].includes(key)) return "fire-extinguisher";
  if (["stairs", "stair", "steps"].includes(key)) return "stairs";
  if (["elevator", "lift"].includes(key)) return "elevator";
  if (["umbrella", "outdoor-umbrella", "umbrella-table", "patio-umbrella"].includes(key)) return "umbrella-table";
  if (["planter-box", "planter", "plant-box", "green-divider"].includes(key)) return "planter-box";

  return "custom";
}

export function resolveFloorAssetId(input: AssetResolveInput): FloorAssetId {
  const directIcon = normalizeAssetId(input.icon);
  if (directIcon !== "custom") return directIcon;

  const directType = normalizeAssetId(input.blockType ?? input.type);
  if (directType !== "custom") return directType;

  const label = normalizeToken(input.label ?? input.name ?? input.text);
  if (label.includes("cash") || label.includes("billing") || label.includes("payment") || label.includes("reception") || label.includes("pos")) return "cash-counter";
  if (label.includes("kitchen") || label.includes("chef") || label.includes("prep")) return "kitchen";
  if (label.includes("bar") || label.includes("drink")) return "bar-counter";
  if (label.includes("service") || label.includes("pickup") || label.includes("waiter")) return "service-counter";
  if (label.includes("host") || label.includes("welcome") || label.includes("reception")) return "host-stand";
  if (label.includes("buffet") || label.includes("display-counter")) return "buffet-station";
  if (label.includes("fridge") || label.includes("freezer") || label.includes("cooler")) return "fridge";
  if (label.includes("handwash") || label.includes("hand-wash") || label.includes("sink") || label.includes("basin")) return "handwash";
  if (label.includes("partition")) return "partition";
  if (label.includes("wall")) return "wall";
  if (label.includes("window") || label.includes("glass")) return "window";
  if (label.includes("entrance") || label.includes("entry")) return "entrance";
  if (label.includes("exit")) return "exit";
  if (label.includes("door")) return "door";
  if (label.includes("plant") || label.includes("tree")) return "plant";
  if (label.includes("pillar") || label.includes("column")) return "pillar";
  if (label.includes("washroom") || label.includes("toilet") || label.includes("restroom") || label.includes("bathroom") || label.includes("wc")) return "washroom";
  if (label.includes("booth")) return "booth-seat";
  if (label.includes("waiting") || label.includes("sofa") || label.includes("lounge") || label.includes("couch")) return "waiting-sofa";
  if (label.includes("tv") || label.includes("screen") || label.includes("display")) return "tv-screen";

  if (label.includes("coffee") || label.includes("barista") || label.includes("espresso")) return "coffee-station";
  if (label.includes("grill") || label.includes("tandoor") || label.includes("bbq")) return "grill-station";
  if (label.includes("pizza") || label.includes("oven")) return "pizza-oven";
  if (label.includes("bakery") || label.includes("dessert") || label.includes("cake")) return "bakery-display";
  if (label.includes("condiment") || label.includes("cutlery") || label.includes("napkin")) return "condiment-station";
  if (label.includes("water") || label.includes("refill")) return "water-station";
  if (label.includes("waste") || label.includes("bin") || label.includes("trash") || label.includes("dustbin")) return "waste-bin";
  if (label.includes("menu") || label.includes("offer") || label.includes("sign")) return "menu-stand";
  if (label.includes("queue") || label.includes("rope") || label.includes("barrier")) return "queue-divider";
  if (label.includes("stage") || label.includes("music") || label.includes("performance")) return "stage";
  if (label.includes("dj")) return "dj-booth";
  if (label.includes("projector")) return "projector-screen";
  if (label.includes("fire") || label.includes("extinguisher")) return "fire-extinguisher";
  if (label.includes("stair") || label.includes("steps")) return "stairs";
  if (label.includes("elevator") || label.includes("lift")) return "elevator";
  if (label.includes("umbrella") || label.includes("patio")) return "umbrella-table";
  if (label.includes("planter")) return "planter-box";

  return "custom";
}

export function getFloorAssetPatch(input: AssetResolveInput) {
  const asset = getFloorAssetDefinition(resolveFloorAssetId(input));
  return {
    blockType: asset.blockType,
    icon: asset.icon,
    color: asset.color,
  };
}

export function floorAssetSelectOptions() {
  return FLOOR_ASSETS.map((asset) => asset.assetId);
}

export function floorAssetLabel(assetId?: unknown) {
  return getFloorAssetDefinition(assetId).label;
}

function normalizeToken(value?: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

export type FloorAssetBoundaryInsets = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

const DEFAULT_BOUNDARY_INSETS: FloorAssetBoundaryInsets = {
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

const FLOOR_ASSET_BOUNDARY_INSETS: Partial<Record<FloorAssetId, FloorAssetBoundaryInsets>> = {
  "cash-counter": { left: 4.5, right: 4.5, top: 18, bottom: 22 },
  kitchen: { left: 3.5, right: 3.5, top: 16, bottom: 17 },
  "bar-counter": { left: 4.5, right: 4.5, top: 16, bottom: 8 },
  "service-counter": { left: 5, right: 5, top: 18, bottom: 18 },
  "host-stand": { left: 18, right: 18, top: 15, bottom: 16 },
  "buffet-station": { left: 5, right: 5, top: 18, bottom: 18 },
  fridge: { left: 12, right: 12, top: 10, bottom: 12 },
  handwash: { left: 14, right: 14, top: 12, bottom: 18 },
  wall: { left: 0, right: 0, top: 24, bottom: 24 },
  partition: { left: 0, right: 0, top: 24, bottom: 24 },
  window: { left: 0, right: 0, top: 30, bottom: 28 },
  door: { left: 15, right: 8, top: 24, bottom: 10 },
  entrance: { left: 8, right: 8, top: 14, bottom: 10 },
  exit: { left: 8, right: 8, top: 14, bottom: 10 },
  plant: { left: 12, right: 12, top: 12, bottom: 12 },
  pillar: { left: 8, right: 8, top: 8, bottom: 8 },
  washroom: { left: 6.5, right: 6.5, top: 14, bottom: 14 },
  "waiting-sofa": { left: 7.5, right: 7.5, top: 22, bottom: 20 },
  "booth-seat": { left: 9, right: 9, top: 16, bottom: 16 },
  "tv-screen": { left: 6.5, right: 6.5, top: 14, bottom: 12 },
  "coffee-station": { left: 6, right: 6, top: 14, bottom: 16 },
  "grill-station": { left: 6, right: 6, top: 13, bottom: 14 },
  "pizza-oven": { left: 10, right: 10, top: 10, bottom: 10 },
  "bakery-display": { left: 5, right: 5, top: 14, bottom: 16 },
  "condiment-station": { left: 5, right: 5, top: 15, bottom: 16 },
  "water-station": { left: 12, right: 12, top: 10, bottom: 12 },
  "waste-bin": { left: 10, right: 10, top: 10, bottom: 12 },
  "menu-stand": { left: 10, right: 10, top: 8, bottom: 10 },
  "queue-divider": { left: 0, right: 0, top: 18, bottom: 18 },
  stage: { left: 4, right: 4, top: 10, bottom: 10 },
  "dj-booth": { left: 6, right: 6, top: 12, bottom: 14 },
  "projector-screen": { left: 0, right: 0, top: 12, bottom: 12 },
  "fire-extinguisher": { left: 12, right: 12, top: 8, bottom: 8 },
  stairs: { left: 5, right: 5, top: 10, bottom: 10 },
  elevator: { left: 8, right: 8, top: 8, bottom: 8 },
  "umbrella-table": { left: 8, right: 8, top: 8, bottom: 8 },
  "planter-box": { left: 4, right: 4, top: 10, bottom: 10 },
  custom: { left: 5.5, right: 5.5, top: 10, bottom: 12 },
};

export function getFloorAssetBoundaryInsets(input: AssetResolveInput): FloorAssetBoundaryInsets {
  const assetId = resolveFloorAssetId(input);
  return FLOOR_ASSET_BOUNDARY_INSETS[assetId] ?? DEFAULT_BOUNDARY_INSETS;
}

/**
 * Insets describe the portion of an asset wrapper that contains visible artwork.
 * They are editor-only geometry metadata: persistence continues to use x/y/width/height.
 * Most assets can reuse their boundary insets. Assets with intentionally generous SVG
 * viewBoxes can provide tighter values here so selection and hit targets match the art.
 */
const FLOOR_ASSET_VISUAL_INSETS: Partial<Record<FloorAssetId, FloorAssetBoundaryInsets>> = {
  plant: { left: 22, right: 22, top: 18, bottom: 18 },
  pillar: { left: 7, right: 7, top: 7, bottom: 7 },
  "fire-extinguisher": { left: 22, right: 22, top: 8, bottom: 8 },
  "menu-stand": { left: 17, right: 17, top: 8, bottom: 10 },
  "water-station": { left: 16, right: 16, top: 10, bottom: 12 },
  "waste-bin": { left: 16, right: 16, top: 10, bottom: 12 },
  "umbrella-table": { left: 10, right: 10, top: 8, bottom: 8 },
};

export function getFloorAssetVisualInsets(input: AssetResolveInput): FloorAssetBoundaryInsets {
  const assetId = resolveFloorAssetId(input);
  return (
    FLOOR_ASSET_VISUAL_INSETS[assetId] ??
    FLOOR_ASSET_BOUNDARY_INSETS[assetId] ??
    DEFAULT_BOUNDARY_INSETS
  );
}
