export type TableStatus = "Free" | "Occupied" | "Reserved";
export type TableShape = "round" | "square" | "rectangle";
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
};
export type AreaGroup = {
  id: string;
  name: string;
  tables: RestaurantTable[];
};
