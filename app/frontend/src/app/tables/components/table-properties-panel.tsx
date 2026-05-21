"use client";
import {
  Circle,
  Minus,
  Plus,
  RectangleHorizontal,
  Square,
} from "lucide-react";
import type { ReactNode } from "react";
import { RestaurantTable, TableShape } from "./table-types";
type EditableTablePatch = Partial<
  Pick<RestaurantTable, "name" | "seats" | "shape" | "width" | "height" | "rotation" | "opacity" | "labelFontSize">
>;
type TablePropertiesPanelProps = {
  table: RestaurantTable | null;
  onUpdate: (tableId: string, patch: EditableTablePatch) => void;
};
export function TablePropertiesPanel({
  table,
  onUpdate,
}: TablePropertiesPanelProps) {
  if (!table) {
    return (
      <div className="pb-2">
        <PanelTitle label="Properties" />
        <div className="mt-5 rounded-xl border border-dashed border-slate-200/80 px-4 py-5 text-center dark:border-white/10">
          <p className="text-sm font-black text-slate-950 dark:text-white">
            No table selected
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Select a table from the canvas.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="pb-2">
      <PanelTitle label="Properties" />
      <div className="mt-2 flex items-start justify-between gap-2 border-b border-slate-200/80 pb-3 dark:border-white/10">
        <div className="min-w-0">
          <h3
            className={[
              "truncate text-[18px] font-black leading-none tracking-tight",
              getPanelStatusTextClass(table.status),
            ].join(" ")}
          >
            {table.name}
          </h3>
          <p className="mt-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {table.areaName}
          </p>
        </div>
        <span
          className={[
            "shrink-0 rounded-full border px-2 py-1 text-[9px] font-black uppercase tracking-[0.13em]",
            getPanelStatusChipClass(table.status),
          ].join(" ")}
        >
          {table.status}
        </span>
      </div>
      <InspectorSection title="Table">
        <Field label="Name">
          <input
            value={table.name}
            onChange={(event) =>
              onUpdate(table.id, { name: event.target.value })
            }
            maxLength={24}
            className={inputClass}
            placeholder="Table name"
          />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Seats">
            <NumberStepper
              value={table.seats}
              min={0}
              max={20}
              onChange={(value) => onUpdate(table.id, { seats: value })}
            />
          </Field>
          <Field label="Shape">
            <ShapeSelector
              value={table.shape}
              onChange={(shape) => onUpdate(table.id, { shape })}
            />
          </Field>
        </div>
      </InspectorSection>
<InspectorSection title="Size & Position">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="W">
            <NumberStepper
              value={table.width}
              min={8}
              max={100}
              onChange={(value) => onUpdate(table.id, { width: value })}
            />
          </Field>
          <Field label="H">
            <NumberStepper
              value={table.height}
              min={8}
              max={100}
              onChange={(value) => onUpdate(table.id, { height: value })}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <MetricBox label="X" value={String(table.x)} />
          <MetricBox label="Y" value={String(table.y)} />
        </div>
        <Field label="Text Size">
          <PremiumSlider
            value={Math.round(table.labelFontSize ?? 16)}
            min={7}
            max={72}
            step={1}
            suffix="px"
            tone="blue"
            onChange={(value) => onUpdate(table.id, { labelFontSize: value })}
          />
        </Field>
        <Field label="Opacity">
          <PremiumSlider
            value={Math.round(table.opacity ?? 100)}
            min={0}
            max={100}
            step={1}
            suffix="%"
            tone="violet"
            onChange={(value) => onUpdate(table.id, { opacity: value })}
          />
        </Field>

        <Field label="Rotation">
          <NumberStepper
            value={Math.round(table.rotation || 0)}
            min={0}
            max={359}
            onChange={(value) => onUpdate(table.id, { rotation: value })}
          />
        </Field>
      </InspectorSection>
    </div>
  );
}
const inputClass =
  "h-9 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 text-[13px] font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30 dark:focus:border-white/20 dark:focus:bg-white/[0.07]";
function getPanelStatusTextClass(status: RestaurantTable["status"]) {
  if (status === "Occupied") return "text-rose-700 dark:text-rose-200";
  if (status === "Reserved") return "text-amber-700 dark:text-amber-200";
  return "text-emerald-700 dark:text-emerald-200";
}
function getPanelStatusChipClass(status: RestaurantTable["status"]) {
  if (status === "Occupied") {
    return "border-rose-300/45 bg-rose-500/10 text-rose-700 dark:border-rose-400/28 dark:bg-rose-400/10 dark:text-rose-200";
  }
  if (status === "Reserved") {
    return "border-amber-300/45 bg-amber-500/10 text-amber-700 dark:border-amber-400/28 dark:bg-amber-400/10 dark:text-amber-200";
  }
  return "border-emerald-300/45 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/28 dark:bg-emerald-400/10 dark:text-emerald-200";
}
function PanelTitle({ label }: { label: string }) {
  return (
    <p className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
      {label}
    </p>
  );
}
function InspectorSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-slate-200/80 py-2.5 dark:border-white/10">
      <p className="mb-1.5 text-[9.5px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
        {title}
      </p>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[8.5px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      {children}
    </label>
  );
}
function NumberStepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  function update(nextValue: number) {
    onChange(
      Math.max(min, Math.min(max, Number.isFinite(nextValue) ? nextValue : min)),
    );
  }
  return (
    <div className="flex h-8 items-center overflow-hidden rounded-xl border border-slate-200/80 bg-white/60 dark:border-white/10 dark:bg-white/[0.04]">
      <button
        type="button"
        onClick={() => update(value - 1)}
        className="grid h-full w-7 place-items-center border-r border-slate-200/80 text-slate-500 transition hover:bg-slate-100/70 hover:text-slate-950 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(event) => update(Number(event.target.value))}
        className="h-full min-w-0 flex-1 bg-transparent text-center text-[12px] font-black text-slate-950 outline-none dark:text-white"
      />
      <button
        type="button"
        onClick={() => update(value + 1)}
        className="grid h-full w-7 place-items-center border-l border-slate-200/80 text-slate-500 transition hover:bg-slate-100/70 hover:text-slate-950 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
function ShapeSelector({
  value,
  onChange,
}: {
  value: TableShape;
  onChange: (shape: TableShape) => void;
}) {
  const shapes: Array<{
    value: TableShape;
    label: string;
    icon: ReactNode;
  }> = [
    { value: "round", label: "Round", icon: <Circle className="h-4 w-4" /> },
    { value: "square", label: "Square", icon: <Square className="h-4 w-4" /> },
    {
      value: "rectangle",
      label: "Rect",
      icon: <RectangleHorizontal className="h-4 w-4" />,
    },
  ];
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {shapes.map((shape) => {
        const active = value === shape.value;
        return (
          <button
            key={shape.value}
            type="button"
            onClick={() => onChange(shape.value)}
            className={[
              "grid h-9 place-items-center rounded-xl border transition",
              active
                ? "border-slate-400/70 bg-slate-100 text-slate-950 dark:border-white/22 dark:bg-white/[0.09] dark:text-white"
                : "border-slate-200/80 bg-white/55 text-slate-500 hover:bg-slate-100/70 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.035] dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
            ].join(" ")}
            aria-label={shape.label}
          >
            {shape.icon}
          </button>
        );
      })}
    </div>
  );
}

function PremiumSlider({
  value,
  min,
  max,
  step = 1,
  suffix = "",
  tone = "violet",
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  tone?: "violet" | "blue";
  onChange: (value: number) => void;
}) {
  const normalized = Math.max(min, Math.min(max, Math.round(Number(value) || min)));
  const percent = ((normalized - min) / Math.max(1, max - min)) * 100;
  const toneClass =
    tone === "blue"
      ? {
          value:
            "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-200",
          fill: "from-sky-500 to-cyan-400",
          dot: "bg-sky-500 shadow-[0_0_0_4px_rgba(14,165,233,0.16)]",
        }
      : {
          value:
            "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-400/10 dark:text-violet-200",
          fill: "from-violet-500 to-fuchsia-400",
          dot: "bg-violet-500 shadow-[0_0_0_4px_rgba(168,85,247,0.17)]",
        };
  function update(nextValue: number) {
    onChange(Math.max(min, Math.min(max, Math.round(Number(nextValue) || min))));
  }
  return (
    <div className="premium-layout-slider rounded-2xl border border-slate-200/80 bg-white/80 px-2.5 py-2 shadow-sm shadow-slate-900/[0.03] dark:border-white/10 dark:bg-white/[0.04] dark:shadow-none">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[8px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
          {min}{suffix}
        </span>
        <span
          className={[
            "inline-flex h-5 min-w-[42px] items-center justify-center rounded-full border px-2 text-[9px] font-black leading-none",
            toneClass.value,
          ].join(" ")}
        >
          {normalized}{suffix}
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-[22px_minmax(0,1fr)_22px] items-center gap-2">
        <button
          type="button"
          onClick={() => update(normalized - step)}
          className="grid h-[22px] w-[22px] place-items-center rounded-lg border border-slate-200 bg-white text-[12px] font-black leading-none text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/60 dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          -
        </button>
        <div className="relative h-5 min-w-0">
          <div className="absolute left-0 right-0 top-1/2 h-[6px] -translate-y-1/2 rounded-full bg-slate-200 dark:bg-white/[0.10]" />
          <div
            className={["absolute left-0 top-1/2 h-[6px] -translate-y-1/2 rounded-full bg-gradient-to-r", toneClass.fill].join(" ")}
            style={{ width: `${percent}%` }}
          />
          <span
            className={["pointer-events-none absolute top-1/2 z-10 h-[15px] w-[15px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white", toneClass.dot].join(" ")}
            style={{ left: `${percent}%` }}
          />
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={normalized}
            onChange={(event) => update(Number(event.target.value))}
            className="absolute inset-0 z-20 h-5 w-full cursor-pointer appearance-none bg-transparent opacity-0 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => update(normalized + step)}
          className="grid h-[22px] w-[22px] place-items-center rounded-lg border border-slate-200 bg-white text-[12px] font-black leading-none text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/60 dark:hover:bg-white/[0.1] dark:hover:text-white"
        >
          +
        </button>
      </div>
      <div className="mt-0.5 flex justify-between text-[7.5px] font-bold uppercase tracking-[0.1em] text-slate-400 dark:text-white/25">
        <span>{min}{suffix}</span>
        <span>{max}{suffix}</span>
      </div>
    </div>
  );
}function MetricBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex h-8 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/55 px-2.5 dark:border-white/10 dark:bg-white/[0.04]">
      <span className="text-[8.5px] font-black uppercase tracking-[0.15em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="min-w-0 truncate text-right text-[12px] font-black text-slate-950 dark:text-white">
        {value}
      </span>
    </div>
  );
}











