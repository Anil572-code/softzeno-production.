"use client";
import { RestaurantTable } from "./table-types";
type TableVisualProps = {
  table: RestaurantTable;
  selected?: boolean;
  widthPx: number;
  heightPx: number;
  compact?: boolean;
  isResizing?: boolean;
};
type ChairPosition = {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  rotation: number;
};
type StatusTone = {
  tableBorder: string;
  tableFill: string;
  tableGlow: string;
  chair: string;
};
export function TableVisual({
  table,
  selected = false,
  widthPx,
  heightPx,
  compact = false,
  isResizing = false,
}: TableVisualProps) {
  const tone = getStatusTone(table.status);
  const tableWidth = Math.max(36, widthPx * 0.66);
  const tableHeight = Math.max(32, heightPx * 0.66);
  const chairs =
    table.shape === "round"
      ? buildRoundChairPositions({
          seats: table.seats,
          outerWidth: widthPx,
          outerHeight: heightPx,
          tableWidth,
          tableHeight,
        })
      : buildChairPositions({
          seats: table.seats,
          outerWidth: widthPx,
          outerHeight: heightPx,
          tableWidth,
          tableHeight,
        });
  const fontSize = getTableNameFontSize({
    width: tableWidth,
    height: tableHeight,
    nameLength: table.name.length,
  });
  return (
    <div
      className={[
        "relative select-none transition-transform duration-200",
        selected ? "scale-[1.015]" : "scale-100",
      ].join(" ")}
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
      }}
    >
      {chairs.map((chair) => (
        <span
          key={chair.index}
          className={[
            [
              "absolute z-[1] block border backdrop-blur-sm",
              isResizing ? "" : "transition-all duration-200",
            ].join(" "),
            tone.chair,
          ].join(" ")}
          style={{
            width: `${chair.width}px`,
            height: `${chair.height}px`,
            left: `${chair.left}px`,
            top: `${chair.top}px`,
            borderRadius: `${chair.radius}px`,
            transform: `rotate(${chair.rotation}deg)`,
            boxShadow:
              "inset 0 1px 0 rgba(255,255,255,0.08), 0 4px 12px rgba(0,0,0,0.18)",
          }}
        />
      ))}
      <div
        className={[
          "absolute left-1/2 top-1/2 z-[2] grid -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden border-2 text-center",
          isResizing ? "" : "transition-all duration-200",
          table.shape === "round" ? "rounded-full" : "rounded-[18px]",
          tone.tableBorder,
          tone.tableFill,
          selected
            ? "shadow-[0_0_0_1px_rgba(255,255,255,0.18),0_0_24px_rgba(255,255,255,0.10)]"
            : tone.tableGlow,
        ].join(" ")}
        style={{
          width: `${tableWidth}px`,
          height: `${tableHeight}px`,
          padding: compact ? "2px" : "4px",
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_32%,rgba(255,255,255,0.055),transparent_42%)]" />
        <span
          className="relative z-10 max-w-full truncate px-1 font-bold leading-none tracking-tight text-white"
          style={{
            fontSize: `${fontSize}px`,
            textShadow: "0 1px 12px rgba(0,0,0,0.45)",
          }}
          title={table.name}
        >
          {table.name}
        </span>
      </div>
    </div>
  );
}
function getStatusTone(status: RestaurantTable["status"]): StatusTone {
  if (status === "Occupied") {
    return {
      tableBorder: "border-red-400/85",
      tableFill:
        "bg-[radial-gradient(circle_at_50%_40%,rgba(248,113,113,0.16),rgba(9,11,20,0.96)_62%)]",
      tableGlow: "shadow-[0_0_24px_rgba(248,113,113,0.16)]",
      chair: "border-red-400/70 bg-red-500/16 shadow-red-500/10",
    };
  }
  if (status === "Reserved") {
    return {
      tableBorder: "border-amber-400/85",
      tableFill:
        "bg-[radial-gradient(circle_at_50%_40%,rgba(251,191,36,0.16),rgba(9,11,20,0.96)_62%)]",
      tableGlow: "shadow-[0_0_24px_rgba(251,191,36,0.16)]",
      chair: "border-amber-400/70 bg-amber-500/16 shadow-amber-500/10",
    };
  }
  return {
    tableBorder: "border-emerald-400/85",
    tableFill:
      "bg-[radial-gradient(circle_at_50%_40%,rgba(52,211,153,0.16),rgba(9,11,20,0.96)_62%)]",
    tableGlow: "shadow-[0_0_24px_rgba(52,211,153,0.16)]",
    chair: "border-emerald-400/70 bg-emerald-500/16 shadow-emerald-500/10",
  };
}
function getTableNameFontSize({
  width,
  height,
  nameLength,
}: {
  width: number;
  height: number;
  nameLength: number;
}) {
  const base = Math.min(width, height);
  if (nameLength >= 10) return clamp(base * 0.18, 9, 16);
  if (nameLength >= 6) return clamp(base * 0.22, 10, 18);
  return clamp(base * 0.3, 11, 24);
}function buildRoundChairPositions({
  seats,
  outerWidth,
  outerHeight,
  tableWidth,
  tableHeight,
}: {
  seats: number;
  outerWidth: number;
  outerHeight: number;
  tableWidth: number;
  tableHeight: number;
}): ChairPosition[] {
  const safeSeats = Math.max(0, Math.min(16, Math.floor(seats || 0)));
  if (safeSeats === 0) return [];
  const chairLong = clamp(Math.min(outerWidth, outerHeight) * 0.135, 8, 14);
  const chairShort = clamp(chairLong * 0.5, 4, 7);
  const centerX = outerWidth / 2;
  const centerY = outerHeight / 2;
  const radiusX = tableWidth / 2 + chairShort + clamp(Math.min(outerWidth, outerHeight) * 0.035, 3, 7);
  const radiusY = tableHeight / 2 + chairShort + clamp(Math.min(outerWidth, outerHeight) * 0.035, 3, 7);
  return Array.from({ length: safeSeats }, (_, index) => {
    const angle = -90 + (360 / safeSeats) * index;
    const radian = (angle * Math.PI) / 180;
    const chairCenterX = centerX + Math.cos(radian) * radiusX;
    const chairCenterY = centerY + Math.sin(radian) * radiusY;
    return {
      index,
      left: chairCenterX - chairLong / 2,
      top: chairCenterY - chairShort / 2,
      width: chairLong,
      height: chairShort,
      radius: chairShort,
      rotation: angle + 90,
    };
  });
}
function buildChairPositions({
  seats,
  outerWidth,
  outerHeight,
  tableWidth,
  tableHeight,
}: {
  seats: number;
  outerWidth: number;
  outerHeight: number;
  tableWidth: number;
  tableHeight: number;
}): ChairPosition[] {
  const safeSeats = Math.max(0, Math.min(16, Math.floor(seats || 0)));
  if (safeSeats === 0) return [];
  const chairLong = clamp(Math.min(outerWidth, outerHeight) * 0.145, 8, 15);
  const chairShort = clamp(chairLong * 0.5, 4, 8);
  const gap = clamp(Math.min(outerWidth, outerHeight) * 0.025, 2, 5);
  const centerX = outerWidth / 2;
  const centerY = outerHeight / 2;
  if (safeSeats === 1) {
    return [
      createHorizontalChair({
        index: 0,
        x: centerX,
        y: centerY - tableHeight / 2 - gap - chairShort,
        chairLong,
        chairShort,
      }),
    ];
  }
  if (safeSeats === 2) {
    return [
      createHorizontalChair({
        index: 0,
        x: centerX,
        y: centerY - tableHeight / 2 - gap - chairShort,
        chairLong,
        chairShort,
      }),
      createHorizontalChair({
        index: 1,
        x: centerX,
        y: centerY + tableHeight / 2 + gap,
        chairLong,
        chairShort,
      }),
    ];
  }
  const sideCounts = getSideCounts(safeSeats);
  const chairs: ChairPosition[] = [];
  addHorizontalSide({
    chairs,
    count: sideCounts.top,
    side: "top",
    centerX,
    centerY,
    tableWidth,
    tableHeight,
    chairLong,
    chairShort,
    gap,
  });
  addVerticalSide({
    chairs,
    count: sideCounts.right,
    side: "right",
    centerX,
    centerY,
    tableWidth,
    tableHeight,
    chairLong,
    chairShort,
    gap,
  });
  addHorizontalSide({
    chairs,
    count: sideCounts.bottom,
    side: "bottom",
    centerX,
    centerY,
    tableWidth,
    tableHeight,
    chairLong,
    chairShort,
    gap,
  });
  addVerticalSide({
    chairs,
    count: sideCounts.left,
    side: "left",
    centerX,
    centerY,
    tableWidth,
    tableHeight,
    chairLong,
    chairShort,
    gap,
  });
  return chairs;
}
function getSideCounts(seats: number) {
  const counts = {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  };
  if (seats === 3) {
    return {
      top: 1,
      right: 1,
      bottom: 0,
      left: 1,
    };
  }
  if (seats === 4) {
    return {
      top: 1,
      right: 1,
      bottom: 1,
      left: 1,
    };
  }
  const order: Array<keyof typeof counts> = ["top", "bottom", "right", "left"];
  for (let index = 0; index < seats; index += 1) {
    counts[order[index % order.length]] += 1;
  }
  return counts;
}
function addHorizontalSide({
  chairs,
  count,
  side,
  centerX,
  centerY,
  tableWidth,
  tableHeight,
  chairLong,
  chairShort,
  gap,
}: {
  chairs: ChairPosition[];
  count: number;
  side: "top" | "bottom";
  centerX: number;
  centerY: number;
  tableWidth: number;
  tableHeight: number;
  chairLong: number;
  chairShort: number;
  gap: number;
}) {
  if (count <= 0) return;
  const spacing = tableWidth / (count + 1);
  const baseY =
    side === "top"
      ? centerY - tableHeight / 2 - gap - chairShort
      : centerY + tableHeight / 2 + gap;
  for (let index = 0; index < count; index += 1) {
    const x = centerX - tableWidth / 2 + spacing * (index + 1);
    chairs.push(
      createHorizontalChair({
        index: chairs.length,
        x,
        y: baseY,
        chairLong,
        chairShort,
      }),
    );
  }
}
function addVerticalSide({
  chairs,
  count,
  side,
  centerX,
  centerY,
  tableWidth,
  tableHeight,
  chairLong,
  chairShort,
  gap,
}: {
  chairs: ChairPosition[];
  count: number;
  side: "left" | "right";
  centerX: number;
  centerY: number;
  tableWidth: number;
  tableHeight: number;
  chairLong: number;
  chairShort: number;
  gap: number;
}) {
  if (count <= 0) return;
  const spacing = tableHeight / (count + 1);
  const baseX =
    side === "left"
      ? centerX - tableWidth / 2 - gap - chairShort
      : centerX + tableWidth / 2 + gap;
  for (let index = 0; index < count; index += 1) {
    const y = centerY - tableHeight / 2 + spacing * (index + 1);
    chairs.push(
      createVerticalChair({
        index: chairs.length,
        x: baseX,
        y,
        chairLong,
        chairShort,
      }),
    );
  }
}
function createHorizontalChair({
  index,
  x,
  y,
  chairLong,
  chairShort,
}: {
  index: number;
  x: number;
  y: number;
  chairLong: number;
  chairShort: number;
}): ChairPosition {
  return {
    index,
    left: x - chairLong / 2,
    top: y,
    width: chairLong,
    height: chairShort,
    radius: chairShort,
    rotation: 0,
  };
}
function createVerticalChair({
  index,
  x,
  y,
  chairLong,
  chairShort,
}: {
  index: number;
  x: number;
  y: number;
  chairLong: number;
  chairShort: number;
}): ChairPosition {
  return {
    index,
    left: x,
    top: y - chairLong / 2,
    width: chairShort,
    height: chairLong,
    radius: chairShort,
    rotation: 0,
  };
}
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}









