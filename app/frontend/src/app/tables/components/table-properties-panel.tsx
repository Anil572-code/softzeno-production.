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
  Pick<RestaurantTable, "name" | "seats" | "shape" | "width" | "height" | "rotation">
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
      <div className="mt-3 flex items-start justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-white/10">
        <div className="min-w-0">
          <h3
            className={[
              "truncate text-[20px] font-black leading-none tracking-tight",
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
              min={1}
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
        <Field label="Rotation">
          <NumberStepper
            value={Math.round(table.rotation || 0)}
            min={0}
            max={359}
            onChange={(value) => onUpdate(table.id, { rotation: value })}
          />
        </Field>
      </InspectorSection>
      <p className="border-b border-slate-200/80 py-3 text-[11px] font-semibold leading-5 text-slate-500 dark:border-white/10 dark:text-slate-400">
        Status is controlled by POS orders. Layout editor only changes table design.
      </p>
    </div>
  );
}
const inputClass =
  "h-10 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 text-[13px] font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30 dark:focus:border-white/20 dark:focus:bg-white/[0.07]";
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
    <section className="border-b border-slate-200/80 py-4 dark:border-white/10">
      <p className="mb-2.5 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
        {title}
      </p>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[9px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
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
    <div className="flex h-9 items-center overflow-hidden rounded-xl border border-slate-200/80 bg-white/60 dark:border-white/10 dark:bg-white/[0.04]">
      <button
        type="button"
        onClick={() => update(value - 1)}
        className="grid h-full w-8 place-items-center border-r border-slate-200/80 text-slate-500 transition hover:bg-slate-100/70 hover:text-slate-950 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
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
        className="grid h-full w-8 place-items-center border-l border-slate-200/80 text-slate-500 transition hover:bg-slate-100/70 hover:text-slate-950 dark:border-white/10 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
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
function MetricBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="h-9 rounded-xl border border-slate-200/80 bg-white/45 px-2.5 py-1.5 dark:border-white/10 dark:bg-white/[0.035]">
      <p className="text-[8.5px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 text-[12px] font-black leading-none text-slate-950 dark:text-white">
        {value}
      </p>
    </div>
  );
}
