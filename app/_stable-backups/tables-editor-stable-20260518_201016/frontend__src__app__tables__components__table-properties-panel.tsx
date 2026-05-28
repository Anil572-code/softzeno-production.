"use client";
import {
  Circle,
  Minus,
  Plus,
  RectangleHorizontal,
  Square,
} from "lucide-react";
import { RestaurantTable, TableShape } from "./table-types";
type EditableTablePatch = Partial<
  Pick<RestaurantTable, "name" | "seats" | "shape" | "width" | "height">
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
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--muted)]">
          Properties
        </p>
        <div className="mt-4 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel-soft)] p-5 text-center">
          <p className="text-[13px] font-bold text-[var(--foreground)]">
            No table selected
          </p>
          <p className="mt-1 text-[12px] leading-5 text-[var(--muted)]">
            Select a table from the canvas to edit layout properties.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--muted)]">
        Properties
      </p>
      <div className="mt-4 space-y-4">
        <div>
          <h3 className="text-xl font-bold text-[var(--foreground)]">
            {table.name}
          </h3>
          <p className="mt-1 text-[12px] font-medium text-[var(--muted)]">
            {table.areaName}
          </p>
        </div>
        <Field label="Table Name">
          <input
            value={table.name}
            onChange={(event) =>
              onUpdate(table.id, { name: event.target.value })
            }
            maxLength={24}
            className="h-10 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 text-[13px] font-semibold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-purple-400/50 focus:bg-white dark:border-[var(--border)] dark:bg-[var(--panel-soft)] dark:text-[var(--foreground)] dark:placeholder:text-[var(--muted-soft)] dark:focus:bg-purple-500/5"
            placeholder="Table name"
          />
        </Field>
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Width">
            <NumberStepper
              value={table.width}
              min={8}
              max={100}
              onChange={(value) => onUpdate(table.id, { width: value })}
            />
          </Field>
          <Field label="Height">
            <NumberStepper
              value={table.height}
              min={8}
              max={100}
              onChange={(value) => onUpdate(table.id, { height: value })}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <ReadOnlyBox label="X" value={String(table.x)} />
          <ReadOnlyBox label="Y" value={String(table.y)} />
        </div>
        <ReadOnlyBox label="Status" value={table.status} danger />
        <div className="rounded-xl border border-red-400/20 bg-red-500/10 p-3">
          <p className="text-[12px] font-bold text-red-600 dark:text-red-300">
            Status is locked
          </p>
          <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">
            Layout editor never changes Free, Occupied, or Reserved status.
            Status comes from order lifecycle only.
          </p>
        </div>
        <div className="rounded-xl border border-purple-400/20 bg-purple-500/10 p-3">
          <p className="text-[12px] font-bold text-purple-600 dark:text-purple-300">
            Draft mode
          </p>
          <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">
            Name, seats, shape, size, and position are edited locally first.
            Backend save comes after validation.
          </p>
        </div>
      </div>
    </div>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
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
    onChange(Math.max(min, Math.min(max, nextValue)));
  }
  return (
    <div className="flex h-10 items-center overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/70 dark:border-[var(--border)] dark:bg-[var(--panel-soft)]">
      <button
        type="button"
        onClick={() => update(value - 1)}
        className="grid h-full w-10 place-items-center border-r border-[var(--border)] text-[var(--muted)] transition hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(event) => update(Number(event.target.value))}
        className="h-full min-w-0 flex-1 bg-transparent text-center text-[13px] font-bold text-[var(--foreground)] outline-none"
      />
      <button
        type="button"
        onClick={() => update(value + 1)}
        className="grid h-full w-10 place-items-center border-l border-[var(--border)] text-[var(--muted)] transition hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]"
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
    icon: React.ReactNode;
  }> = [
    {
      value: "round",
      label: "Round",
      icon: <Circle className="h-4 w-4" />,
    },
    {
      value: "square",
      label: "Square",
      icon: <Square className="h-4 w-4" />,
    },
    {
      value: "rectangle",
      label: "Rect",
      icon: <RectangleHorizontal className="h-4 w-4" />,
    },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {shapes.map((shape) => {
        const active = value === shape.value;
        return (
          <button
            key={shape.value}
            type="button"
            onClick={() => onChange(shape.value)}
            className={[
              "flex h-10 items-center justify-center gap-1.5 rounded-xl border text-[11px] font-bold transition",
              active
                ? "border-purple-400/40 bg-purple-500/12 text-purple-600 dark:text-purple-300"
                : "border-slate-200/90 bg-slate-50/70 text-slate-500 hover:bg-white hover:text-slate-950 dark:border-[var(--border)] dark:bg-[var(--panel-soft)] dark:text-[var(--muted)] dark:hover:bg-[var(--panel-hover)] dark:hover:text-[var(--foreground)]",
            ].join(" ")}
          >
            {shape.icon}
            {shape.label}
          </button>
        );
      })}
    </div>
  );
}
function ReadOnlyBox({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div
      className={[
        "rounded-xl border px-3 py-2",
        danger
          ? "border-red-400/20 bg-red-500/10"
          : "border-[var(--border)] bg-[var(--panel-soft)]",
      ].join(" ")}
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
        {label}
      </p>
      <p
        className={[
          "mt-1 text-[13px] font-bold",
          danger
            ? "text-red-600 dark:text-red-300"
            : "text-[var(--foreground)]",
        ].join(" ")}
      >
        {value}
      </p>
    </div>
  );
}


