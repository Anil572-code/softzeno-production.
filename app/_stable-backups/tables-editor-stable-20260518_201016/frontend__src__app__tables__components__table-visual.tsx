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
  table: string;
  text: string;
  chair: string;
  chairShadow: string;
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
  const edgePadding = compact
    ? clamp(Math.min(widthPx, heightPx) * 0.08, 4, 10)
    : clamp(Math.min(widthPx, heightPx) * 0.11, 8, 18);
  const tableWidth = Math.max(36, widthPx - edgePadding * 2);
  const tableHeight = Math.max(32, heightPx - edgePadding * 2);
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
        "relative select-none",
        isResizing ? "" : "transition-transform duration-150 ease-out",
        selected && !isResizing ? "scale-[1.004]" : "scale-100",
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
            "absolute z-[1] block border backdrop-blur-sm",
            isResizing ? "" : "transition-all duration-150 ease-out",
            tone.chair,
          ].join(" ")}
          style={{
            width: `${chair.width}px`,
            height: `${chair.height}px`,
            left: `${chair.left}px`,
            top: `${chair.top}px`,
            borderRadius: `${chair.radius}px`,
            transform: `rotate(${chair.rotation}deg)`,
            boxShadow: tone.chairShadow,
          }}
        />
      ))}
      <div
        className={[
          "absolute left-1/2 top-1/2 z-[2] grid -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden border text-center backdrop-blur-sm",
          isResizing ? "" : "transition-all duration-150 ease-out",
          table.shape === "round" ? "rounded-full" : "rounded-[18px]",
          tone.table,
          selected
            ? "ring-[3px] ring-indigo-400/25 dark:ring-violet-500/35"
            : "ring-0",
        ].join(" ")}
        style={{
          width: `${tableWidth}px`,
          height: `${tableHeight}px`,
          padding: compact ? "2px" : "4px",
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.34),transparent_45%)] dark:bg-[radial-gradient(circle_at_50%_32%,rgba(255,255,255,0.12),transparent_42%)]" />
        <span
          className={[
            "relative z-10 max-w-full truncate px-1 font-black leading-none tracking-tight",
            tone.text,
          ].join(" ")}
          style={{
            fontSize: `${fontSize}px`,
            textShadow:
              "0 1px 0 rgba(255,255,255,0.38), 0 8px 18px rgba(15,23,42,0.14)",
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
      table:
        "border-red-300 bg-red-50/95 shadow-[0_10px_24px_rgba(239,68,68,0.16)] hover:shadow-[0_18px_34px_rgba(239,68,68,0.22)] dark:border-red-400/55 dark:bg-red-500/15 dark:shadow-[0_14px_30px_rgba(127,29,29,0.34)] dark:hover:shadow-[0_0_30px_rgba(248,113,113,0.25)]",
      text: "text-red-700 dark:text-red-100",
      chair:
        "border-red-300/90 bg-red-50/95 dark:border-red-400/70 dark:bg-red-500/18",
      chairShadow:
        "0 4px 12px rgba(239,68,68,0.14), inset 0 1px 0 rgba(255,255,255,0.45)",
    };
  }
  if (status === "Reserved") {
    return {
      table:
        "border-amber-300 bg-amber-50/95 shadow-[0_10px_24px_rgba(245,158,11,0.16)] hover:shadow-[0_18px_34px_rgba(245,158,11,0.22)] dark:border-amber-400/55 dark:bg-amber-500/15 dark:shadow-[0_14px_30px_rgba(120,53,15,0.34)] dark:hover:shadow-[0_0_30px_rgba(251,191,36,0.25)]",
      text: "text-amber-700 dark:text-amber-100",
      chair:
        "border-amber-300/90 bg-amber-50/95 dark:border-amber-400/70 dark:bg-amber-500/18",
      chairShadow:
        "0 4px 12px rgba(245,158,11,0.14), inset 0 1px 0 rgba(255,255,255,0.45)",
    };
  }
  return {
    table:
      "border-emerald-300 bg-emerald-50/95 shadow-[0_10px_24px_rgba(16,185,129,0.16)] hover:shadow-[0_18px_34px_rgba(16,185,129,0.22)] dark:border-emerald-400/55 dark:bg-emerald-500/15 dark:shadow-[0_14px_30px_rgba(6,78,59,0.34)] dark:hover:shadow-[0_0_30px_rgba(52,211,153,0.25)]",
    text: "text-emerald-700 dark:text-emerald-100",
    chair:
      "border-emerald-300/90 bg-emerald-50/95 dark:border-emerald-400/70 dark:bg-emerald-500/18",
    chairShadow:
      "0 4px 12px rgba(16,185,129,0.14), inset 0 1px 0 rgba(255,255,255,0.45)",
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
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const areaScale = Math.sqrt(safeWidth * safeHeight);
  const shortSide = Math.min(safeWidth, safeHeight);
  const longSide = Math.max(safeWidth, safeHeight);
  const aspectPenalty = longSide / shortSide > 2.5 ? 0.88 : 1;
  const lengthFactor =
    nameLength >= 12 ? 0.55 : nameLength >= 9 ? 0.64 : nameLength >= 6 ? 0.78 : 1;
  return clamp(areaScale * 0.25 * lengthFactor * aspectPenalty, 10, 46);
}
function buildRoundChairPositions({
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
  const chairLong = clamp(Math.min(outerWidth, outerHeight) * 0.13, 8, 16);
  const chairShort = clamp(chairLong * 0.5, 4, 8);
  const centerX = outerWidth / 2;
  const centerY = outerHeight / 2;
  const radiusX =
    tableWidth / 2 + chairShort + clamp(Math.min(outerWidth, outerHeight) * 0.03, 2, 6);
  const radiusY =
    tableHeight / 2 + chairShort + clamp(Math.min(outerWidth, outerHeight) * 0.03, 2, 6);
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
  const chairLong = clamp(Math.min(outerWidth, outerHeight) * 0.135, 8, 16);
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
  if (safeSeats === 3) {
    return [
      createHorizontalChair({
        index: 0,
        x: centerX,
        y: centerY - tableHeight / 2 - gap - chairShort,
        chairLong,
        chairShort,
      }),
      createVerticalChair({
        index: 1,
        x: centerX - tableWidth / 2 - gap - chairShort,
        y: centerY,
        chairLong,
        chairShort,
      }),
      createVerticalChair({
        index: 2,
        x: centerX + tableWidth / 2 + gap,
        y: centerY,
        chairLong,
        chairShort,
      }),
    ];
  }
  const topCount = Math.ceil(safeSeats / 4);
  const rightCount = Math.ceil((safeSeats - topCount) / 3);
  const bottomCount = Math.ceil((safeSeats - topCount - rightCount) / 2);
  const leftCount = safeSeats - topCount - rightCount - bottomCount;
  const chairs: ChairPosition[] = [];
  let index = 0;
  for (const x of distributeAlongSide(centerX, tableWidth, topCount)) {
    chairs.push(
      createHorizontalChair({
        index: index++,
        x,
        y: centerY - tableHeight / 2 - gap - chairShort,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const y of distributeAlongSide(centerY, tableHeight, rightCount)) {
    chairs.push(
      createVerticalChair({
        index: index++,
        x: centerX + tableWidth / 2 + gap,
        y,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const x of distributeAlongSide(centerX, tableWidth, bottomCount)) {
    chairs.push(
      createHorizontalChair({
        index: index++,
        x,
        y: centerY + tableHeight / 2 + gap,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const y of distributeAlongSide(centerY, tableHeight, leftCount)) {
    chairs.push(
      createVerticalChair({
        index: index++,
        x: centerX - tableWidth / 2 - gap - chairShort,
        y,
        chairLong,
        chairShort,
      }),
    );
  }
  return chairs;
}
function distributeAlongSide(center: number, length: number, count: number) {
  if (count <= 0) return [];
  if (count === 1) return [center];
  const usableLength = Math.max(12, length * 0.72);
  const start = center - usableLength / 2;
  const step = usableLength / (count - 1);
  return Array.from({ length: count }, (_, index) => start + step * index);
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
  return Math.min(max, Math.max(min, value));
}
