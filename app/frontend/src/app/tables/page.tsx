"use client";
import {
  Armchair,
  Banknote,
  Bath,
  Bell,
  Building2,
  ChefHat,
  Cigarette,
  Circle,
  CircleDot,
  DoorOpen,
  Grid3X3,
  LayoutGrid,
  LogOut,
  Mic2,
  Music2,
  Package,
  RectangleHorizontal,
  ReceiptText,
  RefreshCcw,
  Speaker,
  Square,
  Star,
  Table2,
  TreePine,
  Users,
  Search,
  Wine,
  Wallet2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../services/api";
import { LayoutEditor } from "./components/layout-editor";
import { AreaManager } from "./components/area-manager";
import { TableVisual } from "./components/table-visual";
import { SearchableDropdown } from "../../components/ui/searchable-dropdown";
type ApiArea = {
  id: string;
  name: string;
};
type ApiFloorArea = {
  id: string;
  name: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  canvasSize?: "square" | "standard" | "wide" | "tall" | "custom";
  canvasWidth?: number;
  canvasHeight?: number;
  layoutObjects?: unknown[] | null;
  layouts?: Array<{
    id?: string;
    isActive?: boolean;
    canvasType?: "square" | "standard" | "wide" | "tall" | "custom";
    canvasWidth?: number;
    canvasHeight?: number;
    updatedAt?: string;
    layoutObjects?: unknown[] | null;
    layoutJson?: {
  zones?: unknown[];
  blocks?: unknown[];
  texts?: unknown[];
  lines?: unknown[];
  layoutObjects?: unknown[];
  tables?: unknown[];
} | null;
  }>;
  _count?: {
    tables?: number;
  };
};
type ApiTable = {
  id: string;
  areaId: string;
  name: string;
  capacity?: number;
  seats?: number;
  status: string;
  shape?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  labelFontSize?: number;
  area?: ApiArea | null;
};
type TableStatus = "Free" | "Occupied" | "Reserved";
type TableShape = "round" | "square" | "rectangle";
type ViewMode = "map" | "grid";
type RestaurantTable = {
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
type AreaGroup = {
  id: string;
  name: string;
  tables: RestaurantTable[];
  canvasSize?: "square" | "standard" | "wide" | "tall" | "custom";
  canvasWidth?: number;
  canvasHeight?: number;
  layoutObjects?: unknown[];
};
function normalizeStatus(status?: string): TableStatus {
  const value = String(status || "").toLowerCase();
  if (value === "occupied") return "Occupied";
  if (value === "reserved") return "Reserved";
  return "Free";
}
function normalizeShape(shape?: string): TableShape {
  const value = String(shape || "").toLowerCase();
  if (value === "rectangle") return "rectangle";
  if (value === "square") return "square";
  return "round";
}
function normalizeTables(payload: unknown): RestaurantTable[] {
  const rawTables = Array.isArray(payload)
    ? payload
    : typeof payload === "object" && payload !== null && "value" in payload
      ? (payload as { value?: unknown }).value
      : [];
  if (!Array.isArray(rawTables)) return [];
  return rawTables.map((table) => {
    const item = table as ApiTable & { rotation?: number; opacity?: number };
    return {
      id: item.id,
      areaId: item.areaId,
      areaName: item.area?.name || "Unassigned Area",
      name: item.name,
      seats: item.seats ?? item.capacity ?? 0,
      status: normalizeStatus(item.status),
      shape: normalizeShape(item.shape),
      x: Number(item.x || 0),
      y: Number(item.y || 0),
      width: Number(item.width || 12),
      height: Number(item.height || 12),
      rotation: Number(item.rotation ?? 0),
      opacity: Number(item.opacity ?? 100),
      labelFontSize: Number(item.labelFontSize ?? 16),
    };
  });
}
function parseLayoutJson(value: unknown): {
  zones?: unknown[];
  blocks?: unknown[];
  texts?: unknown[];
  lines?: unknown[];
  layoutObjects?: unknown[];
  tables?: unknown[];
} | null {
  if (!value) return null;

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  if (typeof value === "object") {
    return value as {
      zones?: unknown[];
      blocks?: unknown[];
      texts?: unknown[];
      lines?: unknown[];
      layoutObjects?: unknown[];
      tables?: unknown[];
    };
  }

  return null;
}
function getAreaLayoutObjects(area: ApiFloorArea): unknown[] {
  const activeLayout =
    area.layouts?.find((layout) => layout.isActive !== false) || area.layouts?.[0];

  const layoutJson = parseLayoutJson(activeLayout?.layoutJson);

  if (
    Array.isArray(layoutJson?.layoutObjects) &&
    layoutJson.layoutObjects.length > 0
  ) {
    return layoutJson.layoutObjects;
  }

  const legacyLayoutObjects = [
    ...normalizeLegacyLayoutItems(layoutJson?.zones || [], "zone", area),
    ...normalizeLegacyLayoutItems(layoutJson?.blocks || [], "block", area),
    ...normalizeLegacyLayoutItems(layoutJson?.texts || [], "text", area),
    ...normalizeLegacyLayoutItems(layoutJson?.lines || [], "line", area),
  ];

  if (legacyLayoutObjects.length > 0) {
    return legacyLayoutObjects;
  }

  if (
    Array.isArray(activeLayout?.layoutObjects) &&
    activeLayout.layoutObjects.length > 0
  ) {
    return activeLayout.layoutObjects;
  }

  if (Array.isArray(area.layoutObjects) && area.layoutObjects.length > 0) {
    return area.layoutObjects;
  }

  if (typeof window !== "undefined") {
    try {
      const savedItems = window.localStorage.getItem(
        `softzeno-layout-objects:${area.id}`,
      );

      const parsed = savedItems ? JSON.parse(savedItems) : [];

      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // local storage is optional fallback only
    }
  }

  return [];
}
function getAreaTableLabelFontSizes(area: ApiFloorArea): Record<string, number> {
  const activeLayout =
    area.layouts?.find((layout) => layout.isActive !== false) || area.layouts?.[0];
  const layoutJson = parseLayoutJson(activeLayout?.layoutJson);
  const savedTables = Array.isArray(layoutJson?.tables) ? layoutJson.tables : [];
  const entries = savedTables
    .filter((item): item is Record<string, unknown> => {
      return Boolean(item && typeof item === "object" && "id" in item);
    })
    .map((item) => {
      const tableId = String(item.id || "");
      const value = Number(item.labelFontSize);
      return [tableId, value] as const;
    })
    .filter(([tableId, value]) => {
      return Boolean(tableId) && Number.isFinite(value);
    })
    .map(([tableId, value]) => {
      return [tableId, clamp(Math.round(value), 7, 72)] as const;
    });
  return Object.fromEntries(entries);
}function getAreaCanvasConfig(area: ApiFloorArea) {
  const activeLayout =
    area.layouts?.find((layout) => layout.isActive !== false) || area.layouts?.[0];
  const rawSize = String(activeLayout?.canvasType || area.canvasSize || "standard");
  const canvasSize =
    rawSize === "square" ||
    rawSize === "standard" ||
    rawSize === "wide" ||
    rawSize === "tall" ||
    rawSize === "custom"
      ? rawSize
      : "standard";
  return {
    canvasSize,
    canvasWidth: Math.round(
      readNumberValue(activeLayout?.canvasWidth ?? area.canvasWidth, 1200),
    ),
    canvasHeight: Math.round(
      readNumberValue(activeLayout?.canvasHeight ?? area.canvasHeight, 720),
    ),
  };
}
function normalizeLegacyLayoutItems(
  items: unknown[],
  type: "zone" | "block" | "text" | "line",
  area: ApiFloorArea,
): unknown[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item, index) => {
      const raw = item as Record<string, unknown>;
      const id = String(raw.id || `${type}-legacy-${area.id}-${index}`);
      if (type === "zone") {
        return {
          ...raw,
          id,
          type: "zone",
          areaId: area.id,
          name: String(raw.name || raw.label || "Zone"),
          color: raw.color || "blue",
          opacity: raw.opacity ?? 35,
          showLabel: raw.showLabel ?? false,
        };
      }
      if (type === "text") {
        return {
          ...raw,
          id,
          type: "text",
          areaId: area.id,
          text: String(raw.text || raw.label || "Label"),
          color: raw.color || "slate",
          opacity: raw.opacity ?? 100,
        };
      }
      if (type === "line") {
        return {
          ...raw,
          id,
          type: "line",
          areaId: area.id,
          label: String(raw.label || "Line"),
          color: raw.color || "slate",
          thickness: raw.thickness ?? 3,
          style: raw.style || "solid",
        };
      }
      const kind = String(raw.kind || raw.blockType || raw.icon || "custom").toLowerCase();
      return {
        ...raw,
        id,
        type: "block",
        areaId: area.id,
        label: String(raw.label || raw.name || "Item"),
        blockType: raw.blockType || kind,
        icon: raw.icon || kind,
        color: raw.color || "orange",
        opacity: raw.opacity ?? 100,
        showLabel: raw.showLabel ?? true,
      };
    });
}




function getStatusMeta(status: TableStatus) {
  if (status === "Occupied") {
    return {
      label: "Occupied",
      chip:
        "border-rose-400/55 bg-rose-500/16 text-rose-700 dark:border-rose-300/40 dark:bg-rose-400/18 dark:text-rose-100",
      dot: "bg-rose-400",
      border: "border-rose-400/55",
      bg: "bg-rose-500/16",
      text: "text-rose-700 dark:text-rose-100",
      surface:
        "border-rose-400/45 bg-[linear-gradient(135deg,rgba(244,63,94,0.22),rgba(190,18,60,0.10))] shadow-[0_0_0_1px_rgba(244,63,94,0.10),0_18px_55px_rgba(244,63,94,0.10)] dark:border-rose-400/35 dark:bg-[linear-gradient(135deg,rgba(244,63,94,0.20),rgba(76,5,25,0.30))]",
      icon:
        "border-rose-400/55 bg-rose-500/18 text-rose-700 dark:border-rose-300/35 dark:bg-rose-400/18 dark:text-rose-100",
    };
  }
  if (status === "Reserved") {
    return {
      label: "Reserved",
      chip:
        "border-amber-400/55 bg-amber-500/18 text-amber-700 dark:border-amber-300/40 dark:bg-amber-400/18 dark:text-amber-100",
      dot: "bg-amber-400",
      border: "border-amber-400/55",
      bg: "bg-amber-500/18",
      text: "text-amber-700 dark:text-amber-100",
      surface:
        "border-amber-400/45 bg-[linear-gradient(135deg,rgba(245,158,11,0.24),rgba(180,83,9,0.10))] shadow-[0_0_0_1px_rgba(245,158,11,0.10),0_18px_55px_rgba(245,158,11,0.10)] dark:border-amber-400/35 dark:bg-[linear-gradient(135deg,rgba(245,158,11,0.20),rgba(69,42,6,0.32))]",
      icon:
        "border-amber-400/55 bg-amber-500/18 text-amber-700 dark:border-amber-300/35 dark:bg-amber-400/18 dark:text-amber-100",
    };
  }
  return {
    label: "Free",
    chip:
      "border-emerald-400/55 bg-emerald-500/16 text-emerald-700 dark:border-emerald-300/40 dark:bg-emerald-400/18 dark:text-emerald-100",
    dot: "bg-emerald-400",
    border: "border-emerald-400/55",
    bg: "bg-emerald-500/16",
    text: "text-emerald-700 dark:text-emerald-100",
    surface:
      "border-emerald-400/45 bg-[linear-gradient(135deg,rgba(16,185,129,0.22),rgba(5,150,105,0.10))] shadow-[0_0_0_1px_rgba(16,185,129,0.10),0_18px_55px_rgba(16,185,129,0.10)] dark:border-emerald-400/35 dark:bg-[linear-gradient(135deg,rgba(16,185,129,0.20),rgba(3,72,60,0.32))]",
    icon:
      "border-emerald-400/55 bg-emerald-500/18 text-emerald-700 dark:border-emerald-300/35 dark:bg-emerald-400/18 dark:text-emerald-100",
  };
}
function ShapeIcon({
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
export default function TablesPage() {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [areas, setAreas] = useState<ApiFloorArea[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [activeAreaId, setActiveAreaId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | TableStatus>("all");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("map");
  const [isLoading, setIsLoading] = useState(true);
  const [isLayoutEditorOpen, setIsLayoutEditorOpen] = useState(false);
  const [isLayoutChoiceOpen, setIsLayoutChoiceOpen] = useState(false);
  const [isTableEditOpen, setIsTableEditOpen] = useState(false);
  const [error, setError] = useState("");
  async function loadTables() {
    try {
      setIsLoading(true);
      setError("");
      const [tablesPayload, areasPayload] = await Promise.all([
        api.request<unknown>("/tables", {
          method: "GET",
        }),
        api.request<unknown>("/floor-areas", {
          method: "GET",
        }),
      ]);
      const normalized = normalizeTables(tablesPayload);
      const normalizedAreas = Array.isArray(areasPayload)
        ? (areasPayload as ApiFloorArea[])
        : typeof areasPayload === "object" &&
            areasPayload !== null &&
            Array.isArray((areasPayload as { value?: unknown }).value)
          ? ((areasPayload as { value: ApiFloorArea[] }).value)
          : [];
      setTables(normalized);
      setAreas(normalizedAreas);
      if (!selectedTableId && normalized.length > 0) {
        setSelectedTableId(normalized[0].id);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to load tables right now";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }
  useEffect(() => {
    loadTables();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    function handleTablesLayoutSaved() {
      loadTables();
    }
    window.addEventListener("softzeno:tables-layout-saved", handleTablesLayoutSaved);
    return () => {
      window.removeEventListener("softzeno:tables-layout-saved", handleTablesLayoutSaved);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const areaGroups = useMemo<AreaGroup[]>(() => {
    const map = new Map<string, AreaGroup>();
    for (const area of areas) {
      if (area.isActive === false) continue;
      const canvas = getAreaCanvasConfig(area);
      map.set(area.id, {
        id: area.id,
        name: area.name,
        tables: [],
        canvasSize: canvas.canvasSize as NonNullable<AreaGroup["canvasSize"]>,
        canvasWidth: canvas.canvasWidth,
        canvasHeight: canvas.canvasHeight,
        layoutObjects: getAreaLayoutObjects(area),
      });
    }
    const labelFontSizesByArea = new Map<string, Record<string, number>>();
    for (const area of areas) {
      labelFontSizesByArea.set(area.id, getAreaTableLabelFontSizes(area));
    }
    for (const table of tables) {
      if (!map.has(table.areaId)) {
        map.set(table.areaId, {
          id: table.areaId,
          name: table.areaName,
          tables: [],
          canvasSize: "standard",
          canvasWidth: 1200,
          canvasHeight: 720,
          layoutObjects: [],
        });
      }
      const savedLabelSizes = labelFontSizesByArea.get(table.areaId) || {};
      const mergedTable = {
        ...table,
        labelFontSize: savedLabelSizes[table.id] ?? table.labelFontSize,
      };
      map.get(table.areaId)?.tables.push(mergedTable);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [areas, tables]);
  const firstAreaId = areaGroups[0]?.id || "all";
  useEffect(() => {
    if (viewMode === "map" && activeAreaId === "all" && firstAreaId !== "all") {
      setActiveAreaId(firstAreaId);
    }
  }, [activeAreaId, firstAreaId, viewMode]);
  const areaOptions = useMemo(() => {
    const realAreaOptions = areaGroups.map((area) => ({
      value: area.id,
      label: area.name,
      description: `${area.tables.length} table${area.tables.length === 1 ? "" : "s"}`,
      count: area.tables.length,
      icon: <Building2 className="h-3.5 w-3.5" />,
    }));
    if (viewMode === "map") {
      return realAreaOptions;
    }
    return [
      {
        value: "all",
        label: "All Areas",
        description: "Show tables from every floor",
        count: tables.length,
        icon: <Building2 className="h-3.5 w-3.5" />,
      },
      ...realAreaOptions,
    ];
  }, [areaGroups, tables.length, viewMode]);
  const filteredTables = useMemo(() => {
    const search = query.trim().toLowerCase();
    return tables.filter((table) => {
      const matchesArea =
        activeAreaId === "all" || table.areaId === activeAreaId;
      const matchesStatus =
        statusFilter === "all" || table.status === statusFilter;
      const matchesQuery =
        !search ||
        table.name.toLowerCase().includes(search) ||
        table.areaName.toLowerCase().includes(search) ||
        table.status.toLowerCase().includes(search) ||
        table.shape.toLowerCase().includes(search);
      return matchesArea && matchesStatus && matchesQuery;
    });
  }, [activeAreaId, query, statusFilter, tables]);
  const canShowFloorMap = viewMode === "map" && activeAreaId !== "all";
  const currentAreaName =
    activeAreaId === "all"
      ? "All Areas"
      : areaGroups.find((area) => area.id === activeAreaId)?.name ||
        "Selected Area";
  const selectedTable =
    filteredTables.find((table) => table.id === selectedTableId) ||
    filteredTables[0] ||
    null;
  useEffect(() => {
    const currentSelectionStillVisible =
      selectedTableId &&
      filteredTables.some((table) => table.id === selectedTableId);
    if (filteredTables.length === 0) {
      setSelectedTableId(null);
      return;
    }
    if (!currentSelectionStillVisible) {
      setSelectedTableId(filteredTables[0].id);
    }
  }, [filteredTables, selectedTableId]);
  const editorArea =
    activeAreaId === "all"
      ? null
      : areaGroups.find((area) => area.id === activeAreaId) || null;
  const stats = useMemo(() => {
    return {
      total: tables.length,
      free: tables.filter((table) => table.status === "Free").length,
      occupied: tables.filter((table) => table.status === "Occupied").length,
      reserved: tables.filter((table) => table.status === "Reserved").length,
    };
  }, [tables]);
  return (
    <div className="space-y-3 px-1 pt-2">
      <section className="flex flex-col gap-2 px-1 pt-1 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[24px] font-black tracking-tight text-[var(--foreground)]">
            Table Management
          </h1>
          <p className="mt-1 text-[12px] font-semibold text-[var(--muted)]">
            Preview floor layout, monitor table status, and open POS when ready.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadTables}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 text-[12px] font-black text-[var(--foreground)] transition hover:-translate-y-0.5 hover:border-sky-400/30 hover:bg-sky-500/10"
          >
            <RefreshCcw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              window.location.href = "/pos";
            }}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500 px-4 text-[12px] font-black text-white shadow-none transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300/60 hover:bg-emerald-400 active:translate-y-0 active:scale-[0.98] dark:border-emerald-400/30 dark:bg-emerald-500/85 dark:hover:bg-emerald-400"
          >
            <span className="grid h-6 w-6 place-items-center rounded-lg border border-white/20 bg-white/10">
              <span className="h-2 w-3 rounded-[3px] border border-white/90" />
            </span>
            <span className="whitespace-nowrap">Open POS / Billing</span>
          </button>
        </div>
      </section>
      <section className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total"
          value={String(stats.total)}
          icon={<Grid3X3 className="h-4 w-4" />}
          tone="blue"
          active={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        />
        <StatCard
          title="Free"
          value={String(stats.free)}
          icon={<Circle className="h-4 w-4" />}
          tone="green"
          active={statusFilter === "Free"}
          onClick={() => setStatusFilter("Free")}
        />
        <StatCard
          title="Occupied"
          value={String(stats.occupied)}
          icon={<Armchair className="h-4 w-4" />}
          tone="red"
          active={statusFilter === "Occupied"}
          onClick={() => setStatusFilter("Occupied")}
        />
        <StatCard
          title="Reserved"
          value={String(stats.reserved)}
          icon={<Users className="h-4 w-4" />}
          tone="amber"
          active={statusFilter === "Reserved"}
          onClick={() => setStatusFilter("Reserved")}
        />
      </section>
      <section className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_280px] 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-2">
          <div className="flex flex-col gap-2 px-1 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0">
              <h2 className="text-[17px] font-black tracking-tight text-[var(--foreground)]">
                {viewMode === "map" ? "Floor Map Preview" : "Tables View"}
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-bold text-[var(--muted)]">
                {viewMode === "map"
                  ? currentAreaName + " ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· " + (editorArea?.canvasSize || "standard") + " ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· " + (editorArea?.canvasWidth || 1200) + "ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â" + (editorArea?.canvasHeight || 720)
                  : "Quickly select tables from the current filter."}
              </p>
            </div>
            <div className="flex flex-1 flex-wrap items-center justify-start gap-2 xl:justify-end">
              <div className="min-w-[210px] flex-1 xl:max-w-[330px]">
                <SearchableDropdown
                  value={activeAreaId}
                  options={areaOptions}
                  onChange={setActiveAreaId}
                  placeholder="Select area"
                  searchPlaceholder="Search area..."
                  emptyText="No areas found"
                />
              </div>
              <AreaManager
                areas={areaGroups}
                activeAreaId={activeAreaId}
                onAreaChange={setActiveAreaId}
                onRefresh={loadTables}
              />
              <div className="inline-flex rounded-2xl border border-slate-200/80 bg-slate-100/90 p-1 shadow-sm shadow-slate-900/[0.04] dark:border-white/10 dark:bg-white/[0.045] dark:shadow-inner dark:shadow-black/20">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode("map");
                    if (activeAreaId === "all" && firstAreaId !== "all") {
                      setActiveAreaId(firstAreaId);
                    }
                  }}
                  className={[
                    "min-w-[72px] rounded-xl px-3 py-2 text-[12px] font-black transition",
                    viewMode === "map"
                      ? "bg-[linear-gradient(135deg,#a855f7,#6366f1)] text-white shadow-[0_12px_34px_rgba(124,58,237,0.32)]"
                      : "text-slate-600 hover:bg-white/80 hover:text-slate-950 dark:text-white/50 dark:hover:bg-white/[0.07] dark:hover:text-white",
                  ].join(" ")}
                >
                  Map
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={[
                    "min-w-[72px] rounded-xl px-3 py-2 text-[12px] font-black transition",
                    viewMode === "grid"
                      ? "bg-[linear-gradient(135deg,#0ea5e9,#2563eb)] text-white shadow-[0_12px_34px_rgba(14,165,233,0.28)]"
                      : "text-slate-600 hover:bg-white/80 hover:text-slate-950 dark:text-white/50 dark:hover:bg-white/[0.07] dark:hover:text-white",
                  ].join(" ")}
                >
                  Tables
                </button>
              </div>
              <button
                type="button"
                disabled={activeAreaId === "all"}
                onClick={() => setIsLayoutChoiceOpen(true)}
                className={[
                  "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-black transition",
                  activeAreaId === "all"
                    ? "cursor-not-allowed border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] opacity-70"
                    : "border-purple-400/30 bg-purple-500/10 text-purple-600 hover:-translate-y-0.5 hover:bg-purple-500/15 dark:text-purple-200",
                ].join(" ")}
              >
                <LayoutGrid className="h-4 w-4" />
                Manage Layout
              </button>
            </div>
          </div>
          <div className="sz-glass rounded-[24px] p-3">
            {isLoading ? (
              <EmptyState
                title="Loading tables..."
                description="Please wait while the table map is loaded from backend."
              />
            ) : error ? (
              <EmptyState title="Unable to load tables" description={error} />
            ) : filteredTables.length === 0 ? (
              <EmptyState
                title="No tables found"
                description="Create tables from backend or table setup flow before POS mapping."
              />
            ) : viewMode === "map" && !canShowFloorMap ? (
              <EmptyState
                title="Select one area to view floor map"
                description="Floor map view can only show one area at a time because tables from different floors may overlap. Use Tables view to see all areas together."
              />
            ) : viewMode === "map" ? (
              <FloorMap
  tables={filteredTables}
  selectedTableId={selectedTable?.id || null}
  onSelect={setSelectedTableId}
  area={editorArea}
  areaName={currentAreaName}
  query={query}
  onQueryChange={setQuery}
/>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {filteredTables.map((table) => (
                  <TableCard
                    key={table.id}
                    table={table}
                    isSelected={selectedTable?.id === table.id}
                    onClick={() => setSelectedTableId(table.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
        <aside className="space-y-3 xl:sticky xl:top-4 xl:w-[280px] 2xl:w-[300px] xl:justify-self-end">
          <SelectedTablePanel table={selectedTable} onEdit={() => setIsTableEditOpen(true)} />
          <div className="sz-glass rounded-2xl p-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-purple-500 dark:text-purple-300" />
              <h2 className="text-[14px] font-black text-[var(--foreground)]">
                Floor Areas
              </h2>
            </div>
            <div className="mt-3 space-y-2">
              {areaGroups.length === 0 ? (
                <p className="text-[12px] text-[var(--muted)]">No areas loaded.</p>
              ) : (
                areaGroups.map((area) => (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => setActiveAreaId(area.id)}
                    className={[
                      "flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition",
                      activeAreaId === area.id
                        ? "border-purple-400/30 bg-purple-500/10"
                        : "border-[var(--border)] bg-[var(--panel-soft)] hover:border-purple-400/20",
                    ].join(" ")}
                  >
                    <span className="text-[12px] font-black text-[var(--foreground)]">
                      {area.name}
                    </span>
                    <span className="text-right text-[11px] text-[var(--muted)]">
                      {area.tables.length} tables
                      <span className="block text-[10px] opacity-70">
                        {area.canvasSize || "standard"}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </aside>
      </section>
      <LayoutChoiceModal
        isOpen={isLayoutChoiceOpen}
        onClose={() => setIsLayoutChoiceOpen(false)}
        onOpenLayout={() => {
          setIsLayoutChoiceOpen(false);
          setIsLayoutEditorOpen(true);
        }}
        onOpenPos={() => {
          window.location.href = "/pos";
        }}
      />
      <TableEditModal
        table={selectedTable}
        isOpen={isTableEditOpen}
        onClose={() => setIsTableEditOpen(false)}
        onSaved={loadTables}
      />
      <LayoutEditor
        isOpen={isLayoutEditorOpen}
        area={editorArea}
        selectedTableId={selectedTable?.id || null}
        onClose={() => setIsLayoutEditorOpen(false)}
        onSelectTable={setSelectedTableId}
      />
    </div>
  );
}


type PreviewLayoutObjectItem = {
  id: string;
  type: "zone" | "block" | "text" | "line";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  color: string;
  label: string;
  fontSize: number;
  fontWeight: "medium" | "bold" | "black";
  align: "left" | "center" | "right";
  background: boolean;
  icon: string;
  blockType: string;
  showLabel: boolean;
  thickness: number;
  style: "solid" | "dashed" | "dotted";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};
function readNumberValue(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}
function normalizePreviewLayoutObjects(items: unknown[]): PreviewLayoutObjectItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is Record<string, unknown> => {
      return Boolean(item && typeof item === "object");
    })
    .map((item, index) => {
      const rawType = String(item.type || "block").toLowerCase();
      const type =
        rawType === "zone" ||
        rawType === "text" ||
        rawType === "line" ||
        rawType === "block"
          ? rawType
          : "block";
      const defaultSize = {
        zone: { width: 24, height: 18 },
        block: { width: 8, height: 8 },
        text: { width: 14, height: 7 },
        line: { width: 18, height: 1 },
      }[type];
      const label = String(
        type === "zone"
          ? item.name || item.label || "Zone"
          : type === "text"
            ? item.text || item.label || "Label"
            : item.label || item.name || item.blockType || item.icon || "Item",
      );
      const fontWeight =
        item.fontWeight === "medium" ||
        item.fontWeight === "bold" ||
        item.fontWeight === "black"
          ? item.fontWeight
          : "bold";
      const align =
        item.align === "left" || item.align === "center" || item.align === "right"
          ? item.align
          : "center";
      const style =
        item.style === "dashed" || item.style === "dotted" || item.style === "solid"
          ? item.style
          : "solid";
      const x1 = clamp(readNumberValue(item.x1, readNumberValue(item.x, 0)), -25, 125);
      const y1 = clamp(readNumberValue(item.y1, readNumberValue(item.y, 0)), -25, 125);
      const x2 = clamp(readNumberValue(item.x2, x1 + defaultSize.width), -25, 125);
      const y2 = clamp(readNumberValue(item.y2, y1), -25, 125);
      return {
        id: String(item.id || `preview-object-${index}`),
        type,
        x: clamp(readNumberValue(item.x, x1), -25, 125),
        y: clamp(readNumberValue(item.y, y1), -25, 125),
        width: clamp(readNumberValue(item.width, defaultSize.width), 1, 140),
        height: clamp(readNumberValue(item.height, defaultSize.height), 0.4, 140),
        rotation: readNumberValue(item.rotation, 0),
        opacity: clamp(readNumberValue(item.opacity, type === "zone" ? 50 : 100), 0, 100),
        color: String(item.color || (type === "zone" ? "blue" : "slate")).toLowerCase(),
        label,
        fontSize: clamp(readNumberValue(item.fontSize, type === "text" ? 18 : 10), 8, 160),
        fontWeight,
        align,
        background: item.background === true,
        icon: String(item.icon || item.blockType || label || "custom").toLowerCase(),
        blockType: String(item.blockType || item.icon || "custom").toLowerCase(),
        showLabel: item.showLabel !== false,
        thickness: clamp(readNumberValue(item.thickness, 3), 1, 18),
        style,
        x1,
        y1,
        x2,
        y2,
      };
    });
}
function normalizePreviewIconKey(icon?: string) {
  const value = String(icon || "custom").trim().toLowerCase();
  if (!value) return "custom";
  if (["cash", "cashier", "money", "billing", "counter"].includes(value)) return "cash";
  if (["kitchen", "chef", "food"].includes(value)) return "kitchen";
  if (["bar", "wine", "drink"].includes(value)) return "bar";
  if (["service", "bell", "waiter"].includes(value)) return "service";
  if (["entrance", "entry", "door"].includes(value)) return "entrance";
  if (["exit", "logout"].includes(value)) return "exit";
  if (["washroom", "toilet", "bath"].includes(value)) return "washroom";
  if (["plant", "tree", "leaf"].includes(value)) return "plant";
  if (["pillar", "column"].includes(value)) return "pillar";
  if (["dj", "music"].includes(value)) return "dj";
  if (["stage", "mic"].includes(value)) return "stage";
  if (["speaker", "sound"].includes(value)) return "speaker";
  if (["sofa", "seat", "lounge"].includes(value)) return "sofa";
  if (["receipt", "bill"].includes(value)) return "receipt";
  if (["smoking", "cigarette"].includes(value)) return "smoking";
  return value;
}
function getPreviewBlockIcon(icon: string, className = "h-full w-full", strokeWidth = 2.25) {
  const key = normalizePreviewIconKey(icon);
  const iconProps = { className, strokeWidth };
  if (key === "cash") return <Banknote {...iconProps} />;
  if (key === "kitchen") return <ChefHat {...iconProps} />;
  if (key === "bar") return <Wine {...iconProps} />;
  if (key === "service") return <Bell {...iconProps} />;
  if (key === "entrance") return <DoorOpen {...iconProps} />;
  if (key === "exit") return <LogOut {...iconProps} />;
  if (key === "washroom") return <Bath {...iconProps} />;
  if (key === "plant") return <TreePine {...iconProps} />;
  if (key === "pillar") return <CircleDot {...iconProps} />;
  if (key === "dj") return <Music2 {...iconProps} />;
  if (key === "stage") return <Mic2 {...iconProps} />;
  if (key === "speaker") return <Speaker {...iconProps} />;
  if (key === "sofa") return <Armchair {...iconProps} />;
  if (key === "receipt") return <ReceiptText {...iconProps} />;
  if (key === "smoking") return <Cigarette {...iconProps} />;
  return <Star {...iconProps} />;
}
function getPreviewTextColorClass(color: string) {
  if (color === "violet" || color === "purple" || color === "indigo") return "text-violet-700 dark:text-violet-200";
  if (color === "amber" || color === "yellow") return "text-amber-700 dark:text-amber-200";
  if (color === "emerald" || color === "green") return "text-emerald-700 dark:text-emerald-200";
  if (color === "red" || color === "rose" || color === "pink") return "text-red-700 dark:text-red-200";
  if (color === "sky" || color === "blue" || color === "cyan") return "text-sky-700 dark:text-sky-200";
  if (color === "orange") return "text-orange-700 dark:text-orange-200";
  return "text-slate-700 dark:text-slate-100";
}
function getPreviewIconColorClass(color: string) {
  if (color === "violet" || color === "purple" || color === "indigo") return "text-violet-600 dark:text-violet-300";
  if (color === "amber" || color === "yellow") return "text-amber-600 dark:text-amber-300";
  if (color === "emerald" || color === "green") return "text-emerald-600 dark:text-emerald-300";
  if (color === "red" || color === "rose" || color === "pink") return "text-red-600 dark:text-red-300";
  if (color === "sky" || color === "blue" || color === "cyan") return "text-sky-600 dark:text-sky-300";
  if (color === "orange") return "text-orange-600 dark:text-orange-300";
  return "text-slate-600 dark:text-white/70";
}
function getPreviewTextBackgroundClass(color: string) {
  if (color === "violet" || color === "purple" || color === "indigo") return "border-violet-200 bg-violet-50/90 dark:border-violet-400/20 dark:bg-violet-500/10";
  if (color === "amber" || color === "yellow") return "border-amber-200 bg-amber-50/90 dark:border-amber-400/20 dark:bg-amber-500/10";
  if (color === "emerald" || color === "green") return "border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/20 dark:bg-emerald-500/10";
  if (color === "red" || color === "rose" || color === "pink") return "border-red-200 bg-red-50/90 dark:border-red-400/20 dark:bg-red-500/10";
  if (color === "sky" || color === "blue" || color === "cyan") return "border-sky-200 bg-sky-50/90 dark:border-sky-400/20 dark:bg-sky-500/10";
  if (color === "orange") return "border-orange-200 bg-orange-50/90 dark:border-orange-400/20 dark:bg-orange-500/10";
  return "border-slate-200 bg-white/80 dark:border-white/12 dark:bg-black/35";
}
function getPreviewBlockClass(color: string) {
  if (color === "emerald" || color === "green") return "border-emerald-300 bg-emerald-50/90 text-emerald-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-emerald-400/35 dark:bg-emerald-500/10 dark:text-emerald-100 dark:shadow-none";
  if (color === "sky" || color === "blue" || color === "cyan") return "border-sky-300 bg-sky-50/90 text-sky-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-sky-400/35 dark:bg-sky-500/10 dark:text-sky-100 dark:shadow-none";
  if (color === "amber" || color === "yellow") return "border-amber-300 bg-amber-50/90 text-amber-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-amber-400/35 dark:bg-amber-500/10 dark:text-amber-100 dark:shadow-none";
  if (color === "orange") return "border-orange-300 bg-orange-50/90 text-orange-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-orange-400/35 dark:bg-orange-500/10 dark:text-orange-100 dark:shadow-none";
  if (color === "red" || color === "rose" || color === "pink") return "border-red-300 bg-red-50/90 text-red-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-red-400/35 dark:bg-red-500/10 dark:text-red-100 dark:shadow-none";
  if (color === "violet" || color === "purple" || color === "indigo") return "border-violet-300 bg-violet-50/90 text-violet-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-violet-400/35 dark:bg-violet-500/10 dark:text-violet-100 dark:shadow-none";
  return "border-slate-300 bg-slate-50/90 text-slate-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-white/15 dark:bg-white/[0.08] dark:text-white/75 dark:shadow-none";
}
function getPreviewZoneClass(color: string) {
  if (color === "orange") return "border-orange-300 text-orange-700 dark:border-orange-400/60 dark:text-orange-100";
  if (color === "violet" || color === "purple" || color === "indigo") return "border-violet-300 text-violet-700 dark:border-violet-400/60 dark:text-violet-100";
  if (color === "green" || color === "emerald") return "border-emerald-300 text-emerald-700 dark:border-emerald-400/60 dark:text-emerald-100";
  if (color === "amber" || color === "yellow") return "border-amber-300 text-amber-700 dark:border-amber-400/60 dark:text-amber-100";
  if (color === "sky" || color === "blue" || color === "cyan") return "border-sky-300 text-sky-700 dark:border-sky-400/60 dark:text-sky-100";
  if (color === "red" || color === "rose" || color === "pink") return "border-red-300 text-red-700 dark:border-red-400/60 dark:text-red-100";
  return "border-slate-300 text-slate-700 dark:border-white/25 dark:text-white/85";
}
function getPreviewItemFillColor(color: string, opacity: number) {
  const alpha = clamp(opacity, 0, 100) / 100;
  if (color === "violet" || color === "purple" || color === "indigo") return `rgba(139,92,246,${alpha * 0.32})`;
  if (color === "amber" || color === "yellow") return `rgba(245,158,11,${alpha * 0.32})`;
  if (color === "emerald" || color === "green") return `rgba(16,185,129,${alpha * 0.32})`;
  if (color === "red" || color === "rose" || color === "pink") return `rgba(239,68,68,${alpha * 0.32})`;
  if (color === "sky" || color === "blue" || color === "cyan") return `rgba(14,165,233,${alpha * 0.32})`;
  if (color === "orange") return `rgba(249,115,22,${alpha * 0.32})`;
  return `rgba(100,116,139,${alpha * 0.28})`;
}
function getPreviewColorHex(color: string) {
  if (color === "violet" || color === "purple" || color === "indigo") return "#8b5cf6";
  if (color === "amber" || color === "yellow") return "#f59e0b";
  if (color === "emerald") return "#10b981";
  if (color === "green") return "#22c55e";
  if (color === "sky" || color === "cyan") return "#0ea5e9";
  if (color === "blue") return "#3b82f6";
  if (color === "red" || color === "rose" || color === "pink") return "#ef4444";
  if (color === "orange") return "#f97316";
  return "#64748b";
}
function getPreviewLineDashArray(style: PreviewLayoutObjectItem["style"], thickness: number) {
  if (style === "dashed") return `${thickness * 3} ${thickness * 2}`;
  if (style === "dotted") return `1 ${thickness * 2}`;
  return undefined;
}
function getPreviewTextWeightClass(weight: PreviewLayoutObjectItem["fontWeight"]) {
  if (weight === "black") return "font-black";
  if (weight === "bold") return "font-bold";
  return "font-medium";
}
function getPreviewObjectOpacity(item: PreviewLayoutObjectItem) {
  if (item.type === "zone") return 1;
  return Math.max(0.02, Math.min(1, item.opacity / 100));
}
function getPreviewObjectFontSize(
  item: PreviewLayoutObjectItem,
  canvasWidthPx = 1200,
  canvasHeightPx = 720,
) {
  const objectWidthPx = Math.max(1, (canvasWidthPx * Number(item.width || 8)) / 100);
  const objectHeightPx = Math.max(1, (canvasHeightPx * Number(item.height || 8)) / 100);
  const labelLength = Math.max(1, String(item.label || "").length);
  if (item.type === "text") {
    const manualSize = clamp(Number(item.fontSize || 18), 8, 160);
    const widthCap = Math.max(8, (objectWidthPx - 2) / (labelLength * 0.42));
    const softCap = Math.max(manualSize, Math.min(160, widthCap));
    return Math.round(clamp(Math.min(manualSize, softCap), 8, 160) * 10) / 10;
  }
  const base = 10.5;
  const shortSide = Math.min(objectWidthPx, objectHeightPx);
  const cap = clamp(shortSide * 0.28, 6, 13);
  return Math.round(clamp(Math.min(base, cap), 6, 13) * 10) / 10;
}
function PreviewLayoutObject({
  item,
  floorWidthPx,
  floorHeightPx,
}: {
  item: PreviewLayoutObjectItem;
  floorWidthPx: number;
  floorHeightPx: number;
}) {
  const objectFontSize = getPreviewObjectFontSize(item, floorWidthPx, floorHeightPx);
  if (item.type === "line") {
    return (
      <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible">
        <line
          x1={`${item.x1}%`}
          y1={`${item.y1}%`}
          x2={`${item.x2}%`}
          y2={`${item.y2}%`}
          stroke={getPreviewColorHex(item.color)}
          strokeWidth={item.thickness}
          strokeDasharray={getPreviewLineDashArray(item.style, item.thickness)}
          strokeLinecap="round"
          opacity={getPreviewObjectOpacity(item)}
          className="drop-shadow-sm"
        />
      </svg>
    );
  }
  if (item.type === "zone") {
    return (
      <div
        className={[
          "pointer-events-none absolute z-[0] flex h-full w-full items-start justify-start overflow-visible rounded-[24px] border border-dashed text-left",
          getPreviewZoneClass(item.color),
        ].join(" ")}
        style={{
          left: `${item.x}%`,
          top: `${item.y}%`,
          width: `${item.width}%`,
          height: `${item.height}%`,
          transform: `rotate(${item.rotation || 0}deg)`,
          transformOrigin: "center center",
          backgroundColor: getPreviewItemFillColor(item.color, item.opacity),
        }}
      >
        {item.showLabel ? (
          <span
            className="pointer-events-none m-3 max-w-[calc(100%-24px)] truncate rounded-full border border-slate-200/80 bg-white/75 px-2.5 py-1 font-black uppercase tracking-[0.16em] text-slate-700 backdrop-blur dark:border-white/12 dark:bg-black/35 dark:text-white/85"
            style={{ fontSize: `${objectFontSize}px` }}
          >
            {item.label}
          </span>
        ) : null}
      </div>
    );
  }
  if (item.type === "text") {
    const alignClass =
      item.align === "left"
        ? "justify-items-start text-left"
        : item.align === "right"
          ? "justify-items-end text-right"
          : "place-items-center text-center";
    return (
      <div
        className={[
          "pointer-events-none absolute z-[30] grid h-full w-full select-none overflow-visible rounded-2xl border transition",
          alignClass,
          item.background
            ? getPreviewTextBackgroundClass(item.color)
            : "border-transparent bg-transparent",
        ].join(" ")}
        style={{
          left: `${item.x}%`,
          top: `${item.y}%`,
          width: `${item.width}%`,
          height: `${item.height}%`,
          transform: `rotate(${item.rotation || 0}deg)`,
          transformOrigin: "center center",
          opacity: getPreviewObjectOpacity(item),
        }}
      >
        <span
          className={[
            "pointer-events-none block w-full max-w-full truncate px-0 tracking-[-0.04em]",
            getPreviewTextColorClass(item.color),
            getPreviewTextWeightClass(item.fontWeight),
          ].join(" ")}
          style={{
            fontSize: `${objectFontSize}px`,
            lineHeight: 0.92,
            textAlign: item.align,
          }}
        >
          {item.label}
        </span>
      </div>
    );
  }
  const iconOnly = item.showLabel === false;
  const blockStyle = iconOnly
    ? {
        left: `${item.x}%`,
        top: `${item.y}%`,
        width: `${Math.max(2, item.width)}%`,
        height: "auto",
        aspectRatio: "1 / 1",
        transform: `rotate(${item.rotation || 0}deg)`,
        transformOrigin: "center center",
        opacity: getPreviewObjectOpacity(item),
      }
    : {
        left: `${item.x}%`,
        top: `${item.y}%`,
        width: `${item.width}%`,
        height: `${item.height}%`,
        transform: `rotate(${item.rotation || 0}deg)`,
        transformOrigin: "center center",
        opacity: getPreviewObjectOpacity(item),
      };
  return (
    <div
      className={[
        "pointer-events-none absolute z-[30] grid select-none place-items-center overflow-visible text-center transition",
        iconOnly
          ? "h-full w-full rounded-xl border border-transparent bg-transparent p-0 shadow-none outline-none"
          : "h-full w-full rounded-[18px] border shadow-sm",
        iconOnly ? getPreviewIconColorClass(item.color) : getPreviewBlockClass(item.color),
      ].join(" ")}
      style={blockStyle}
    >
      {!iconOnly ? (
        <span className="pointer-events-none absolute inset-0 h-full w-full bg-[linear-gradient(180deg,rgba(255,255,255,0.34),transparent_45%)] dark:bg-[radial-gradient(circle_at_50%_30%,rgba(255,255,255,0.10),transparent_42%)]" />
      ) : null}
      <span
        className={[
          "pointer-events-none relative z-10 flex h-full w-full items-center justify-center",
          iconOnly ? "p-0" : "flex-col gap-1 px-2",
        ].join(" ")}
      >
        {getPreviewBlockIcon(
          item.icon,
          iconOnly ? "h-[92%] w-[92%] overflow-visible" : "h-4 w-4 shrink-0",
          iconOnly ? 2.25 : 2,
        )}
        {!iconOnly && item.showLabel !== false && item.label ? (
          <span
            className="max-w-full truncate font-black leading-none"
            style={{ fontSize: `${objectFontSize}px` }}
          >
            {item.label}
          </span>
        ) : null}
      </span>
    </div>
  );
}function FloorMap({
  tables,
  selectedTableId,
  onSelect,
  area,
  areaName,
  query,
  onQueryChange,
}: {
  tables: RestaurantTable[];
  selectedTableId: string | null;
  onSelect: (id: string) => void;
  area: AreaGroup | null;
  areaName: string;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  const canvasWidth = area?.canvasWidth || 1200;
  const canvasHeight = area?.canvasHeight || 720;
  const canvasSize = area?.canvasSize || "standard";
  const layoutObjects = useMemo(
    () => normalizePreviewLayoutObjects(area?.layoutObjects || []),
    [area?.layoutObjects],
  );
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const pinchStartRef = useRef<{
    distance: number;
    zoom: number;
  } | null>(null);
  const heightDragRef = useRef<{
    y: number;
    height: number;
  } | null>(null);
  const [viewportPixels, setViewportPixels] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [gridVisible, setGridVisible] = useState(true);
  const [previewHeight, setPreviewHeight] = useState(440);
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const viewportElement = element;
    function updateSize() {
      const rect = viewportElement.getBoundingClientRect();
      setViewportPixels({ width: rect.width, height: rect.height });
    }
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    window.addEventListener("resize", updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, []);
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    function handleNativeWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const direction = event.deltaY > 0 ? -1 : 1;
      setZoom((currentZoom) => {
        const nextZoom = Math.max(
          0.55,
          Math.min(2.4, currentZoom + direction * 0.08),
        );
        if (nextZoom <= 1) {
          setPan({ x: 0, y: 0 });
        }
        return nextZoom;
      });
    }
    element.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", handleNativeWheel);
    };
  }, []);
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [area?.id]);
  const canvasLabel = {
    square: "Square",
    standard: "Standard",
    wide: "Wide Hall",
    tall: "Tall",
    custom: "Custom",
  }[canvasSize];
  const floorSize = useMemo(() => {
    const availableWidth = Math.max(260, viewportPixels.width - 32);
    const availableHeight = Math.max(220, previewHeight - 32);
    const fitScale = Math.min(
      availableWidth / canvasWidth,
      availableHeight / canvasHeight,
    );
    return {
      width: canvasWidth,
      height: canvasHeight,
      fitScale: clamp(fitScale, 0.12, 1.5),
    };
  }, [canvasHeight, canvasWidth, previewHeight, viewportPixels.width]);
  function clampPreviewPan(
    nextPan: { x: number; y: number },
    nextZoom = zoom,
  ) {
    const scaledWidth = floorSize.width * floorSize.fitScale * nextZoom;
    const scaledHeight = floorSize.height * floorSize.fitScale * nextZoom;
    const maxX = Math.max(0, (scaledWidth - viewportPixels.width) / 2 + 24);
    const maxY = Math.max(0, (scaledHeight - previewHeight) / 2 + 24);
    return {
      x: clamp(nextPan.x, -maxX, maxX),
      y: clamp(nextPan.y, -maxY, maxY),
    };
  }
  function updateZoom(nextZoom: number) {
    const value = Math.max(0.55, Math.min(2.4, nextZoom));
    setZoom(value);
    setPan((currentPan) =>
      value <= 1 ? { x: 0, y: 0 } : clampPreviewPan(currentPan, value),
    );
  }
  function fitPreview() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }
  function getPointerDistance() {
    const points = Array.from(pointersRef.current.values());
    if (points.length < 2) return 0;
    const [first, second] = points;
    return Math.hypot(second.x - first.x, second.y - first.y);
  }
  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-preview-table='true']")) {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointersRef.current.size === 2) {
      pinchStartRef.current = {
        distance: getPointerDistance(),
        zoom,
      };
      return;
    }
    if (zoom > 1 || event.pointerType !== "mouse") {
      dragStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  }
  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointersRef.current.size >= 2 && pinchStartRef.current) {
      event.preventDefault();
      const nextDistance = getPointerDistance();
      if (nextDistance > 0 && pinchStartRef.current.distance > 0) {
        updateZoom(
          pinchStartRef.current.zoom *
            (nextDistance / pinchStartRef.current.distance),
        );
      }
      return;
    }
    if (!dragStartRef.current) return;
    event.preventDefault();
    setPan(
      clampPreviewPan({
        x: dragStartRef.current.panX + event.clientX - dragStartRef.current.x,
        y: dragStartRef.current.panY + event.clientY - dragStartRef.current.y,
      }),
    );
  }
  function handlePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
    }
  }
  function handleHeightPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    heightDragRef.current = {
      y: event.clientY,
      height: previewHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function handleHeightPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (!heightDragRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.clientY - heightDragRef.current.y;
    setPreviewHeight(
      Math.max(320, Math.min(760, heightDragRef.current.height + delta)),
    );
  }
  function handleHeightPointerEnd(event: React.PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    heightDragRef.current = null;
  }
  function normalizePreviewTable(table: RestaurantTable): RestaurantTable {
    return {
      ...table,
      x: Number(readNumberValue(table.x, 0).toFixed(2)),
      y: Number(readNumberValue(table.y, 0).toFixed(2)),
      width: Number(clamp(readNumberValue(table.width, 12), 1, 150).toFixed(2)),
      height: Number(clamp(readNumberValue(table.height, 12), 1, 150).toFixed(2)),
      rotation: Number(readNumberValue(table.rotation, 0).toFixed(2)),
      opacity: Number(clamp(readNumberValue(table.opacity, 100), 0, 100).toFixed(2)),
      labelFontSize: Number(clamp(readNumberValue(table.labelFontSize, 16), 7, 72).toFixed(2)),
    };
  }  function getPreviewVisualSize(table: RestaurantTable) {
    return {
      widthPx: Math.max(52, (floorSize.width * table.width) / 100),
      heightPx: Math.max(48, (floorSize.height * table.height) / 100),
    };
  }
  const zoneObjects = layoutObjects.filter((item) => item.type === "zone");
  const lineObjects = layoutObjects.filter((item) => item.type === "line");
  const topObjects = layoutObjects.filter(
    (item) => item.type === "block" || item.type === "text",
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="min-w-0 text-[11px] font-bold text-[var(--muted)]">
          <span className="font-black text-[var(--foreground)]">{areaName}</span>
          <span className="mx-1.5 opacity-50">ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â·</span>
          {canvasLabel}
          <span className="mx-1.5 opacity-50">ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â·</span>
          {canvasWidth}ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â{canvasHeight}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[220px] items-center gap-2 rounded-xl border border-[var(--border)] bg-white/75 px-3 py-2 shadow-sm shadow-slate-900/[0.03] dark:bg-[var(--panel-soft)]">
            <Search className="h-4 w-4 text-[var(--muted)]" />
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search tables..."
              className="w-full bg-transparent text-[12px] font-bold text-[var(--foreground)] outline-none placeholder:text-[var(--muted-soft)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setGridVisible((current) => !current)}
            className={[
              "rounded-xl border px-2.5 py-2 text-[10px] font-black transition",
              gridVisible
                ? "border-purple-300/60 bg-purple-50 text-purple-700 shadow-sm shadow-purple-500/10 dark:border-purple-400/30 dark:bg-purple-500/10 dark:text-purple-200"
                : "border-slate-200 bg-white/70 text-[var(--muted)] hover:text-[var(--foreground)] dark:border-white/10 dark:bg-white/[0.03]",
            ].join(" ")}
          >
            Grid {gridVisible ? "On" : "Off"}
          </button>
          <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-white/75 px-2 py-1.5 shadow-sm shadow-slate-900/[0.03] dark:bg-[var(--panel-soft)]">
            <button
              type="button"
              onClick={() => updateZoom(zoom - 0.1)}
              className="grid h-7 w-7 place-items-center rounded-lg text-[14px] font-black text-[var(--muted)] transition hover:bg-slate-100 hover:text-[var(--foreground)] dark:hover:bg-white/10"
            >
              -
            </button>
            <input
              type="range"
              min={55}
              max={240}
              value={Math.round(zoom * 100)}
              onChange={(event) => updateZoom(Number(event.target.value) / 100)}
              className="h-1.5 w-28 cursor-pointer accent-purple-500"
            />
            <button
              type="button"
              onClick={() => updateZoom(zoom + 0.1)}
              className="grid h-7 w-7 place-items-center rounded-lg text-[14px] font-black text-[var(--muted)] transition hover:bg-slate-100 hover:text-[var(--foreground)] dark:hover:bg-white/10"
            >
              +
            </button>
            <span className="min-w-[42px] text-right text-[11px] font-black text-[var(--foreground)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={fitPreview}
              className="rounded-lg px-2 py-1.5 text-[10px] font-black text-sky-600 transition hover:bg-sky-50 dark:text-sky-200 dark:hover:bg-sky-500/10"
            >
              Fit
            </button>
          </div>
        </div>
      </div>
      <div
        ref={viewportRef}
        onDoubleClick={fitPreview}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={[
          "softzeno-floor-preview-viewport relative mx-auto w-full overflow-hidden rounded-[22px] border",
          "border-transparent bg-transparent shadow-none ring-0",
          zoom > 1 ? "cursor-grab active:cursor-grabbing" : "",
        ].join(" ")}
        style={{
          height: `${previewHeight}px`,
          touchAction: "none",
        }}
      >
        <div className="softzeno-floor-preview-overlay pointer-events-none absolute inset-0" />
        <div
          className="softzeno-floor-canvas absolute left-1/2 top-1/2 overflow-hidden rounded-[20px] border"
          style={{
            width: `${floorSize.width}px`,
            height: `${floorSize.height}px`,
            transform: `translate(-50%, -50%) translate3d(${pan.x}px, ${pan.y}px, 0) scale(${floorSize.fitScale * zoom})`,
            transformOrigin: "center center",
            transition: pointersRef.current.size > 0 ? "none" : "transform 140ms ease",
          }}
        >
          {gridVisible ? (
            <div
              className="pointer-events-none absolute inset-0 z-[2]"
              style={{
                backgroundImage:
                  "linear-gradient(to right, var(--floor-grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--floor-grid-line) 1px, transparent 1px)",
                backgroundSize: "36px 36px",
                backgroundPosition: "0 0",
              }}
            />
          ) : null}
          <div className="softzeno-floor-canvas-overlay pointer-events-none absolute inset-0" />
          {zoneObjects.map((item) => (
            <PreviewLayoutObject key={item.id} item={item} floorWidthPx={floorSize.width} floorHeightPx={floorSize.height} />
          ))}
          {lineObjects.map((item) => (
            <PreviewLayoutObject key={item.id} item={item} floorWidthPx={floorSize.width} floorHeightPx={floorSize.height} />
          ))}
          {tables.map((table) => {
            const normalizedTable = normalizePreviewTable(table);
            const selected = selectedTableId === normalizedTable.id;
            const visualSize = getPreviewVisualSize(normalizedTable);
            return (
              <button
                key={normalizedTable.id}
                type="button"
                tabIndex={-1}
                data-preview-table="true"
                onPointerDown={(event) => {
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(normalizedTable.id);
                }}
                className={[
                  "absolute z-[80] touch-none select-none overflow-visible border-0 bg-transparent p-0 outline-none ring-0 transition-transform duration-150",
                  "[outline:0!important] [box-shadow:none!important]",
                  "hover:-translate-y-0.5 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                  "focus:[outline:0!important] focus:[box-shadow:none!important] focus-visible:[outline:0!important] focus-visible:[box-shadow:none!important]",
                  selected ? "z-[90] scale-[1.01]" : "",
                ].join(" ")}
                style={{
                  left: `${normalizedTable.x}%`,
                  top: `${normalizedTable.y}%`,
                  width: `${visualSize.widthPx}px`,
                  height: `${visualSize.heightPx}px`,
                  WebkitTapHighlightColor: "transparent",
                }}
              >
                <div
                  style={{
                    transform: `rotate(${normalizedTable.rotation || 0}deg)`,
                    transformOrigin: "center center",
                    opacity: Math.max(
                      0.05,
                      Math.min(1, (normalizedTable.opacity ?? 100) / 100),
                    ),
                  }}
                >
                  <TableVisual
                    table={normalizedTable}
                    selected={selected}
                    widthPx={visualSize.widthPx}
                    heightPx={visualSize.heightPx}
                  />
                </div>
              </button>
            );
          })}
          {topObjects.map((item) => (
            <PreviewLayoutObject key={item.id} item={item} floorWidthPx={floorSize.width} floorHeightPx={floorSize.height} />
          ))}
        </div>
        <button
          type="button"
          onPointerDown={handleHeightPointerDown}
          onPointerMove={handleHeightPointerMove}
          onPointerUp={handleHeightPointerEnd}
          onPointerCancel={handleHeightPointerEnd}
          className="absolute bottom-2 left-1/2 z-50 h-4 w-16 -translate-x-1/2 rounded-full border border-slate-200/80 bg-white/75 text-slate-400 shadow-lg shadow-slate-900/[0.06] backdrop-blur-md transition hover:bg-white hover:text-slate-700 dark:border-white/10 dark:bg-black/35 dark:text-white/40 dark:shadow-black/20 dark:hover:bg-black/50 dark:hover:text-white/70"
          title="Drag to resize preview"
        >
          <span className="mx-auto block h-0.5 w-8 rounded-full bg-current" />
        </button>
      </div>
    </div>
  );
}
function TableCard({
  table,
  isSelected,
  onClick,
}: {
  table: RestaurantTable;
  isSelected: boolean;
  onClick: () => void;
}) {
  const status = getStatusMeta(table.status);
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative overflow-hidden rounded-2xl border p-3 text-left transition-all duration-200",
        "hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/5 dark:hover:shadow-black/20",
        status.surface,
        isSelected
          ? "ring-2 ring-blue-500/60 shadow-[0_0_0_1px_rgba(59,130,246,0.20),0_18px_60px_rgba(59,130,246,0.14)]"
          : "hover:border-blue-400/35",
      ].join(" ")}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.20),transparent_28%)] opacity-60 dark:bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.07),transparent_30%)]" />
      <div className="relative flex items-start justify-between gap-3">
        <div
          className={[
            "grid h-11 w-11 place-items-center rounded-2xl border",
            status.icon,
          ].join(" ")}
        >
          <ShapeIcon shape={table.shape} className="h-4 w-4" />
        </div>
        <span
          className={[
            "rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em]",
            status.chip,
          ].join(" ")}
        >
          {status.label}
        </span>
      </div>
      <div className="relative mt-4">
        <p className="truncate text-[17px] font-black tracking-tight text-[var(--foreground)]">
          {table.name}
        </p>
        <p className="mt-1 truncate text-[11px] font-bold text-[var(--muted)]">
          {table.seats} seats ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {table.shape}
        </p>
      </div>
      <div className="relative mt-4 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[var(--muted)]">
          <span className={["h-2 w-2 rounded-full", status.dot].join(" ")} />
          {table.areaName}
        </span>
        <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-3 py-1 text-[11px] font-black text-sky-700 transition group-hover:border-sky-400/35 dark:text-sky-200">
          Edit
        </span>
      </div>
    </button>
  );
}


function LayoutChoiceModal({
  isOpen,
  onClose,
  onOpenLayout,
  onOpenPos,
}: {
  isOpen: boolean;
  onClose: () => void;
  onOpenLayout: () => void;
  onOpenPos: () => void;
}) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/35 p-4 backdrop-blur-md dark:bg-black/70">
      <div className="w-full max-w-[540px] overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--panel-strong)] text-[var(--foreground)] shadow-[0_28px_90px_rgba(15,23,42,0.18)] backdrop-blur-2xl dark:shadow-black/45">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] p-5">
          <div>
            <h2 className="text-lg font-black text-[var(--foreground)]">
              Open Layout Editor?
            </h2>
            <p className="mt-1 max-w-md text-[12px] leading-5 text-[var(--muted)]">
              Use the editor for floor size, table placement, zones, labels, and
              markings. Use POS / Billing for live orders and payments.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 place-items-center rounded-full border border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] transition hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenLayout}
            className="rounded-2xl border border-purple-400/25 bg-purple-500/10 p-4 text-left transition hover:-translate-y-0.5 hover:bg-purple-500/15"
          >
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-purple-500 text-white shadow-[0_14px_40px_rgba(168,85,247,0.22)]">
              <LayoutGrid className="h-5 w-5" />
            </div>
            <p className="mt-4 text-[14px] font-black text-[var(--foreground)]">
              Open Layout Editor
            </p>
            <p className="mt-1 text-[12px] leading-5 text-[var(--muted)]">
              Adjust floor blueprint, table positions, zones, labels, and markings.
            </p>
          </button>
          <button
            type="button"
            onClick={onOpenPos}
            className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 text-left transition hover:-translate-y-0.5 hover:bg-emerald-500/15"
          >
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-500 text-white shadow-none">
              <RectangleHorizontal className="h-5 w-5" />
            </div>
            <p className="mt-4 text-[14px] font-black text-[var(--foreground)]">
              Open POS / Billing
            </p>
            <p className="mt-1 text-[12px] leading-5 text-[var(--muted)]">
              Start live orders, payments, and table operations.
            </p>
          </button>
        </div>
      </div>
    </div>
  );
}
function TableEditModal({
  table,
  isOpen,
  onClose,
  onSaved,
}: {
  table: RestaurantTable | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [seats, setSeats] = useState(4);
  const [shape, setShape] = useState<TableShape>("round");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!table || !isOpen) return;
    setName(table.name);
    setSeats(table.seats);
    setShape(table.shape);
    setError("");
  }, [isOpen, table]);
  if (!isOpen || !table) return null;
  const selectedTable = table;
  async function saveTable() {
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Table name cannot be empty.");
      return;
    }
    try {
      setIsSaving(true);
      setError("");
      await api.request(`/tables/${selectedTable.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: cleanName,
          seats,
          capacity: seats,
          shape,
        }),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update table.");
    } finally {
      setIsSaving(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center bg-black/55 p-4 backdrop-blur-md">
      <div className="w-full max-w-[460px] overflow-hidden rounded-[24px] border border-white/10 bg-[rgb(8,11,24)] shadow-2xl shadow-black/40">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
          <div>
            <h2 className="text-lg font-black text-white">Edit Table</h2>
            <p className="mt-1 text-[12px] text-white/55">
              Update table name, seats, and shape. Position stays in Layout Editor.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/50 transition hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <label className="block">
            <span className="text-[11px] font-black uppercase tracking-[0.16em] text-white/45">
              Table name
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-2 w-full rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-[14px] font-bold text-white outline-none transition placeholder:text-white/25 focus:border-purple-400/40 focus:bg-white/[0.08]"
              placeholder="T-1"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-black uppercase tracking-[0.16em] text-white/45">
              Seats
            </span>
            <input
              type="number"
              min={0}
              max={100}
              value={seats}
              onChange={(event) =>
                setSeats(Math.max(0, Math.min(100, Number(event.target.value) || 0)))
              }
              className="mt-2 w-full rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-[14px] font-bold text-white outline-none transition focus:border-purple-400/40 focus:bg-white/[0.08]"
            />
          </label>
          <div>
            <span className="text-[11px] font-black uppercase tracking-[0.16em] text-white/45">
              Shape
            </span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(["round", "square", "rectangle"] as TableShape[]).map(
                (shapeOption) => (
                  <button
                    key={shapeOption}
                    type="button"
                    onClick={() => setShape(shapeOption)}
                    className={[
                      "rounded-2xl border px-3 py-2 text-[12px] font-black capitalize transition",
                      shape === shapeOption
                        ? "border-purple-400/45 bg-purple-500/18 text-white"
                        : "border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/[0.07]",
                    ].join(" ")}
                  >
                    {shapeOption}
                  </button>
                ),
              )}
            </div>
          </div>
          {error ? (
            <p className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-[12px] font-bold text-rose-200">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-[12px] font-black text-white/65 transition hover:bg-white/[0.08] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveTable}
              disabled={isSaving}
              className="rounded-xl border border-sky-300/25 bg-sky-500 px-4 py-2 text-[12px] font-black text-white shadow-[0_14px_40px_rgba(14,165,233,0.22)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? "Saving..." : "Save Table"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}



function SelectedTablePanel({
  table,
  onEdit,
}: {
  table: RestaurantTable | null;
  onEdit: () => void;
}) {
  if (!table) {
    return (
      <div className="sz-glass rounded-2xl p-4">
        <EmptyState
          title="No table selected"
          description="Select a table to view details."
        />
      </div>
    );
  }
  const status = getStatusMeta(table.status);
  return (
    <div
      className={[
        "relative overflow-hidden rounded-[22px] border p-3",
        "bg-[var(--panel)] shadow-[0_16px_55px_rgba(15,23,42,0.05)] dark:shadow-black/20",
        status.surface,
      ].join(" ")}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.15),transparent_34%)] opacity-60 dark:bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.05),transparent_34%)]" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[var(--muted)]">
            Selected Table
          </p>
          <h2 className="mt-1.5 truncate text-[21px] font-black tracking-tight text-[var(--foreground)]">
            {table.name}
          </h2>
          <p className="mt-0.5 text-[11px] font-bold text-[var(--muted)]">
            {table.areaName}
          </p>
        </div>
        <div
          className={[
            "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border",
            status.icon,
          ].join(" ")}
        >
          <ShapeIcon shape={table.shape} className="h-4 w-4" />
        </div>
      </div>
      <div className="relative mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-white/10 bg-white/55 p-2.5 dark:bg-white/[0.055]">
          <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
            Seats
          </p>
          <p className="mt-1.5 text-lg font-black text-[var(--foreground)]">
            {table.seats}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/55 p-2.5 dark:bg-white/[0.055]">
          <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
            Status
          </p>
          <p className={["mt-1.5 text-lg font-black", status.text].join(" ")}>
            {status.label}
          </p>
        </div>
      </div>
      <div className="relative mt-3 grid gap-2">
        <InfoRow label="Shape" value={table.shape} />
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="relative mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2.5 text-[12px] font-black text-sky-700 transition hover:-translate-y-0.5 hover:bg-sky-500/15 dark:text-sky-200"
      >
        <Table2 className="h-4 w-4" />
        Edit Table
      </button>
    </div>
  );
}






function StatCard({
  title,
  value,
  icon,
  tone = "purple",
  active,
  onClick,
}: {
  title: string;
  value: string;
  icon: React.ReactNode;
  tone?: "purple" | "green" | "blue" | "amber" | "red";
  active: boolean;
  onClick: () => void;
}) {
  const toneMap = {
    blue: {
      inactiveCard:
        "border-slate-200/80 bg-white/90 hover:border-blue-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-blue-400/35",
      activeCard:
        "border-blue-400 bg-[rgba(219,234,254,0.92)] dark:border-blue-400/70 dark:bg-[rgba(37,99,235,0.18)]",
      iconInactive:
        "border-blue-200 bg-white text-blue-600 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-300",
      iconActive:
        "border-blue-400/70 bg-blue-500/15 text-blue-700 dark:border-blue-300/45 dark:bg-blue-400/20 dark:text-blue-100",
      labelInactive: "text-blue-700/60 dark:text-blue-300/60",
      labelActive: "text-blue-800 dark:text-blue-100",
      valueInactive: "text-slate-950 dark:text-white",
      valueActive: "text-blue-900 dark:text-blue-50",
    },
    green: {
      inactiveCard:
        "border-slate-200/80 bg-white/90 hover:border-emerald-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-emerald-400/35",
      activeCard:
        "border-emerald-400 bg-[rgba(209,250,229,0.92)] dark:border-emerald-400/70 dark:bg-[rgba(16,185,129,0.18)]",
      iconInactive:
        "border-emerald-200 bg-white text-emerald-600 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300",
      iconActive:
        "border-emerald-400/70 bg-emerald-500/15 text-emerald-700 dark:border-emerald-300/45 dark:bg-emerald-400/20 dark:text-emerald-100",
      labelInactive: "text-emerald-700/60 dark:text-emerald-300/60",
      labelActive: "text-emerald-800 dark:text-emerald-100",
      valueInactive: "text-slate-950 dark:text-white",
      valueActive: "text-emerald-900 dark:text-emerald-50",
    },
    red: {
      inactiveCard:
        "border-slate-200/80 bg-white/90 hover:border-rose-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-rose-400/35",
      activeCard:
        "border-rose-400 bg-[rgba(255,228,230,0.92)] dark:border-rose-400/70 dark:bg-[rgba(244,63,94,0.18)]",
      iconInactive:
        "border-rose-200 bg-white text-rose-600 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300",
      iconActive:
        "border-rose-400/70 bg-rose-500/15 text-rose-700 dark:border-rose-300/45 dark:bg-rose-400/20 dark:text-rose-100",
      labelInactive: "text-rose-700/60 dark:text-rose-300/60",
      labelActive: "text-rose-800 dark:text-rose-100",
      valueInactive: "text-slate-950 dark:text-white",
      valueActive: "text-rose-900 dark:text-rose-50",
    },
    amber: {
      inactiveCard:
        "border-slate-200/80 bg-white/90 hover:border-amber-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-amber-400/35",
      activeCard:
        "border-amber-400 bg-[rgba(254,243,199,0.92)] dark:border-amber-400/70 dark:bg-[rgba(245,158,11,0.18)]",
      iconInactive:
        "border-amber-200 bg-white text-amber-600 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300",
      iconActive:
        "border-amber-400/70 bg-amber-500/15 text-amber-700 dark:border-amber-300/45 dark:bg-amber-400/20 dark:text-amber-100",
      labelInactive: "text-amber-700/60 dark:text-amber-300/60",
      labelActive: "text-amber-800 dark:text-amber-100",
      valueInactive: "text-slate-950 dark:text-white",
      valueActive: "text-amber-900 dark:text-amber-50",
    },
    purple: {
      inactiveCard:
        "border-slate-200/80 bg-white/90 hover:border-purple-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-purple-400/35",
      activeCard:
        "border-purple-400 bg-[rgba(233,213,255,0.92)] dark:border-purple-400/70 dark:bg-[rgba(168,85,247,0.18)]",
      iconInactive:
        "border-purple-200 bg-white text-purple-600 dark:border-purple-400/20 dark:bg-purple-500/10 dark:text-purple-300",
      iconActive:
        "border-purple-400/70 bg-purple-500/15 text-purple-700 dark:border-purple-300/45 dark:bg-purple-400/20 dark:text-purple-100",
      labelInactive: "text-purple-700/60 dark:text-purple-300/60",
      labelActive: "text-purple-800 dark:text-purple-100",
      valueInactive: "text-slate-950 dark:text-white",
      valueActive: "text-purple-900 dark:text-purple-50",
    },
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative overflow-hidden rounded-2xl border p-3 text-left transition-all duration-200",
        "shadow-none hover:-translate-y-0.5",
        active ? toneMap.activeCard : toneMap.inactiveCard,
      ].join(" ")}
    >
      <div className="relative flex items-center justify-between gap-3">
        <div
          className={[
            "grid h-11 w-11 place-items-center rounded-2xl border",
            active ? toneMap.iconActive : toneMap.iconInactive,
          ].join(" ")}
        >
          {icon}
        </div>
        <p
          className={[
            "text-2xl font-black tracking-tight",
            active ? toneMap.valueActive : toneMap.valueInactive,
          ].join(" ")}
        >
          {value}
        </p>
      </div>
      <p
        className={[
          "relative mt-3 text-[11px] font-black uppercase tracking-[0.20em]",
          active ? toneMap.labelActive : toneMap.labelInactive,
        ].join(" ")}
      >
        {title}
      </p>
    </button>
  );
}
function SegmentButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-xl border px-3 py-2 text-[12px] font-semibold transition",
        active
          ? "border-purple-400/30 bg-purple-500/10 text-purple-600 dark:text-purple-300"
          : "border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] hover:text-[var(--foreground)]",
      ].join(" ")}
    >
      {children}
    </button>
  );
}
function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-white/60">
      <span className={`h-2.5 w-2.5 rounded-full ${color} shadow-[0_0_12px_currentColor]`} />
      {label}
    </span>
  );
}
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2">
      <span className="text-[12px] font-medium text-[var(--muted)]">{label}</span>
      <span className="text-[12px] font-semibold text-[var(--foreground)]">
        {value}
      </span>
    </div>
  );
}
function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-soft)] p-5 text-center">
      <p className="text-[13px] font-semibold text-[var(--foreground)]">
        {title}
      </p>
      <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-5 text-[var(--muted)]">
        {description}
      </p>
    </div>
  );
}
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}