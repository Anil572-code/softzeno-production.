"use client";
import {
  AlertTriangle,
  ArrowLeft,
  Info,
  PlusCircle,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
  Maximize2,
} from "lucide-react";
import React, { PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "../../../hooks/useEscapeKey";
import { api } from "../../../services/api";
import { TablePropertiesPanel } from "./table-properties-panel";
import { TableVisual } from "./table-visual";
import { clamp } from "./table-ui";
import { AreaGroup, FloorCanvasSize, RestaurantTable } from "./table-types";
import { FloorLayoutItem } from "./layout-items";
import {
  LayoutObjectAddMenu,
  LayoutObjectPropertiesPanel,
  LayoutObjectsLayer,
} from "./layout-object-tools";
type LayoutEditorProps = {
  isOpen: boolean;
  area: AreaGroup | null;
  selectedTableId: string | null;
  onClose: () => void;
  onSelectTable: (tableId: string) => void;
};
type RestaurantTableApi = RestaurantTable & {
  capacity?: number;
};
type LayoutPatch = Partial<
  Pick<
    RestaurantTable,
    "name" | "seats" | "shape" | "x" | "y" | "width" | "height" | "rotation" | "opacity" | "labelFontSize"
  >
>;
type EditorSnapshot = {
  tables: RestaurantTable[];
  deletedIds: string[];
  selectedId: string | null;
  layoutItems: FloorLayoutItem[];
  selectedLayoutItemId: string | null;
};
type EditorClipboard = {
  table: RestaurantTable;
  pasteCount: number;
};
type DragState = {
  tableId: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  latestX: number;
  latestY: number;
  element: HTMLButtonElement;
  frameId: number | null;
};
type ResizeState = {
  tableId: string;
  startClientX: number;
  startClientY: number;
  startWidth: number;
  startHeight: number;
  startRotation: number;
  latestWidth: number;
  latestHeight: number;
  frameId: number | null;
};
type RotateState = {
  tableId: string;
  centerClientX: number;
  centerClientY: number;
  startPointerAngle: number;
  startRotation: number;
  latestRotation: number;
  frameId: number | null;
};
const MAX_PASTE_PER_COPY = 5;
const WORKSPACE_PADDING = 520;
const MIN_TABLE_SIZE = 8;
const MAX_TABLE_SIZE = 100;
const DEFAULT_TABLE_SIZE = 12;
const SNAP_STEP = 2;
const GRID_SIZE_PX = 40;
const MIN_TABLE_VISUAL_WIDTH = 52;
const MIN_TABLE_VISUAL_HEIGHT = 48;
const DEFAULT_TABLE_LABEL_FONT_SIZE = 16;
const MIN_TABLE_LABEL_FONT_SIZE = 7;
const MAX_TABLE_LABEL_FONT_SIZE = 72;
const CANVAS_SIZE_LABELS: Record<FloorCanvasSize, string> = {
  standard: "Standard",
  wide: "Wide Hall",
  square: "Square",
  tall: "Tall",
  custom: "Custom",
};
function readStoredTableLabelSizes(areaId: string): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(
      `softzeno-table-label-font-sizes:${areaId}`,
    );
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>)
        .map(([tableId, value]) => [tableId, Number(value)])
        .filter(([, value]) => Number.isFinite(value))
        .map(([tableId, value]) => [
          tableId,
          clamp(
            Math.round(value as number),
            MIN_TABLE_LABEL_FONT_SIZE,
            MAX_TABLE_LABEL_FONT_SIZE,
          ),
        ]),
    );
  } catch {
    return {};
  }
}
function storeTableLabelSizes(areaId: string, tables: RestaurantTable[]) {
  if (typeof window === "undefined") return;
  try {
    const labelSizes = Object.fromEntries(
      tables.map((table) => [
        table.id,
        clamp(
          Math.round(table.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE),
          MIN_TABLE_LABEL_FONT_SIZE,
          MAX_TABLE_LABEL_FONT_SIZE,
        ),
      ]),
    );
    window.localStorage.setItem(
      `softzeno-table-label-font-sizes:${areaId}`,
      JSON.stringify(labelSizes),
    );
  } catch {
    // local storage is optional
  }
}
export function LayoutEditor({
  isOpen,
  area,
  selectedTableId,
  onClose,
  onSelectTable,
}: LayoutEditorProps) {
  const [zoom, setZoom] = useState(1);
  const [mounted, setMounted] = useState(false);
  const [draftTables, setDraftTables] = useState<RestaurantTable[]>([]);
  const [baselineTables, setBaselineTables] = useState<RestaurantTable[]>([]);
  const [deletedTableIds, setDeletedTableIds] = useState<string[]>([]);
  const [localSelectedTableId, setLocalSelectedTableId] = useState<string | null>(
    null,
  );
  const [activeDragTableId, setActiveDragTableId] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [gridEnabled, setGridEnabled] = useState(true);
  const [layoutItems, setLayoutItems] = useState<FloorLayoutItem[]>([]);
  const [baselineLayoutItems, setBaselineLayoutItems] = useState<FloorLayoutItem[]>([]);
  const [selectedLayoutItemId, setSelectedLayoutItemId] = useState<string | null>(null);
  const [activeResizeTableId, setActiveResizeTableId] = useState<string | null>(null);
  const [activeRotateTableId, setActiveRotateTableId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showFloorSizeModal, setShowFloorSizeModal] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
const [mobilePropertiesOpen, setMobilePropertiesOpen] = useState(false);
  
  const [floorSizeDraft, setFloorSizeDraft] = useState<{
    canvasSize: FloorCanvasSize;
    canvasWidth: number;
    canvasHeight: number;
  }>({
    canvasSize: area?.canvasSize || "standard",
    canvasWidth: area?.canvasWidth || 1200,
    canvasHeight: area?.canvasHeight || 720,
  });
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const rotateRef = useRef<RotateState | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
const isSpacePressedRef = useRef(false);

const panStateRef = useRef<{
  active: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
}>({
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  scrollLeft: 0,
  scrollTop: 0,
});

const pinchStateRef = useRef<{
  distance: number;
  zoom: number;
} | null>(null);
  const clipboardRef = useRef<EditorClipboard | null>(null);
  const undoStackRef = useRef<EditorSnapshot[]>([]);
  const redoStackRef = useRef<EditorSnapshot[]>([]);
  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);  const changedTables = useMemo(() => {
    return draftTables
      .map((draft) => {
        const original = baselineTables.find((table) => table.id === draft.id);
        if (!original) return null;
        const patch: LayoutPatch = {};
        if (draft.name !== original.name) patch.name = draft.name.trim();
        if (draft.seats !== original.seats) patch.seats = draft.seats;
        if (draft.shape !== original.shape) patch.shape = draft.shape;
        if (draft.x !== original.x) patch.x = draft.x;
        if (draft.y !== original.y) patch.y = draft.y;
        if (draft.width !== original.width) patch.width = draft.width;
        if (draft.height !== original.height) patch.height = draft.height;
        if ((draft.rotation || 0) !== (original.rotation || 0)) {
          patch.rotation = draft.rotation || 0;
        }
        if ((draft.opacity ?? 100) !== (original.opacity ?? 100)) {
          patch.opacity = draft.opacity ?? 100;
        }
        if (Object.keys(patch).length === 0) return null;
        return {
          tableId: draft.id,
          patch,
        };
      })
      .filter(Boolean) as Array<{ tableId: string; patch: LayoutPatch }>;
  }, [baselineTables, draftTables]);
  const layoutItemsChanged = useMemo(() => {
    return JSON.stringify(layoutItems) !== JSON.stringify(baselineLayoutItems);
  }, [baselineLayoutItems, layoutItems]);
  const tableStyleChanged = useMemo(() => {
    return draftTables.some((draft) => {
      const original = baselineTables.find((table) => table.id === draft.id);
      if (!original) return false;
      return (
        Math.round(draft.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE) !==
        Math.round(original.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE)
      );
    });
  }, [baselineTables, draftTables]);
  const hasUnsavedChanges =
    changedTables.length > 0 ||
    deletedTableIds.length > 0 ||
    layoutItemsChanged ||
    tableStyleChanged;
  const selectedTable = useMemo(() => {
    if (!area || !localSelectedTableId) return null;
    return draftTables.find((table) => table.id === localSelectedTableId) || null;
  }, [area, draftTables, localSelectedTableId]);
  const selectedLayoutItem = useMemo(() => {
    return layoutItems.find((item) => item.id === selectedLayoutItemId) || null;
  }, [layoutItems, selectedLayoutItemId]);
  const areaTablesSignature = useMemo(() => {
    return (area?.tables || [])
      .map((table) =>
        [
          table.id,
          table.name,
          table.seats,
          table.status,
          table.shape,
          table.x,
          table.y,
          table.width,
          table.height,
          table.rotation,
          table.opacity,
          table.labelFontSize,
        ].join(":"),
      )
      .join("|");
  }, [area?.tables]);
  const areaObjectsSignature = useMemo(() => {
    return JSON.stringify(area?.layoutObjects || []);
  }, [area?.layoutObjects]);
  const canvasSize = area?.canvasSize || "standard";
  const canvasWidth = area?.canvasWidth || 1200;
  const canvasHeight = area?.canvasHeight || 720;
  const canvasLabel = CANVAS_SIZE_LABELS[canvasSize];
  function normalizeLayoutItemsForCanvas(
    rawItems: unknown[] | undefined,
    currentAreaId: string,
  ): FloorLayoutItem[] {
    if (!Array.isArray(rawItems)) return [];
    const validColors = [
      "emerald",
      "green",
      "sky",
      "blue",
      "violet",
      "amber",
      "orange",
      "red",
      "slate",
      "zinc",
    ];
    const validBlockTypes = [
      "counter",
      "kitchen",
      "bar",
      "door",
      "wall",
      "pillar",
      "plant",
      "cashier",
      "service",
      "washroom",
      "waiting",
      "custom",
    ];
    const validZoneTypes = [
      "dining",
      "vip",
      "outdoor",
      "family",
      "bar",
      "waiting",
      "custom",
    ];
    const validLineTypes = [
      "boundary",
      "divider",
      "walkway",
      "service",
      "queue",
      "custom",
    ];
    const validLineStyles = ["solid", "dashed", "dotted"];
    const validTextWeights = ["medium", "bold", "black"];
    const validTextAligns = ["left", "center", "right"];
    function asColor(value: unknown) {
      const color = String(value || "slate");
      return validColors.includes(color) ? color : "slate";
    }
    function asNumber(value: unknown, fallback: number) {
      const numberValue = Number(value);
      return Number.isFinite(numberValue) ? numberValue : fallback;
    }
    return rawItems
      .filter((item): item is Record<string, unknown> => {
        return Boolean(item) && typeof item === "object";
      })
      .map((item, index) => {
        const type = String(item.type || "");
        const id = String(item.id || `layout-item-${currentAreaId}-${index}`);
        if (type === "line") {
          const lineType = String(item.lineType || "divider");
          const style = String(item.style || "solid");
          return {
            id,
            areaId: String(item.areaId || currentAreaId),
            type: "line",
            label: String(item.label || "Line"),
            lineType: validLineTypes.includes(lineType)
              ? (lineType as FloorLayoutItem & string)
              : "divider",
            x1: roundPercent(clamp(safePercent(asNumber(item.x1, 10), 10), 0, 100)),
            y1: roundPercent(clamp(safePercent(asNumber(item.y1, 10), 10), 0, 100)),
            x2: roundPercent(clamp(safePercent(asNumber(item.x2, 40), 40), 0, 100)),
            y2: roundPercent(clamp(safePercent(asNumber(item.y2, 10), 10), 0, 100)),
            thickness: roundPercent(clamp(asNumber(item.thickness, 3), 1, 12)),
            style: validLineStyles.includes(style)
              ? (style as FloorLayoutItem & string)
              : "solid",
            color: asColor(item.color) as FloorLayoutItem & string,
            locked: Boolean(item.locked),
          } as FloorLayoutItem;
        }
        const width = roundPercent(clamp(asNumber(item.width, type === "text" ? 18 : 14), 2, 100));
        const height = roundPercent(clamp(asNumber(item.height, type === "text" ? 6 : 10), 2, 100));
        const base = {
          id,
          areaId: String(item.areaId || currentAreaId),
          x: roundPercent(clamp(asNumber(item.x, 8), 0, Math.max(0, 100 - width))),
          y: roundPercent(clamp(asNumber(item.y, 8), 0, Math.max(0, 100 - height))),
          width,
          height,
          rotation: normalizeRotation(asNumber(item.rotation, 0)),
          opacity: roundPercent(clamp(asNumber(item.opacity, 100), 0, 100)),
          locked: Boolean(item.locked),
        };
        if (type === "zone") {
          const zoneType = String(item.zoneType || "custom");
          return {
            ...base,
            type: "zone",
            name: String(item.name || "Zone"),
            zoneType: validZoneTypes.includes(zoneType)
              ? (zoneType as FloorLayoutItem & string)
              : "custom",
            color: asColor(item.color) as FloorLayoutItem & string,
            opacity: roundPercent(clamp(asNumber(item.opacity, 35), 0, 100)),
            showLabel: typeof item.showLabel === "boolean" ? item.showLabel : true,
          } as FloorLayoutItem;
        }
        if (type === "text") {
          const fontWeight = String(item.fontWeight || "bold");
          const align = String(item.align || "center");
          return {
            ...base,
            type: "text",
            text: String(item.text || "Label"),
            fontSize: Math.round(clamp(asNumber(item.fontSize, 14), 8, 160)),
            fontWeight: validTextWeights.includes(fontWeight)
              ? (fontWeight as FloorLayoutItem & string)
              : "bold",
            align: validTextAligns.includes(align)
              ? (align as FloorLayoutItem & string)
              : "center",
            color: asColor(item.color) as FloorLayoutItem & string,
            background: Boolean(item.background),
          } as FloorLayoutItem;
        }
        const blockType = String(item.blockType || "custom");
        return {
          ...base,
          type: "block",
          label: String(item.label || "Item"),
          blockType: validBlockTypes.includes(blockType)
            ? (blockType as FloorLayoutItem & string)
            : "custom",
          color: asColor(item.color) as FloorLayoutItem & string,
          showLabel: typeof item.showLabel === "boolean" ? item.showLabel : true,
          icon: typeof item.icon === "string" ? item.icon : undefined,
        } as FloorLayoutItem;
      });
  }
  useEffect(() => {
    if (!isOpen || !area) return;
    const storedLabelSizes = readStoredTableLabelSizes(area.id);
    const normalizedTables = (area.tables || []).map((table) =>
      normalizeTableToCanvas({
        ...table,
        labelFontSize:
          storedLabelSizes[table.id] ??
          table.labelFontSize ??
          DEFAULT_TABLE_LABEL_FONT_SIZE,
      }),
    );
    const normalizedLayoutItems = normalizeLayoutItemsForCanvas(
      area.layoutObjects || [],
      area.id,
    );
    setDraftTables(normalizedTables);
    setBaselineTables(normalizedTables.map((table) => ({ ...table })));
    setDeletedTableIds([]);
    setLayoutItems(normalizedLayoutItems);
    setBaselineLayoutItems(normalizedLayoutItems.map((item) => ({ ...item })));
    setSelectedLayoutItemId(null);
    setLocalSelectedTableId(normalizedTables[0]?.id || null);
    setSaveError("");
    setShowLeaveConfirm(false);
    setFloorSizeDraft({
      canvasSize: area.canvasSize || "standard",
      canvasWidth: area.canvasWidth || 1200,
      canvasHeight: area.canvasHeight || 720,
    });
    undoStackRef.current = [];
    redoStackRef.current = [];
  }, [
    isOpen,
    area?.id,
    areaTablesSignature,
    areaObjectsSignature,
    canvasSize,
    canvasWidth,
    canvasHeight,
  ]);  const canUndo = undoStackRef.current.length > 0;
  const canRedo = redoStackRef.current.length > 0;
  function safePercent(value: number, fallback: number) {
    return Number.isFinite(value) ? value : fallback;
  }
  function roundPercent(value: number) {
    return Number(value.toFixed(2));
  }
  function snapPercent(
    value: number,
    min: number,
    max: number,
    axis: "x" | "y" = "x",
  ) {
    const safeValue = Number.isFinite(value) ? value : min;
    if (!snapEnabled) {
      return roundPercent(clamp(safeValue, min, max));
    }
    const axisSize = axis === "x" ? canvasWidth : canvasHeight;
    const snapStep =
      axisSize > 0 ? (GRID_SIZE_PX / axisSize) * 100 : SNAP_STEP;
    /*
      Important:
      When snap is enabled, rounding can stop a table before it reaches the
      real min/max edge. If the pointer is close to an edge, clamp directly
      to that edge so rotated tables can touch the canvas boundary.
    */
    if (safeValue <= min + snapStep / 2) {
      return roundPercent(min);
    }
    if (safeValue >= max - snapStep / 2) {
      return roundPercent(max);
    }
    const snappedValue = Math.round(safeValue / snapStep) * snapStep;
    return roundPercent(clamp(snappedValue, min, max));
  }
  function normalizeRotation(value: number) {
    if (!Number.isFinite(value)) return 0;
    const normalized = value % 360;
    return Math.round(normalized < 0 ? normalized + 360 : normalized);
  }
  function getTableVisualSize(table: RestaurantTable) {
    const widthPercent = clamp(
      safePercent(table.width, DEFAULT_TABLE_SIZE),
      MIN_TABLE_SIZE,
      MAX_TABLE_SIZE,
    );
    const heightPercent = clamp(
      safePercent(table.height, DEFAULT_TABLE_SIZE),
      MIN_TABLE_SIZE,
      MAX_TABLE_SIZE,
    );
    return {
      widthPx: Math.max(
        MIN_TABLE_VISUAL_WIDTH,
        Math.round((canvasWidth * widthPercent) / 100),
      ),
      heightPx: Math.max(
        MIN_TABLE_VISUAL_HEIGHT,
        Math.round((canvasHeight * heightPercent) / 100),
      ),
    };
  }
  function getTableDragBoundsPercent(table: RestaurantTable) {
    const { widthPx, heightPx } = getTableVisualSize(table);
    const angle = (normalizeRotation(table.rotation || 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const rotatedWidthPx = widthPx * cos + heightPx * sin;
    const rotatedHeightPx = widthPx * sin + heightPx * cos;
    /*
      table.x/table.y are stored as the top-left of the unrotated wrapper.
      The visible table rotates around the wrapper center.
      So we calculate the visible rotated bounding box in pixels first,
      then convert the allowed wrapper movement back to canvas percent.
      This allows 90/270 degree rectangle tables to touch left/right edges,
      while still preventing them from going outside top/bottom.
    */
    const minX =
      canvasWidth > 0 ? ((rotatedWidthPx - widthPx) / 2 / canvasWidth) * 100 : 0;
    const maxX =
      canvasWidth > 0
        ? 100 - ((widthPx + rotatedWidthPx) / 2 / canvasWidth) * 100
        : 100 - table.width;
    const minY =
      canvasHeight > 0
        ? ((rotatedHeightPx - heightPx) / 2 / canvasHeight) * 100
        : 0;
    const maxY =
      canvasHeight > 0
        ? 100 - ((heightPx + rotatedHeightPx) / 2 / canvasHeight) * 100
        : 100 - table.height;
    return {
      minX: roundPercent(Math.min(minX, maxX)),
      minY: roundPercent(Math.min(minY, maxY)),
      maxX: roundPercent(Math.max(minX, maxX)),
      maxY: roundPercent(Math.max(minY, maxY)),
    };
  }
  function normalizeTableToCanvas(table: RestaurantTable): RestaurantTable {
    const width = roundPercent(
      clamp(
        safePercent(table.width, DEFAULT_TABLE_SIZE),
        MIN_TABLE_SIZE,
        MAX_TABLE_SIZE,
      ),
    );
    const height = roundPercent(
      clamp(
        safePercent(table.height, DEFAULT_TABLE_SIZE),
        MIN_TABLE_SIZE,
        MAX_TABLE_SIZE,
      ),
    );
    const normalizedTable: RestaurantTable = {
      ...table,
      name: table.name || "Table",
      seats: clamp(Math.round(safePercent(table.seats, 4)), 0, 20),
      shape: table.shape === "rectangle" ? "rectangle" : "round",
      width,
      height,
      rotation: normalizeRotation(table.rotation || 0),
      opacity: roundPercent(
        clamp(safePercent(table.opacity ?? 100, 100), 0, 100),
      ),
      labelFontSize: clamp(
        Math.round(
          safePercent(
            table.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
            DEFAULT_TABLE_LABEL_FONT_SIZE,
          ),
        ),
        MIN_TABLE_LABEL_FONT_SIZE,
        MAX_TABLE_LABEL_FONT_SIZE,
      ),
    };
    const bounds = getTableDragBoundsPercent(normalizedTable);
    return {
      ...normalizedTable,
      x: roundPercent(clamp(safePercent(table.x, 10), bounds.minX, bounds.maxX)),
      y: roundPercent(clamp(safePercent(table.y, 10), bounds.minY, bounds.maxY)),
    };
  }
  function getPointerAngle(
    pointerClientX: number,
    pointerClientY: number,
    centerClientX: number,
    centerClientY: number,
  ) {
    return (
      (Math.atan2(
        pointerClientY - centerClientY,
        pointerClientX - centerClientX,
      ) *
        180) /
      Math.PI
    );
  }  useEffect(() => {
    if (!isOpen) return;
    function handleLayoutShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;
      const key = event.key.toLowerCase();
      const hasModifier = event.ctrlKey || event.metaKey;
      if (hasModifier && key === "z" && !event.shiftKey) {
        event.preventDefault();
        undoLayout();
        return;
      }
      if (
        (hasModifier && key === "y") ||
        (hasModifier && event.shiftKey && key === "z")
      ) {
        event.preventDefault();
        redoLayout();
        return;
      }
      if (hasModifier && key === "c") {
        event.preventDefault();
        copySelectedTable();
        return;
      }
      if (hasModifier && key === "x") {
        event.preventDefault();
        cutSelectedTable();
        return;
      }
      if (hasModifier && key === "v") {
        event.preventDefault();
        void pasteCopiedTable();
        return;
      }
      if ((hasModifier && key === "d") || (!hasModifier && key === "d")) {
        event.preventDefault();
        void duplicateSelectedTable();
        return;
      }
      if (hasModifier && key === "g") {
        event.preventDefault();
        setGridEnabled((current) => !current);
        return;
      }
      if (hasModifier && key === "s") {
        event.preventDefault();
        setSnapEnabled((current) => !current);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        requestSelectedDelete();
      }
    }
    window.addEventListener("keydown", handleLayoutShortcut);
    return () => {
      window.removeEventListener("keydown", handleLayoutShortcut);
    };
  }, [
    isOpen,
    selectedTable,
    selectedLayoutItemId,
    draftTables,
    deletedTableIds,
    isCreating,
    isSaving,
    isDeleting,
  ]);  useEffect(() => {
  if (!isOpen) return;

  function handleKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const isTyping =
      target?.tagName === "INPUT" ||
      target?.tagName === "TEXTAREA" ||
      target?.isContentEditable;

    if (isTyping) return;

    if (event.code === "Space") {
      isSpacePressedRef.current = true;
    }
  }

  function handleKeyUp(event: KeyboardEvent) {
    if (event.code === "Space") {
      isSpacePressedRef.current = false;
    }
  }

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);

  return () => {
    window.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("keyup", handleKeyUp);
    isSpacePressedRef.current = false;
  };
}, [isOpen]);
    useEffect(() => {
    if (!isOpen) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    function handleNativeWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = event.deltaY > 0 ? -1 : 1;
      const nextZoom = zoom + direction * 0.08;
      zoomToViewportCenter(nextZoom);
    }
    viewport.addEventListener("wheel", handleNativeWheel, {
      passive: false,
    });
    return () => {
      viewport.removeEventListener("wheel", handleNativeWheel);
    };
  }, [isOpen, zoom, canvasWidth, canvasHeight]);

  useEffect(() => {
    if (!isOpen) return;

    const timeout = window.setTimeout(() => {
      fitCanvasToView();

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          centerWorkspace();
        });
      });
    }, 120);

    return () => window.clearTimeout(timeout);
  }, [isOpen, area?.id, canvasWidth, canvasHeight]);

  function getSnapshot(): EditorSnapshot {
    return {
      tables: draftTables.map((table) => ({ ...table })),
      deletedIds: [...deletedTableIds],
      selectedId: localSelectedTableId,
      layoutItems: layoutItems.map((item) => ({ ...item })),
      selectedLayoutItemId,
    };
  }
  function applySnapshot(snapshot: EditorSnapshot) {
    setDraftTables(snapshot.tables.map((table) => ({ ...table })));
    setDeletedTableIds([...snapshot.deletedIds]);
    setLocalSelectedTableId(snapshot.selectedId);
    setLayoutItems((snapshot.layoutItems || []).map((item) => ({ ...item })));
    setSelectedLayoutItemId(snapshot.selectedLayoutItemId || null);
    if (snapshot.selectedId) {
      onSelectTable(snapshot.selectedId);
    }
  }
  function pushUndoSnapshot() {
    undoStackRef.current.push(getSnapshot());
    redoStackRef.current = [];
  }
  function setLayoutItemsWithUndo(
    action: FloorLayoutItem[] | ((current: FloorLayoutItem[]) => FloorLayoutItem[]),
  ) {
    pushUndoSnapshot();
    setSaveError("");
    setLayoutItems(action);
  }
  function undoLayout() {
    const previous = undoStackRef.current.pop();
    if (!previous) return;
    redoStackRef.current.push(getSnapshot());
    applySnapshot(previous);
    setSaveError("");
  }
  function redoLayout() {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(getSnapshot());
    applySnapshot(next);
    setSaveError("");
  }
  function updateLayoutItem(itemId: string, patch: Partial<FloorLayoutItem>) {
    pushUndoSnapshot();
    setSaveError("");
    setLayoutItems((current) =>
      current.map((item) =>
        item.id === itemId ? ({ ...item, ...patch } as FloorLayoutItem) : item,
      ),
    );
  }
  function deleteLayoutItem(itemId: string) {
    pushUndoSnapshot();
    setSaveError("");
    setLayoutItems((current) => current.filter((item) => item.id !== itemId));
    setSelectedLayoutItemId(null);
  }
  function clearEditorSelection() {
    setSelectedLayoutItemId(null);
    setLocalSelectedTableId(null);
    setActiveDragTableId(null);
    setActiveResizeTableId(null);
    setActiveRotateTableId(null);
  }
  function selectTableInEditor(tableId: string) {
    setSelectedLayoutItemId(null);
    setLocalSelectedTableId(tableId);
    onSelectTable(tableId);
  }
  function selectLayoutItemInEditor(itemId: string | null) {
    if (!itemId) {
      clearEditorSelection();
      return;
    }
    setSelectedLayoutItemId(itemId);
    setLocalSelectedTableId(null);
    setActiveDragTableId(null);
    setActiveResizeTableId(null);
    setActiveRotateTableId(null);
  }
  function isEmptyEditorTarget(target: HTMLElement | null) {
    if (!target) return false;
    return !target.closest(
      "button, input, textarea, select, [data-table-node='true'], [data-layout-object-node='true'], [data-layout-line-node='true'], [data-layout-control='true']",
    );
  }
  function resetDraft() {
    if (isSaving || isCreating || isDeleting) return;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setDraftTables(baselineTables.map((table) => normalizeTableToCanvas(table)));
    setLayoutItems(baselineLayoutItems.map((item) => ({ ...item })));
    setSelectedLayoutItemId(null);
    setDeletedTableIds([]);
    setLocalSelectedTableId(baselineTables[0]?.id || null);
    setSaveError("");
  }
  function updateDraftTable(
    tableId: string,
    patch: Partial<
      Pick<RestaurantTable, "name" | "seats" | "shape" | "width" | "height" | "rotation" | "opacity" | "labelFontSize">
    >,
  ) {
    pushUndoSnapshot();
    setSaveError("");
    setDraftTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;
        return normalizeTableToCanvas({
          ...table,
          ...patch,
          name:
            typeof patch.name === "string"
              ? patch.name.trimStart()
              : table.name,
          seats:
            typeof patch.seats === "number"
              ? clamp(Math.round(patch.seats), 0, 20)
              : table.seats,
          width:
            typeof patch.width === "number"
              ? patch.width
              : table.width,
          height:
            typeof patch.height === "number"
              ? patch.height
              : table.height,
          rotation:
            typeof patch.rotation === "number"
              ? normalizeRotation(patch.rotation)
              : table.rotation || 0,
          opacity:
            typeof patch.opacity === "number"
              ? roundPercent(clamp(patch.opacity, 0, 100))
              : table.opacity ?? 100,
          labelFontSize:
            typeof patch.labelFontSize === "number"
              ? clamp(
                  Math.round(patch.labelFontSize),
                  MIN_TABLE_LABEL_FONT_SIZE,
                  MAX_TABLE_LABEL_FONT_SIZE,
                )
              : table.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
        });
      }),
    );
  }
  function getNextTableName() {
    const usedNames = new Set(
      draftTables.map((table) => table.name.trim().toLowerCase()),
    );
    for (let index = 1; index <= 999; index += 1) {
      const candidate = `T-${index}`;
      if (!usedNames.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
    return `T-${Date.now().toString().slice(-4)}`;
  }
  function getNextCopiedTableName(sourceName: string) {
    const cleanSourceName = sourceName.replace(/\s+Copy(?:\s+\d+)?$/i, "").trim();
    const usedNames = new Set(
      draftTables.map((table) => table.name.trim().toLowerCase()),
    );
    const firstCopy = `${cleanSourceName} Copy`;
    if (!usedNames.has(firstCopy.toLowerCase())) {
      return firstCopy;
    }
    for (let index = 2; index <= 999; index += 1) {
      const nextName = `${cleanSourceName} Copy ${index}`;
      if (!usedNames.has(nextName.toLowerCase())) {
        return nextName;
      }
    }
    return `${cleanSourceName} Copy ${Date.now().toString().slice(-4)}`;
  }
  function getNextTablePosition() {
    const centerPositions = [
      { x: 46, y: 42 },
      { x: 54, y: 42 },
      { x: 46, y: 54 },
      { x: 54, y: 54 },
      { x: 38, y: 42 },
      { x: 62, y: 42 },
      { x: 38, y: 54 },
      { x: 62, y: 54 },
      { x: 46, y: 30 },
      { x: 54, y: 30 },
      { x: 46, y: 66 },
      { x: 54, y: 66 },
      { x: 30, y: 42 },
      { x: 70, y: 42 },
      { x: 30, y: 54 },
      { x: 70, y: 54 },
    ];
    const freePosition = centerPositions.find((position) =>
      draftTables.every((table) => {
        const distanceX = Math.abs(table.x - position.x);
        const distanceY = Math.abs(table.y - position.y);
        return distanceX > 7 || distanceY > 7;
      }),
    );
    if (freePosition) return freePosition;
    const fallbackIndex = draftTables.length;
    return {
      x: clamp(35 + (fallbackIndex % 6) * 8, 18, 82),
      y: clamp(35 + (Math.floor(fallbackIndex / 6) % 5) * 8, 24, 78),
    };
  }
  async function createTable(tablePreset?: Partial<RestaurantTable>) {
    if (!area || isCreating || isSaving || isDeleting) return;
    try {
      pushUndoSnapshot();
      setIsCreating(true);
      setSaveError("");
      const nextTableName = getNextTableName();
      const nextPosition = getNextTablePosition();
      const layoutPayload = {
        name: nextTableName,
        seats: tablePreset?.seats ?? 4,
        capacity: tablePreset?.seats ?? 4,
        shape: tablePreset?.shape ?? "round",
        x: nextPosition.x,
        y: nextPosition.y,
        width: tablePreset?.width ?? DEFAULT_TABLE_SIZE,
        height: tablePreset?.height ?? DEFAULT_TABLE_SIZE,
        rotation: tablePreset?.rotation ?? 0,
        opacity: tablePreset?.opacity ?? 100,
        labelFontSize:
          tablePreset?.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
      };
      const createdTable = await api.request<RestaurantTableApi>("/tables", {
        method: "POST",
        body: JSON.stringify({
          areaId: area.id,
          ...layoutPayload,
        }),
      });
      await api.request<RestaurantTableApi>(`/tables/${createdTable.id}`, {
        method: "PATCH",
        body: JSON.stringify(layoutPayload),
      });
      const normalizedTable: RestaurantTable = {
        ...createdTable,
        id: createdTable.id,
        areaId: createdTable.areaId || area.id,
        areaName: createdTable.areaName || area.name,
        name: nextTableName,
        seats: tablePreset?.seats ?? 4,
        x: nextPosition.x,
        y: nextPosition.y,
        width: tablePreset?.width ?? DEFAULT_TABLE_SIZE,
        height: tablePreset?.height ?? DEFAULT_TABLE_SIZE,
        rotation: tablePreset?.rotation ?? 0,
        opacity: tablePreset?.opacity ?? 100,
        labelFontSize:
          tablePreset?.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
        shape: tablePreset?.shape ?? "round",
        status: createdTable.status || "Free",
      };
      setDraftTables((current) => [...current, normalizedTable]);
      setBaselineTables((current) => [...current, normalizedTable]);
      setSelectedLayoutItemId(null);
                          selectTableInEditor(normalizedTable.id);
    } catch (error) {
      undoStackRef.current.pop();
      const message =
        error instanceof Error ? error.message : "Could not create table.";
      setSaveError(message);
    } finally {
      setIsCreating(false);
    }
  }
  async function createTableFromPreset(tablePreset?: Partial<RestaurantTable>) {
    return createTable(tablePreset);
  }
  function copySelectedTable() {
    if (!selectedTable) return;
    clipboardRef.current = {
      table: { ...selectedTable },
      pasteCount: 0,
    };
    setSaveError(`Copied ${selectedTable.name}`);
  }
  function canDeleteTable(table: RestaurantTable) {
    return table.status === "Free";
  }
  function deleteTableDraft(table: RestaurantTable) {
    if (isDeleting || isSaving || isCreating) return;
    if (!canDeleteTable(table)) {
      setSaveError(
        "Only Free tables can be deleted. Occupied or Reserved tables are locked.",
      );
      return;
    }
    pushUndoSnapshot();
    setSaveError("");
    const nextTables = draftTables.filter(
      (currentTable) => currentTable.id !== table.id,
    );
    setDraftTables(nextTables);
    setDeletedTableIds((currentIds) =>
      currentIds.includes(table.id) ? currentIds : [...currentIds, table.id],
    );
    const nextTable = nextTables[0];
    if (nextTable) {
      selectTableInEditor(nextTable.id);
    } else {
      setLocalSelectedTableId(null);
    }
    if (clipboardRef.current?.table.id === table.id) {
      clipboardRef.current = null;
    }
  }
  function requestSelectedDelete() {
    if (isDeleting || isSaving || isCreating) return;
    if (selectedLayoutItemId) {
      setShowDeleteConfirm(true);
      return;
    }
    if (selectedTable) {
      if (!canDeleteTable(selectedTable)) {
        setSaveError(
          "Only Free tables can be deleted. Occupied or Reserved tables are locked.",
        );
        return;
      }
      setShowDeleteConfirm(true);
    }
  }
  function confirmSelectedDelete() {
    if (selectedLayoutItemId) {
      deleteLayoutItem(selectedLayoutItemId);
      setShowDeleteConfirm(false);
      return;
    }
    if (selectedTable) {
      deleteTableDraft(selectedTable);
      setShowDeleteConfirm(false);
    }
  }  function cutSelectedTable() {
    if (!selectedTable) return;
    if (!canDeleteTable(selectedTable)) {
      setSaveError(
        "Only Free tables can be cut. Occupied or Reserved tables are locked.",
      );
      return;
    }
    clipboardRef.current = {
      table: { ...selectedTable },
      pasteCount: 0,
    };
    deleteTableDraft(selectedTable);
  }
  async function createCopiedTable(sourceTable: RestaurantTable, pasteIndex = 1) {
    if (!area || isCreating || isSaving || isDeleting) return null;
    const nextX = clamp(sourceTable.x + 5 * pasteIndex, 8, 84);
    const nextY = clamp(sourceTable.y + 5 * pasteIndex, 8, 82);
    const layoutPayload = {
      name: getNextCopiedTableName(sourceTable.name),
      seats: sourceTable.seats,
      capacity: sourceTable.seats,
      shape: sourceTable.shape,
      x: nextX,
      y: nextY,
      width: sourceTable.width,
      height: sourceTable.height,
      rotation: sourceTable.rotation || 0,
    opacity: sourceTable.opacity ?? 100,
      labelFontSize:
        sourceTable.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
      };
    const createdTable = await api.request<RestaurantTableApi>("/tables", {
      method: "POST",
      body: JSON.stringify({
        areaId: area.id,
        ...layoutPayload,
      }),
    });
    await api.request<RestaurantTableApi>(`/tables/${createdTable.id}`, {
      method: "PATCH",
      body: JSON.stringify(layoutPayload),
    });
    const normalizedTable: RestaurantTable = {
      ...createdTable,
      id: createdTable.id,
      areaId: createdTable.areaId || area.id,
      areaName: createdTable.areaName || area.name,
      name: layoutPayload.name,
      seats: sourceTable.seats,
      x: nextX,
      y: nextY,
      width: sourceTable.width,
      height: sourceTable.height,
      rotation: sourceTable.rotation || 0,
      opacity: sourceTable.opacity ?? 100,
      labelFontSize:
        sourceTable.labelFontSize ?? DEFAULT_TABLE_LABEL_FONT_SIZE,
      shape: sourceTable.shape,
      status: "Free",
    };
    setDraftTables((current) => [...current, normalizedTable]);
    setBaselineTables((current) => [...current, normalizedTable]);
    setSelectedLayoutItemId(null);
                          selectTableInEditor(normalizedTable.id);
    return normalizedTable;
  }
  async function pasteCopiedTable() {
    const clipboard = clipboardRef.current;
    if (!clipboard || isCreating || isSaving || isDeleting) return;
    if (clipboard.pasteCount >= MAX_PASTE_PER_COPY) {
      setSaveError("Paste limit reached. You can paste only 5 copies at a time.");
      return;
    }
    try {
      pushUndoSnapshot();
      setIsCreating(true);
      setSaveError("");
      const pasteIndex = clipboard.pasteCount + 1;
      const pastedTable = await createCopiedTable(clipboard.table, pasteIndex);
      if (!pastedTable) return;
      clipboardRef.current = {
        ...clipboard,
        pasteCount: pasteIndex,
      };
    } catch (error) {
      undoStackRef.current.pop();
      const message =
        error instanceof Error ? error.message : "Could not paste table.";
      setSaveError(message);
    } finally {
      setIsCreating(false);
    }
  }
  async function duplicateSelectedTable() {
    if (!selectedTable || isCreating || isSaving || isDeleting) return;
    try {
      pushUndoSnapshot();
      setIsCreating(true);
      setSaveError("");
      await createCopiedTable(selectedTable, 1);
    } catch (error) {
      undoStackRef.current.pop();
      const message =
        error instanceof Error ? error.message : "Could not duplicate table.";
      setSaveError(message);
    } finally {
      setIsCreating(false);
    }
  }


  async function saveLayout() {
    if (!area || !hasUnsavedChanges || isSaving) return;
    const invalidTable = draftTables.find((table) => !table.name.trim());
    if (invalidTable) {
      setSaveError("Table name cannot be empty.");
      selectTableInEditor(invalidTable.id);
      return;
    }
    try {
      setIsSaving(true);
      setSaveError("");
      await Promise.all(
        deletedTableIds.map((tableId) =>
          api.request(`/tables/${tableId}`, {
            method: "DELETE",
          }),
        ),
      );
      await Promise.all(
        changedTables.map(({ tableId, patch }) =>
          api.request(`/tables/${tableId}`, {
            method: "PATCH",
            body: JSON.stringify(patch),
          }),
        ),
      );
      const savedTables = draftTables.map((table) =>
        normalizeTableToCanvas({
          ...table,
          name: table.name.trim(),
        }),
      );
      const blocks = layoutItems.filter((item) => item.type === "block");
      const lines = layoutItems.filter((item) => item.type === "line");
      const texts = layoutItems.filter((item) => item.type === "text");
      const zones = layoutItems.filter((item) => item.type === "zone");
      await api.request(`/floor-areas/${area.id}/layout`, {
        method: "PUT",
        body: JSON.stringify({
          canvasType: area.canvasSize || "standard",
          canvasWidth: area.canvasWidth || 1200,
          canvasHeight: area.canvasHeight || 720,
          layoutObjects: layoutItems,
          tables: savedTables,
          blocks,
          lines,
          texts,
          zones,
          meta: {
            source: "layout-editor",
            savedAt: new Date().toISOString(),
          },
        }),
      });
      setDraftTables(savedTables);
      setBaselineTables(savedTables);
      setBaselineLayoutItems(layoutItems.map((item) => ({ ...item })));
      setDeletedTableIds([]);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setShowLeaveConfirm(false);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          `softzeno-layout-objects:${area.id}`,
          JSON.stringify(layoutItems),
        );
        storeTableLabelSizes(area.id, savedTables);
      }
      window.dispatchEvent(new CustomEvent("softzeno:tables-layout-saved"));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save table layout.";
      setSaveError(message);
    } finally {
      setIsSaving(false);
    }
  }
  function requestClose() {
    if (isSaving || isCreating || isDeleting) return;
    if (typeof document !== "undefined") {
      const activeElement = document.activeElement as HTMLElement | null;
      activeElement?.blur?.();
    }
    if (hasUnsavedChanges) {
      setShowLeaveConfirm(true);
      return;
    }
    onClose();
  }
  function discardAndClose() {
    setShowLeaveConfirm(false);
    setDraftTables(baselineTables.map((table) => normalizeTableToCanvas(table)));
    setLayoutItems(baselineLayoutItems.map((item) => ({ ...item })));
    setSelectedLayoutItemId(null);
    setDeletedTableIds([]);
    undoStackRef.current = [];
    redoStackRef.current = [];
    onClose();
  }
  function startDrag(
    event: PointerEvent<HTMLButtonElement>,
    table: RestaurantTable,
  ) {
    if (!canvasRef.current || isSaving || isCreating || isDeleting) return;
    event.preventDefault();
    event.stopPropagation();
    const normalizedTable = normalizeTableToCanvas(table);
    pushUndoSnapshot();
    setActiveDragTableId(normalizedTable.id);
    setSelectedLayoutItemId(null);
                          selectTableInEditor(normalizedTable.id);
    setSaveError("");
    dragRef.current = {
      tableId: normalizedTable.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: normalizedTable.x,
      startY: normalizedTable.y,
      latestX: normalizedTable.x,
      latestY: normalizedTable.y,
      element: event.currentTarget,
      frameId: null,
    };
    event.currentTarget.style.transition = "none";
    event.currentTarget.style.willChange = "left, top";
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    const draggedTable = draftTables.find((table) => table.id === drag.tableId);
    if (!draggedTable) return;
    const normalizedTable = normalizeTableToCanvas(draggedTable);
    const canvasRect = canvas.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) return;
    const deltaXPercent =
      ((event.clientX - drag.startClientX) / canvasRect.width) * 100;
    const deltaYPercent =
      ((event.clientY - drag.startClientY) / canvasRect.height) * 100;
    const bounds = getTableDragBoundsPercent(normalizedTable);
    drag.latestX = snapPercent(
      drag.startX + deltaXPercent,
      bounds.minX,
      bounds.maxX,
      "x",
    );
    drag.latestY = snapPercent(
      drag.startY + deltaYPercent,
      bounds.minY,
      bounds.maxY,
      "y",
    );
    if (drag.frameId !== null) return;
    drag.frameId = window.requestAnimationFrame(() => {
      const currentDrag = dragRef.current;
      if (!currentDrag) return;
      currentDrag.element.style.left = currentDrag.latestX + "%";
      currentDrag.element.style.top = currentDrag.latestY + "%";
      currentDrag.frameId = null;
    });
  }
  function endDrag(event?: PointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.frameId !== null) {
      window.cancelAnimationFrame(drag.frameId);
    }
    const tableId = drag.tableId;
    const finalX = drag.latestX;
    const finalY = drag.latestY;
    drag.element.style.transition = "";
    drag.element.style.willChange = "";
    dragRef.current = null;
    setActiveDragTableId(null);
    setDraftTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;
        return normalizeTableToCanvas({
          ...table,
          x: finalX,
          y: finalY,
        });
      }),
    );
    if (event) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // ignored
      }
    }
  }
  function startResize(
    event: PointerEvent<HTMLSpanElement>,
    table: RestaurantTable,
  ) {
    if (!canvasRef.current || isSaving || isCreating || isDeleting) return;
    event.preventDefault();
    event.stopPropagation();
    const normalizedTable = normalizeTableToCanvas(table);
    pushUndoSnapshot();
    setActiveResizeTableId(normalizedTable.id);
    setSelectedLayoutItemId(null);
                          selectTableInEditor(normalizedTable.id);
    setSaveError("");
    resizeRef.current = {
      tableId: normalizedTable.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidth: normalizedTable.width,
      startHeight: normalizedTable.height,
      startRotation: normalizedTable.rotation || 0,
      latestWidth: normalizedTable.width,
      latestHeight: normalizedTable.height,
      frameId: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function startRotate(event: PointerEvent<HTMLSpanElement>, table: RestaurantTable) {
    if (isSaving || isCreating || isDeleting) return;
    const node = event.currentTarget.closest("[data-table-node='true']") as HTMLElement | null;
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    pushUndoSnapshot();
    setActiveRotateTableId(table.id);
    setSaveError("");
    const rect = node.getBoundingClientRect();
    const centerClientX = rect.left + rect.width / 2;
    const centerClientY = rect.top + rect.height / 2;
    const startPointerAngle = getPointerAngle(
      event.clientX,
      event.clientY,
      centerClientX,
      centerClientY,
    );
    rotateRef.current = {
      tableId: table.id,
      centerClientX,
      centerClientY,
      startPointerAngle,
      startRotation: table.rotation || 0,
      latestRotation: table.rotation || 0,
      frameId: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveRotate(event: PointerEvent<HTMLElement>) {
    const rotate = rotateRef.current;
    if (!rotate) return;
    event.preventDefault();
    const pointerAngle = getPointerAngle(
      event.clientX,
      event.clientY,
      rotate.centerClientX,
      rotate.centerClientY,
    );
    let nextRotation = normalizeRotation(
      rotate.startRotation + pointerAngle - rotate.startPointerAngle,
    );
    if (event.shiftKey) {
      nextRotation = Math.round(nextRotation / 15) * 15;
    }
    rotate.latestRotation = normalizeRotation(nextRotation);
    if (rotate.frameId !== null) return;
    rotate.frameId = window.requestAnimationFrame(() => {
      const currentRotate = rotateRef.current;
      if (!currentRotate) return;
      setDraftTables((currentTables) =>
        currentTables.map((table) =>
          table.id === currentRotate.tableId
            ? { ...table, rotation: currentRotate.latestRotation }
            : table,
        ),
      );
      currentRotate.frameId = null;
    });
  }
  function endRotate(event?: PointerEvent<HTMLElement>) {
    const rotate = rotateRef.current;
    if (!rotate) return;
    if (rotate.frameId !== null) {
      window.cancelAnimationFrame(rotate.frameId);
    }
    const tableId = rotate.tableId;
    const finalRotation = normalizeRotation(rotate.latestRotation);
    rotateRef.current = null;
    setActiveRotateTableId(null);
    setDraftTables((currentTables) =>
      currentTables.map((table) =>
        table.id === tableId
          ? normalizeTableToCanvas({ ...table, rotation: finalRotation })
          : table,
      ),
    );
    if (event) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // ignored
      }
    }
  }
  function moveResize(event: PointerEvent<HTMLElement>) {
    const resize = resizeRef.current;
    const canvas = canvasRef.current;
    if (!resize || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    const resizingTable = draftTables.find((table) => table.id === resize.tableId);
    if (!resizingTable) return;
    const canvasRect = canvas.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) return;
    const deltaClientX = event.clientX - resize.startClientX;
    const deltaClientY = event.clientY - resize.startClientY;
    const rotationRadians = ((resize.startRotation || 0) * Math.PI) / 180;
    const localDeltaX =
      deltaClientX * Math.cos(rotationRadians) +
      deltaClientY * Math.sin(rotationRadians);
    const localDeltaY =
      -deltaClientX * Math.sin(rotationRadians) +
      deltaClientY * Math.cos(rotationRadians);
    const deltaXPercent = (localDeltaX / canvasRect.width) * 100;
    const deltaYPercent = (localDeltaY / canvasRect.height) * 100;
    resize.latestWidth = snapPercent(
      resize.startWidth + deltaXPercent,
      MIN_TABLE_SIZE,
      MAX_TABLE_SIZE,
      "x",
    );
    resize.latestHeight = snapPercent(
      resize.startHeight + deltaYPercent,
      MIN_TABLE_SIZE,
      MAX_TABLE_SIZE,
      "y",
    );
    if (resize.frameId !== null) return;
    resize.frameId = window.requestAnimationFrame(() => {
      const currentResize = resizeRef.current;
      if (!currentResize) return;
      setDraftTables((currentTables) =>
        currentTables.map((table) => {
          if (table.id !== currentResize.tableId) return table;
          return normalizeTableToCanvas({
            ...table,
            width: currentResize.latestWidth,
            height: currentResize.latestHeight,
          });
        }),
      );
      currentResize.frameId = null;
    });
  }
  function endResize(event?: PointerEvent<HTMLElement>) {
    const resize = resizeRef.current;
    if (!resize) return;
    if (resize.frameId !== null) {
      window.cancelAnimationFrame(resize.frameId);
    }
    const tableId = resize.tableId;
    const finalWidth = resize.latestWidth;
    const finalHeight = resize.latestHeight;
    resizeRef.current = null;
    setActiveResizeTableId(null);
    setDraftTables((currentTables) =>
      currentTables.map((table) => {
        if (table.id !== tableId) return table;
        return normalizeTableToCanvas({
          ...table,
          width: finalWidth,
          height: finalHeight,
        });
      }),
    );
    if (event) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // ignored
      }
    }
  }
  if (!mounted || !isOpen || typeof document === "undefined") {
    return null;
  }
  const editor = (
    <>
      <div
        data-softzeno-layout-editor="true"
        className="layout-editor-premium fixed inset-0 z-[99999] h-[100dvh] w-screen overflow-hidden bg-[linear-gradient(180deg,#f8fafc_0%,#eef2f7_100%)] text-slate-950 dark:!bg-[#050814] dark:text-slate-50"
      >
        <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
          <header className="layout-editor-header flex h-14 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--topbar-bg)] px-4 backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-3">

              <button
                type="button"
                onClick={requestClose}
                disabled={isSaving || isCreating || isDeleting}
                className="sz-hover grid h-9 w-9 place-items-center rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-purple-500 dark:text-purple-300">
                  Layout Editor
                </p>
                <h2 className="truncate text-[15px] font-bold text-[var(--foreground)]">
                  {area?.name || "Select Area"}
                </h2>
              </div>
              {hasUnsavedChanges ? (
                <span className="hidden rounded-full border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-500 dark:text-amber-300 sm:inline-flex">
                  Unsaved changes
                </span>
              ) : (
                <span className="hidden rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-500 dark:text-emerald-300 sm:inline-flex">
                  Synced
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="layout-top-controls hidden min-w-[250px] items-center gap-2 lg:inline-flex">

  
              <div className="layout-toggle-group flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSnapEnabled((current) => !current)}
                  className={[
                    "h-7 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-black leading-none transition",
                    snapEnabled
                      ? "bg-emerald-100 text-emerald-700 shadow-sm shadow-emerald-500/10 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "text-slate-500 hover:bg-white hover:text-slate-950 dark:text-slate-300/80 dark:hover:bg-white/10 dark:hover:text-white",
                  ].join(" ")}
                  title={snapEnabled ? "Snap to 2% grid is ON" : "Snap is OFF"}
                >
                  Snap
                </button>
                <button
                  type="button"
                  onClick={() => setGridEnabled((current) => !current)}
                  className={[
                    "h-7 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-black leading-none transition",
                    gridEnabled
                      ? "bg-purple-100 text-purple-700 shadow-sm shadow-purple-500/10 dark:bg-purple-500/15 dark:text-purple-300"
                      : "text-slate-500 hover:bg-white hover:text-slate-950 dark:text-slate-300/80 dark:hover:bg-white/10 dark:hover:text-white",
                  ].join(" ")}
                  title={gridEnabled ? "Grid is visible" : "Grid is hidden"}
                >
                  Grid
                </button>
              </div>

              <input type="range"
    min={50}
    max={150}
    step={5}
    value={Math.round(zoom * 100)}
    onChange={(event) => zoomToViewportCenter(Number(event.target.value) / 100)}
    className="h-2.5 w-32 cursor-pointer appearance-none rounded-full border border-slate-200/80 bg-slate-300/90 accent-purple-600 shadow-inner shadow-slate-400/20 outline-none transition hover:bg-slate-300 dark:border-white/12 dark:bg-white/12 dark:accent-purple-400 2xl:w-40"
    title="Canvas zoom"
  />

  <span className="min-w-[42px] text-right text-[12px] font-black text-[var(--foreground)]">
    {Math.round(zoom * 100)}%
  </span>
  <button
  type="button"
  onClick={fitCanvasToView}
  className="rounded-xl border border-purple-200 bg-purple-100/80 px-2.5 py-2 text-[12px] font-black text-purple-700 shadow-sm shadow-purple-500/10 transition hover:border-purple-300 hover:bg-purple-200/80 hover:text-purple-800 dark:border-purple-400/15 dark:bg-purple-500/10 dark:text-purple-300 dark:hover:bg-purple-500/15"
  title="Fit canvas to screen"
>
  Fit
</button>
  <button
    type="button"
    onClick={() => {
  setZoom(1);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      centerWorkspace();
    });
  });
}}
    className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-black text-[var(--muted)] transition hover:bg-white/[0.08] hover:text-[var(--foreground)]"
    title="Reset zoom"
  >
    Reset
  </button>
</div>
              <button
                type="button"
                disabled={!canUndo}
                onClick={undoLayout}
                className="toolbar-btn toolbar-neutral inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={redoLayout}
                className="toolbar-btn toolbar-neutral inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </button>
              <button
  type="button"
  onClick={() => setShowFloorSizeModal(true)}
  disabled={isSaving || isCreating || isDeleting}
  className="toolbar-btn toolbar-violet hidden items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition disabled:cursor-not-allowed disabled:opacity-60 xl:inline-flex"
>
  <Ruler className="h-3.5 w-3.5 text-purple-500 dark:text-purple-300" />
  {canvasLabel} - {canvasWidth} x {canvasHeight} px
</button>

<LayoutObjectAddMenu
                areaId={area?.id ?? ""}
                items={layoutItems}
                onItemsChange={setLayoutItemsWithUndo}
                onSelectItem={selectLayoutItemInEditor}
                snapEnabled={snapEnabled}
                onAddTable={createTableFromPreset}
              />
                            {(selectedLayoutItem || selectedTable) ? (
                <button
                  type="button"
                  disabled={isSaving || isCreating || isDeleting}
                  onClick={requestSelectedDelete}
                  className={[
                    "toolbar-btn toolbar-danger layout-mobile-delete-btn hidden items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
                    isSaving || isCreating || isDeleting
                      ? "cursor-not-allowed opacity-50"
                      : "",
                  ].join(" ")}
                  title={selectedLayoutItem ? "Delete selected object" : "Delete selected table"}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              ) : null}<button
                type="button"
                disabled={
                  !hasUnsavedChanges || isSaving || isCreating || isDeleting
                }
                onClick={() => setShowResetConfirm(true)}
                className={[
                  "toolbar-btn toolbar-reset inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
                  hasUnsavedChanges && !isSaving && !isCreating && !isDeleting
                    ? ""
                    : "cursor-not-allowed opacity-50",
                ].join(" ")}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
              <button
                type="button"
                disabled={
                  !hasUnsavedChanges || isSaving || isCreating || isDeleting
                }
                onClick={saveLayout}
                className={[
                  "toolbar-btn toolbar-save inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
                  hasUnsavedChanges && !isSaving && !isCreating && !isDeleting
                    ? ""
                    : "cursor-not-allowed opacity-50",
                ].join(" ")}
              >
                <Save className="h-3.5 w-3.5" />
                {isSaving ? "Saving..." : "Save Layout"}
              </button>
              <button
                type="button"
                onClick={requestClose}
                disabled={isSaving || isCreating || isDeleting}
                className="sz-hover grid h-9 w-9 place-items-center rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>
          {!area ? (
            <div className="grid min-h-0 flex-1 place-items-center overflow-hidden p-4">
              <div className="max-w-md rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 text-center">
                <Info className="mx-auto h-8 w-8 text-purple-500 dark:text-purple-300" />
                <h3 className="mt-4 text-lg font-bold text-[var(--foreground)]">
                  Select one area first
                </h3>
              </div>
            </div>
          ) : (
            <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_310px] gap-4 overflow-hidden p-4 max-xl:grid-cols-[minmax(0,1fr)_300px] max-lg:grid-cols-1">
              <section
                data-layout-canvas-shell="true"
                onPointerMove={(event) => {
                  moveDrag(event);
                  moveResize(event);
                  moveRotate(event);
                }}
                onPointerUp={(event) => {
                  endDrag();
                  endResize(event);
                  endRotate(event);
                }}
                onPointerCancel={(event) => {
                  endDrag();
                  endResize(event);
                  endRotate(event);
                }}
                className="layout-stage-shell relative min-h-0 overflow-hidden rounded-[28px] border border-slate-200/80 bg-slate-50/85 shadow-none outline-none ring-0 backdrop-blur-xl [outline:0!important] focus:outline-none focus:ring-0 focus-visible:outline-none dark:border-white/12 dark:bg-[rgba(9,11,20,0.82)] dark:shadow-none max-lg:min-h-[560px]"
              >
                <div className="hidden">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_10%,rgba(168,85,247,0.045),transparent_34%),linear-gradient(to_right,rgba(15,23,42,0.052)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,23,42,0.052)_1px,transparent_1px)] bg-[size:auto,40px_40px,40px_40px] dark:bg-[radial-gradient(circle_at_top_left,rgba(124,58,237,0.13),transparent_36%),linear-gradient(to_right,rgba(255,255,255,0.055)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.055)_1px,transparent_1px)] dark:bg-[size:auto,40px_40px,40px_40px]" />
                </div>
<div
                  data-layout-viewport="true"
                  ref={viewportRef}
                  onPointerDown={startViewportPan}
                  onPointerMove={moveViewportPan}
                  onPointerUp={endViewportPan}
                  onPointerCancel={endViewportPan}
                  onTouchStart={handleViewportTouchStart}
                  onTouchMove={handleViewportTouchMove}
                  onTouchEnd={handleViewportTouchEnd}
                  className="layout-stage-viewport absolute inset-0 cursor-grab overflow-auto bg-transparent outline-none ring-0 [outline:0!important] active:cursor-grabbing [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent dark:[&::-webkit-scrollbar-thumb]:bg-white/18"
                  style={{ touchAction: "none" }}
                >
                  <div
  ref={workspaceRef}
  className="grid place-items-center"
  style={{
    width: `${canvasWidth * zoom + WORKSPACE_PADDING * 2}px`,
                      height: `${canvasHeight * zoom + WORKSPACE_PADDING * 2}px`,
                      minWidth: "100%",
                      minHeight: "100%",
                    }}
                  >
                    <div
                      className="relative"
                      style={{
                        width: `${canvasWidth * zoom}px`,
                        height: `${canvasHeight * zoom}px`,
                      }}
                    >
                      <div
                        ref={canvasRef}
                        className="softzeno-floor-canvas layout-grid-canvas relative origin-top-left rounded-[24px] border" data-layout-canvas="true"
                        style={{
                          width: `${canvasWidth}px`,
                          height: `${canvasHeight}px`,
                          transform: `scale(${zoom})`,
                          transformOrigin: "top left",
                        
                      backgroundColor: "var(--floor-canvas-bg)",
                      backgroundImage: gridEnabled
                        ? "linear-gradient(to right, var(--floor-grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--floor-grid-line) 1px, transparent 1px)"
                        : "none",
                      backgroundSize: gridEnabled ? `${GRID_SIZE_PX}px ${GRID_SIZE_PX}px` : "auto",
                      backgroundPosition: "0 0",
}}
                      >
                    <LayoutObjectsLayer
                      areaId={area.id}
                      items={layoutItems}
                      onItemsChange={setLayoutItems}
                      onBeforeHistory={pushUndoSnapshot}
                      canvasRef={canvasRef}
                      selectedItemId={selectedLayoutItemId}
                      onSelectItem={selectLayoutItemInEditor}
                      snapEnabled={snapEnabled}
                    />

{draftTables.map((table) => {
                    const normalizedTable = normalizeTableToCanvas(table);
                    const selected = selectedTable?.id === normalizedTable.id;
                    const isDragging = activeDragTableId === normalizedTable.id;
                    const isResizing = activeResizeTableId === normalizedTable.id;
                    const { widthPx: tableVisualWidth, heightPx: tableVisualHeight } =
                      getTableVisualSize(normalizedTable);
                    return (
                      <button
                        key={normalizedTable.id}
                        data-table-node="true"
                        data-table-id={normalizedTable.id}
                        type="button"
                        tabIndex={-1}
                        onPointerDown={(event) => startDrag(event, normalizedTable)}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedLayoutItemId(null);
                          selectTableInEditor(normalizedTable.id);
                        }}
                        className={[
  "group absolute z-10 touch-none cursor-grab select-none overflow-visible border-0 bg-transparent p-0 outline-none ring-0 [outline:0!important] [box-shadow:none!important] active:cursor-grabbing focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus:[outline:0!important] focus:[box-shadow:none!important] focus-visible:[outline:0!important] focus-visible:[box-shadow:none!important]",
  isDragging ? "z-30" : "",
].join(" ")}
                        style={{
                          left: `${normalizedTable.x}%`,
                          top: `${normalizedTable.y}%`,
                          width: `${tableVisualWidth}px`,
                          height: `${tableVisualHeight}px`,
                          outline: "0 solid transparent",
                          zIndex: 30,
                        }}
                      >
                        <div
                            data-table-rotator="true"
                            className="absolute inset-0 z-[5] origin-center overflow-visible"
                            style={{
                              transform: `rotate(${normalizedTable.rotation || 0}deg)`,
                            opacity: Math.max(0.05, Math.min(1, (normalizedTable.opacity ?? 100) / 100)),
                              transformOrigin: "center center",
                            }}
                          >
                            <TableVisual
                          table={normalizedTable}
                          selected={selected}
                          widthPx={tableVisualWidth}
                          heightPx={tableVisualHeight}
                          isResizing={isResizing}
                        />
                            <ResizeGrip
                          table={normalizedTable}
                          onStart={(event) => startResize(event, normalizedTable)}
                        />
                            {selected ? (
                          <RotateGrip
                            table={normalizedTable}
                            onStart={(event) => startRotate(event, normalizedTable)}
                            onMove={moveRotate}
                            onEnd={endRotate}
                          />
                        ) : null}
                          </div>
                      </button>
                    );
                  })}
                  </div>
                </div>
                </div>
                </div>
          
              </section>
              {(selectedTable || selectedLayoutItem) ? (
                <button
                  type="button"
                  onClick={() => setMobilePropertiesOpen((current) => !current)}
                  className="layout-mobile-properties-toggle lg:hidden"
                  aria-expanded={mobilePropertiesOpen}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span>{mobilePropertiesOpen ? "Hide Panel" : "Properties"}</span>
                </button>
              ) : null}
              <aside
                tabIndex={-1}
                data-mobile-open={mobilePropertiesOpen ? "true" : "false"}
                className="layout-properties-panel min-h-0 overflow-y-auto rounded-[22px] border border-slate-200/90 bg-white/94 p-3 shadow-none outline-none ring-0 backdrop-blur-xl [outline:0!important] focus:outline-none focus:ring-0 focus-visible:outline-none dark:border-white/10 dark:bg-[#070d18] dark:shadow-none [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent dark:[&::-webkit-scrollbar-thumb]:bg-white/18"
              >
                <div className="layout-mobile-properties-header lg:hidden">
                  <div>
                    <p>Selected</p>
                    <h3>{selectedLayoutItem ? "Object Properties" : "Table Properties"}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobilePropertiesOpen(false)}
                    aria-label="Close properties panel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {selectedLayoutItem ? (
                  <LayoutObjectPropertiesPanel
                    item={selectedLayoutItem}
                    onUpdate={updateLayoutItem}
                    onDelete={deleteLayoutItem}
                  />
                ) : (
                  <>
                    <TablePropertiesPanel
                      table={selectedTable}
                      onUpdate={updateDraftTable}
                    />
                    {selectedTable ? (
                      <div className="mt-4 border-t border-slate-200/80 pt-4 dark:border-white/10">
                        <button
                          type="button"
                          disabled={
                            isDeleting ||
                            isSaving ||
                            selectedTable.status !== "Free"
                          }
                          onClick={() => requestSelectedDelete()}
                          className={[
                            "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-[12px] font-black transition",
                            selectedTable.status === "Free"
                              ? "border-red-200 bg-red-50 text-red-600 hover:border-red-300 hover:bg-red-100 dark:border-red-400/25 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15"
                              : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/12 dark:bg-white/[0.08] dark:text-white/30",
                          ].join(" ")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Table
                        </button>
                        {selectedTable.status !== "Free" ? (
                          <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-500 dark:text-slate-300/75">
                            Only Free tables can be deleted.
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </aside>
            </main>
          )}
        </div>
      </div>
      <FloorSizeModal
        open={showFloorSizeModal}
        isSaving={isSaving}
        draft={floorSizeDraft}
        onChange={setFloorSizeDraft}
        onCancel={() => setShowFloorSizeModal(false)}
        onSave={saveFloorSize}
      />
      <LeaveConfirmModal
        open={showLeaveConfirm}
        isSaving={isSaving}
        onCancel={() => setShowLeaveConfirm(false)}
        onSave={saveLayout}
        onDiscard={discardAndClose}
      />
      <ConfirmActionModal
        open={showResetConfirm}
        tone="rose"
        eyebrow="Reset Layout"
        title="Reset layout changes?"
        message="This will discard all unsaved table and object changes and restore the last saved layout."
        confirmLabel="Reset Changes"
        isBusy={isSaving || isCreating || isDeleting}
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={() => {
          resetDraft();
          setShowResetConfirm(false);
        }}
      />
      <ConfirmActionModal
        open={showDeleteConfirm}
        tone="red"
        eyebrow="Delete Item"
        title={selectedLayoutItem ? "Delete selected object?" : "Delete selected table?"}
        message={
          selectedLayoutItem
            ? "This will remove the selected layout object. You can still cancel before saving."
            : "This will remove the selected table from this layout. You can still cancel before saving."
        }
        confirmLabel={selectedLayoutItem ? "Delete Object" : "Delete Table"}
        isBusy={isSaving || isCreating || isDeleting}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={confirmSelectedDelete}
      />
    </>
  );
  async function saveFloorSize() {
    if (!area || isSaving) return;
    const safeCanvasWidth = clamp(
      Math.round(floorSizeDraft.canvasWidth || 1200),
      600,
      2000,
    );
    const safeCanvasHeight = clamp(
      Math.round(floorSizeDraft.canvasHeight || 720),
      500,
      1600,
    );
    try {
      setIsSaving(true);
      setSaveError("");
      await api.request(`/floor-areas/${area.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          canvasSize: floorSizeDraft.canvasSize,
          canvasWidth: safeCanvasWidth,
          canvasHeight: safeCanvasHeight,
        }),
      });
      window.dispatchEvent(new CustomEvent("softzeno:tables-layout-saved"));
      setShowFloorSizeModal(false);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not update floor size.",
      );
    } finally {
      setIsSaving(false);
    }
  }  
  function centerWorkspace() {
  const viewport = viewportRef.current;
  const workspace = workspaceRef.current;

  if (!viewport || !workspace) return;

  viewport.scrollLeft = Math.max(
    0,
    (workspace.scrollWidth - viewport.clientWidth) / 2,
  );

  viewport.scrollTop = Math.max(
    0,
    (workspace.scrollHeight - viewport.clientHeight) / 2,
  );
}
function fitCanvasToView() {
  const viewport = viewportRef.current;
  if (!viewport) return;

  const availableWidth = viewport.clientWidth - 96;
  const availableHeight = viewport.clientHeight - 96;

  const fitZoom = Math.min(
    availableWidth / canvasWidth,
    availableHeight / canvasHeight,
    1,
  );

  setZoom(clamp(fitZoom, 0.5, 1.5));

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      centerWorkspace();
    });
  });
}
function zoomToViewportCenter(nextZoomRaw: number) {
  const viewport = viewportRef.current;
  const nextZoom = clamp(nextZoomRaw, 0.5, 1.5);

  setZoom(nextZoom);

  window.requestAnimationFrame(() => {
    if (!viewport) return;

    const workspace = viewport.firstElementChild as HTMLElement | null;
    if (!workspace) return;

    viewport.scrollLeft = Math.max(
      0,
      (workspace.scrollWidth - viewport.clientWidth) / 2,
    );

    viewport.scrollTop = Math.max(
      0,
      (workspace.scrollHeight - viewport.clientHeight) / 2,
    );
  });
}
function zoomAtPoint(nextZoomRaw: number, clientX: number, clientY: number) {
  const viewport = viewportRef.current;
  if (!viewport) {
    setZoom(clamp(nextZoomRaw, 0.5, 1.5));
    return;
  }

  const nextZoom = clamp(nextZoomRaw, 0.5, 1.5);
  const rect = viewport.getBoundingClientRect();

  const offsetX = clientX - rect.left;
  const offsetY = clientY - rect.top;

  const contentX = (viewport.scrollLeft + offsetX) / zoom;
  const contentY = (viewport.scrollTop + offsetY) / zoom;

  setZoom(nextZoom);

  window.requestAnimationFrame(() => {
    viewport.scrollLeft = contentX * nextZoom - offsetX;
    viewport.scrollTop = contentY * nextZoom - offsetY;
  });
}

function handleViewportWheel(event: React.WheelEvent<HTMLDivElement>) {
  if (!event.ctrlKey && !event.metaKey) return;

  event.preventDefault();

  const direction = event.deltaY > 0 ? -1 : 1;
  const nextZoom = zoom + direction * 0.08;

  zoomAtPoint(nextZoom, event.clientX, event.clientY);
}

function startViewportPan(event: React.PointerEvent<HTMLDivElement>) {
  const viewport = viewportRef.current;
  if (!viewport) return;
  const target = event.target as HTMLElement;
  const isInteractive = !isEmptyEditorTarget(target);
  if (event.button === 0 && !isInteractive && !isSpacePressedRef.current) {
    clearEditorSelection();
  }
  const shouldPan =
    event.button === 1 || isSpacePressedRef.current || event.button === 0;
  if (!shouldPan || isInteractive) return;
  event.preventDefault();

  panStateRef.current = {
    active: true,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: viewport.scrollLeft,
    scrollTop: viewport.scrollTop,
  };

  viewport.setPointerCapture(event.pointerId);
}

function moveViewportPan(event: React.PointerEvent<HTMLDivElement>) {
  const viewport = viewportRef.current;
  const pan = panStateRef.current;

  if (!viewport || !pan.active || pan.pointerId !== event.pointerId) return;

  event.preventDefault();

  viewport.scrollLeft = pan.scrollLeft - (event.clientX - pan.startX);
  viewport.scrollTop = pan.scrollTop - (event.clientY - pan.startY);
}

function endViewportPan(event: React.PointerEvent<HTMLDivElement>) {
  const viewport = viewportRef.current;
  const pan = panStateRef.current;

  if (!viewport || !pan.active || pan.pointerId !== event.pointerId) return;

  panStateRef.current.active = false;
  panStateRef.current.pointerId = null;

  try {
    viewport.releasePointerCapture(event.pointerId);
  } catch {
    // ignored
  }
}

function getTouchDistance(touches: React.TouchList) {
  const first = touches[0];
  const second = touches[1];

  return Math.hypot(
    first.clientX - second.clientX,
    first.clientY - second.clientY,
  );
}

function getTouchCenter(touches: React.TouchList) {
  const first = touches[0];
  const second = touches[1];

  return {
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
  };
}

function handleViewportTouchStart(event: React.TouchEvent<HTMLDivElement>) {
  if (event.touches.length !== 2) return;

  pinchStateRef.current = {
    distance: getTouchDistance(event.touches),
    zoom,
  };
}

function handleViewportTouchMove(event: React.TouchEvent<HTMLDivElement>) {
  const pinch = pinchStateRef.current;

  if (!pinch || event.touches.length !== 2) return;

  event.preventDefault();

  const distance = getTouchDistance(event.touches);
  const center = getTouchCenter(event.touches);
  const ratio = distance / pinch.distance;

  zoomAtPoint(pinch.zoom * ratio, center.x, center.y);
}

function handleViewportTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
  if (event.touches.length < 2) {
    pinchStateRef.current = null;
  }
}
  return createPortal(editor, document.body);
}
function RotateGrip({
  table,
  onStart,
  onMove,
  onEnd,
}: {
  table: RestaurantTable;
  onStart: (event: PointerEvent<HTMLSpanElement>) => void;
  onMove: (event: PointerEvent<HTMLElement>) => void;
  onEnd: (event: PointerEvent<HTMLElement>) => void;
}) {
  return (
    <span
      role="button"
      tabIndex={-1}
      aria-label={`Rotate ${table.name}`}
      onPointerDown={onStart}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      className={[
        "absolute left-1/2 top-full z-[90] mt-4 grid h-10 w-10 -translate-x-1/2 place-items-center rounded-full",
        "border border-violet-300/70 bg-white/95 text-violet-700 shadow-[0_12px_28px_rgba(88,28,135,0.20)] backdrop-blur-md",
        "cursor-grab transition hover:scale-105 hover:border-violet-400 hover:bg-violet-50 active:cursor-grabbing active:scale-95",
        "dark:border-violet-300/35 dark:bg-slate-950/92 dark:text-violet-200 dark:shadow-[0_12px_28px_rgba(0,0,0,0.42)] dark:hover:bg-violet-500/14",
      ].join(" ")}
      title="Drag to rotate table. Hold Shift to snap 15Ãƒâ€šÃ‚Â°."
    >
      <RotateCcw className="h-4.5 w-4.5" />
    </span>
  );
}
function ResizeGrip({
  table,
  onStart,
}: {
  table: RestaurantTable;
  onStart: (event: PointerEvent<HTMLSpanElement>) => void;
}) {
  return (
    <span
      role="button"
      tabIndex={-1}
      aria-label={`Resize ${table.name}`}
      onPointerDown={onStart}
      className={[
        "absolute bottom-1 right-1 z-50 grid h-5 w-5 place-items-center rounded-md",
        "border border-purple-300/70 bg-white text-purple-700 shadow-[0_8px_24px_rgba(126,34,206,0.28)] backdrop-blur-md",
        "cursor-nwse-resize opacity-0 transition-all duration-150 ease-out",
        "hover:scale-105 hover:border-purple-500 hover:bg-purple-600 hover:text-white",
        "dark:border-white/12 dark:bg-black/85 dark:text-white/80 dark:shadow-black/35 dark:hover:bg-purple-500",
        "group-hover:opacity-100 group-focus-within:opacity-100",
      ].join(" ")}
    >
      <Maximize2 className="h-3 w-3" />
    </span>
  );
}
function FloorSizeModal({
  open,
  isSaving,
  draft,
  onChange,
  onCancel,
  onSave,
}: {
  open: boolean;
  isSaving: boolean;
  draft: {
    canvasSize: FloorCanvasSize;
    canvasWidth: number;
    canvasHeight: number;
  };
  onChange: (draft: {
    canvasSize: FloorCanvasSize;
    canvasWidth: number;
    canvasHeight: number;
  }) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  if (!open) return null;
  const presets: Array<{
    key: FloorCanvasSize;
    label: string;
    description: string;
    width: number;
    height: number;
  }> = [
    {
      key: "standard",
      label: "Standard",
      description: "Normal restaurant hall",
      width: 1200,
      height: 720,
    },
    {
      key: "wide",
      label: "Wide Hall",
      description: "Long banquet or open hall",
      width: 1440,
      height: 760,
    },
    {
      key: "square",
      label: "Square",
      description: "Balanced compact area",
      width: 900,
      height: 900,
    },
    {
      key: "tall",
      label: "Tall",
      description: "Narrow vertical floor",
      width: 900,
      height: 1200,
    },
  ];
  return (
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/35 px-4 backdrop-blur-sm dark:bg-black/75">
      <section className="w-full max-w-2xl overflow-hidden rounded-[28px] border border-[var(--border)] bg-[var(--panel-strong)] text-[var(--foreground)] shadow-[0_28px_90px_rgba(15,23,42,0.20)] backdrop-blur-2xl dark:shadow-black/55">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] p-5">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-purple-500 dark:text-purple-300">
              Floor Size
            </p>
            <h2 className="mt-1 text-xl font-black text-[var(--foreground)]">
              Change Canvas Size
            </h2>
            <p className="mt-1 text-sm font-medium text-[var(--muted)]">
              Tables keep their percentage positions. Only the floor shape
              changes.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] transition hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)] disabled:opacity-60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            {presets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() =>
                  onChange({
                    canvasSize: preset.key,
                    canvasWidth: preset.width,
                    canvasHeight: preset.height,
                  })
                }
                className={[
                  "rounded-2xl border p-4 text-left transition",
                  draft.canvasSize === preset.key
                    ? "border-purple-400/45 bg-purple-500/14"
                    : "border-[var(--border)] bg-[var(--panel-soft)] hover:bg-[var(--panel-hover)]",
                ].join(" ")}
              >
                <span className="block text-sm font-black text-[var(--foreground)]">
                  {preset.label}
                </span>
                <span className="mt-1 block text-xs font-semibold text-[var(--muted)]">
                  {preset.description}
                </span>
                <span className="mt-3 inline-flex rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] font-bold text-[var(--muted)]">
                  {preset.width} x {preset.height} px
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...draft,
                  canvasSize: "custom",
                })
              }
              className={[
                "col-span-2 rounded-2xl border p-4 text-left transition",
                draft.canvasSize === "custom"
                  ? "border-purple-400/45 bg-purple-500/14"
                  : "border-[var(--border)] bg-[var(--panel-soft)] hover:bg-[var(--panel-hover)]",
              ].join(" ")}
            >
              <span className="block text-sm font-black text-[var(--foreground)]">
                Custom Size
              </span>
              <span className="mt-1 block text-xs font-semibold text-[var(--muted)]">
                Set your own floor width and height.
              </span>
            </button>
          </div>
          {draft.canvasSize === "custom" ? (
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted)]">
                  Width
                </span>
                <input
                  type="number"
                  min={600}
                  max={2000}
                  value={draft.canvasWidth}
                  onChange={(event) =>
                    onChange({
                      ...draft,
                      canvasWidth: Number(event.target.value),
                    })
                  }
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 text-sm font-bold text-[var(--foreground)] outline-none focus:border-purple-400/45"
                />
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted)]">
                  Height
                </span>
                <input
                  type="number"
                  min={500}
                  max={1600}
                  value={draft.canvasHeight}
                  onChange={(event) =>
                    onChange({
                      ...draft,
                      canvasHeight: Number(event.target.value),
                    })
                  }
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 text-sm font-bold text-[var(--foreground)] outline-none focus:border-purple-400/45"
                />
              </label>
            </div>
          ) : null}
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-[12px] font-semibold leading-5 text-amber-700 dark:text-amber-200/85">
            Changing size keeps table positions as percentages, but the visible
            floor shape changes.
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] p-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--panel-soft)] px-5 text-sm font-bold text-[var(--foreground)] transition hover:bg-[var(--panel-hover)] disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="h-11 rounded-2xl border border-emerald-400/30 bg-emerald-500/12 px-5 text-sm font-bold text-emerald-600 transition hover:bg-emerald-500/18 disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-300"
          >
            {isSaving ? "Saving..." : "Save Floor Size"}
          </button>
        </div>
      </section>
    </div>
  );
}
function LeaveConfirmModal({
  open,
  isSaving,
  onCancel,
  onSave,
  onDiscard,
}: {
  open: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/45 px-4 backdrop-blur-md dark:bg-black/76">
      <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-amber-300/35 bg-white text-slate-950 shadow-[0_28px_90px_rgba(15,23,42,0.24)] dark:border-amber-300/18 dark:bg-[#080d18] dark:text-white dark:shadow-black/60">
        <div className="border-b border-slate-200/80 bg-gradient-to-br from-amber-50 to-white px-5 py-4 dark:border-white/10 dark:from-amber-500/10 dark:to-white/[0.03]">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-amber-300/45 bg-amber-100 text-amber-600 dark:border-amber-300/25 dark:bg-amber-400/10 dark:text-amber-200">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-600 dark:text-amber-300">
                Unsaved Layout
              </p>
              <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
                Save your changes?
              </h3>
              <p className="mt-1 text-[13px] font-semibold leading-6 text-slate-600 dark:text-slate-300/78">
                You have unsaved table layout changes. Save them before leaving,
                discard them, or continue editing.
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50 px-5 py-4 dark:border-white/10 dark:bg-white/[0.035]">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12px] font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-xl border border-red-300/45 bg-red-50 px-4 py-2 text-[12px] font-black text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-300/25 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/16"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onSave}
            className="rounded-xl border border-emerald-300/45 bg-emerald-50 px-4 py-2 text-[12px] font-black text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-300/25 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/16"
          >
            {isSaving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
function ConfirmActionModal({
  open,
  tone,
  eyebrow,
  title,
  message,
  confirmLabel,
  isBusy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  tone: "red" | "rose";
  eyebrow: string;
  title: string;
  message: string;
  confirmLabel: string;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  const isRed = tone === "red";
  const accent = isRed
    ? {
        border: "border-red-300/45 dark:border-red-300/25",
        iconBg: "bg-red-100 text-red-600 dark:bg-red-500/10 dark:text-red-300",
        eyebrow: "text-red-600 dark:text-red-300",
        button:
          "border-red-300/45 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-300/25 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/16",
      }
    : {
        border: "border-rose-300/45 dark:border-rose-300/25",
        iconBg: "bg-rose-100 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300",
        eyebrow: "text-rose-600 dark:text-rose-300",
        button:
          "border-rose-300/45 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-300/25 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/16",
      };
  return (
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/45 px-4 backdrop-blur-md dark:bg-black/76">
      <div className={["w-full max-w-md overflow-hidden rounded-[28px] border bg-white text-slate-950 shadow-[0_28px_90px_rgba(15,23,42,0.24)] dark:bg-[#080d18] dark:text-white dark:shadow-black/60", accent.border].join(" ")}>
        <div className="border-b border-slate-200/80 bg-gradient-to-br from-slate-50 to-white px-5 py-4 dark:border-white/10 dark:from-white/[0.05] dark:to-white/[0.02]">
          <div className="flex items-start gap-3">
            <div className={["grid h-11 w-11 shrink-0 place-items-center rounded-2xl border", accent.border, accent.iconBg].join(" ")}>
              {isRed ? <Trash2 className="h-5 w-5" /> : <RotateCcw className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <p className={["text-[10px] font-black uppercase tracking-[0.22em]", accent.eyebrow].join(" ")}>
                {eyebrow}
              </p>
              <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
                {title}
              </h3>
              <p className="mt-1 text-[13px] font-semibold leading-6 text-slate-600 dark:text-slate-300/78">
                {message}
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50 px-5 py-4 dark:border-white/10 dark:bg-white/[0.035]">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12px] font-black text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className={["rounded-xl border px-4 py-2 text-[12px] font-black transition disabled:cursor-not-allowed disabled:opacity-60", accent.button].join(" ")}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}







