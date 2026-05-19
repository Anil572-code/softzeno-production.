"use client";
import {
  Armchair,
  Banknote,
  Bath,
  Bell,
  Check,
  ChefHat,
  ChevronDown,
  Cigarette,
  CircleDot,
  DoorOpen,
  LayoutGrid,
  Leaf,
  LogOut,
  Maximize2,
  Mic2,
  Minus,
  Music2,
  Package,
  Plus,
  ReceiptText,
  RotateCcw,
  Ruler,
  Search,
  Speaker,
  Star,
  Trash2,
  Type,
  Utensils,
  Wine,
} from "lucide-react";
import {
  Dispatch,
  RefObject,
  SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ADD_ITEM_CATEGORIES,
  ADD_ITEM_PRESETS,
  AddItemCategory,
  AddItemPreset,
  FloorLayoutItem,
  LayoutBlock,
  LayoutBlockType,
  LayoutItemColor,
  LayoutLine,
  LayoutLineStyle,
  LayoutLineType,
  LayoutText,
  LayoutTextWeight,
  LayoutZone,
  LayoutZoneType,
  clampLayoutPercent,
  roundLayoutPercent,
} from "./layout-items";
type LayoutObjectAddMenuProps = {
  areaId: string;
  items: FloorLayoutItem[];
  onItemsChange: Dispatch<SetStateAction<FloorLayoutItem[]>>;
  onSelectItem: (itemId: string | null) => void;
  snapEnabled: boolean;
  onAddTable: (tablePreset?: AddItemPreset["table"]) => void | Promise<void>;
};
type LayoutObjectsLayerProps = {
  areaId: string;
  items: FloorLayoutItem[];
  onItemsChange: Dispatch<SetStateAction<FloorLayoutItem[]>>;
  canvasRef: RefObject<HTMLDivElement | null>;
  selectedItemId: string | null;
  onSelectItem: (itemId: string | null) => void;
  snapEnabled: boolean;
};
type ObjectInteractionState = {
  mode: "move" | "resize" | "rotate" | "line-start" | "line-end";
  itemId: string;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  startWidth?: number;
  startHeight?: number;
  startRotation?: number;
  startPointerAngle?: number;
  centerClientX?: number;
  centerClientY?: number;
  startX2?: number;
  startY2?: number;
};
const OBJECT_SNAP_STEP = 2;
const MIN_OBJECT_SIZE = 4;
const colorOptions: LayoutItemColor[] = [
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
const blockTypeOptions: LayoutBlockType[] = [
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
const zoneTypeOptions: LayoutZoneType[] = [
  "dining",
  "vip",
  "outdoor",
  "family",
  "bar",
  "waiting",
  "custom",
];
const lineTypeOptions: LayoutLineType[] = [
  "boundary",
  "divider",
  "walkway",
  "service",
  "queue",
  "custom",
];
const lineStyleOptions: LayoutLineStyle[] = ["solid", "dashed", "dotted"];
const textWeightOptions: LayoutTextWeight[] = ["medium", "bold", "black"];
export function LayoutObjectAddMenu({
  areaId,
  items,
  onItemsChange,
  onSelectItem,
  snapEnabled,
  onAddTable,
}: LayoutObjectAddMenuProps) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<AddItemCategory>("tables");
  const [itemSearch, setItemSearch] = useState("");
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ top: 64, right: 24 });
  const filteredPresets = useMemo(
    () => {
      const normalizedSearch = itemSearch.trim().toLowerCase();
      return ADD_ITEM_PRESETS.filter((preset) => {
        const categoryMatch =
          category === "items"
            ? preset.category === "items" && preset.id.startsWith("icon-")
            : preset.category === category;
        if (!categoryMatch) return false;
        if (!normalizedSearch) return true;
        return [preset.title, preset.description, preset.id]
          .join(" ")
          .toLowerCase()
          .includes(normalizedSearch);
      });
    },
    [category, itemSearch],
  );
  useEffect(() => {
    if (!open) return;
    function handleOutsideAddItemsClick(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideAddItemsClick);
    document.addEventListener("touchstart", handleOutsideAddItemsClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideAddItemsClick);
      document.removeEventListener("touchstart", handleOutsideAddItemsClick);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function updatePosition() {
      const button = buttonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      setPosition({
        top: rect.bottom + 10,
        right: Math.max(16, window.innerWidth - rect.right),
      });
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);
  async function addPreset(preset: AddItemPreset) {
    if (preset.kind === "table") {
      await onAddTable(preset.table);
      setOpen(false);
      return;
    }
    const item = createItemFromPreset({
      preset,
      areaId,
      existingCount: items.length,
      snapEnabled,
    });
    onItemsChange((current) => [...current, item]);
    onSelectItem(item.id);
    setOpen(false);
  }
  return (
    <div className="relative z-[1000] shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="toolbar-btn toolbar-blue inline-flex h-10 items-center gap-2 rounded-2xl border px-3 text-[12px] font-black transition"
      >
        <Plus className="h-4 w-4" />
        Add Items
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="fixed z-[100000] w-[440px] max-w-[calc(100vw-24px)] overflow-hidden rounded-3xl border border-slate-200/90 bg-white/98 shadow-[0_28px_90px_rgba(15,23,42,0.20)] backdrop-blur-2xl dark:border-white/12 dark:bg-[#10131d] dark:shadow-black/50"
              style={{
                top: position.top,
                right: position.right,
              }}
            >
              <div className="border-b border-slate-200/80 p-3 dark:border-white/12">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-black text-slate-950 dark:text-white">
                      Add blueprint item
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-300/75">
                      Zones, labels, paths and icons for a complete restaurant blueprint.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-300/80 dark:hover:bg-white/10 dark:hover:text-white"
                  >
                    Ã—
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-5 gap-1 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-1 dark:border-white/12 dark:bg-black/40">
                  {ADD_ITEM_CATEGORIES.map((item) => {
                    const active = category === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                        setCategory(item.id);
                        setItemSearch("");
                      }}
                        className={[
                          "rounded-xl px-1.5 py-2 text-[10px] font-black transition",
                          active
                            ? "bg-white text-purple-700 shadow-sm shadow-slate-900/5 dark:bg-purple-500/15 dark:text-purple-300"
                            : "text-slate-500 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300/75 dark:hover:bg-white/10 dark:hover:text-white",
                        ].join(" ")}
                        title={item.description}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="border-b border-slate-200/80 px-3 py-2 dark:border-white/12">
                <div className="flex h-10 items-center gap-2 rounded-2xl border border-slate-200/90 bg-slate-50/80 px-3 shadow-inner shadow-slate-900/[0.025] dark:border-white/12 dark:bg-black/40">
                  <Search className="h-4 w-4 text-slate-400 dark:text-slate-300/70" />
                  <input
                    value={itemSearch}
                    onChange={(event) => setItemSearch(event.target.value)}
                    placeholder="Search blueprint items..."
                    className="h-full min-w-0 flex-1 bg-transparent text-[12px] font-bold text-slate-800 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
                  />
                </div>
              </div>
              <div className="grid max-h-[360px] grid-cols-2 gap-2 overflow-y-auto p-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/15">
                {filteredPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => addPreset(preset)}
                    className="group rounded-2xl border border-slate-200/90 bg-white p-3 text-left shadow-sm shadow-slate-900/[0.025] transition hover:-translate-y-0.5 hover:border-purple-200 hover:shadow-[0_16px_35px_rgba(15,23,42,0.08)] dark:border-white/12 dark:bg-white/[0.075] dark:hover:border-purple-400/30 dark:hover:bg-white/[0.055]"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={[
                          "grid h-9 w-9 shrink-0 place-items-center rounded-2xl border",
                          getPresetToneClass(preset.tone),
                        ].join(" ")}
                      >
                        {getPresetIcon(preset)}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[12px] font-black text-slate-950 dark:text-white">
                          {preset.title}
                        </span>
                        <span className="mt-1 block text-[11px] font-semibold leading-4 text-slate-500 dark:text-slate-300/75">
                          {preset.description}
                        </span>
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
export function LayoutObjectsLayer({
  items,
  onItemsChange,
  canvasRef,
  selectedItemId,
  onSelectItem,
  snapEnabled,
}: LayoutObjectsLayerProps) {
  const interactionRef = useRef<ObjectInteractionState | null>(null);
  const clipboardRef = useRef<FloorLayoutItem | null>(null);
  const historyRef = useRef<FloorLayoutItem[][]>([]);
  function pushHistory(snapshot = items) {
    historyRef.current = [
      ...historyRef.current.slice(-24),
      snapshot.map((item) => ({ ...item })),
    ];
  }
  useEffect(() => {
    function isTypingTarget(target: HTMLElement | null) {
      const tagName = target?.tagName?.toLowerCase();
      return (
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        target?.isContentEditable
      );
    }
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (isTypingTarget(target)) return;
      const selectedItem = selectedItemId
        ? items.find((item) => item.id === selectedItemId) || null
        : null;
      const key = event.key.toLowerCase();
      const isMod = event.ctrlKey || event.metaKey;
      if (key === "escape") {
        event.preventDefault();
        onSelectItem(null);
        return;
      }
      if (selectedItem && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        pushHistory();
        onItemsChange((current) =>
          current.filter((item) => item.id !== selectedItem.id),
        );
        onSelectItem(null);
        return;
      }
      if (isMod && key === "c" && selectedItem) {
        event.preventDefault();
        clipboardRef.current = { ...selectedItem };
        return;
      }
      if (isMod && key === "x" && selectedItem) {
        event.preventDefault();
        pushHistory();
        clipboardRef.current = { ...selectedItem };
        onItemsChange((current) =>
          current.filter((item) => item.id !== selectedItem.id),
        );
        onSelectItem(null);
        return;
      }
      if (isMod && key === "v" && clipboardRef.current) {
        event.preventDefault();
        pushHistory();
        const pastedItem = cloneLayoutItem(clipboardRef.current);
        const shiftedItem = offsetLayoutItem(pastedItem, 4);
        onItemsChange((current) => [...current, shiftedItem]);
        onSelectItem(shiftedItem.id);
        return;
      }
      if (isMod && key === "d" && selectedItem) {
        event.preventDefault();
        pushHistory();
        const duplicatedItem = offsetLayoutItem(cloneLayoutItem(selectedItem), 4);
        onItemsChange((current) => [...current, duplicatedItem]);
        onSelectItem(duplicatedItem.id);
        return;
      }
      if (isMod && key === "z") {
        event.preventDefault();
        const previous = historyRef.current.pop();
        if (!previous) return;
        onItemsChange(previous);
        const stillExists = selectedItemId
          ? previous.some((item) => item.id === selectedItemId)
          : false;
        if (!stillExists) onSelectItem(null);
        return;
      }
      if (selectedItem && key === "r") {
        event.preventDefault();
        pushHistory();
        onItemsChange((current) =>
          current.map((item) =>
            item.id === selectedItem.id ? rotateLayoutItem(item) : item,
          ),
        );
        return;
      }
      if (
        selectedItem &&
        ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)
      ) {
        event.preventDefault();
        pushHistory();
        const step = event.shiftKey ? 4 : 1;
        onItemsChange((current) =>
          current.map((item) =>
            item.id === selectedItem.id ? nudgeLayoutItem(item, key, step) : item,
          ),
        );
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [items, onItemsChange, onSelectItem, selectedItemId]);
  function startBoxInteraction(
    event: PointerEvent<HTMLElement>,
    item: LayoutBlock | LayoutZone | LayoutText,
    mode: "move" | "resize",
  ) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectItem(item.id);
    pushHistory();
    interactionRef.current = {
      mode,
      itemId: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x,
      startY: item.y,
      startWidth: item.width,
      startHeight: item.height,
      startRotation: item.rotation || 0,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore capture errors
    }
  }
  function startBoxRotate(
    event: PointerEvent<HTMLButtonElement>,
    item: LayoutBlock | LayoutZone | LayoutText,
  ) {
    const canvas = canvasRef.current;
    const node = event.currentTarget.closest(
      "[data-layout-object-node='true']",
    ) as HTMLElement | null;
    if (!canvas || !node) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectItem(item.id);
    pushHistory();
    const rect = node.getBoundingClientRect();
    const centerClientX = rect.left + rect.width / 2;
    const centerClientY = rect.top + rect.height / 2;
    interactionRef.current = {
      mode: "rotate",
      itemId: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x,
      startY: item.y,
      startRotation: normalizeObjectRotation(item.rotation || 0),
      startPointerAngle: getPointerAngle(
        event.clientX,
        event.clientY,
        centerClientX,
        centerClientY,
      ),
      centerClientX,
      centerClientY,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore capture errors
    }
  }
  function startLineInteraction(
    event: PointerEvent<SVGElement>,
    item: LayoutLine,
    mode: "move" | "line-start" | "line-end",
  ) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectItem(item.id);
    pushHistory();
    interactionRef.current = {
      mode,
      itemId: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: item.x1,
      startY: item.y1,
      startX2: item.x2,
      startY2: item.y2,
    };
  }
  function moveInteraction(event: PointerEvent<HTMLDivElement>) {
    const interaction = interactionRef.current;
    const canvas = canvasRef.current;
    if (!interaction || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    const canvasRect = canvas.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) return;
    const deltaX =
      ((event.clientX - interaction.startClientX) / canvasRect.width) * 100;
    const deltaY =
      ((event.clientY - interaction.startClientY) / canvasRect.height) * 100;
    onItemsChange((current) =>
      current.map((item) => {
        if (item.id !== interaction.itemId) return item;
        if (interaction.mode === "rotate") {
          if (item.type === "line") return item;
          const centerClientX = interaction.centerClientX ?? event.clientX;
          const centerClientY = interaction.centerClientY ?? event.clientY;
          const startPointerAngle = interaction.startPointerAngle ?? 0;
          const pointerAngle = getPointerAngle(
            event.clientX,
            event.clientY,
            centerClientX,
            centerClientY,
          );
          let nextRotation = normalizeObjectRotation(
            (interaction.startRotation || 0) + pointerAngle - startPointerAngle,
          );
          if (event.shiftKey) {
            nextRotation = normalizeObjectRotation(Math.round(nextRotation / 15) * 15);
          }
          return { ...item, rotation: nextRotation };
        }
        if (item.type === "line") {
          if (interaction.mode === "line-start") {
            return {
              ...item,
              x1: snapPercent(interaction.startX + deltaX, 0, 100, snapEnabled),
              y1: snapPercent(interaction.startY + deltaY, 0, 100, snapEnabled),
            };
          }
          if (interaction.mode === "line-end") {
            return {
              ...item,
              x2: snapPercent(
                (interaction.startX2 ?? item.x2) + deltaX,
                0,
                100,
                snapEnabled,
              ),
              y2: snapPercent(
                (interaction.startY2 ?? item.y2) + deltaY,
                0,
                100,
                snapEnabled,
              ),
            };
          }
          const nextX1 = snapPercent(
            interaction.startX + deltaX,
            0,
            100,
            snapEnabled,
          );
          const nextY1 = snapPercent(
            interaction.startY + deltaY,
            0,
            100,
            snapEnabled,
          );
          const lineWidth = (interaction.startX2 ?? item.x2) - interaction.startX;
          const lineHeight = (interaction.startY2 ?? item.y2) - interaction.startY;
          return {
            ...item,
            x1: nextX1,
            y1: nextY1,
            x2: snapPercent(nextX1 + lineWidth, 0, 100, snapEnabled),
            y2: snapPercent(nextY1 + lineHeight, 0, 100, snapEnabled),
          };
        }
        if (interaction.mode === "resize") {
          const rotationRadians = ((interaction.startRotation || 0) * Math.PI) / 180;
          const deltaClientX = event.clientX - interaction.startClientX;
          const deltaClientY = event.clientY - interaction.startClientY;
          const localDeltaX =
            deltaClientX * Math.cos(rotationRadians) +
            deltaClientY * Math.sin(rotationRadians);
          const localDeltaY =
            -deltaClientX * Math.sin(rotationRadians) +
            deltaClientY * Math.cos(rotationRadians);
          const nextItem = {
            ...item,
            width: snapPercent(
              (interaction.startWidth ?? item.width) +
                (localDeltaX / canvasRect.width) * 100,
              MIN_OBJECT_SIZE,
              100,
              snapEnabled,
            ),
            height: snapPercent(
              (interaction.startHeight ?? item.height) +
                (localDeltaY / canvasRect.height) * 100,
              MIN_OBJECT_SIZE,
              100,
              snapEnabled,
            ),
          };
          const bounds = getObjectDragBoundsPercent(nextItem, canvasRect);
          return {
            ...nextItem,
            x: roundLayoutPercent(clampLayoutPercent(nextItem.x, bounds.minX, bounds.maxX)),
            y: roundLayoutPercent(clampLayoutPercent(nextItem.y, bounds.minY, bounds.maxY)),
          };
        }
        const bounds = getObjectDragBoundsPercent(item, canvasRect);
        return {
          ...item,
          x: snapPercent(
            interaction.startX + deltaX,
            bounds.minX,
            bounds.maxX,
            snapEnabled,
          ),
          y: snapPercent(
            interaction.startY + deltaY,
            bounds.minY,
            bounds.maxY,
            snapEnabled,
          ),
        };
      }),
    );
  }
  function endInteraction() {
    interactionRef.current = null;
  }
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[4]"
      onPointerMove={moveInteraction}
      onPointerUp={endInteraction}
      onPointerCancel={endInteraction}
    >
      {items.map((item) => {
        const selected = selectedItemId === item.id;
        if (item.type === "line") {
          return (
            <LayoutLineVisual
              key={item.id}
              item={item}
              selected={selected}
              onMoveStart={(event) => startLineInteraction(event, item, "move")}
              onStartPoint={(event) =>
                startLineInteraction(event, item, "line-start")
              }
              onEndPoint={(event) =>
                startLineInteraction(event, item, "line-end")
              }
            />
          );
        }
        return (
          <LayoutBoxVisual
            key={item.id}
            item={item}
            selected={selected}
            onMoveStart={(event) => startBoxInteraction(event, item, "move")}
            onResizeStart={(event) => startBoxInteraction(event, item, "resize")}
            onRotateStart={(event) => startBoxRotate(event, item)}
          />
        );
      })}
    </div>
  );
}
export function LayoutObjectPropertiesPanel({
  item,
  onUpdate,
  onDelete,
}: {
  item: FloorLayoutItem | null;
  onUpdate: (itemId: string, patch: Partial<FloorLayoutItem>) => void;
  onDelete: (itemId: string) => void;
}) {
  if (!item) return null;
  function update(patch: Partial<FloorLayoutItem>) {
    onUpdate(item.id, patch);
  }
  return (
    <div className="space-y-2.5 pb-2">
      <div>
        <p className="text-[9.5px] font-black uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
          Object Properties
        </p>
        <div className="mt-2 rounded-[18px] border border-slate-200/80 bg-gradient-to-br from-white via-slate-50/90 to-slate-100/70 p-3 shadow-sm shadow-slate-900/[0.035] dark:border-white/12 dark:from-white/[0.09] dark:via-white/[0.055] dark:to-white/[0.025]">
          <h3 className="truncate text-[19px] font-black leading-none tracking-tight text-slate-950 dark:text-white">
            {getObjectTitle(item)}
          </h3>
          <p className="mt-1 truncate text-[11px] font-bold capitalize text-slate-500 dark:text-slate-300/80">
            {item.type}
          </p>
        </div>
      </div>
      {item.type === "block" ? (
        <ObjectCard title="Block">
          <Field label="Label">
            <input
              value={item.label}
              onChange={(event) =>
                update({ label: event.target.value } as Partial<FloorLayoutItem>)
              }
              className={inputClass}
            />
          </Field>
          
          <SelectField
            label="Icon"
            value={normalizeIconKey(item.icon)}
            options={[
              "cash",
              "kitchen",
              "bar",
              "service",
              "entrance",
              "exit",
              "washroom",
              "plant",
              "pillar",
              "dj",
              "stage",
              "speaker",
              "sofa",
              "receipt",
              "smoking",
              "custom",
            ]}
            onChange={(value) =>
              update({ icon: value } as Partial<FloorLayoutItem>)
            }
          />
<div className="grid grid-cols-2 gap-2.5">
            <SelectField
              label="Type"
              value={item.blockType}
              options={blockTypeOptions}
              onChange={(value) =>
                update({ blockType: value as LayoutBlockType } as Partial<FloorLayoutItem>)
              }
            />
            <SelectField
              label="Color"
              value={item.color}
              options={colorOptions}
              onChange={(value) =>
                update({ color: value as LayoutItemColor } as Partial<FloorLayoutItem>)
              }
            />
          </div>
          <button
            type="button"
            onClick={() =>
              update({ showLabel: item.showLabel === false } as Partial<FloorLayoutItem>)
            }
            className={[
              "h-10 w-full rounded-xl border text-[11px] font-black transition",
              item.showLabel !== false
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-300/80",
            ].join(" ")}
          >
            Icon Label {item.showLabel !== false ? "On" : "Off"}
          </button>
        </ObjectCard>
      ) : null}
      {item.type === "zone" ? (
        <ObjectCard title="Zone">
          <Field label="Name">
            <input
              value={item.name}
              onChange={(event) =>
                update({ name: event.target.value } as Partial<FloorLayoutItem>)
              }
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <SelectField
              label="Type"
              value={item.zoneType}
              options={zoneTypeOptions}
              onChange={(value) =>
                update({ zoneType: value as LayoutZoneType } as Partial<FloorLayoutItem>)
              }
            />
            <SelectField
              label="Color"
              value={item.color}
              options={colorOptions}
              onChange={(value) =>
                update({ color: value as LayoutItemColor } as Partial<FloorLayoutItem>)
              }
            />
          </div>
          <Field label="Opacity">
            <NumberField
              value={item.opacity}
              min={3}
              max={24}
              onChange={(value) =>
                update({ opacity: value } as Partial<FloorLayoutItem>)
              }
            />
          </Field>
          <button
            type="button"
            onClick={() =>
              update({ showLabel: item.showLabel === false } as Partial<FloorLayoutItem>)
            }
            className={[
              "h-10 w-full rounded-xl border text-[11px] font-black transition",
              item.showLabel !== false
                ? "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-400/25 dark:bg-purple-500/10 dark:text-purple-300"
                : "border-slate-200 bg-slate-50 text-slate-500 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-300/80",
            ].join(" ")}
          >
            Zone Name {item.showLabel !== false ? "Visible" : "Hidden"}
          </button>
        </ObjectCard>
      ) : null}
      {item.type === "text" ? (
        <ObjectCard title="Text">
          <Field label="Text">
            <input
              value={item.text}
              onChange={(event) =>
                update({ text: event.target.value } as Partial<FloorLayoutItem>)
              }
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Font Size">
              <NumberField
                value={item.fontSize}
                min={8}
                max={42}
                onChange={(value) =>
                  update({ fontSize: value } as Partial<FloorLayoutItem>)
                }
              />
            </Field>
            <SelectField
              label="Weight"
              value={item.fontWeight}
              options={textWeightOptions}
              onChange={(value) =>
                update({ fontWeight: value as LayoutTextWeight } as Partial<FloorLayoutItem>)
              }
            />
          </div>
          <SelectField
            label="Color"
            value={item.color}
            options={colorOptions}
            onChange={(value) =>
              update({ color: value as LayoutItemColor } as Partial<FloorLayoutItem>)
            }
          />
          <button
            type="button"
            onClick={() =>
              update({ background: !item.background } as Partial<FloorLayoutItem>)
            }
            className="h-10 w-full rounded-xl border border-purple-200 bg-purple-50 text-[11px] font-black text-purple-700 dark:border-purple-400/25 dark:bg-purple-500/10 dark:text-purple-300"
          >
            Background {item.background ? "On" : "Off"}
          </button>
        </ObjectCard>
      ) : null}
      {item.type === "line" ? (
        <ObjectCard title="Line">
          <Field label="Label">
            <input
              value={item.label}
              onChange={(event) =>
                update({ label: event.target.value } as Partial<FloorLayoutItem>)
              }
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <SelectField
              label="Type"
              value={item.lineType}
              options={lineTypeOptions}
              onChange={(value) =>
                update({ lineType: value as LayoutLineType } as Partial<FloorLayoutItem>)
              }
            />
            <SelectField
              label="Style"
              value={item.style}
              options={lineStyleOptions}
              onChange={(value) =>
                update({ style: value as LayoutLineStyle } as Partial<FloorLayoutItem>)
              }
            />
          </div>
          <SelectField
            label="Color"
            value={item.color}
            options={colorOptions}
            onChange={(value) =>
              update({ color: value as LayoutItemColor } as Partial<FloorLayoutItem>)
            }
          />
          <Field label="Thickness">
            <NumberField
              value={item.thickness}
              min={1}
              max={12}
              onChange={(value) =>
                update({ thickness: value } as Partial<FloorLayoutItem>)
              }
            />
          </Field>
        </ObjectCard>
      ) : null}
      {item.type !== "line" ? (
        <ObjectCard title="Transform">
          <div className="grid grid-cols-2 gap-2">
            <Field label="W">
              <NumberField
                value={item.width}
                min={MIN_OBJECT_SIZE}
                max={100 - item.x}
                onChange={(value) =>
                  update({ width: value } as Partial<FloorLayoutItem>)
                }
              />
            </Field>
            <Field label="H">
              <NumberField
                value={item.height}
                min={MIN_OBJECT_SIZE}
                max={100 - item.y}
                onChange={(value) =>
                  update({ height: value } as Partial<FloorLayoutItem>)
                }
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <MetricBox label="X" value={formatNumber(item.x)} />
            <MetricBox label="Y" value={formatNumber(item.y)} />
          </div>
          <Field label="Rotation">
            <NumberField
              value={Math.round(item.rotation || 0)}
              min={0}
              max={359}
              onChange={(value) =>
                update({ rotation: normalizeObjectRotation(value) } as Partial<FloorLayoutItem>)
              }
            />
          </Field>
        </ObjectCard>
      ) : (
        <ObjectCard title="Line Points">
          <div className="grid grid-cols-2 gap-2.5">
            <MetricBox label="X1" value={formatNumber(item.x1)} />
            <MetricBox label="Y1" value={formatNumber(item.y1)} />
            <MetricBox label="X2" value={formatNumber(item.x2)} />
            <MetricBox label="Y2" value={formatNumber(item.y2)} />
          </div>
        </ObjectCard>
      )}
      <button
        type="button"
        onClick={() => onDelete(item.id)}
        className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 text-[12px] font-black text-red-600 transition hover:bg-red-100 dark:border-red-400/25 dark:bg-red-500/10 dark:text-red-300"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete Object
      </button>
    </div>
  );
}
function LayoutBoxVisual({
  item,
  selected,
  onMoveStart,
  onResizeStart,
  onRotateStart,
}: {
  item: LayoutBlock | LayoutZone | LayoutText;
  selected: boolean;
  onMoveStart: (event: PointerEvent<HTMLDivElement>) => void;
  onResizeStart: (event: PointerEvent<HTMLButtonElement>) => void;
  onRotateStart: (event: PointerEvent<HTMLButtonElement>) => void;
}) {
  const color = getItemColor(item);
  const commonStyle = {
    left: `${item.x}%`,
    top: `${item.y}%`,
    width: `${item.width}%`,
    height: `${item.height}%`,
    transform: `rotate(${item.rotation || 0}deg)`,
    transformOrigin: "center center",
  };
  const controls = selected ? (
    <>
      <ObjectResizeGrip onPointerDown={onResizeStart} />
      <ObjectRotateGrip onPointerDown={onRotateStart} />
    </>
  ) : null;
  if (item.type === "zone") {
    return (
      <div
        role="button"
        tabIndex={0}
        data-layout-object-node="true"
        onPointerDown={onMoveStart}
        className={[
          "pointer-events-auto absolute z-[1] flex h-full w-full cursor-grab select-none items-start justify-start overflow-visible rounded-[24px] border border-dashed text-left transition active:cursor-grabbing",
          getZoneClass(color),
          selected ? "ring-[3px] ring-purple-400/35" : "",
        ].join(" ")}
        style={commonStyle}
      >
        {item.showLabel ? (
          <span className="pointer-events-none m-3 max-w-[calc(100%-24px)] truncate rounded-full border border-white/50 bg-white/60 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-slate-700 backdrop-blur dark:border-white/12 dark:bg-black/35 dark:text-slate-100/90">
            {item.name}
          </span>
        ) : null}
        {controls}
      </div>
    );
  }
  if (item.type === "text") {
    return (
      <div
        role="button"
        tabIndex={0}
        data-layout-object-node="true"
        onPointerDown={onMoveStart}
        className={[
          "pointer-events-auto absolute z-[7] grid h-full w-full cursor-grab select-none place-items-center overflow-visible rounded-2xl border text-center transition active:cursor-grabbing",
          item.background
            ? getTextBackgroundClass(item.color)
            : "border-transparent bg-transparent",
          selected ? "ring-[3px] ring-purple-400/35" : "",
        ].join(" ")}
        style={commonStyle}
      >
        <span
          className={[
            "pointer-events-none max-w-full truncate px-2 tracking-tight",
            getTextColorClass(item.color),
            getTextWeightClass(item.fontWeight),
          ].join(" ")}
          style={{ fontSize: `${item.fontSize}px` }}
        >
          {item.text}
        </span>
        {controls}
      </div>
    );
  }
  const iconKey = normalizeIconKey(item.icon);
  const Icon = getBlockIcon(item.blockType, iconKey);
  const iconOnly = item.showLabel === false;
  return (
    <div
      role="button"
      tabIndex={0}
      data-layout-object-node="true"
      onPointerDown={onMoveStart}
      className={[
        "pointer-events-auto absolute z-[6] grid cursor-grab select-none place-items-center overflow-visible text-center transition active:cursor-grabbing",
        iconOnly
          ? "border-0 bg-transparent p-0 shadow-none outline-none ring-0"
          : "h-full w-full overflow-visible rounded-[18px] border shadow-sm backdrop-blur-sm hover:-translate-y-0.5",
        iconOnly ? getIconColorClass(color) : getBlockClass(color),
        selected && iconOnly ? "" : "",
        selected && !iconOnly ? "ring-[3px] ring-purple-400/35" : "",
      ].join(" ")}
      style={commonStyle}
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
        <Icon
          className={iconOnly ? "h-full w-full overflow-visible" : "h-4 w-4 shrink-0"}
          strokeWidth={iconOnly ? 2.25 : 2}
        />
        {!iconOnly && item.showLabel !== false && item.label ? (
          <span className="max-w-full truncate text-[10.5px] font-black leading-none">
            {item.label}
          </span>
        ) : null}
      </span>
      {controls}
    </div>
  );
}function LayoutLineVisual({
  item,
  selected,
  onMoveStart,
  onStartPoint,
  onEndPoint,
}: {
  item: LayoutLine;
  selected: boolean;
  onMoveStart: (event: PointerEvent<SVGElement>) => void;
  onStartPoint: (event: PointerEvent<SVGElement>) => void;
  onEndPoint: (event: PointerEvent<SVGElement>) => void;
}) {
  const stroke = getColorHex(item.color);
  const dashArray = getLineDashArray(item.style, item.thickness);
  return (
    <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible">
      <line
        x1={`${item.x1}%`}
        y1={`${item.y1}%`}
        x2={`${item.x2}%`}
        y2={`${item.y2}%`}
        stroke="transparent"
        strokeWidth={item.thickness + 18}
        strokeLinecap="round"
        className="pointer-events-auto cursor-grab active:cursor-grabbing"
        onPointerDown={onMoveStart}
      />
      <line
        x1={`${item.x1}%`}
        y1={`${item.y1}%`}
        x2={`${item.x2}%`}
        y2={`${item.y2}%`}
        stroke={stroke}
        strokeWidth={selected ? item.thickness + 1 : item.thickness}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        className="pointer-events-none drop-shadow-sm"
      />
      {selected ? (
        <>
          <circle
            cx={`${item.x1}%`}
            cy={`${item.y1}%`}
            r={10}
            fill="transparent"
            className="pointer-events-auto cursor-crosshair"
            onPointerDown={onStartPoint}
          />
          <circle
            cx={`${item.x1}%`}
            cy={`${item.y1}%`}
            r={5.5}
            fill={stroke}
            stroke="white"
            strokeWidth={2}
            className="pointer-events-none drop-shadow dark:stroke-slate-950"
          />
          <circle
            cx={`${item.x2}%`}
            cy={`${item.y2}%`}
            r={10}
            fill="transparent"
            className="pointer-events-auto cursor-crosshair"
            onPointerDown={onEndPoint}
          />
          <circle
            cx={`${item.x2}%`}
            cy={`${item.y2}%`}
            r={5.5}
            fill={stroke}
            stroke="white"
            strokeWidth={2}
            className="pointer-events-none drop-shadow dark:stroke-slate-950"
          />
        </>
      ) : null}
    </svg>
  );
}
function ObjectResizeGrip({
  onPointerDown,
}: {
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label="Resize object"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onPointerDown(event);
      }}
      className="absolute -bottom-1 -right-1 z-30 grid h-4 w-4 cursor-nwse-resize place-items-center rounded-md border border-purple-300/70 bg-white text-purple-700 shadow-[0_8px_24px_rgba(126,34,206,0.28)] transition hover:bg-purple-600 hover:text-white dark:border-white/12 dark:bg-black/85 dark:text-white/80"
    >
      <Maximize2 className="h-2.5 w-2.5" />
    </button>
  );
}
function ObjectRotateGrip({
  onPointerDown,
}: {
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label="Rotate object"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onPointerDown(event);
      }}
      className="absolute left-1/2 top-full z-30 mt-2 grid h-7 w-7 -translate-x-1/2 cursor-grab place-items-center rounded-full border border-violet-300/70 bg-white text-violet-700 shadow-[0_8px_24px_rgba(126,34,206,0.24)] transition hover:bg-violet-600 hover:text-white active:cursor-grabbing dark:border-white/12 dark:bg-black/85 dark:text-white/80"
      title="Drag to rotate. Hold Shift to snap 15°."
    >
      <RotateCcw className="h-3.5 w-3.5" />
    </button>
  );
}
const inputClass =
  "h-10 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 text-[13px] font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30 dark:focus:border-white/20 dark:focus:bg-white/[0.07]";
function ObjectCard({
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
function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[9px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isIconField = label.toLowerCase() === "icon";
  const normalizedValue = isIconField ? normalizeIconKey(value) : value;
  const selectedLabel = toTitle(normalizedValue || "custom");
  const filteredOptions = useMemo(() => {
    const search = query.trim().toLowerCase();
    return options.filter((option) => {
      const optionValue = isIconField ? normalizeIconKey(option) : option;
      const optionLabel = toTitle(optionValue);
      if (!search) return true;
      return [optionLabel, optionValue]
        .join(" ")
        .toLowerCase()
        .includes(search);
    });
  }, [isIconField, options, query]);
  function openDropdown() {
    if (open) return;
    setOpen(true);
    setQuery("");
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }
  function closeDropdown() {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }
  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      closeDropdown();
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeDropdown();
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open]);
  return (
    <Field label={label}>
      <div ref={rootRef} className="relative">
        <div
          role="button"
          tabIndex={0}
          onMouseDown={(event) => {
            event.preventDefault();
            openDropdown();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openDropdown();
            }
          }}
          className={[
            "flex h-10 w-full items-center gap-2 rounded-xl border px-3 transition",
            open
              ? "border-purple-300 bg-purple-50 shadow-sm shadow-purple-100/70 dark:border-purple-400/30 dark:bg-purple-500/10 dark:shadow-none"
              : "border-slate-200/90 bg-slate-50/70 hover:bg-white dark:border-white/12 dark:bg-white/[0.09] dark:hover:bg-white/[0.07]",
          ].join(" ")}
        >
          <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-300/70" />
          <input
            ref={inputRef}
            value={open ? query : selectedLabel}
            readOnly={!open}
            onMouseDown={(event) => {
              event.preventDefault();
              openDropdown();
            }}
            onChange={(event) => {
              if (!open) return;
              setQuery(event.target.value);
            }}
            placeholder={`Search ${label.toLowerCase()}...`}
            className="h-full min-w-0 flex-1 cursor-pointer bg-transparent text-[13px] font-bold text-slate-950 outline-none placeholder:text-slate-400 read-only:select-none dark:text-white dark:placeholder:text-white/30"
          />
          <button
            type="button"
            onMouseDown={(event) => {
              event.preventDefault();
              if (open) {
                closeDropdown();
              } else {
                openDropdown();
              }
            }}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-white hover:text-purple-600 dark:text-slate-300/70 dark:hover:bg-white/10 dark:hover:text-purple-300"
            tabIndex={-1}
          >
            <ChevronDown
              className={[
                "h-4 w-4 transition",
                open ? "rotate-180 text-purple-500" : "",
              ].join(" ")}
            />
          </button>
        </div>
        {open ? (
          <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-[99999] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_20px_55px_rgba(15,23,42,0.16)] dark:border-white/12 dark:bg-[#10131d] dark:shadow-black/45">
            <div className="max-h-56 overflow-y-auto p-1.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/15">
              {filteredOptions.map((option) => {
                const optionValue = isIconField ? normalizeIconKey(option) : option;
                const active = optionValue === normalizedValue;
                return (
                  <button
                    key={optionValue}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange(optionValue);
                      closeDropdown();
                    }}
                    className={[
                      "flex h-9 w-full items-center justify-between gap-2 rounded-xl px-2.5 text-left text-[12px] font-bold transition",
                      active
                        ? "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-200/85 dark:hover:bg-white/[0.06] dark:hover:text-white",
                    ].join(" ")}
                  >
                    <span className="truncate">{toTitle(optionValue)}</span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
              {filteredOptions.length === 0 ? (
                <p className="px-2.5 py-3 text-center text-[12px] font-semibold text-slate-400 dark:text-slate-300/70">
                  No options found.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Field>
  );
}
function NumberField({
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
  return (
    <div className="flex h-9 items-center overflow-hidden rounded-xl border border-slate-200/85 bg-white/72 shadow-inner shadow-slate-900/[0.025] dark:border-white/12 dark:bg-white/[0.065]">
      <button
        type="button"
        onClick={() =>
          onChange(roundLayoutPercent(clampLayoutPercent(value - 1, min, max)))
        }
        className="grid h-full w-8 place-items-center border-r border-slate-200/80 text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/12 dark:text-slate-300/75 dark:hover:bg-white/[0.08] dark:hover:text-white"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        type="number"
        value={Number.isInteger(value) ? value : Number(value.toFixed(2))}
        min={min}
        max={max}
        onChange={(event) =>
          onChange(
            roundLayoutPercent(
              clampLayoutPercent(Number(event.target.value), min, max),
            ),
          )
        }
        className="h-full min-w-0 flex-1 bg-transparent text-center text-[12px] font-black text-slate-950 outline-none dark:text-white"
      />
      <button
        type="button"
        onClick={() =>
          onChange(roundLayoutPercent(clampLayoutPercent(value + 1, min, max)))
        }
        className="grid h-full w-8 place-items-center border-l border-slate-200/80 text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/12 dark:text-slate-300/75 dark:hover:bg-white/[0.08] dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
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
function cloneLayoutItem(item: FloorLayoutItem): FloorLayoutItem {
  return {
    ...item,
    id: createId(),
    ...(item.type === "block" || item.type === "zone" || item.type === "text"
      ? {
          x: clampLayoutPercent(item.x + 4, 0, Math.max(0, 100 - item.width)),
          y: clampLayoutPercent(item.y + 4, 0, Math.max(0, 100 - item.height)),
        }
      : {
          x1: clampLayoutPercent(item.x1 + 4),
          y1: clampLayoutPercent(item.y1 + 4),
          x2: clampLayoutPercent(item.x2 + 4),
          y2: clampLayoutPercent(item.y2 + 4),
        }),
  } as FloorLayoutItem;
}
function offsetLayoutItem(item: FloorLayoutItem, offset: number): FloorLayoutItem {
  if (item.type === "line") {
    return {
      ...item,
      x1: clampLayoutPercent(item.x1 + offset),
      y1: clampLayoutPercent(item.y1 + offset),
      x2: clampLayoutPercent(item.x2 + offset),
      y2: clampLayoutPercent(item.y2 + offset),
    };
  }
  return {
    ...item,
    x: clampLayoutPercent(item.x + offset, 0, Math.max(0, 100 - item.width)),
    y: clampLayoutPercent(item.y + offset, 0, Math.max(0, 100 - item.height)),
  };
}
function rotateLayoutItem(item: FloorLayoutItem): FloorLayoutItem {
  if (item.type === "line") {
    const centerX = (item.x1 + item.x2) / 2;
    const centerY = (item.y1 + item.y2) / 2;
    const halfX = (item.x2 - item.x1) / 2;
    const halfY = (item.y2 - item.y1) / 2;
    return {
      ...item,
      x1: clampLayoutPercent(centerX - halfY),
      y1: clampLayoutPercent(centerY + halfX),
      x2: clampLayoutPercent(centerX + halfY),
      y2: clampLayoutPercent(centerY - halfX),
    };
  }
  return {
    ...item,
    rotation: normalizeObjectRotation((item.rotation || 0) + 90),
  };
}
function nudgeLayoutItem(
  item: FloorLayoutItem,
  key: string,
  step: number,
): FloorLayoutItem {
  const dx = key === "arrowright" ? step : key === "arrowleft" ? -step : 0;
  const dy = key === "arrowdown" ? step : key === "arrowup" ? -step : 0;
  if (item.type === "line") {
    return {
      ...item,
      x1: clampLayoutPercent(item.x1 + dx),
      y1: clampLayoutPercent(item.y1 + dy),
      x2: clampLayoutPercent(item.x2 + dx),
      y2: clampLayoutPercent(item.y2 + dy),
    };
  }
  return {
    ...item,
    x: clampLayoutPercent(item.x + dx, 0, Math.max(0, 100 - item.width)),
    y: clampLayoutPercent(item.y + dy, 0, Math.max(0, 100 - item.height)),
  };
}
function normalizeIconKey(icon?: string) {
  const value = String(icon || "custom").toLowerCase();
  if (value === "ðŸ’µ") return "cash";
  if (value === "ðŸ³") return "kitchen";
  if (value === "ðŸ·") return "bar";
  if (value === "ðŸ›Žï¸") return "service";
  if (value === "ðŸšª") return "entrance";
  if (value === "â†—ï¸") return "exit";
  if (value === "ðŸš»") return "washroom";
  if (value === "ðŸª´") return "plant";
  if (value === "â¬¤") return "pillar";
  if (value === "ðŸŽ§") return "dj";
  if (value === "ðŸŽ¤") return "stage";
  if (value === "ðŸ”Š") return "speaker";
  if (value === "ðŸ›‹ï¸") return "sofa";
  if (value === "ðŸ§¾") return "receipt";
  if (value === "ðŸš¬") return "smoking";
  if (value === "â­") return "custom";
  return value || "custom";
}
function createItemFromPreset({
  preset,
  areaId,
  existingCount,
  snapEnabled,
}: {
  preset: AddItemPreset;
  areaId: string;
  existingCount: number;
  snapEnabled: boolean;
}): FloorLayoutItem {
  const id = createId();
  const startX = snapPercent(8 + (existingCount % 6) * 4, 0, 90, snapEnabled);
  const startY = snapPercent(8 + (existingCount % 5) * 4, 0, 90, snapEnabled);
  if (preset.kind === "line") {
    return {
      id,
      areaId,
      type: "line",
      label: preset.line?.label || preset.title,
      lineType: preset.line?.lineType || "divider",
      x1: startX,
      y1: startY,
      x2: clampLayoutPercent(startX + 24),
      y2: startY,
      thickness: preset.line?.thickness || 3,
      style: preset.line?.style || "solid",
      color: preset.line?.color || "slate",
    };
  }
  if (preset.kind === "text") {
    const width = preset.text?.width || 16;
    const height = preset.text?.height || 6;
    return {
      id,
      areaId,
      type: "text",
      text: preset.text?.text || preset.title,
      x: startX,
      y: startY,
      width,
      height,
      rotation: preset.text?.rotation || 0,
      fontSize: preset.text?.fontSize || 14,
      fontWeight: preset.text?.fontWeight || "bold",
      align: preset.text?.align || "center",
      color: preset.text?.color || "slate",
      background: preset.text?.background ?? false,
    };
  }
  if (preset.kind === "zone") {
    const width = preset.zone?.width || 30;
    const height = preset.zone?.height || 20;
    return {
      id,
      areaId,
      type: "zone",
      name: preset.zone?.name || preset.title,
      zoneType: preset.zone?.zoneType || "custom",
      color: preset.zone?.color || "emerald",
      opacity: preset.zone?.opacity || 10,
      showLabel: preset.zone?.showLabel ?? true,
      x: clampLayoutPercent(startX, 0, 100 - width),
      y: clampLayoutPercent(startY, 0, 100 - height),
      width,
      height,
      rotation: preset.zone?.rotation || 0,
    };
  }
  const isIconOnlyBlock = preset.category === "items" && preset.id.startsWith("icon-");
  const width = preset.block?.width || (isIconOnlyBlock ? 4 : 14);
  const height = preset.block?.height || (isIconOnlyBlock ? 4 : 8);
  return {
    id,
    areaId,
    type: "block",
    label: preset.block?.label || preset.title,
    blockType: preset.block?.blockType || "custom",
    color: preset.block?.color || "violet",
    icon: preset.block?.icon,
    showLabel: preset.block?.showLabel ?? true,
    x: clampLayoutPercent(startX, 0, 100 - width),
    y: clampLayoutPercent(startY, 0, 100 - height),
    width,
    height,
    rotation: preset.block?.rotation || 0,
  };
}
function normalizeObjectRotation(rotation: number) {
  const normalized = rotation % 360;
  return Number((normalized < 0 ? normalized + 360 : normalized).toFixed(2));
}
function getPointerAngle(clientX: number, clientY: number, centerX: number, centerY: number) {
  return (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI;
}
function getObjectDragBoundsPercent(
  item: LayoutBlock | LayoutZone | LayoutText,
  canvasRect: DOMRect,
) {
  const widthPx = (canvasRect.width * item.width) / 100;
  const heightPx = (canvasRect.height * item.height) / 100;
  const radians = (normalizeObjectRotation(item.rotation || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const rotatedWidthPercent = ((widthPx * cos + heightPx * sin) / canvasRect.width) * 100;
  const rotatedHeightPercent = ((widthPx * sin + heightPx * cos) / canvasRect.height) * 100;
  const offsetX = Math.max(0, (rotatedWidthPercent - item.width) / 2);
  const offsetY = Math.max(0, (rotatedHeightPercent - item.height) / 2);
  const minX = roundLayoutPercent(offsetX);
  const minY = roundLayoutPercent(offsetY);
  return {
    minX,
    minY,
    maxX: roundLayoutPercent(Math.max(minX, 100 - item.width - offsetX)),
    maxY: roundLayoutPercent(Math.max(minY, 100 - item.height - offsetY)),
  };
}
function snapPercent(value: number, min: number, max: number, snapEnabled: boolean) {
  const safeValue = Number.isFinite(value) ? value : min;
  const snappedValue = snapEnabled
    ? Math.round(safeValue / OBJECT_SNAP_STEP) * OBJECT_SNAP_STEP
    : safeValue;
  return roundLayoutPercent(clampLayoutPercent(snappedValue, min, max));
}
function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `layout-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function getPresetIcon(preset: AddItemPreset) {
  if (preset.icon === "text") return <Type className="h-4 w-4" />;
  if (preset.icon === "line" || preset.icon === "wall") return <Ruler className="h-4 w-4" />;
  if (preset.icon === "zone") return <LayoutGrid className="h-4 w-4" />;
  if (preset.icon === "kitchen") return <Utensils className="h-4 w-4" />;
  if (preset.icon === "door") return <DoorOpen className="h-4 w-4" />;
  return <Package className="h-4 w-4" />;
}
function getPresetToneClass(tone: AddItemPreset["tone"]) {
  if (tone === "emerald") return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  if (tone === "sky") return "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-300";
  if (tone === "violet") return "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300";
  if (tone === "amber") return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300";
  if (tone === "green") return "border-green-200 bg-green-50 text-green-700 dark:border-green-400/20 dark:bg-green-500/10 dark:text-green-300";
  return "border-slate-200 bg-slate-50 text-slate-700 dark:border-white/12 dark:bg-white/[0.10] dark:text-slate-100/90";
}
function getItemColor(item: LayoutBlock | LayoutZone | LayoutText): LayoutItemColor {
  return item.color;
}
function getBlockClass(color: LayoutItemColor) {
  if (color === "orange") return "border-orange-300 bg-orange-100/80 text-orange-800 shadow-[0_14px_30px_rgba(249,115,22,0.16)] dark:border-orange-400/30 dark:bg-orange-500/12 dark:text-orange-100";
  if (color === "blue" || color === "sky") return "border-sky-300 bg-sky-100/80 text-sky-800 shadow-[0_14px_30px_rgba(14,165,233,0.16)] dark:border-sky-400/30 dark:bg-sky-500/12 dark:text-sky-100";
  if (color === "green" || color === "emerald") return "border-emerald-300 bg-emerald-100/80 text-emerald-800 shadow-[0_14px_30px_rgba(16,185,129,0.16)] dark:border-emerald-400/30 dark:bg-emerald-500/12 dark:text-emerald-100";
  if (color === "amber") return "border-amber-300 bg-amber-100/80 text-amber-800 shadow-[0_14px_30px_rgba(245,158,11,0.16)] dark:border-amber-400/30 dark:bg-amber-500/12 dark:text-amber-100";
  if (color === "red") return "border-red-300 bg-red-100/80 text-red-800 shadow-[0_14px_30px_rgba(239,68,68,0.16)] dark:border-red-400/30 dark:bg-red-500/12 dark:text-red-100";
  if (color === "violet") return "border-violet-300 bg-violet-100/80 text-violet-800 shadow-[0_14px_30px_rgba(139,92,246,0.16)] dark:border-violet-400/30 dark:bg-violet-500/12 dark:text-violet-100";
  return "border-slate-300 bg-slate-100/80 text-slate-800 shadow-[0_14px_30px_rgba(100,116,139,0.14)] dark:border-white/15 dark:bg-white/[0.13] dark:text-white/75";
}
function getZoneClass(color: LayoutItemColor) {
  if (color === "violet") return "border-violet-300 bg-violet-100/35 text-violet-800 dark:border-violet-400/30 dark:bg-violet-500/[0.08]";
  if (color === "green" || color === "emerald") return "border-emerald-300 bg-emerald-100/35 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/[0.08]";
  if (color === "amber") return "border-amber-300 bg-amber-100/35 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/[0.08]";
  if (color === "sky" || color === "blue") return "border-sky-300 bg-sky-100/35 text-sky-800 dark:border-sky-400/30 dark:bg-sky-500/[0.08]";
  return "border-slate-300 bg-slate-100/35 text-slate-800 dark:border-white/15 dark:bg-white/[0.10]";
}
function getTextBackgroundClass(color: LayoutItemColor) {
  if (color === "violet") return "border-violet-200 bg-violet-50/90 dark:border-violet-400/20 dark:bg-violet-500/10";
  if (color === "amber") return "border-amber-200 bg-amber-50/90 dark:border-amber-400/20 dark:bg-amber-500/10";
  if (color === "emerald" || color === "green") return "border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/20 dark:bg-emerald-500/10";
  return "border-slate-200 bg-white/80 dark:border-white/12 dark:bg-black/35";
}
function getTextColorClass(color: LayoutItemColor) {
  if (color === "violet") return "text-violet-700 dark:text-violet-200";
  if (color === "amber") return "text-amber-700 dark:text-amber-200";
  if (color === "emerald" || color === "green") return "text-emerald-700 dark:text-emerald-200";
  if (color === "red") return "text-red-700 dark:text-red-200";
  if (color === "sky" || color === "blue") return "text-sky-700 dark:text-sky-200";
  return "text-slate-700 dark:text-white/70";
}
function getTextWeightClass(weight: LayoutText["fontWeight"]) {
  if (weight === "black") return "font-black";
  if (weight === "bold") return "font-bold";
  return "font-medium";
}
function getBlockIcon(type: LayoutBlock["blockType"], iconKey?: string) {
  const key = normalizeIconKey(iconKey);
  if (key === "cash" || key === "ðŸ’µ") return Banknote;
  if (key === "kitchen" || key === "ðŸ³") return ChefHat;
  if (key === "bar" || key === "ðŸ·") return Wine;
  if (key === "service" || key === "ðŸ›Žï¸") return Bell;
  if (key === "entrance" || key === "ðŸšª") return DoorOpen;
  if (key === "exit" || key === "â†—ï¸") return LogOut;
  if (key === "washroom" || key === "ðŸš»") return Bath;
  if (key === "plant" || key === "ðŸª´") return Leaf;
  if (key === "pillar" || key === "â¬¤") return CircleDot;
  if (key === "dj" || key === "ðŸŽ§") return Music2;
  if (key === "stage" || key === "ðŸŽ¤") return Mic2;
  if (key === "speaker" || key === "ðŸ”Š") return Speaker;
  if (key === "sofa" || key === "ðŸ›‹ï¸") return Armchair;
  if (key === "receipt" || key === "ðŸ§¾") return ReceiptText;
  if (key === "smoking" || key === "ðŸš¬") return Cigarette;
  if (key === "custom" || key === "â­") return Star;
  if (type === "kitchen") return ChefHat;
  if (type === "door") return DoorOpen;
  if (type === "bar") return Wine;
  if (type === "cashier") return Banknote;
  if (type === "service") return Bell;
  if (type === "washroom") return Bath;
  if (type === "plant") return Leaf;
  if (type === "pillar") return CircleDot;
  return Package;
}
function getIconColorClass(color: LayoutItemColor) {
  if (color === "violet") return "text-violet-700 dark:text-violet-300";
  if (color === "amber") return "text-amber-700 dark:text-amber-300";
  if (color === "emerald" || color === "green") return "text-emerald-700 dark:text-emerald-300";
  if (color === "red") return "text-red-700 dark:text-red-300";
  if (color === "sky" || color === "blue") return "text-sky-700 dark:text-sky-300";
  if (color === "orange") return "text-orange-700 dark:text-orange-300";
  return "text-slate-700 dark:text-white/70";
}
function getColorHex(color: LayoutItemColor) {
  if (color === "violet") return "#8b5cf6";
  if (color === "amber") return "#f59e0b";
  if (color === "emerald") return "#10b981";
  if (color === "green") return "#22c55e";
  if (color === "sky") return "#0ea5e9";
  if (color === "blue") return "#3b82f6";
  if (color === "red") return "#ef4444";
  if (color === "orange") return "#f97316";
  return "#64748b";
}
function getLineDashArray(style: LayoutLine["style"], thickness: number) {
  if (style === "dashed") return `${thickness * 3} ${thickness * 2}`;
  if (style === "dotted") return `1 ${thickness * 2}`;
  return undefined;
}
function getObjectTitle(item: FloorLayoutItem) {
  if (item.type === "block") return item.label || "Block";
  if (item.type === "zone") return item.name || "Zone";
  if (item.type === "text") return item.text || "Text";
  return item.label || "Line";
}
function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
function toTitle(value: string) {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
