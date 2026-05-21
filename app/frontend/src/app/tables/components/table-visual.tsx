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
  const shortOuter = Math.min(widthPx, heightPx);
  const chairLong = clamp(shortOuter * 0.13, compact ? 6 : 8, compact ? 12 : 15);
  const chairShort = clamp(chairLong * 0.46, compact ? 4 : 5, compact ? 7 : 8);
  const chairGap = compact ? 0.15 : 0.45;
  const edgePadding = chairShort + chairGap + (compact ? 1.4 : 2.2);
  const tableWidth = Math.max(32, widthPx - edgePadding * 2);
  const tableHeight = Math.max(28, heightPx - edgePadding * 2);
  const chairs =
    table.shape === "round"
      ? buildRoundChairPositions({
          seats: table.seats,
          outerWidth: widthPx,
          outerHeight: heightPx,
          tableWidth,
          tableHeight,
          chairLong,
          chairShort,
          chairGap,
        })
      : buildRectangleChairPositions({
          seats: table.seats,
          outerWidth: widthPx,
          outerHeight: heightPx,
          tableWidth,
          tableHeight,
          chairLong,
          chairShort,
          chairGap,
        });
  const fontSize = getTableNameFontSize({
    width: tableWidth,
    height: tableHeight,
    nameLength: table.name.length,
    baseFontSize: table.labelFontSize ?? 16,
  });
  return (
    <div
      className={[
        "relative select-none",
        isResizing ? "" : "transition-transform duration-150 ease-out",
        selected && !isResizing ? "scale-[1.006]" : "scale-100",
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
            "absolute z-[4] block border",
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
          "absolute left-1/2 top-1/2 z-[6] grid -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden border text-center",
          isResizing ? "" : "transition-all duration-150 ease-out",
          table.shape === "round" ? "rounded-full" : "rounded-[18px]",
          tone.table,
          selected
            ? "ring-2 ring-violet-400/55 dark:ring-violet-300/40"
            : "ring-0",
        ].join(" ")}
        style={{
          width: `${tableWidth}px`,
          height: `${tableHeight}px`,
          padding: compact ? "0px" : "1px",
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.42),transparent_62%)] dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.06),transparent_62%)]" />
        <span
          className={[
            "relative z-10 block w-full max-w-full truncate px-0 text-center font-black leading-none tracking-[-0.04em]",
            tone.text,
          ].join(" ")}
          style={{
            fontSize: `${fontSize}px`,
            textShadow: "none",
            whiteSpace: "nowrap",
            lineHeight: 0.92,
          }}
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
        "border-rose-200 bg-[#fff1f2] text-rose-700 shadow-[0_10px_24px_rgba(244,63,94,0.11),inset_0_1px_0_rgba(255,255,255,0.90)] dark:border-rose-400/45 dark:bg-[#3a1320] dark:text-rose-100 dark:shadow-[0_14px_30px_rgba(127,29,29,0.24),inset_0_1px_0_rgba(255,255,255,0.055)]",
      text: "text-rose-700 dark:text-rose-100",
      chair:
        "border-rose-300/80 bg-[#ffe4e6] dark:border-rose-300/40 dark:bg-[#5b1f2d]",
      chairShadow:
        "0 0 0 1px rgba(244,63,94,0.08), inset 0 1px 0 rgba(255,255,255,0.38)",
    };
  }  if (status === "Reserved") {
    return {
      table:
        "border-amber-300 bg-[#fffbeb] text-amber-700 shadow-[0_10px_24px_rgba(245,158,11,0.14),inset_0_1px_0_rgba(255,255,255,0.90)] dark:border-amber-400/55 dark:bg-[#3b2a12] dark:text-amber-100 dark:shadow-[0_14px_30px_rgba(120,53,15,0.30),inset_0_1px_0_rgba(255,255,255,0.055)]",
      text: "text-amber-700 dark:text-amber-100",
      chair:
        "border-amber-300/90 bg-[#fef3c7] dark:border-amber-300/45 dark:bg-[#5a3a16]",
      chairShadow:
        "0 0 0 1px rgba(245,158,11,0.08), inset 0 1px 0 rgba(255,255,255,0.42)",
    };
  }
  return {
    table:
      "border-emerald-300 bg-[#ecfdf5] text-emerald-700 shadow-[0_10px_24px_rgba(16,185,129,0.14),inset_0_1px_0_rgba(255,255,255,0.90)] dark:border-emerald-400/55 dark:bg-[#073d36] dark:text-emerald-100 dark:shadow-[0_14px_30px_rgba(6,78,59,0.30),inset_0_1px_0_rgba(255,255,255,0.055)]",
    text: "text-emerald-700 dark:text-emerald-100",
    chair:
      "border-emerald-300/90 bg-[#d1fae5] dark:border-emerald-300/45 dark:bg-[#0d5a4d]",
    chairShadow:
      "0 0 0 1px rgba(16,185,129,0.08), inset 0 1px 0 rgba(255,255,255,0.42)",
  };
}
function getTableNameFontSize({
  width,
  height,
  nameLength,
  baseFontSize = 16,
}: {
  width: number;
  height: number;
  nameLength: number;
  baseFontSize?: number;
}) {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const safeLength = Math.max(1, nameLength);
  const safeBase = clamp(
    Number.isFinite(baseFontSize) ? baseFontSize : 16,
    7,
    72,
  );
  // Allow larger table labels, but keep them inside the table.
  const widthCap = Math.max(7, (safeWidth - 2) / (safeLength * 0.46));
  const heightCap = Math.max(7, safeHeight * 0.86);
  const autoFit = clamp(Math.min(widthCap, heightCap), 7, 72);
  return Math.round(Math.min(safeBase, autoFit) * 10) / 10;
}function buildRoundChairPositions({
  seats,
  outerWidth,
  outerHeight,
  tableWidth,
  tableHeight,
  chairLong,
  chairShort,
  chairGap,
}: {
  seats: number;
  outerWidth: number;
  outerHeight: number;
  tableWidth: number;
  tableHeight: number;
  chairLong: number;
  chairShort: number;
  chairGap: number;
}): ChairPosition[] {
  const safeSeats = Math.max(0, Math.min(16, Math.floor(seats || 0)));
  if (safeSeats === 0) return [];
  const centerX = outerWidth / 2;
  const centerY = outerHeight / 2;
  const radiusX = tableWidth / 2 + chairShort / 2 + chairGap;
  const radiusY = tableHeight / 2 + chairShort / 2 + chairGap;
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
function buildRectangleChairPositions({
  seats,
  outerWidth,
  outerHeight,
  tableWidth,
  tableHeight,
  chairLong,
  chairShort,
  chairGap,
}: {
  seats: number;
  outerWidth: number;
  outerHeight: number;
  tableWidth: number;
  tableHeight: number;
  chairLong: number;
  chairShort: number;
  chairGap: number;
}): ChairPosition[] {
  const safeSeats = Math.max(0, Math.min(16, Math.floor(seats || 0)));
  if (safeSeats === 0) return [];
  const centerX = outerWidth / 2;
  const centerY = outerHeight / 2;
  const ratio = tableWidth / Math.max(1, tableHeight);
  const isWide = ratio >= 1.75;
  const isTall = ratio <= 0.58;
  const sideCounts = getChairSideCounts({ seats: safeSeats, isWide, isTall });
  const chairs: ChairPosition[] = [];
  let index = 0;
  for (const x of distribute(centerX, tableWidth, sideCounts.top)) {
    chairs.push(
      createHorizontalChair({
        index: index++,
        x,
        y: centerY - tableHeight / 2 - chairGap - chairShort,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const y of distribute(centerY, tableHeight, sideCounts.right)) {
    chairs.push(
      createVerticalChair({
        index: index++,
        x: centerX + tableWidth / 2 + chairGap,
        y,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const x of distribute(centerX, tableWidth, sideCounts.bottom)) {
    chairs.push(
      createHorizontalChair({
        index: index++,
        x,
        y: centerY + tableHeight / 2 + chairGap,
        chairLong,
        chairShort,
      }),
    );
  }
  for (const y of distribute(centerY, tableHeight, sideCounts.left)) {
    chairs.push(
      createVerticalChair({
        index: index++,
        x: centerX - tableWidth / 2 - chairGap - chairShort,
        y,
        chairLong,
        chairShort,
      }),
    );
  }
  return chairs.slice(0, safeSeats);
}
function getChairSideCounts({
  seats,
  isWide,
  isTall,
}: {
  seats: number;
  isWide: boolean;
  isTall: boolean;
}) {
  const counts = { top: 0, right: 0, bottom: 0, left: 0 };
  if (seats <= 0) return counts;
  if (isWide) {
    counts.top = Math.ceil(seats / 2);
    counts.bottom = Math.floor(seats / 2);
    return counts;
  }
  if (isTall) {
    counts.left = Math.ceil(seats / 2);
    counts.right = Math.floor(seats / 2);
    return counts;
  }
  for (let index = 0; index < seats; index += 1) {
    const side = index % 4;
    if (side === 0) counts.top += 1;
    if (side === 1) counts.right += 1;
    if (side === 2) counts.bottom += 1;
    if (side === 3) counts.left += 1;
  }
  return counts;
}
function distribute(center: number, length: number, count: number) {
  if (count <= 0) return [];
  if (count === 1) return [center];
  const safePadding = Math.min(length * 0.22, 18);
  const usable = Math.max(4, length - safePadding * 2);
  const start = center - usable / 2;
  return Array.from({ length: count }, (_, index) => {
    return start + (usable * index) / (count - 1);
  });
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
  return Math.min(Math.max(value, min), max);
}







