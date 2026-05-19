import { Circle, RectangleHorizontal, Square } from "lucide-react";
import { TableShape, TableStatus } from "./table-types";
export function getStatusMeta(status: TableStatus) {
  if (status === "Occupied") {
    return {
      label: "Occupied",
      chip: "status-danger",
      dot: "bg-red-500",
      border: "border-red-400/35",
      bg: "bg-red-500/10",
      text: "text-red-600 dark:text-red-300",
    };
  }
  if (status === "Reserved") {
    return {
      label: "Reserved",
      chip: "status-reserved",
      dot: "bg-amber-500",
      border: "border-amber-400/35",
      bg: "bg-amber-500/10",
      text: "text-amber-600 dark:text-amber-300",
    };
  }
  return {
    label: "Free",
    chip: "status-free",
    dot: "bg-emerald-500",
    border: "border-emerald-400/35",
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-300",
  };
}
export function ShapeIcon({
  shape,
  className = "h-4 w-4",
}: {
  shape: TableShape;
  className?: string;
}) {
  if (shape === "round") return <Circle className={className} />;
  if (shape === "rectangle") return <RectangleHorizontal className={className} />;
  return <Square className={className} />;
}
export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
