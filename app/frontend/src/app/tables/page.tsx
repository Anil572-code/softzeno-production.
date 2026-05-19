"use client";
import {
  Armchair,
  Building2,
  Circle,
  Grid3X3,
  LayoutGrid,
  Maximize2,
  RectangleHorizontal,
  RefreshCcw,
  Search,
  Square,
  Table2,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../../services/api";
import { SearchableDropdown } from "../../components/ui/searchable-dropdown";
import { LayoutEditor } from "./components/layout-editor";
type ApiArea = {
  id: string;
  name: string;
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
};
type AreaGroup = {
  id: string;
  name: string;
  tables: RestaurantTable[];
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
    const item = table as ApiTable;
    return {
      id: item.id,
      areaId: item.areaId,
      areaName: item.area?.name || "Unassigned Area",
      name: item.name,
      seats: item.seats || item.capacity || 0,
      status: normalizeStatus(item.status),
      shape: normalizeShape(item.shape),
      x: Number(item.x || 0),
      y: Number(item.y || 0),
      width: Number(item.width || 12),
      height: Number(item.height || 12),
    };
  });
}
function getStatusMeta(status: TableStatus) {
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
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [activeAreaId, setActiveAreaId] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TableStatus>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("map");
  const [isLoading, setIsLoading] = useState(true);
  const [isLayoutEditorOpen, setIsLayoutEditorOpen] = useState(false);
  const [error, setError] = useState("");
  async function loadTables() {
    try {
      setIsLoading(true);
      setError("");
      const payload = await apiRequest<unknown>("/tables", {
        method: "GET",
      });
      const normalized = normalizeTables(payload);
      setTables(normalized);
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
  const areaGroups = useMemo<AreaGroup[]>(() => {
    const map = new Map<string, AreaGroup>();
    for (const table of tables) {
      if (!map.has(table.areaId)) {
        map.set(table.areaId, {
          id: table.areaId,
          name: table.areaName,
          tables: [],
        });
      }
      map.get(table.areaId)?.tables.push(table);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tables]);
  const firstAreaId = areaGroups[0]?.id || "all";
  useEffect(() => {
    // Map view must always use one real area/floor. All Areas is only for Grid view.
    if (viewMode === "map" && activeAreaId === "all" && firstAreaId !== "all") {
      setActiveAreaId(firstAreaId);
    }
  }, [activeAreaId, firstAreaId, viewMode]);
  const filteredTables = useMemo(() => {
    const search = query.trim().toLowerCase();
    return tables.filter((table) => {
      const matchesArea = activeAreaId === "all" || table.areaId === activeAreaId;
      const matchesStatus = statusFilter === "all" || table.status === statusFilter;
      const matchesSearch =
        !search ||
        table.name.toLowerCase().includes(search) ||
        table.areaName.toLowerCase().includes(search);
      return matchesArea && matchesStatus && matchesSearch;
    });
  }, [activeAreaId, query, statusFilter, tables]);
  const canShowFloorMap = viewMode === "map" && activeAreaId !== "all";

const currentAreaName =
  activeAreaId === "all"
    ? "All Areas"
    : areaGroups.find((area) => area.id === activeAreaId)?.name || "Selected Area";
  const selectedTable =
    tables.find((table) => table.id === selectedTableId) || filteredTables[0] || null;
  const editorArea =
    activeAreaId === "all"
      ? null
      : areaGroups.find((area) => area.id === activeAreaId) || null;
  const stats = useMemo(() => {
    const total = tables.length;
    const free = tables.filter((table) => table.status === "Free").length;
    const occupied = tables.filter((table) => table.status === "Occupied").length;
    const reserved = tables.filter((table) => table.status === "Reserved").length;
    return { total, free, occupied, reserved };
  }, [tables]);
  
  const areaOptions = useMemo(() => {
    return [
      {
        value: "all",
        label: "All Areas",
        description: "Show tables from every floor",
        count: tables.length,
        icon: <Building2 className="h-3.5 w-3.5" />,
      },
      ...areaGroups.map((area) => ({
        value: area.id,
        label: area.name,
        description: `${area.tables.length} table${area.tables.length === 1 ? "" : "s"}`,
        count: area.tables.length,
        icon: <Building2 className="h-3.5 w-3.5" />,
      })),
    ];
  }, [areaGroups, tables.length]);
return (
    <div className="space-y-4">
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-purple-400/20 bg-purple-500/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-purple-600 dark:text-purple-300">
            <Table2 className="h-3.5 w-3.5" />
            Tables
          </div>
          <h1 className="mt-3 text-[24px] font-bold tracking-tight text-[var(--foreground)]">
            Table Management
          </h1>
          <p className="mt-1.5 max-w-2xl text-[13px] font-medium leading-6 text-[var(--muted)]">
            Build the table map before POS uses it. Selecting a table here does
            not occupy it. Occupation only happens after an order is created.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadTables}
            className="sz-hover inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 text-[12px] font-bold text-[var(--foreground)]"
          >
            <RefreshCcw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={activeAreaId === "all"}
            onClick={() => setIsLayoutEditorOpen(true)}
            className={[
              "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
              activeAreaId === "all"
                ? "cursor-not-allowed border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] opacity-70"
                : "border-purple-400/25 bg-purple-500/10 text-purple-600 hover:bg-purple-500/15 dark:text-purple-300",
            ].join(" ")}
            title={activeAreaId === "all" ? "Select one area before editing layout" : "Open layout editor"}
          >
            Manage Layout
          </button>
        </div>
      </section>
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total"
          value={String(stats.total)}
          icon={<Grid3X3 className="h-4 w-4" />}
          tone="purple"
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
      <section className="grid gap-4 xl:grid-cols-[1fr_350px]">
        <div className="space-y-4">
          <div className="sz-glass rounded-2xl p-4">
            <div className="grid gap-3 xl:grid-cols-[1fr_260px_auto] xl:items-center">
              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2">
                <Search className="h-4 w-4 text-[var(--muted)]" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search table..."
                  className="w-full bg-transparent text-[13px] font-medium text-[var(--foreground)] outline-none placeholder:text-[var(--muted-soft)]"
                />
              </div>
              <SearchableDropdown
                value={activeAreaId}
                options={areaOptions}
                onChange={setActiveAreaId}
                placeholder="Select area"
                searchPlaceholder="Search area..."
                emptyText="No areas found"
              />
              <div className="flex gap-2 xl:justify-end">
                <SegmentButton active={viewMode === "map"} onClick={() => {
                    setViewMode("map");
                    if (activeAreaId === "all" && firstAreaId !== "all") {
                      setActiveAreaId(firstAreaId);
                    }
                  }}>
                  Map
                </SegmentButton>
                <SegmentButton active={viewMode === "grid"} onClick={() => setViewMode("grid")}>
                  Grid
                </SegmentButton>
              </div>
            </div>
          </div>
          <div className="sz-glass rounded-2xl p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-[var(--foreground)]">
                  {viewMode === "map" ? "Floor Map Preview" : "Table Grid"}
                </h2>
                <p className="mt-0.5 text-[12px] font-medium text-[var(--muted)]">
                  POS will consume this mapping for table order creation.
                </p>
              </div>
              <span className="rounded-lg border border-[var(--border)] bg-[var(--panel-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--muted)]">
                {filteredTables.length} shown
              </span>
            </div>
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
    description="Floor map view can only show one area at a time because tables from different floors may overlap. Use Grid view to see all areas together."
  />
) : viewMode === "map" ? (
  <FloorMap
    tables={filteredTables}
    selectedTableId={selectedTable?.id || null}
    onSelect={setSelectedTableId}
    areaName={currentAreaName}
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
        <aside className="space-y-4">
          <SelectedTablePanel table={selectedTable} />
          <div className="sz-glass rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-purple-500 dark:text-purple-300" />
              <h2 className="text-[15px] font-semibold text-[var(--foreground)]">
                Areas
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
                    <span className="text-[12px] font-semibold text-[var(--foreground)]">
                      {area.name}
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      {area.tables.length} tables
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </aside>
      </section>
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
function FloorMap({
  tables,
  selectedTableId,
  onSelect,
  areaName,
}: {
  tables: RestaurantTable[];
  selectedTableId: string | null;
  onSelect: (id: string) => void;
  areaName: string;
}) {
  const normalized = tables.map((table) => ({
    ...table,
    left: clamp(table.x, 0, 88),
    top: clamp(table.y, 0, 84),
    mapWidth: clamp(table.width * 3.2, 42, 94),
    mapHeight: clamp(table.height * 2.8, 42, 90),
  }));
  return (
    <div className="relative min-h-[360px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel-soft)]">
      <div className="pointer-events-none absolute inset-0 opacity-[0.16] dark:opacity-[0.12]">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(148,163,184,0.35)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.35)_1px,transparent_1px)] bg-[size:40px_40px]" />
      </div>
      <div className="absolute left-4 top-4 z-10 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 backdrop-blur-md">
        <LayoutGrid className="h-4 w-4 text-purple-500 dark:text-purple-300" />
        <span className="text-[12px] font-semibold text-[var(--foreground)]">
  {areaName}
</span>
      </div>
      <div className="absolute right-4 top-4 z-10 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)] backdrop-blur-md">
        View only
      </div>
      {normalized.map((table) => {
        const selected = selectedTableId === table.id;
        const status = getStatusMeta(table.status);
        return (
          <button
            key={table.id}
            type="button"
            onClick={() => onSelect(table.id)}
            className={[
              "absolute z-20 flex flex-col items-center justify-center border text-center transition-all duration-200 hover:-translate-y-0.5",
              table.shape === "round" ? "rounded-full" : "rounded-2xl",
              selected
                ? "border-purple-400/55 bg-purple-500/16 shadow-xl shadow-purple-500/15"
                : `border-[var(--border)] bg-[var(--panel)] hover:border-purple-400/30 ${status.bg}`,
            ].join(" ")}
            style={{
              left: `${table.left}%`,
              top: `${table.top}%`,
              width: `${table.mapWidth}px`,
              height: `${table.mapHeight}px`,
            }}
          >
            <span className={`mb-1 h-2 w-2 rounded-full ${status.dot}`} />
            <span className="text-[13px] font-bold text-[var(--foreground)]">
              {table.name}
            </span>
            <span className="mt-0.5 text-[10px] font-medium text-[var(--muted)]">
              {table.seats} seats
            </span>
          </button>
        );
      })}
      <div className="absolute bottom-4 left-4 right-4 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2 backdrop-blur-md">
        <LegendItem color="bg-emerald-500" label="Free" />
        <LegendItem color="bg-red-500" label="Occupied" />
        <LegendItem color="bg-amber-500" label="Reserved" />
        <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
          <Maximize2 className="h-3.5 w-3.5" />
          Editor coming next
        </span>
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
        "group rounded-2xl border bg-[var(--panel-soft)] p-3 text-left transition-all duration-200 hover:-translate-y-0.5",
        isSelected
          ? "border-purple-400/45 shadow-lg shadow-purple-500/10"
          : "border-[var(--border)] hover:border-purple-400/25",
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-3">
        <div
          className={[
            "flex h-10 w-10 items-center justify-center rounded-xl border",
            status.border,
            status.bg,
            status.text,
          ].join(" ")}
        >
          <ShapeIcon shape={table.shape} className="h-4 w-4" />
        </div>
        <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${status.chip}`}>
          {status.label}
        </span>
      </div>
      <p className="mt-4 text-[16px] font-bold text-[var(--foreground)]">
        {table.name}
      </p>
      <div className="mt-2 flex items-center justify-between gap-3 text-[11px] font-medium text-[var(--muted)]">
        <span>{table.areaName}</span>
        <span>{table.seats} seats</span>
      </div>
      <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
        <span className={`h-2 w-2 rounded-full ${status.dot}`} />
        <span>
          {table.shape} • {table.width}×{table.height}
        </span>
      </div>
    </button>
  );
}
function SelectedTablePanel({ table }: { table: RestaurantTable | null }) {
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
    <div className="sz-glass rounded-2xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--muted)]">
            Selected Table
          </p>
          <h2 className="mt-2 text-xl font-bold text-[var(--foreground)]">
            {table.name}
          </h2>
        </div>
        <span className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${status.chip}`}>
          {status.label}
        </span>
      </div>
      <div className="mt-4 grid gap-2">
        <InfoRow label="Area" value={table.areaName} />
        <InfoRow label="Seats" value={`${table.seats}`} />
        <InfoRow label="Shape" value={table.shape} />
        <InfoRow label="Position" value={`X ${table.x}, Y ${table.y}`} />
        <InfoRow label="Size" value={`${table.width} × ${table.height}`} />
      </div>
      <div className="mt-4 rounded-xl border border-purple-400/20 bg-purple-500/10 p-3">
        <p className="text-[12px] font-semibold text-[var(--foreground)]">
          POS rule
        </p>
        <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">
          Selecting this table does not occupy it. It becomes occupied only when
          an order is created from POS.
        </p>
      </div>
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
  const toneClass = {
    purple: "border-purple-400/25 bg-purple-500/10 text-purple-600 dark:text-purple-300",
    green: "border-emerald-400/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    blue: "border-blue-400/25 bg-blue-500/10 text-blue-600 dark:text-blue-300",
    amber: "border-amber-400/25 bg-amber-500/10 text-amber-600 dark:text-amber-300",
    red: "border-red-400/25 bg-red-500/10 text-red-600 dark:text-red-300",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "sz-hover rounded-2xl border p-3 text-left transition",
        active
          ? "border-purple-400/35 bg-purple-500/10"
          : "border-[var(--border)] bg-[var(--panel)]",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-3">
        <div className={`flex h-9 w-9 items-center justify-center rounded-xl border ${toneClass}`}>
          {icon}
        </div>
        <p className="text-xl font-bold tracking-tight text-[var(--foreground)]">
          {value}
        </p>
      </div>
      <p className="mt-3 text-[12px] font-semibold text-[var(--muted)]">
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
function AreaButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-semibold transition",
        active
          ? "border-purple-400/30 bg-purple-500/10 text-purple-600 dark:text-purple-300"
          : "border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] hover:text-[var(--foreground)]",
      ].join(" ")}
    >
      <span>{label}</span>
      <span className="rounded-full bg-[var(--panel)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
        {count}
      </span>
    </button>
  );
}
function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
      <span className={`h-2 w-2 rounded-full ${color}`} />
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





