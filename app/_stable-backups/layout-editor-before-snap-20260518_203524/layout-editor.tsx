"use client";
import {
  AlertTriangle,
  ArrowLeft,
  Info,
  Maximize2,
  MousePointer2,
  PlusCircle,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "../../../hooks/useEscapeKey";
import { apiRequest } from "../../../services/api";
import { TablePropertiesPanel } from "./table-properties-panel";
import { TableVisual } from "./table-visual";
import { clamp } from "./table-ui";
import { AreaGroup, FloorCanvasSize, RestaurantTable } from "./table-types";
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
    "name" | "seats" | "shape" | "x" | "y" | "width" | "height"
  >
>;
type EditorSnapshot = {
  tables: RestaurantTable[];
  deletedIds: string[];
  selectedId: string | null;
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
  latestWidth: number;
  latestHeight: number;
  frameId: number | null;
};
const MAX_PASTE_PER_COPY = 5;
const WORKSPACE_PADDING = 520;
const MIN_TABLE_SIZE = 8;
const MAX_TABLE_SIZE = 100;
const DEFAULT_TABLE_SIZE = 12;
const MIN_TABLE_VISUAL_WIDTH = 52;
const MIN_TABLE_VISUAL_HEIGHT = 48;
const CANVAS_SIZE_LABELS: Record<FloorCanvasSize, string> = {
  standard: "Standard",
  wide: "Wide Hall",
  square: "Square",
  tall: "Tall",
  custom: "Custom",
};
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
  const [activeResizeTableId, setActiveResizeTableId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [showFloorSizeModal, setShowFloorSizeModal] = useState(false);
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
  const changedTables = useMemo(() => {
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
        if (Object.keys(patch).length === 0) return null;
        return {
          tableId: draft.id,
          patch,
        };
      })
      .filter(Boolean) as Array<{ tableId: string; patch: LayoutPatch }>;
  }, [baselineTables, draftTables]);
  const hasUnsavedChanges =
    changedTables.length > 0 || deletedTableIds.length > 0;
  const selectedTable = useMemo(() => {
    if (!area) return null;
    return (
      draftTables.find((table) => table.id === localSelectedTableId) ||
      draftTables[0] ||
      null
    );
  }, [area, draftTables, localSelectedTableId]);
  const canvasSize = area?.canvasSize || "standard";
  const canvasWidth = area?.canvasWidth || 1200;
  const canvasHeight = area?.canvasHeight || 720;
  const canvasLabel = CANVAS_SIZE_LABELS[canvasSize];
  const canUndo = undoStackRef.current.length > 0;
  const canRedo = redoStackRef.current.length > 0;
  function safePercent(value: number, fallback: number) {
    return Number.isFinite(value) ? value : fallback;
  }
  function roundPercent(value: number) {
    return Number(value.toFixed(2));
  }
  function getTableVisualSize(table: Pick<RestaurantTable, "width" | "height">) {
    return {
      widthPx: Math.max(
        MIN_TABLE_VISUAL_WIDTH,
        (canvasWidth * table.width) / 100,
      ),
      heightPx: Math.max(
        MIN_TABLE_VISUAL_HEIGHT,
        (canvasHeight * table.height) / 100,
      ),
    };
  }
  function normalizeTableToCanvas(table: RestaurantTable): RestaurantTable {
    const rawX = safePercent(table.x, 0);
    const rawY = safePercent(table.y, 0);
    const rawWidth = safePercent(table.width, DEFAULT_TABLE_SIZE);
    const rawHeight = safePercent(table.height, DEFAULT_TABLE_SIZE);
    const xBeforeSize = roundPercent(clamp(rawX, 0, 100));
    const yBeforeSize = roundPercent(clamp(rawY, 0, 100));
    const width = roundPercent(
      clamp(
        rawWidth,
        MIN_TABLE_SIZE,
        Math.min(MAX_TABLE_SIZE, Math.max(MIN_TABLE_SIZE, 100 - xBeforeSize)),
      ),
    );
    const height = roundPercent(
      clamp(
        rawHeight,
        MIN_TABLE_SIZE,
        Math.min(MAX_TABLE_SIZE, Math.max(MIN_TABLE_SIZE, 100 - yBeforeSize)),
      ),
    );
    return {
      ...table,
      width,
      height,
      x: roundPercent(clamp(xBeforeSize, 0, Math.max(0, 100 - width))),
      y: roundPercent(clamp(yBeforeSize, 0, Math.max(0, 100 - height))),
    };
  }
  useEscapeKey(requestClose, {
    enabled:
      isOpen &&
      !activeDragTableId &&
      !activeResizeTableId &&
      !isSaving &&
      !isDeleting &&
      !isCreating &&
      !showLeaveConfirm,
  });
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!area || !isOpen) return;
    const normalizedTables = area.tables.map((table) => normalizeTableToCanvas(table));
    setDraftTables(normalizedTables);
    setBaselineTables(normalizedTables);
    setDeletedTableIds([]);
    setLocalSelectedTableId(selectedTableId || area.tables[0]?.id || null);
    setActiveDragTableId(null);
    setSaveError("");
    setShowLeaveConfirm(false);
    undoStackRef.current = [];
    redoStackRef.current = [];
    clipboardRef.current = null;
    dragRef.current = null;
    // Important: do not depend on selectedTableId.
    // Selection changes must not reset unsaved draft table positions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area?.id, isOpen]);  useEffect(() => {
    if (!area || !isOpen) return;
    setFloorSizeDraft({
      canvasSize: area.canvasSize || "standard",
      canvasWidth: area.canvasWidth || 1200,
      canvasHeight: area.canvasHeight || 720,
    });
  }, [area?.id, area?.canvasSize, area?.canvasWidth, area?.canvasHeight, isOpen]);
  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isOpen, hasUnsavedChanges]);
  useEffect(() => {
    if (!isOpen) return;
    function handleLayoutShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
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
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        if (selectedTable) {
          deleteTableDraft(selectedTable);
        }
      }
    }
    window.addEventListener("keydown", handleLayoutShortcut);
    return () => {
      window.removeEventListener("keydown", handleLayoutShortcut);
    };
  }, [
    isOpen,
    selectedTable,
    draftTables,
    deletedTableIds,
    isCreating,
    isSaving,
    isDeleting,
  ]);
  useEffect(() => {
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
    };
  }
  function applySnapshot(snapshot: EditorSnapshot) {
    setDraftTables(snapshot.tables.map((table) => ({ ...table })));
    setDeletedTableIds([...snapshot.deletedIds]);
    setLocalSelectedTableId(snapshot.selectedId);
    if (snapshot.selectedId) onSelectTable(snapshot.selectedId);
  }
  function pushUndoSnapshot() {
    undoStackRef.current.push(getSnapshot());
    redoStackRef.current = [];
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
  function selectTableInEditor(tableId: string) {
    setLocalSelectedTableId(tableId);
    onSelectTable(tableId);
  }
  function resetDraft() {
    if (isSaving || isCreating || isDeleting) return;
    undoStackRef.current = [];
    redoStackRef.current = [];
    setDraftTables(baselineTables.map((table) => normalizeTableToCanvas(table)));
    setDeletedTableIds([]);
    setLocalSelectedTableId(baselineTables[0]?.id || null);
    setSaveError("");
  }
  function updateDraftTable(
    tableId: string,
    patch: Partial<
      Pick<RestaurantTable, "name" | "seats" | "shape" | "width" | "height">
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
              ? clamp(Math.round(patch.seats), 1, 20)
              : table.seats,
          width:
            typeof patch.width === "number"
              ? patch.width
              : table.width,
          height:
            typeof patch.height === "number"
              ? patch.height
              : table.height,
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
  async function createTable() {
    if (!area || isCreating || isSaving || isDeleting) return;
    try {
      pushUndoSnapshot();
      setIsCreating(true);
      setSaveError("");
      const nextTableName = getNextTableName();
      const nextPosition = getNextTablePosition();
      const layoutPayload = {
        name: nextTableName,
        seats: 4,
        capacity: 4,
        shape: "round" as const,
        x: nextPosition.x,
        y: nextPosition.y,
        width: 12,
        height: 12,
      };
      const createdTable = await apiRequest<RestaurantTableApi>("/tables", {
        method: "POST",
        body: JSON.stringify({
          areaId: area.id,
          ...layoutPayload,
        }),
      });
      await apiRequest<RestaurantTableApi>(`/tables/${createdTable.id}`, {
        method: "PATCH",
        body: JSON.stringify(layoutPayload),
      });
      const normalizedTable: RestaurantTable = {
        ...createdTable,
        id: createdTable.id,
        areaId: createdTable.areaId || area.id,
        areaName: createdTable.areaName || area.name,
        name: nextTableName,
        seats: 4,
        x: nextPosition.x,
        y: nextPosition.y,
        width: 12,
        height: 12,
        shape: "round",
        status: createdTable.status || "Free",
      };
      setDraftTables((current) => [...current, normalizedTable]);
      setBaselineTables((current) => [...current, normalizedTable]);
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
  function cutSelectedTable() {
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
    };
    const createdTable = await apiRequest<RestaurantTableApi>("/tables", {
      method: "POST",
      body: JSON.stringify({
        areaId: area.id,
        ...layoutPayload,
      }),
    });
    await apiRequest<RestaurantTableApi>(`/tables/${createdTable.id}`, {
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
      shape: sourceTable.shape,
      status: "Free",
    };
    setDraftTables((current) => [...current, normalizedTable]);
    setBaselineTables((current) => [...current, normalizedTable]);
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
    if (!hasUnsavedChanges || isSaving) return;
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
          apiRequest(`/tables/${tableId}`, {
            method: "DELETE",
          }),
        ),
      );
      await Promise.all(
        changedTables.map(({ tableId, patch }) =>
          apiRequest(`/tables/${tableId}`, {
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
      setDraftTables(savedTables);
      setBaselineTables(savedTables);
      setDeletedTableIds([]);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setShowLeaveConfirm(false);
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
    drag.latestX = roundPercent(
      clamp(
        drag.startX + deltaXPercent,
        0,
        Math.max(0, 100 - normalizedTable.width),
      ),
    );
    drag.latestY = roundPercent(
      clamp(
        drag.startY + deltaYPercent,
        0,
        Math.max(0, 100 - normalizedTable.height),
      ),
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
    selectTableInEditor(normalizedTable.id);
    setSaveError("");
    resizeRef.current = {
      tableId: normalizedTable.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidth: normalizedTable.width,
      startHeight: normalizedTable.height,
      latestWidth: normalizedTable.width,
      latestHeight: normalizedTable.height,
      frameId: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveResize(event: PointerEvent<HTMLElement>) {
    const resize = resizeRef.current;
    const canvas = canvasRef.current;
    if (!resize || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    const resizingTable = draftTables.find((table) => table.id === resize.tableId);
    if (!resizingTable) return;
    const normalizedTable = normalizeTableToCanvas(resizingTable);
    const canvasRect = canvas.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) return;
    const deltaXPercent =
      ((event.clientX - resize.startClientX) / canvasRect.width) * 100;
    const deltaYPercent =
      ((event.clientY - resize.startClientY) / canvasRect.height) * 100;
    const maxWidth = Math.min(
      MAX_TABLE_SIZE,
      Math.max(MIN_TABLE_SIZE, 100 - normalizedTable.x),
    );
    const maxHeight = Math.min(
      MAX_TABLE_SIZE,
      Math.max(MIN_TABLE_SIZE, 100 - normalizedTable.y),
    );
    resize.latestWidth = roundPercent(
      clamp(resize.startWidth + deltaXPercent, MIN_TABLE_SIZE, maxWidth),
    );
    resize.latestHeight = roundPercent(
      clamp(resize.startHeight + deltaYPercent, MIN_TABLE_SIZE, maxHeight),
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
      <div className="fixed inset-0 z-[99999] h-[100dvh] w-screen overflow-hidden bg-[linear-gradient(180deg,#f8fafc_0%,#eef2f7_100%)] text-slate-950 dark:bg-[var(--app-bg)] dark:text-[var(--foreground)]">
        <div className="flex h-[100dvh] w-full flex-col overflow-hidden">
          <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/[0.88] px-4 shadow-sm shadow-slate-900/[0.03] backdrop-blur-xl dark:border-[var(--border)] dark:bg-[var(--topbar-bg)] dark:shadow-none">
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
              <div className="hidden min-w-[260px] items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 shadow-sm shadow-black/10 lg:inline-flex">
  <span className="text-[11px] font-black uppercase tracking-[0.14em] text-[var(--muted)]">
    Zoom
  </span>

  <input
    type="range"
    min={50}
    max={150}
    step={5}
    value={Math.round(zoom * 100)}
    onChange={(event) => zoomToViewportCenter(Number(event.target.value) / 100)}
    className="h-2.5 w-40 cursor-pointer appearance-none rounded-full border border-slate-200/80 bg-slate-300/90 accent-purple-600 shadow-inner shadow-slate-400/20 outline-none transition hover:bg-slate-300 dark:border-white/10 dark:bg-white/12 dark:accent-purple-400"
    title="Canvas zoom"
  />

  <span className="min-w-[42px] text-right text-[12px] font-black text-[var(--foreground)]">
    {Math.round(zoom * 100)}%
  </span>
  <button
  type="button"
  onClick={fitCanvasToView}
  className="rounded-xl border border-purple-200 bg-purple-100/80 px-3 py-2 text-[12px] font-black text-purple-700 shadow-sm shadow-purple-500/10 transition hover:border-purple-300 hover:bg-purple-200/80 hover:text-purple-800 dark:border-purple-400/15 dark:bg-purple-500/10 dark:text-purple-300 dark:hover:bg-purple-500/15"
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
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 text-[12px] font-bold text-[var(--foreground)] transition hover:bg-[var(--panel-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={redoLayout}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 text-[12px] font-bold text-[var(--foreground)] transition hover:bg-[var(--panel-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
                Redo
              </button>
              <button
  type="button"
  onClick={() => setShowFloorSizeModal(true)}
  disabled={isSaving || isCreating || isDeleting}
  className="hidden items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2 text-[12px] font-bold text-[var(--muted)] transition hover:border-purple-400/35 hover:bg-purple-500/10 hover:text-purple-500 disabled:cursor-not-allowed disabled:opacity-60 xl:inline-flex dark:hover:text-purple-300"
>
  <Ruler className="h-3.5 w-3.5 text-purple-500 dark:text-purple-300" />
  {canvasLabel} · {canvasWidth}×{canvasHeight}
</button>
              <button
                type="button"
                disabled={isCreating || isSaving || isDeleting}
                onClick={createTable}
                className="inline-flex items-center gap-2 rounded-xl border border-purple-400/30 bg-purple-500/12 px-3 py-2 text-[12px] font-bold text-purple-600 shadow-lg shadow-purple-500/10 transition hover:bg-purple-500/18 disabled:cursor-not-allowed disabled:opacity-60 dark:text-purple-300"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {isCreating ? "Adding..." : "Add Table"}
              </button>
              <button
                type="button"
                disabled={
                  !hasUnsavedChanges || isSaving || isCreating || isDeleting
                }
                onClick={resetDraft}
                className={[
                  "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
                  hasUnsavedChanges && !isSaving && !isCreating && !isDeleting
                    ? "border-[var(--border)] bg-[var(--panel-soft)] text-[var(--foreground)] hover:border-amber-400/30"
                    : "cursor-not-allowed border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] opacity-60",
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
                  "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition",
                  hasUnsavedChanges && !isSaving && !isCreating && !isDeleting
                    ? "border-emerald-400/30 bg-emerald-500/12 text-emerald-500 shadow-lg shadow-emerald-500/10 hover:bg-emerald-500/18 dark:text-emerald-300"
                    : "cursor-not-allowed border-[var(--border)] bg-[var(--panel-soft)] text-[var(--muted)] opacity-60",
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
            <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_330px] gap-4 overflow-hidden p-4 max-xl:grid-cols-[minmax(0,1fr)_320px] max-lg:grid-cols-1">
              <section
                onPointerMove={(event) => {
                  moveDrag(event);
                  moveResize(event);
                }}
                onPointerUp={(event) => {
                  endDrag();
                  endResize(event);
                }}
                onPointerCancel={(event) => {
                  endDrag();
                  endResize(event);
                }}
                className="relative min-h-0 overflow-hidden rounded-[24px] border border-slate-200/80 bg-slate-50/85 shadow-[0_22px_70px_rgba(15,23,42,0.08)] outline-none ring-0 backdrop-blur-xl [outline:0!important] focus:outline-none focus:ring-0 focus-visible:outline-none dark:border-white/10 dark:bg-[rgba(9,11,20,0.82)] dark:shadow-black/25 max-lg:min-h-[560px]"
              >
                <div className="absolute inset-0 opacity-100">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_10%,rgba(168,85,247,0.045),transparent_34%),linear-gradient(to_right,rgba(15,23,42,0.052)_1px,transparent_1px),linear-gradient(to_bottom,rgba(15,23,42,0.052)_1px,transparent_1px)] bg-[size:auto,40px_40px,40px_40px] dark:bg-[radial-gradient(circle_at_top_left,rgba(124,58,237,0.13),transparent_36%),linear-gradient(to_right,rgba(255,255,255,0.055)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.055)_1px,transparent_1px)] dark:bg-[size:auto,40px_40px,40px_40px]" />
                </div>
                <div className="absolute right-4 top-4 z-20 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-3 py-2 shadow-sm shadow-slate-900/[0.04] backdrop-blur-md dark:border-white/10 dark:bg-black/35">
                  <MousePointer2 className="h-3.5 w-3.5 text-[var(--muted)]" />
                  <span className="text-[11px] font-semibold text-[var(--muted)]">
                    Drag tables
                  </span>
                </div>
                <div
                  ref={viewportRef}
                  onPointerDown={startViewportPan}
                  onPointerMove={moveViewportPan}
                  onPointerUp={endViewportPan}
                  onPointerCancel={endViewportPan}
                  onTouchStart={handleViewportTouchStart}
                  onTouchMove={handleViewportTouchMove}
                  onTouchEnd={handleViewportTouchEnd}
                  className="absolute inset-0 cursor-grab overflow-auto outline-none ring-0 [outline:0!important] active:cursor-grabbing [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent dark:[&::-webkit-scrollbar-thumb]:bg-white/18"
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
                        className="relative origin-top-left rounded-[28px] border border-slate-200/90 bg-white/[0.94] shadow-[0_24px_80px_rgba(15,23,42,0.08)] ring-1 ring-white/80 dark:border-white/10 dark:bg-[rgba(9,11,20,0.74)] dark:shadow-black/30 dark:ring-white/5"
                        style={{
                          width: `${canvasWidth}px`,
                          height: `${canvasHeight}px`,
                          transform: `scale(${zoom})`,
                          transformOrigin: "top left",
                        }}
                      >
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
                        type="button"
                        tabIndex={-1}
                        onPointerDown={(event) => startDrag(event, normalizedTable)}
                        onClick={(event) => {
                          event.stopPropagation();
                          selectTableInEditor(normalizedTable.id);
                        }}
                        className={[
  "group absolute z-10 touch-none cursor-grab select-none overflow-visible border-0 bg-transparent p-0 outline-none ring-0 [outline:0!important] [box-shadow:none!important] active:cursor-grabbing focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus:[outline:0!important] focus:[box-shadow:none!important] focus-visible:[outline:0!important] focus-visible:[box-shadow:none!important]",
  isDragging ? "z-30" : "",
].join(" ")}
                        style={{
                          left: `${normalizedTable.x}%`,
                          top: `${normalizedTable.y}%`,
                          width: `${normalizedTable.width}%`,
                          height: `${normalizedTable.height}%`,
                          outline: "0 solid transparent",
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
                      </button>
                    );
                  })}
                  </div>
                </div>
                </div>
                </div>
          
              </section>
              <aside
                tabIndex={-1}
                className="min-h-0 overflow-y-auto rounded-[22px] border border-slate-200/90 bg-white/95 p-3 shadow-[0_18px_60px_rgba(15,23,42,0.07)] outline-none ring-0 backdrop-blur-xl [outline:0!important] focus:outline-none focus:ring-0 focus-visible:outline-none dark:border-white/10 dark:bg-[rgba(9,11,20,0.84)] dark:shadow-black/25 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent dark:[&::-webkit-scrollbar-thumb]:bg-white/18"
              >
                <TablePropertiesPanel
                  table={selectedTable}
                  onUpdate={updateDraftTable}
                />
                {selectedTable ? (
                  <div className="mt-3 rounded-[16px] border border-red-100 bg-red-50/45 p-2 dark:border-red-400/15 dark:bg-red-500/[0.055]">
                    <button
                      type="button"
                      disabled={
                        isDeleting ||
                        isSaving ||
                        selectedTable.status !== "Free"
                      }
                      onClick={() => deleteTableDraft(selectedTable)}
                      className={[
                        "inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border text-[12px] font-black transition",
                        selectedTable.status === "Free"
                          ? "border-red-200 bg-red-50 text-red-600 hover:border-red-300 hover:bg-red-100 dark:border-red-400/25 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15"
                          : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/30",
                      ].join(" ")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Table
                    </button>
                    {selectedTable.status !== "Free" ? (
                      <p className="mt-1.5 text-center text-[10.5px] font-semibold text-slate-500 dark:text-white/40">
                        Only Free tables can be deleted.
                      </p>
                    ) : null}
                  </div>
                ) : null}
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
      await apiRequest(`/floor-areas/${area.id}`, {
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

  const isInteractive = Boolean(
    target.closest("button, input, textarea, select, [data-table-node='true']"),
  );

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
        "dark:border-white/10 dark:bg-black/85 dark:text-white/80 dark:shadow-black/35 dark:hover:bg-purple-500",
        "group-hover:opacity-100 group-focus-within:opacity-100",
      ].join(" ")}
      title="Resize table"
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
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-black/75 px-4 backdrop-blur-sm">
      <section className="w-full max-w-2xl overflow-hidden rounded-[28px] border border-white/10 bg-[rgba(11,11,18,0.96)] shadow-[0_28px_90px_rgba(0,0,0,0.55)]">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-purple-300">
              Floor Size
            </p>
            <h2 className="mt-1 text-xl font-black text-white">
              Change Canvas Size
            </h2>
            <p className="mt-1 text-sm font-medium text-white/45">
              Tables keep their percentage positions. Only the floor shape
              changes.
            </p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-white/70 transition hover:bg-white/[0.08] disabled:opacity-60"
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
                    ? "border-purple-400/40 bg-purple-500/15"
                    : "border-white/10 bg-white/[0.035] hover:bg-white/[0.06]",
                ].join(" ")}
              >
                <span className="block text-sm font-black text-white">
                  {preset.label}
                </span>
                <span className="mt-1 block text-xs font-semibold text-white/45">
                  {preset.description}
                </span>
                <span className="mt-3 inline-flex rounded-full border border-white/10 bg-black/20 px-2 py-1 text-[11px] font-bold text-white/50">
                  {preset.width}×{preset.height}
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
                  ? "border-purple-400/40 bg-purple-500/15"
                  : "border-white/10 bg-white/[0.035] hover:bg-white/[0.06]",
              ].join(" ")}
            >
              <span className="block text-sm font-black text-white">
                Custom Size
              </span>
              <span className="mt-1 block text-xs font-semibold text-white/45">
                Set your own floor width and height.
              </span>
            </button>
          </div>

          {draft.canvasSize === "custom" ? (
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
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
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-bold text-white outline-none focus:border-purple-400/45"
                />
              </label>

              <label>
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-white/45">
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
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-bold text-white outline-none focus:border-purple-400/45"
                />
              </label>
            </div>
          ) : null}

          <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-[12px] font-semibold leading-5 text-amber-100/80">
            Changing size keeps table positions as percentages, but the visible
            floor shape changes.
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 p-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="h-11 rounded-2xl border border-white/10 bg-white/[0.04] px-5 text-sm font-bold text-white/70 transition hover:bg-white/[0.08] disabled:opacity-60"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="h-11 rounded-2xl border border-emerald-400/30 bg-emerald-500/14 px-5 text-sm font-bold text-emerald-300 transition hover:bg-emerald-500/22 disabled:cursor-not-allowed disabled:opacity-60"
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
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950/[0.45] px-4 backdrop-blur-sm dark:bg-black/75">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-amber-300/30 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.24)] dark:border-amber-400/20 dark:bg-[var(--panel)] dark:shadow-black/60">
        <div className="border-b border-amber-200/70 bg-gradient-to-br from-amber-50 via-white to-white px-5 py-4 dark:border-[var(--border)] dark:bg-amber-500/10">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-amber-400/25 bg-amber-500/15 text-amber-500 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-amber-500 dark:text-amber-300">
                Unsaved Layout
              </p>
              <h3 className="mt-1 text-lg font-black text-[var(--foreground)]">
                Save your changes?
              </h3>
              <p className="mt-1 text-[13px] leading-6 text-[var(--muted)]">
                You have unsaved table layout changes. Save them before leaving,
                discard them, or continue editing.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] bg-[var(--panel-soft)] px-5 py-4">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-4 py-2 text-[12px] font-bold text-[var(--foreground)] transition hover:bg-[var(--panel-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-2 text-[12px] font-bold text-red-500 transition hover:bg-red-500/18 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-300"
          >
            Discard
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={onSave}
            className="rounded-xl border border-emerald-400/30 bg-emerald-500/12 px-4 py-2 text-[12px] font-bold text-emerald-500 transition hover:bg-emerald-500/18 disabled:cursor-not-allowed disabled:opacity-60 dark:text-emerald-300"
          >
            {isSaving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
