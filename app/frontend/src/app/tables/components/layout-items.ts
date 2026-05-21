import { RestaurantTable } from "./table-types";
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
  | "custom";
export type LayoutLineType =
  | "boundary"
  | "divider"
  | "walkway"
  | "service"
  | "queue"
  | "custom";
export type LayoutLineStyle = "solid" | "dashed" | "dotted";
export type LayoutTextWeight = "medium" | "bold" | "black";
export type LayoutTextAlign = "left" | "center" | "right";
export type LayoutZoneType =
  | "dining"
  | "vip"
  | "outdoor"
  | "family"
  | "bar"
  | "waiting"
  | "custom";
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
};
export type LayoutBlock = FloorLayoutItemBase & {
  type: "block";
  label: string;
  blockType: LayoutBlockType;
  color: LayoutItemColor;
  showLabel: boolean;
  icon?: string;
};
export type LayoutZone = FloorLayoutItemBase & {
  type: "zone";
  name: string;
  zoneType: LayoutZoneType;
  color: LayoutItemColor;
  opacity: number;
  showLabel: boolean;
};
export type LayoutText = FloorLayoutItemBase & {
  type: "text";
  text: string;
  fontSize: number;
  fontWeight: LayoutTextWeight;
  align: LayoutTextAlign;
  color: LayoutItemColor;
  background: boolean;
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
  locked?: boolean;
};
export type FloorLayoutItem =
  | LayoutBlock
  | LayoutZone
  | LayoutText
  | LayoutLine;
export type AddItemCategory = "tables" | "zones" | "text" | "markings" | "items";
export type AddItemPreset = {
  id: string;
  category: AddItemCategory;
  title: string;
  description: string;
  tone: "emerald" | "sky" | "violet" | "slate" | "amber" | "green";
  icon:
    | "table"
    | "block"
    | "line"
    | "kitchen"
    | "door"
    | "cashier"
    | "plant"
    | "wall"
    | "zone"
    | "text";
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
  { id: "zones", label: "Zones", description: "Floor sections" },
  { id: "text", label: "Text", description: "Labels and notes" },
  { id: "markings", label: "Markings", description: "Lines and paths" },
  { id: "items", label: "Icons", description: "Blueprint icons" },
];
export const ADD_ITEM_PRESETS: AddItemPreset[] = [
  {
    id: "round-table",
    category: "tables",
    title: "Circle Table",
    description: "Circle table for standard dine-in seating.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "round", seats: 4, width: 9, height: 13, status: "Free" },
  },
  {
    id: "rectangular-table",
    category: "tables",
    title: "Rectangle Table",
    description: "Wider table for groups or joined seating.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "rectangle", seats: 6, width: 13, height: 9, status: "Free" },
  },
  {
    id: "square-table",
    category: "tables",
    title: "Square Table",
    description: "Balanced table for two to four guests.",
    tone: "emerald",
    icon: "table",
    kind: "table",
    table: { shape: "square", seats: 4, width: 10, height: 10, status: "Free" },
  },
  {
    id: "dining-zone",
    category: "zones",
    title: "Dining Zone",
    description: "Transparent section behind dining tables.",
    tone: "emerald",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Dining Zone",
      zoneType: "dining",
      color: "emerald",
      opacity: 50,
      width: 34,
      height: 24,
      showLabel: true,
    },
  },
  {
    id: "vip-zone",
    category: "zones",
    title: "VIP Zone",
    description: "Premium section marker for VIP seating.",
    tone: "violet",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "VIP Zone",
      zoneType: "vip",
      color: "violet",
      opacity: 50,
      width: 30,
      height: 22,
      showLabel: true,
    },
  },
  {
    id: "outdoor-zone",
    category: "zones",
    title: "Outdoor Zone",
    description: "Mark garden, rooftop, or outdoor seating.",
    tone: "green",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Outdoor Zone",
      zoneType: "outdoor",
      color: "green",
      opacity: 50,
      width: 34,
      height: 24,
      showLabel: true,
    },
  },
  {
    id: "bar-zone",
    category: "zones",
    title: "Bar Zone",
    description: "Dedicated lounge or bar section.",
    tone: "violet",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Bar Zone",
      zoneType: "bar",
      color: "violet",
      opacity: 50,
      width: 32,
      height: 20,
      showLabel: true,
    },
  },
  {
    id: "custom-zone",
    category: "zones",
    title: "Custom Zone",
    description: "Create any section like VIP, DJ, lounge, stage, or smoking area.",
    tone: "violet",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Custom Zone",
      zoneType: "custom",
      color: "violet",
      opacity: 50,
      width: 34,
      height: 22,
      showLabel: true,
    },
  },
  {
    id: "family-zone",
    category: "zones",
    title: "Family Zone",
    description: "Family-friendly seating section.",
    tone: "emerald",
    icon: "zone",
    kind: "zone",
    zone: {
      type: "zone",
      name: "Family Zone",
      zoneType: "family",
      color: "emerald",
      opacity: 50,
      width: 32,
      height: 22,
      showLabel: true,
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
      fontSize: 14,
      fontWeight: "bold",
      align: "center",
      color: "slate",
      background: false,
      width: 16,
      height: 6,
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
      fontSize: 20,
      fontWeight: "black",
      align: "center",
      color: "violet",
      background: true,
      width: 24,
      height: 8,
    },
  },
  {
    id: "staff-note",
    category: "text",
    title: "Staff Note",
    description: "Compact instruction or service note.",
    tone: "amber",
    icon: "text",
    kind: "text",
    text: {
      type: "text",
      text: "Staff only",
      fontSize: 12,
      fontWeight: "bold",
      align: "center",
      color: "amber",
      background: true,
      width: 16,
      height: 5,
    },
  },
  {
    id: "cash-counter",
    category: "items",
    title: "Cash Counter",
    description: "Billing and payment point near entrance or exit.",
    tone: "sky",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Cash Counter",
      blockType: "cashier",
      color: "blue",
      width: 14,
      height: 7,
      showLabel: true,
    },
  },
  {
    id: "kitchen",
    category: "items",
    title: "Kitchen",
    description: "Food preparation area for kitchen operations.",
    tone: "sky",
    icon: "kitchen",
    kind: "block",
    block: {
      type: "block",
      label: "Kitchen",
      blockType: "kitchen",
      color: "orange",
      width: 16,
      height: 10,
      showLabel: true,
    },
  },
  {
    id: "bar-counter",
    category: "items",
    title: "Bar Counter",
    description: "Bar counter or drinks service section.",
    tone: "sky",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Bar",
      blockType: "bar",
      color: "blue",
      width: 18,
      height: 8,
      showLabel: true,
    },
  },
  {
    id: "service-station",
    category: "items",
    title: "Service Station",
    description: "Staff pickup, cutlery, or waiter station.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Service",
      blockType: "service",
      color: "sky",
      width: 13,
      height: 7,
      showLabel: true,
    },
  },
  {
    id: "pillar",
    category: "items",
    title: "Pillar",
    description: "Fixed column or structural obstruction.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Pillar",
      blockType: "pillar",
      color: "slate",
      width: 7,
      height: 7,
      showLabel: true,
    },
  },
  {
    id: "entrance",
    category: "items",
    title: "Entrance",
    description: "Main guest entry point.",
    tone: "amber",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Entrance",
      blockType: "door",
      color: "emerald",
      width: 12,
      height: 7,
      showLabel: true,
    },
  },
  {
    id: "exit",
    category: "items",
    title: "Exit",
    description: "Exit or emergency movement point.",
    tone: "amber",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Exit",
      blockType: "door",
      color: "amber",
      width: 12,
      height: 7,
      showLabel: true,
    },
  },
  {
    id: "plant",
    category: "items",
    title: "Plant",
    description: "Decor object for atmosphere and spacing.",
    tone: "green",
    icon: "plant",
    kind: "block",
    block: {
      type: "block",
      label: "Plant",
      blockType: "plant",
      color: "green",
      width: 12,
      height: 8,
      showLabel: true,
    },
  },
  {
    id: "washroom",
    category: "items",
    title: "Washroom",
    description: "Customer washroom or utility room.",
    tone: "green",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Washroom",
      blockType: "washroom",
      color: "sky",
      width: 13,
      height: 8,
      showLabel: true,
    },
  },
  {
    id: "waiting-area",
    category: "items",
    title: "Waiting Area",
    description: "Small waiting or holding area for guests.",
    tone: "green",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Waiting",
      blockType: "waiting",
      color: "amber",
      width: 16,
      height: 9,
      showLabel: true,
    },
  },
  {
    id: "custom-icon",
    category: "items",
    title: "Custom Icon",
    description: "Flexible icon for DJ booth, stage, counter, sofa, speaker, or decor.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Custom",
      blockType: "custom",
      color: "violet",
      width: 13,
      height: 8,
      showLabel: true,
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
      thickness: 3,
      style: "solid",
      color: "slate",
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
      thickness: 4,
      style: "solid",
      color: "slate",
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
      thickness: 4,
      style: "dashed",
      color: "sky",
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
      thickness: 4,
      style: "dotted",
      color: "amber",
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
      thickness: 4,
      style: "dashed",
      color: "violet",
    },
  },
  {
    id: "icon-cash-counter",
    category: "items",
    title: "Cash Counter",
    description: "Small billing/payment icon.",
    tone: "sky",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Cash",
      blockType: "cashier",
      color: "blue",
      icon: "cash",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-kitchen",
    category: "items",
    title: "Kitchen",
    description: "Kitchen / food prep icon.",
    tone: "sky",
    icon: "kitchen",
    kind: "block",
    block: {
      type: "block",
      label: "Kitchen",
      blockType: "kitchen",
      color: "orange",
      icon: "kitchen",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-bar",
    category: "items",
    title: "Bar",
    description: "Drinks / bar counter icon.",
    tone: "violet",
    icon: "cashier",
    kind: "block",
    block: {
      type: "block",
      label: "Bar",
      blockType: "bar",
      color: "violet",
      icon: "bar",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-service",
    category: "items",
    title: "Service Station",
    description: "Staff service pickup icon.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Service",
      blockType: "service",
      color: "sky",
      icon: "service",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-entrance",
    category: "items",
    title: "Entrance",
    description: "Guest entrance icon.",
    tone: "amber",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Entrance",
      blockType: "door",
      color: "emerald",
      icon: "entrance",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-exit",
    category: "items",
    title: "Exit",
    description: "Exit / emergency icon.",
    tone: "amber",
    icon: "door",
    kind: "block",
    block: {
      type: "block",
      label: "Exit",
      blockType: "door",
      color: "amber",
      icon: "exit",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-washroom",
    category: "items",
    title: "Washroom",
    description: "Guest washroom icon.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Washroom",
      blockType: "washroom",
      color: "sky",
      icon: "washroom",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-plant",
    category: "items",
    title: "Plant",
    description: "Decor / plant icon.",
    tone: "green",
    icon: "plant",
    kind: "block",
    block: {
      type: "block",
      label: "Plant",
      blockType: "plant",
      color: "green",
      icon: "plant",
      width: 5,
      height: 5,
      showLabel: false,
    },
  },
  {
    id: "icon-pillar",
    category: "items",
    title: "Pillar",
    description: "Column / pillar icon.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Pillar",
      blockType: "pillar",
      color: "slate",
      icon: "pillar",
      width: 5,
      height: 5,
      showLabel: false,
    },
  },
  {
    id: "icon-dj-booth",
    category: "items",
    title: "DJ Booth",
    description: "Music / DJ area icon.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "DJ",
      blockType: "custom",
      color: "violet",
      icon: "dj",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-stage",
    category: "items",
    title: "Stage",
    description: "Stage / performance icon.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Stage",
      blockType: "custom",
      color: "violet",
      icon: "stage",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-speaker",
    category: "items",
    title: "Speaker",
    description: "Sound speaker icon.",
    tone: "slate",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Speaker",
      blockType: "custom",
      color: "slate",
      icon: "speaker",
      width: 5,
      height: 5,
      showLabel: false,
    },
  },
  {
    id: "icon-sofa",
    category: "items",
    title: "Sofa",
    description: "Lounge sofa icon.",
    tone: "green",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Sofa",
      blockType: "custom",
      color: "green",
      icon: "sofa",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-reception",
    category: "items",
    title: "Reception",
    description: "Reception / host icon.",
    tone: "sky",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Reception",
      blockType: "cashier",
      color: "blue",
      icon: "receipt",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-smoking",
    category: "items",
    title: "Smoking Area",
    description: "Smoking section icon.",
    tone: "amber",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Smoking",
      blockType: "custom",
      color: "amber",
      icon: "smoking",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },
  {
    id: "icon-custom",
    category: "items",
    title: "Custom Icon",
    description: "Any custom blueprint icon.",
    tone: "violet",
    icon: "block",
    kind: "block",
    block: {
      type: "block",
      label: "Custom",
      blockType: "custom",
      color: "violet",
      icon: "custom",
      width: 6,
      height: 6,
      showLabel: false,
    },
  },

];
export function clampLayoutPercent(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}
export function roundLayoutPercent(value: number) {
  return Math.round(value * 100) / 100;
}
