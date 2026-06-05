"use client";
import {
  Edit3,
  Layers3,
  Plus,
  Ruler,
  Settings2,
  Trash2,
} from "lucide-react";
import { FormEvent, useMemo, useState } from "react";
import { api } from "../../../services/api";
import { AppModal } from "../../../components/ui/app-modal";
import { AreaGroup, FloorCanvasSize } from "./table-types";
function normalizeFloorCanvasSize(value: unknown): FloorCanvasSize {
  const allowed: FloorCanvasSize[] = ["standard", "wide", "square", "tall", "custom"];
  return allowed.includes(value as FloorCanvasSize)
    ? (value as FloorCanvasSize)
    : "standard";
}
type AreaManagerProps = {
  areas: AreaGroup[];
  activeAreaId: string;
  onAreaChange: (areaId: string) => void;
  onRefresh: () => Promise<void> | void;
};
type CanvasPreset = {
  label: string;
  description: string;
  width: number;
  height: number;
};
type CanvasPayload = {
  canvasSize: FloorCanvasSize;
  canvasWidth: number;
  canvasHeight: number;
};
const CANVAS_PRESETS: Record<Exclude<FloorCanvasSize, "custom">, CanvasPreset> = {
  standard: {
    label: "Standard",
    description: "Normal restaurant hall",
    width: 1200,
    height: 720,
  },
  wide: {
    label: "Wide Hall",
    description: "Long or banquet-style floor",
    width: 1440,
    height: 760,
  },
  square: {
    label: "Square",
    description: "Compact balanced floor",
    width: 900,
    height: 900,
  },
  tall: {
    label: "Tall",
    description: "Narrow vertical area",
    width: 900,
    height: 1200,
  },
};
const CANVAS_MIN_WIDTH = 600;
const CANVAS_MAX_WIDTH = 2000;
const CANVAS_MIN_HEIGHT = 500;
const CANVAS_MAX_HEIGHT = 1600;
function clampNumber(value: number, min: number, max: number) {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, value));
}
function getAreaCanvas(area?: AreaGroup | null): CanvasPayload {
  return {
    canvasSize: normalizeFloorCanvasSize(area?.canvasSize),
    canvasWidth: area?.canvasWidth || 1200,
    canvasHeight: area?.canvasHeight || 720,
  };
}
export function AreaManager({
  areas,
  activeAreaId,
  onAreaChange,
  onRefresh,
}: AreaManagerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [canvasSize, setCanvasSize] = useState<FloorCanvasSize>("standard");
  const [customWidth, setCustomWidth] = useState(1200);
  const [customHeight, setCustomHeight] = useState(720);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const selectedArea = areas.find((area) => area.id === activeAreaId) || null;
  const editingArea = useMemo(() => {
    if (!editingAreaId) return null;
    return areas.find((area) => area.id === editingAreaId) || null;
  }, [areas, editingAreaId]);
  const activeCanvasLabel = useMemo(() => {
    if (canvasSize === "custom") {
      return `Custom Â· ${customWidth}Ã—${customHeight}`;
    }
    const preset = CANVAS_PRESETS[canvasSize];
    return `${preset.label} Â· ${preset.width}Ã—${preset.height}`;
  }, [canvasSize, customHeight, customWidth]);
  function openManager() {
    setIsOpen(true);
    setError("");
    if (selectedArea) {
      startRename(selectedArea);
    } else {
      startCreate();
    }
  }
  function startCreate() {
    setEditingAreaId(null);
    setName("");
    setCanvasSize("standard");
    setCustomWidth(1200);
    setCustomHeight(720);
    setError("");
  }
  function startRename(area: AreaGroup) {
    const areaCanvas = getAreaCanvas(area);
    setEditingAreaId(area.id);
    setName(area.name);
    setCanvasSize(areaCanvas.canvasSize);
    setCustomWidth(areaCanvas.canvasWidth);
    setCustomHeight(areaCanvas.canvasHeight);
    setError("");
  }
  function applyPreset(nextSize: FloorCanvasSize) {
    setCanvasSize(nextSize);
    if (nextSize !== "custom") {
      const preset = CANVAS_PRESETS[nextSize];
      setCustomWidth(preset.width);
      setCustomHeight(preset.height);
    }
  }
  function buildCanvasPayload(): CanvasPayload {
    if (canvasSize === "custom") {
      const safeWidth = clampNumber(
        Math.round(customWidth),
        CANVAS_MIN_WIDTH,
        CANVAS_MAX_WIDTH,
      );
      const safeHeight = clampNumber(
        Math.round(customHeight),
        CANVAS_MIN_HEIGHT,
        CANVAS_MAX_HEIGHT,
      );
      return {
        canvasSize: "custom",
        canvasWidth: safeWidth,
        canvasHeight: safeHeight,
      };
    }
    const preset = CANVAS_PRESETS[canvasSize];
    return {
      canvasSize,
      canvasWidth: preset.width,
      canvasHeight: preset.height,
    };
  }
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError("Area name must be at least 2 characters.");
      return;
    }
    try {
      setIsSaving(true);
      setError("");
      const canvasPayload = buildCanvasPayload();
      if (editingArea) {
        await api.request(`/floor-areas/${editingArea.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: cleanName,
            ...canvasPayload,
          }),
        });
        await onRefresh();
        return;
      }
      const createdArea = await api.request<{ id: string; name: string }>(
        "/floor-areas",
        {
          method: "POST",
          body: JSON.stringify({
            name: cleanName,
          }),
        },
      );
      await api.request(`/floor-areas/${createdArea.id}`, {
        method: "PATCH",
        body: JSON.stringify(canvasPayload),
      });
      await onRefresh();
      onAreaChange(createdArea.id);
      startRename({
        id: createdArea.id,
        name: createdArea.name,
        tables: [],
        ...canvasPayload,
        layoutObjects: [],
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save area.");
    } finally {
      setIsSaving(false);
    }
  }
  async function deleteArea(area: AreaGroup) {
    if (area.tables.length > 0) {
      setError("Cannot delete an area that has tables.");
      return;
    }
    try {
      setIsSaving(true);
      setError("");
      await api.request(`/floor-areas/${area.id}`, {
        method: "DELETE",
      });
      const nextArea = areas.find((item) => item.id !== area.id);
      await onRefresh();
      if (activeAreaId === area.id) {
        onAreaChange(nextArea?.id || "all");
      }
      if (editingAreaId === area.id) {
        startCreate();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not delete area.");
    } finally {
      setIsSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={openManager}
        className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-purple-400/25 bg-purple-500/10 px-3 text-[12px] font-bold text-purple-600 transition hover:bg-purple-500/15 dark:text-purple-300"
      >
        <Settings2 className="h-3.5 w-3.5" />
        Areas
      </button>
      <AppModal
        open={isOpen}
        onClose={() => {
          if (!isSaving) setIsOpen(false);
        }}
        title="Manage Floor Areas"
        subtitle="Create areas, rename them, delete empty areas, and set their floor size."
        widthClassName="max-w-5xl"
      >
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/55">
                Floor Areas
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 text-[12px] font-bold text-emerald-300 transition hover:bg-emerald-500/16"
              >
                <Plus className="h-3.5 w-3.5" />
                New Area
              </button>
            </div>
            <div className="max-h-[470px] space-y-2 overflow-y-auto pr-1">
              {areas.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-[13px] font-semibold text-white/60">
                  No areas yet. Create your first floor area.
                </div>
              ) : (
                areas.map((area) => {
                  const isActive = activeAreaId === area.id;
                  const isEditing = editingAreaId === area.id;
                  const areaCanvas = getAreaCanvas(area);
                  const label =
                    areaCanvas.canvasSize === "custom"
                      ? "Custom"
                      : CANVAS_PRESETS[areaCanvas.canvasSize].label;
                  return (
                    <div
                      key={area.id}
                      className={[
                        "flex items-center justify-between gap-3 rounded-2xl border p-3 transition",
                        isEditing
                          ? "border-purple-400/35 bg-purple-500/12"
                          : isActive
                            ? "border-emerald-400/25 bg-emerald-500/10"
                            : "border-white/10 bg-white/[0.03] hover:bg-white/[0.05]",
                      ].join(" ")}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onAreaChange(area.id);
                          startRename(area);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-purple-400/20 bg-purple-500/10 text-purple-300">
                          <Layers3 className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-black text-white">
                            {area.name}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-white/45">
                            <span>
                              {area.tables.length} table
                              {area.tables.length === 1 ? "" : "s"}
                            </span>
                            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-white/50">
                              {label} Â· {areaCanvas.canvasWidth}Ã—
                              {areaCanvas.canvasHeight}
                            </span>
                          </span>
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startRename(area)}
                          className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 transition hover:bg-white/[0.08] hover:text-white"
                          title="Rename / edit area"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={area.tables.length > 0 || isSaving}
                          onClick={() => deleteArea(area)}
                          className="grid h-9 w-9 place-items-center rounded-xl border border-red-400/20 bg-red-500/10 text-red-300 transition hover:bg-red-500/16 disabled:cursor-not-allowed disabled:opacity-35"
                          title={
                            area.tables.length > 0
                              ? "Area with tables cannot be deleted"
                              : "Delete empty area"
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {error ? (
              <p className="rounded-2xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-[12px] font-semibold text-red-300">
                {error}
              </p>
            ) : null}
          </div>
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-white/10 bg-white/[0.035] p-4"
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/55">
              {editingArea ? "Edit Area" : "Create Area"}
            </p>
            <label className="mt-4 block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
                Area Name
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Rooftop, Garden, VIP..."
                className="h-12 w-full rounded-2xl border border-violet-500/30 bg-white/[0.04] px-4 text-[14px] font-semibold text-white outline-none transition placeholder:text-white/30 focus:border-violet-400/70 focus:ring-2 focus:ring-violet-500/20"
              />
            </label>
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
                  Floor Size
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-bold text-white/45">
                  <Ruler className="h-3 w-3" />
                  {activeCanvasLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(Object.entries(CANVAS_PRESETS) as Array<
                  [Exclude<FloorCanvasSize, "custom">, CanvasPreset]
                >).map(([key, preset]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={[
                      "rounded-2xl border p-3 text-left transition",
                      canvasSize === key
                        ? "border-purple-400/35 bg-purple-500/14"
                        : "border-white/10 bg-white/[0.03] hover:bg-white/[0.05]",
                    ].join(" ")}
                  >
                    <span className="block text-[12px] font-black text-white">
                      {preset.label}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] font-semibold text-white/40">
                      {preset.width}Ã—{preset.height}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCanvasSize("custom")}
                  className={[
                    "col-span-2 rounded-2xl border p-3 text-left transition",
                    canvasSize === "custom"
                      ? "border-purple-400/35 bg-purple-500/14"
                      : "border-white/10 bg-white/[0.03] hover:bg-white/[0.05]",
                  ].join(" ")}
                >
                  <span className="block text-[12px] font-black text-white">
                    Custom Size
                  </span>
                  <span className="mt-0.5 block text-[10.5px] font-semibold text-white/40">
                    Use your own floor width and height
                  </span>
                </button>
              </div>
              {canvasSize === "custom" ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label>
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-white/35">
                      Width
                    </span>
                    <input
                      type="number"
                      min={CANVAS_MIN_WIDTH}
                      max={CANVAS_MAX_WIDTH}
                      value={customWidth}
                      onChange={(event) =>
                        setCustomWidth(Number(event.target.value))
                      }
                      className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[13px] font-bold text-white outline-none focus:border-purple-400/45"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-white/35">
                      Height
                    </span>
                    <input
                      type="number"
                      min={CANVAS_MIN_HEIGHT}
                      max={CANVAS_MAX_HEIGHT}
                      value={customHeight}
                      onChange={(event) =>
                        setCustomHeight(Number(event.target.value))
                      }
                      className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[13px] font-bold text-white outline-none focus:border-purple-400/45"
                    />
                  </label>
                </div>
              ) : null}
            </div>
            <div className="mt-5 flex gap-2">
              {editingArea ? (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={startCreate}
                  className="h-11 flex-1 rounded-2xl border border-white/10 bg-white/[0.04] text-[12px] font-bold text-white/70 transition hover:bg-white/[0.08] disabled:opacity-60"
                >
                  New
                </button>
              ) : null}
              <button
                type="submit"
                disabled={isSaving}
                className="h-11 flex-1 rounded-2xl border border-emerald-400/30 bg-emerald-500/14 text-[12px] font-bold text-emerald-300 transition hover:bg-emerald-500/22 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving
                  ? "Saving..."
                  : editingArea
                    ? "Save Area"
                    : "Create Area"}
              </button>
            </div>
            <p className="mt-4 rounded-2xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-[11.5px] font-semibold leading-5 text-amber-100/80">
              Changing floor size keeps table positions as percentages, but the
              preview/editor shape will change.
            </p>
          </form>
        </div>
      </AppModal>
    </>
  );
}
