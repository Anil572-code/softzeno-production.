export type TableStatus = "Free" | "Occupied" | "Reserved";
export type TableShape = "round" | "square" | "rectangle";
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
};
export type AreaGroup = {
  id: string;
  name: string;
  tables: RestaurantTable[];
  canvasSize?: FloorCanvasSize;
  canvasWidth?: number;
  canvasHeight?: number;
  layoutObjects?: unknown[];
};
