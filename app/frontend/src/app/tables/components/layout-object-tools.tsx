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
TreePine,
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
  onBeforeHistory?: () => void;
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
const OBJECT_GRID_SIZE_PX = 40;
const MIN_OBJECT_SIZE = 2;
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

function normalizeIconKey(icon?: string) {
  const value = String(icon || "custom").trim().toLowerCase();

  if (!value) return "custom";

  if (["cash", "cashier", "money", "billing"].includes(value)) return "cash";
  if (["kitchen", "chef", "food"].includes(value)) return "kitchen";
  if (["bar", "wine", "drink"].includes(value)) return "bar";
  if (["service", "bell", "waiter"].includes(value)) return "service";
  if (["entrance", "entry", "door"].includes(value)) return "entrance";
  if (["exit", "logout"].includes(value)) return "exit";
  if (["washroom", "toilet", "bath"].includes(value)) return "washroom";
  if (["plant", "leaf"].includes(value)) return "plant";
  if (["pillar", "column"].includes(value)) return "pillar";
  if (["dj", "music"].includes(value)) return "dj";
  if (["stage", "mic"].includes(value)) return "stage";
  if (["speaker", "sound"].includes(value)) return "speaker";
  if (["sofa", "seat", "lounge"].includes(value)) return "sofa";
  if (["receipt", "bill"].includes(value)) return "receipt";
  if (["smoking", "cigarette"].includes(value)) return "smoking";

  return value;
}

function getPresetIcon(preset: AddItemPreset) {
  if (preset.kind === "block") {
    const iconKey = normalizeIconKey(preset.block?.icon ?? preset.icon);
    const Icon = getBlockIcon(preset.block?.blockType ?? "custom", iconKey);

    return <Icon className="h-4 w-4" strokeWidth={2.25} />;
  }

  if (preset.kind === "zone") {
    return <LayoutGrid className="h-4 w-4" strokeWidth={2.25} />;
  }

  if (preset.kind === "text") {
    return <Type className="h-4 w-4" strokeWidth={2.25} />;
  }

  if (preset.kind === "line") {
    return <Ruler className="h-4 w-4" strokeWidth={2.25} />;
  }

  return <Package className="h-4 w-4" strokeWidth={2.25} />;
}
function getPresetToneClass(tone?: string) {
  switch (tone) {
    case "green":
    case "emerald":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200";
    case "orange":
    case "amber":
      return "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-orange-200";
    case "blue":
    case "sky":
      return "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-200";
    case "red":
    case "rose":
      return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200";
    case "slate":
    case "gray":
      return "border-slate-200 bg-slate-50 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/75";
    case "violet":
    case "purple":
    default:
      return "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-200";
  }
}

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
        className="toolbar-btn toolbar-blue layout-add-items-trigger inline-flex h-10 items-center gap-2 rounded-2xl border px-3 text-[12px] font-black transition"
      >
        <Plus className="h-4 w-4" />
        Add Items
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className="layout-add-items-menu fixed z-[100000] w-[440px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-slate-200/90 bg-white/98 shadow-[0_28px_90px_rgba(15,23,42,0.20)] backdrop-blur-2xl dark:border-white/12 dark:bg-[#10131d] dark:shadow-black/50"
              style={{
                top: position.top,
                right: position.right,
              }}
            >
              <div className="border-b border-slate-200/80 p-3 dark:border-white/12">
                <div className="flex items-center justify-between gap-2">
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
                    Ãƒâ€”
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
                    <div className="flex items-start gap-2">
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
  onBeforeHistory,
  canvasRef,
  selectedItemId,
  onSelectItem,
  snapEnabled,
}: LayoutObjectsLayerProps) {
    const interactionRef = useRef<ObjectInteractionState | null>(null);
  const clipboardRef = useRef<FloorLayoutItem | null>(null);
  const historyRef = useRef<FloorLayoutItem[][]>([]);
  const moveFrameRef = useRef<number | null>(null);
  const latestMoveRef = useRef<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
  } | null>(null);
  function pushHistory(snapshot = items) {
    onBeforeHistory?.();
    historyRef.current = [
      ...historyRef.current.slice(-24),
      snapshot.map((item) => ({ ...item })),
    ];
  }
    useEffect(() => {
    return () => {
      if (moveFrameRef.current !== null) {
        window.cancelAnimationFrame(moveFrameRef.current);
      }
    };
  }, []);
  useEffect(() => {
    function consumeShortcut(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}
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
      if (isMod && key === "z" && selectedItem) {
  consumeShortcut(event);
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
        consumeShortcut(event);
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
    function applyInteractionMove(clientX: number, clientY: number, shiftKey: boolean) {
    const interaction = interactionRef.current;
    const canvas = canvasRef.current;
    if (!interaction || !canvas) return;

    const canvasRect = canvas.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) return;

    const deltaX = ((clientX - interaction.startClientX) / canvasRect.width) * 100;
    const deltaY = ((clientY - interaction.startClientY) / canvasRect.height) * 100;

    onItemsChange((current) =>
      current.map((item) => {
        if (item.id !== interaction.itemId) return item;

        if (interaction.mode === "rotate") {
          if (item.type === "line") return item;

          const centerClientX = interaction.centerClientX ?? clientX;
          const centerClientY = interaction.centerClientY ?? clientY;
          const startPointerAngle = interaction.startPointerAngle ?? 0;
          const pointerAngle = getPointerAngle(
            clientX,
            clientY,
            centerClientX,
            centerClientY,
          );

          let nextRotation = normalizeObjectRotation(
            (interaction.startRotation || 0) + pointerAngle - startPointerAngle,
          );

          if (shiftKey) {
            nextRotation = normalizeObjectRotation(Math.round(nextRotation / 15) * 15);
          }

          return { ...item, rotation: nextRotation };
        }

        if (item.type === "line") {
          if (interaction.mode === "line-start") {
            return {
              ...item,
              x1: snapPercent(interaction.startX + deltaX, 0, 100, snapEnabled, canvasRect.width),
              y1: snapPercent(interaction.startY + deltaY, 0, 100, snapEnabled, canvasRect.height),
            };
          }

          if (interaction.mode === "line-end") {
            return {
              ...item,
              x2: snapPercent((interaction.startX2 ?? item.x2) + deltaX, 0, 100, snapEnabled, canvasRect.width),
              y2: snapPercent((interaction.startY2 ?? item.y2) + deltaY, 0, 100, snapEnabled, canvasRect.height),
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
            x2: snapPercent(nextX1 + lineWidth, 0, 100, snapEnabled, canvasRect.width),
            y2: snapPercent(nextY1 + lineHeight, 0, 100, snapEnabled, canvasRect.height),
          };
        }

        if (interaction.mode === "resize") {
          const rotationRadians = ((interaction.startRotation || 0) * Math.PI) / 180;
          const deltaClientX = clientX - interaction.startClientX;
          const deltaClientY = clientY - interaction.startClientY;

          const localDeltaX =
            deltaClientX * Math.cos(rotationRadians) +
            deltaClientY * Math.sin(rotationRadians);
          const localDeltaY =
            -deltaClientX * Math.sin(rotationRadians) +
            deltaClientY * Math.cos(rotationRadians);

          const nextWidth = snapPercent((interaction.startWidth ?? item.width) + (localDeltaX / canvasRect.width) * 100, MIN_OBJECT_SIZE, 100, snapEnabled, canvasRect.width);

          const nextHeight = snapPercent((interaction.startHeight ?? item.height) + (localDeltaY / canvasRect.height) * 100, MIN_OBJECT_SIZE, 100, snapEnabled, canvasRect.height);

          const shouldKeepSquare = item.type === "block" && item.showLabel === false;
          const squareSize = shouldKeepSquare
            ? roundLayoutPercent(
                Math.max(
                  MIN_OBJECT_SIZE,
                  Math.min(
                    100,
                    Math.abs(localDeltaX) >= Math.abs(localDeltaY)
                      ? nextWidth
                      : nextHeight,
                  ),
                ),
              )
            : 0;

          const nextItem = {
            ...item,
            width: shouldKeepSquare ? squareSize : nextWidth,
            height: shouldKeepSquare ? squareSize : nextHeight,
          };

          const bounds = getObjectDragBoundsPercent(nextItem, canvasRect);

          return {
            ...nextItem,
            x: roundLayoutPercent(
              clampLayoutPercent(nextItem.x, bounds.minX, bounds.maxX),
            ),
            y: roundLayoutPercent(
              clampLayoutPercent(nextItem.y, bounds.minY, bounds.maxY),
            ),
          };
        }

        const bounds = getObjectDragBoundsPercent(item, canvasRect);

        return {
          ...item,
          x: snapPercent(interaction.startX + deltaX, bounds.minX, bounds.maxX, snapEnabled, canvasRect.width),
          y: snapPercent(interaction.startY + deltaY, bounds.minY, bounds.maxY, snapEnabled, canvasRect.height),
        };
      }),
    );
  }

  function moveInteraction(event: PointerEvent<HTMLDivElement>) {
    if (!interactionRef.current) return;

    event.preventDefault();
    event.stopPropagation();

    latestMoveRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
    };

    if (moveFrameRef.current !== null) return;

    moveFrameRef.current = window.requestAnimationFrame(() => {
      moveFrameRef.current = null;

      const latest = latestMoveRef.current;
      if (!latest) return;

      applyInteractionMove(latest.clientX, latest.clientY, latest.shiftKey);
    });
  }

  function endInteraction() {
    if (moveFrameRef.current !== null) {
      window.cancelAnimationFrame(moveFrameRef.current);
      moveFrameRef.current = null;
    }

    const latest = latestMoveRef.current;
    if (latest) {
      applyInteractionMove(latest.clientX, latest.clientY, latest.shiftKey);
    }

    latestMoveRef.current = null;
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
            canvasWidthPx={canvasRef.current?.offsetWidth || 1200}
            canvasHeightPx={canvasRef.current?.offsetHeight || 720}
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
  const selectedItem = item;
  function update(patch: Partial<FloorLayoutItem>) {
    onUpdate(selectedItem.id, patch);
  }
  return (
    <div className="space-y-2 pb-1">
      <div className="rounded-2xl border border-slate-200/80 bg-white/75 px-3 py-2.5 shadow-sm shadow-slate-900/[0.03] dark:border-white/10 dark:bg-white/[0.045]">
        <p className="text-[9px] font-black uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
          Object Properties
        </p>
        <div className="mt-1 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-black leading-tight tracking-tight text-slate-950 dark:text-white">
              {getObjectTitle(item)}
            </h3>
            <p className="truncate text-[10px] font-bold capitalize text-slate-500 dark:text-slate-300/80">
              {item.type}
            </p>
          </div>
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
          <Field label="Font Size">
            <PremiumObjectSlider
              value={item.fontSize}
              min={8}
              max={160}
              step={1}
              suffix="px"
              tone="blue"
              onChange={(value) =>
                update({ fontSize: value } as Partial<FloorLayoutItem>)
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <SelectField
              label="Color"
              value={item.color}
              options={colorOptions}
              onChange={(value) =>
                update({ color: value as LayoutItemColor } as Partial<FloorLayoutItem>)
              }
            />
            <SelectField
              label="Weight"
              value={item.fontWeight}
              options={textWeightOptions}
              onChange={(value) =>
                update({ fontWeight: value as LayoutTextWeight } as Partial<FloorLayoutItem>)
              }
            />
          </div>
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
      update(
        item.type === "block" && item.showLabel === false
          ? ({ width: value, height: value } as Partial<FloorLayoutItem>)
          : ({ width: value } as Partial<FloorLayoutItem>),
      )
    }
  />
</Field>
            <Field label="H">
  <NumberField
    value={item.height}
    min={MIN_OBJECT_SIZE}
    max={100 - item.y}
    onChange={(value) =>
      update(
        item.type === "block" && item.showLabel === false
          ? ({ width: value, height: value } as Partial<FloorLayoutItem>)
          : ({ height: value } as Partial<FloorLayoutItem>),
      )
    }
  />
</Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <MetricBox label="X" value={formatNumber(item.x)} />
            <MetricBox label="Y" value={formatNumber(item.y)} />
          </div>
          <Field label="Opacity">
            <OpacitySlider
              value={Math.round(item.opacity ?? (item.type === "zone" ? 50 : 100))}
              onChange={(value) => update({ opacity: value } as Partial<FloorLayoutItem>)}
            />
          </Field>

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
        className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 text-[12px] font-black text-red-600 transition hover:bg-red-100 dark:border-red-400/25 dark:bg-red-500/10 dark:text-red-300"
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
  canvasWidthPx,
  canvasHeightPx,
  onMoveStart,
  onResizeStart,
  onRotateStart,
}: {
  item: LayoutBlock | LayoutZone | LayoutText;
  selected: boolean;
  canvasWidthPx: number;
  canvasHeightPx: number;
  onMoveStart: (event: PointerEvent<HTMLDivElement>) => void;
  onResizeStart: (event: PointerEvent<HTMLButtonElement>) => void;
  onRotateStart: (event: PointerEvent<HTMLButtonElement>) => void;
}) {
  const color = getItemColor(item);
  const objectFontSize = getLayoutObjectFontSize(item, canvasWidthPx, canvasHeightPx);
  const commonStyle = {
    left: `${item.x}%`,
    top: `${item.y}%`,
    width: `${item.width}%`,
    height: `${item.height}%`,
    transform: `rotate(${item.rotation || 0}deg)`,
    transformOrigin: "center center",
    opacity: item.type === "zone" ? 1 : getObjectOpacity(item),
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
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMoveStart(event);
        }}
        className={[
          "pointer-events-auto absolute z-[0] flex h-full w-full cursor-grab select-none items-start justify-start overflow-visible rounded-[24px] border border-dashed text-left transition active:cursor-grabbing",
          getZoneClass(color),
          selected ? "ring-2 ring-purple-400/35 shadow-[0_0_0_1px_rgba(168,85,247,0.16)]" : "",
        ].join(" ")}
        style={{ ...commonStyle, backgroundColor: getItemFillColor(color, item.opacity ?? 35) }}
      >
        {item.showLabel ? (
          <span
            className="pointer-events-none m-3 max-w-[calc(100%-24px)] truncate rounded-full border border-slate-200/80 bg-white/75 px-2.5 py-1 font-black uppercase tracking-[0.16em] text-slate-700 backdrop-blur dark:border-white/12 dark:bg-black/35 dark:text-white/85"
            style={{ fontSize: `${objectFontSize}px` }}
          >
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
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMoveStart(event);
        }}
        className={[
          "pointer-events-auto absolute z-[45] grid h-full w-full cursor-grab select-none place-items-center overflow-visible rounded-2xl border text-center transition active:cursor-grabbing",
          item.background
            ? getTextBackgroundClass(item.color)
            : "border-transparent bg-transparent",
          selected ? "ring-2 ring-purple-400/35 shadow-[0_0_0_1px_rgba(168,85,247,0.16)]" : "",
        ].join(" ")}
        style={commonStyle}
      >
        <span
          className={[
            "pointer-events-none block w-full max-w-full truncate px-0 text-center tracking-[-0.04em]",
            getTextColorClass(item.color),
            getTextWeightClass(item.fontWeight),
          ].join(" ")}
          style={{ fontSize: `${objectFontSize}px`, lineHeight: 0.92 }}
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
  const iconBoxSize = iconOnly
    ? `${Math.max(MIN_OBJECT_SIZE, item.width)}%`
    : undefined;

  const blockStyle = iconOnly
    ? {
        ...commonStyle,
        width: iconBoxSize,
        height: "auto",
        aspectRatio: "1 / 1",
      }
    : commonStyle;

  return (
    <div
      role="button"
      tabIndex={0}
      data-layout-object-node="true"
      onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMoveStart(event);
        }}
      className={[
        "pointer-events-auto absolute z-[40] grid cursor-grab select-none place-items-center overflow-visible text-center transition active:cursor-grabbing",
        iconOnly
  ? "h-full w-full overflow-visible rounded-xl border border-transparent bg-transparent p-0 shadow-none outline-none transition hover:border-violet-300/45"
  : "h-full w-full overflow-visible rounded-[18px] border shadow-sm hover:-translate-y-0.5",
        iconOnly ? getIconColorClass(color) : getBlockClass(color),
        selected && iconOnly
  ? "ring-2 ring-violet-400/45 shadow-[0_0_0_1px_rgba(139,92,246,0.18),0_12px_28px_rgba(139,92,246,0.16)]"
  : "",
        selected && !iconOnly ? "ring-[3px] ring-purple-400/35" : "",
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
                        <Icon
          className={
  iconOnly ? "h-[92%] w-[92%] overflow-visible" : "h-4 w-4 shrink-0"
}
          strokeWidth={iconOnly ? 2.25 : 2}
        />
        {!iconOnly && item.showLabel !== false && item.label ? (
          <span
            className="max-w-full truncate font-black leading-none"
            style={{ fontSize: `${objectFontSize}px` }}
          >
            {item.label}
          </span>
        ) : null}
      </span>
      {controls}
    </div>
  );
}
function LayoutLineVisual({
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
    <svg data-layout-line-node="true" className="pointer-events-none absolute inset-0 z-[5] h-full w-full overflow-visible">
      <line
        x1={`${item.x1}%`}
        y1={`${item.y1}%`}
        x2={`${item.x2}%`}
        y2={`${item.y2}%`}
        stroke="transparent"
        strokeWidth={item.thickness + 18}
        strokeLinecap="round"
        className="pointer-events-auto cursor-grab active:cursor-grabbing"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onMoveStart(event);
        }}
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
      title="Drag to rotate. Hold Shift to snap 15Ãƒâ€šÃ‚Â°."
    >
      <RotateCcw className="h-3.5 w-3.5" />
    </button>
  );
}
const inputClass =
  "h-9 w-full rounded-xl border border-slate-200/80 bg-white/70 px-3 text-[13px] font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30 dark:focus:border-white/20 dark:focus:bg-white/[0.07]";
function ObjectCard({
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

function PremiumObjectSlider({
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
  const clampSliderValue = (nextValue: number) =>
    Math.max(min, Math.min(max, Math.round(Number(nextValue) || min)));
  const externalValue = clampSliderValue(value);
  const [draftValue, setDraftValue] = useState(externalValue);
  const isDraggingRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const latestValueRef = useRef(externalValue);
  useEffect(() => {
    if (!isDraggingRef.current) {
      setDraftValue(externalValue);
      latestValueRef.current = externalValue;
    }
  }, [externalValue]);
  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);
  const normalized = clampSliderValue(draftValue);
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
  function emitSmooth(nextValue: number) {
    latestValueRef.current = nextValue;
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      onChange(latestValueRef.current);
    });
  }
  function commitValue(nextValue = latestValueRef.current) {
    const committedValue = clampSliderValue(nextValue);
    latestValueRef.current = committedValue;
    setDraftValue(committedValue);
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    onChange(committedValue);
  }
  function update(nextValue: number, commitNow = false) {
    const next = clampSliderValue(nextValue);
    latestValueRef.current = next;
    setDraftValue(next);
    if (commitNow) {
      commitValue(next);
      return;
    }
    emitSmooth(next);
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
          onClick={() => update(normalized - step, true)}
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
            onPointerDown={() => {
              isDraggingRef.current = true;
            }}
            onPointerUp={(event) => {
              isDraggingRef.current = false;
              commitValue(Number(event.currentTarget.value));
            }}
            onBlur={(event) => {
              isDraggingRef.current = false;
              commitValue(Number(event.currentTarget.value));
            }}
            onKeyUp={(event) => {
              commitValue(Number(event.currentTarget.value));
            }}
            onChange={(event) => update(Number(event.target.value))}
            className="absolute inset-0 z-20 h-5 w-full cursor-pointer appearance-none bg-transparent opacity-0 outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => update(normalized + step, true)}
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
function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[8.5px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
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
                <p className="px-2.5 py-2 text-center text-[12px] font-semibold text-slate-400 dark:text-slate-300/70">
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
    <div className="flex h-8 items-center overflow-hidden rounded-xl border border-slate-200/85 bg-white/72 shadow-inner shadow-slate-900/[0.025] dark:border-white/12 dark:bg-white/[0.065]">
      <button
        type="button"
        onClick={() =>
          onChange(roundLayoutPercent(clampLayoutPercent(value - 1, min, max)))
        }
        className="grid h-full w-7 place-items-center border-r border-slate-200/80 text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/12 dark:text-slate-300/75 dark:hover:bg-white/[0.08] dark:hover:text-white"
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
        className="grid h-full w-7 place-items-center border-l border-slate-200/80 text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/12 dark:text-slate-300/75 dark:hover:bg-white/[0.08] dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}



function OpacitySlider({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const normalized = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));

  return (
    <div className="premium-layout-slider rounded-xl border border-slate-200/80 bg-white/70 px-2 py-1.5 shadow-sm shadow-slate-900/[0.03] dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-none">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[8.5px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-white/35">
          Visible
        </span>

        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[9.5px] font-black text-violet-700 dark:border-violet-400/15 dark:bg-violet-400/10 dark:text-violet-200">
          {normalized}%
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(0, normalized - 5))}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-[12px] font-black text-slate-500 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-white/55 dark:hover:border-violet-400/25 dark:hover:bg-violet-400/10 dark:hover:text-violet-200"
        >
          -
        </button>

        <div className="relative h-4 flex-1">
          <div className="absolute left-0 top-1/2 h-2 w-full -translate-y-1/2 rounded-full bg-slate-200 dark:bg-white/[0.08]" />

          <div
            className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400"
            style={{ width: `${normalized}%` }}
          />

          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={normalized}
            onChange={(event) => onChange(Number(event.target.value))}
            className="absolute inset-0 h-4 w-full cursor-pointer appearance-none bg-transparent outline-none [&::-webkit-slider-runnable-track]:h-4 [&::-webkit-slider-runnable-track]:appearance-none [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:mt-0 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-violet-500 [&::-webkit-slider-thumb]:shadow-[0_0_0_4px_rgba(168,85,247,0.18)] [&::-moz-range-track]:h-4 [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-violet-500"
          />
        </div>

        <button
          type="button"
          onClick={() => onChange(Math.min(100, normalized + 5))}
          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-[12px] font-black text-slate-500 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-white/55 dark:hover:border-violet-400/25 dark:hover:bg-violet-400/10 dark:hover:text-violet-200"
        >
          +
        </button>
      </div>

      <div className="mt-1 flex justify-between text-[8px] font-bold uppercase tracking-[0.1em] text-slate-400 dark:text-white/25">
        <span>0%</span>
        <span>100%</span>
      </div>
    </div>
  );
}
function createLayoutItemId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "layout-item-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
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
  void snapEnabled;
  const id = createLayoutItemId();
  const width = roundLayoutPercent(
    clampLayoutPercent(
      Number(
        preset.block?.width ??
          preset.zone?.width ??
          preset.text?.width ??
          preset.table?.width ??
          14,
      ),
      MIN_OBJECT_SIZE,
      100,
    ),
  );
  const height = roundLayoutPercent(
    clampLayoutPercent(
      Number(
        preset.block?.height ??
          preset.zone?.height ??
          preset.text?.height ??
          preset.table?.height ??
          10,
      ),
      MIN_OBJECT_SIZE,
      100,
    ),
  );
  const startX = roundLayoutPercent(
    clampLayoutPercent(6 + (existingCount % 5) * 4, 0, Math.max(0, 100 - width)),
  );
  const startY = roundLayoutPercent(
    clampLayoutPercent(6 + (existingCount % 6) * 4, 0, Math.max(0, 100 - height)),
  );
  if (preset.kind === "zone") {
    const zone = preset.zone;
    return {
      id,
      areaId,
      type: "zone",
      name: zone?.name ?? preset.title,
      zoneType: zone?.zoneType ?? "dining",
      color: zone?.color ?? "emerald",
      x: startX,
      y: startY,
      width,
      height,
      rotation: normalizeObjectRotation(zone?.rotation ?? 0),
      opacity: roundLayoutPercent(clampLayoutPercent(Number(zone?.opacity ?? 35), 0, 100)),
      showLabel: zone?.showLabel ?? true,
      locked: false,
    };
  }
  if (preset.kind === "text") {
    const text = preset.text;
    return {
      id,
      areaId,
      type: "text",
      text: text?.text ?? preset.title,
      fontSize: text?.fontSize ?? 14,
      fontWeight: text?.fontWeight ?? "bold",
      align: text?.align ?? "center",
      color: text?.color ?? "slate",
      background: text?.background ?? false,
      x: startX,
      y: startY,
      width,
      height,
      rotation: normalizeObjectRotation(text?.rotation ?? 0),
      opacity: roundLayoutPercent(clampLayoutPercent(Number(text?.opacity ?? 100), 0, 100)),
      locked: false,
    };
  }
  if (preset.kind === "line") {
    const line = preset.line;
    return {
      id,
      areaId,
      type: "line",
      label: line?.label ?? preset.title,
      lineType: line?.lineType ?? "divider",
      x1: startX,
      y1: startY,
      x2: roundLayoutPercent(clampLayoutPercent(startX + width, 0, 100)),
      y2: startY,
      thickness: line?.thickness ?? 3,
      style: line?.style ?? "solid",
      color: line?.color ?? "slate",
      locked: false,
    };
  }
    const block = preset.block;
  const isIconOnlyBlock =
    preset.category === "items" && preset.id.startsWith("icon-");
  const iconSize = isIconOnlyBlock
  ? 6
  : roundLayoutPercent(Math.max(width, height));
  const blockWidth = isIconOnlyBlock ? iconSize : width;
  const blockHeight = isIconOnlyBlock ? iconSize : height;

  return {
    id,
    areaId,
    type: "block",
    label: block?.label ?? preset.title,
    blockType: block?.blockType ?? "custom",
    color: block?.color ?? "violet",
    showLabel: block?.showLabel ?? !isIconOnlyBlock,
    icon: block?.icon ?? preset.icon,
    x: roundLayoutPercent(
      clampLayoutPercent(startX, 0, Math.max(0, 100 - blockWidth)),
    ),
    y: roundLayoutPercent(
      clampLayoutPercent(startY, 0, Math.max(0, 100 - blockHeight)),
    ),
    width: blockWidth,
    height: blockHeight,
    rotation: normalizeObjectRotation(block?.rotation ?? 0),
    opacity: roundLayoutPercent(
      clampLayoutPercent(Number(block?.opacity ?? 100), 0, 100),
    ),
    locked: false,
  };
}

function cloneLayoutItem(item: FloorLayoutItem): FloorLayoutItem {
  return { ...item, id: createLayoutItemId() } as FloorLayoutItem;
}

function offsetLayoutItem(item: FloorLayoutItem, offset: number): FloorLayoutItem {
  if (item.type === "line") {
    return {
      ...item,
      x1: roundLayoutPercent(clampLayoutPercent(item.x1 + offset, 0, 100)),
      y1: roundLayoutPercent(clampLayoutPercent(item.y1 + offset, 0, 100)),
      x2: roundLayoutPercent(clampLayoutPercent(item.x2 + offset, 0, 100)),
      y2: roundLayoutPercent(clampLayoutPercent(item.y2 + offset, 0, 100)),
    };
  }
  return {
    ...item,
    x: roundLayoutPercent(clampLayoutPercent(item.x + offset, 0, Math.max(0, 100 - item.width))),
    y: roundLayoutPercent(clampLayoutPercent(item.y + offset, 0, Math.max(0, 100 - item.height))),
  };
}

function rotateLayoutItem(item: FloorLayoutItem): FloorLayoutItem {
  if (item.type === "line") return item;
  return {
    ...item,
    rotation: normalizeObjectRotation((item.rotation || 0) + 90),
  };
}

function nudgeLayoutItem(item: FloorLayoutItem, key: string, step: number): FloorLayoutItem {
  const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
  const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
  if (item.type === "line") {
    return {
      ...item,
      x1: roundLayoutPercent(clampLayoutPercent(item.x1 + dx, 0, 100)),
      y1: roundLayoutPercent(clampLayoutPercent(item.y1 + dy, 0, 100)),
      x2: roundLayoutPercent(clampLayoutPercent(item.x2 + dx, 0, 100)),
      y2: roundLayoutPercent(clampLayoutPercent(item.y2 + dy, 0, 100)),
    };
  }
  return {
    ...item,
    x: roundLayoutPercent(clampLayoutPercent(item.x + dx, 0, Math.max(0, 100 - item.width))),
    y: roundLayoutPercent(clampLayoutPercent(item.y + dy, 0, Math.max(0, 100 - item.height))),
  };
}

function getItemColor(item: LayoutBlock | LayoutZone | LayoutText) {
  return item.color;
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
  const offsetX = (rotatedWidthPercent - item.width) / 2;
const offsetY = (rotatedHeightPercent - item.height) / 2;

const minX = roundLayoutPercent(offsetX);
const minY = roundLayoutPercent(offsetY);

return {
  minX,
  minY,
  maxX: roundLayoutPercent(100 - item.width - offsetX),
  maxY: roundLayoutPercent(100 - item.height - offsetY),
};
}

function snapPercent(
  value: number,
  min: number,
  max: number,
  snapEnabled: boolean,
  axisSizePx = 0,
) {
  const safeValue = Number.isFinite(value) ? value : min;
  if (!snapEnabled) {
    return roundLayoutPercent(clampLayoutPercent(safeValue, min, max));
  }
  const snapStep =
    axisSizePx > 0 ? (OBJECT_GRID_SIZE_PX / axisSizePx) * 100 : OBJECT_SNAP_STEP;
  const snapped = Math.round(safeValue / snapStep) * snapStep;
  return roundLayoutPercent(clampLayoutPercent(snapped, min, max));
}

function getObjectOpacity(item: LayoutBlock | LayoutZone | LayoutText) {
  const fallback = item.type === "zone" ? 35 : 100;
  const value = Number(item.opacity ?? fallback);
  return Math.max(0, Math.min(1, value / 100));
}

function getItemFillColor(color: LayoutItemColor, opacity: number) {
  const safeOpacity = Number.isFinite(opacity) ? opacity : 35;
  const alpha = Math.max(0, Math.min(0.22, (safeOpacity / 100) * 0.22));
  const hex = getColorHex(color).replace("#", "");
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
}

function getBlockClass(color: LayoutItemColor) {
  if (color === "orange") return "border-orange-300 bg-orange-50/90 text-orange-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-orange-400/35 dark:bg-orange-500/10 dark:text-orange-100 dark:shadow-none";
  if (color === "blue" || color === "sky") return "border-sky-300 bg-sky-50/90 text-sky-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-sky-400/35 dark:bg-sky-500/10 dark:text-sky-100 dark:shadow-none";
  if (color === "green" || color === "emerald") return "border-emerald-300 bg-emerald-50/90 text-emerald-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-emerald-400/35 dark:bg-emerald-500/10 dark:text-emerald-100 dark:shadow-none";
  if (color === "amber") return "border-amber-300 bg-amber-50/90 text-amber-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-amber-400/35 dark:bg-amber-500/10 dark:text-amber-100 dark:shadow-none";
  if (color === "red") return "border-red-300 bg-red-50/90 text-red-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-red-400/35 dark:bg-red-500/10 dark:text-red-100 dark:shadow-none";
  if (color === "violet") return "border-violet-300 bg-violet-50/90 text-violet-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-violet-400/35 dark:bg-violet-500/10 dark:text-violet-100 dark:shadow-none";
  return "border-slate-300 bg-slate-50/90 text-slate-700 shadow-[0_12px_26px_rgba(15,23,42,0.08)] dark:border-white/15 dark:bg-white/[0.08] dark:text-white/75 dark:shadow-none";
}
function getZoneClass(color: LayoutItemColor) {
  if (color === "orange") return "border-orange-300 text-orange-700 dark:border-orange-400/60 dark:text-orange-100";
  if (color === "violet") return "border-violet-300 text-violet-700 dark:border-violet-400/60 dark:text-violet-100";
  if (color === "green" || color === "emerald") return "border-emerald-300 text-emerald-700 dark:border-emerald-400/60 dark:text-emerald-100";
  if (color === "amber") return "border-amber-300 text-amber-700 dark:border-amber-400/60 dark:text-amber-100";
  if (color === "sky" || color === "blue") return "border-sky-300 text-sky-700 dark:border-sky-400/60 dark:text-sky-100";
  if (color === "red") return "border-red-300 text-red-700 dark:border-red-400/60 dark:text-red-100";
  return "border-slate-300 text-slate-700 dark:border-white/25 dark:text-white/85";
}
function getTextBackgroundClass(color: LayoutItemColor) {
  if (color === "violet") return "border-violet-200 bg-violet-50/90 dark:border-violet-400/20 dark:bg-violet-500/10";
  if (color === "amber") return "border-amber-200 bg-amber-50/90 dark:border-amber-400/20 dark:bg-amber-500/10";
  if (color === "emerald" || color === "green") return "border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/20 dark:bg-emerald-500/10";
  if (color === "red") return "border-red-200 bg-red-50/90 dark:border-red-400/20 dark:bg-red-500/10";
  if (color === "sky" || color === "blue") return "border-sky-200 bg-sky-50/90 dark:border-sky-400/20 dark:bg-sky-500/10";
  return "border-slate-200 bg-white/80 dark:border-white/12 dark:bg-black/35";
}
function getTextColorClass(color: LayoutItemColor) {
  if (color === "violet") return "text-violet-700 dark:text-violet-200";
  if (color === "amber") return "text-amber-700 dark:text-amber-200";
  if (color === "emerald" || color === "green") return "text-emerald-700 dark:text-emerald-200";
  if (color === "red") return "text-red-700 dark:text-red-200";
  if (color === "sky" || color === "blue") return "text-sky-700 dark:text-sky-200";
  return "text-slate-700 dark:text-slate-100";
}
function getTextWeightClass(weight: LayoutText["fontWeight"]) {
  if (weight === "black") return "font-black";
  if (weight === "bold") return "font-bold";
  return "font-medium";
}
function getLayoutObjectFontSize(
  item: LayoutBlock | LayoutZone | LayoutText,
  canvasWidthPx = 1200,
  canvasHeightPx = 720,
) {
  const label =
    item.type === "text"
      ? item.text
      : item.type === "zone"
        ? item.name
        : item.label;
  const objectWidthPx = Math.max(1, (canvasWidthPx * Number(item.width || 8)) / 100);
  const objectHeightPx = Math.max(1, (canvasHeightPx * Number(item.height || 8)) / 100);
  const labelLength = Math.max(1, String(label || "").length);
  if (item.type === "text") {
    const manualSize = clampLayoutPercent(Number(item.fontSize || 18), 8, 160);
    // Text objects should follow the selected size more strongly.
    const widthCap = Math.max(8, (objectWidthPx - 2) / (labelLength * 0.42));
    const softCap = Math.max(manualSize, Math.min(160, widthCap));
    return Math.round(clampLayoutPercent(Math.min(manualSize, softCap), 8, 160) * 10) / 10;
  }
  const base = 10.5;
  const shortSide = Math.min(objectWidthPx, objectHeightPx);
  const cap = clampLayoutPercent(shortSide * 0.28, 6, 13);
  return Math.round(clampLayoutPercent(Math.min(base, cap), 6, 13) * 10) / 10;
}function getBlockIcon(type: LayoutBlock["blockType"], iconKey?: string) {
  const key = normalizeIconKey(iconKey);
  if (key === "cash" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢Ãƒâ€šÃ‚Âµ") return Banknote;
  if (key === "kitchen" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â³") return ChefHat;
  if (key === "bar" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â·") return Wine;
  if (key === "service" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂºÃƒâ€¦Ã‚Â½ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â") return Bell;
  if (key === "entrance" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â¡Ãƒâ€šÃ‚Âª") return DoorOpen;
  if (key === "exit" || key === "ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬ÂÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â") return LogOut;
  if (key === "washroom" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â¡Ãƒâ€šÃ‚Â»") return Bath;
  if (key === "plant" || key === "tree" || key === "ÃƒÂ°Ã…Â¸Ã‚ÂªÃ‚Â´") return TreePine;
  if (key === "pillar" || key === "ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚Â¬Ãƒâ€šÃ‚Â¤") return CircleDot;
  if (key === "dj" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â½Ãƒâ€šÃ‚Â§") return Music2;
  if (key === "stage" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â½Ãƒâ€šÃ‚Â¤") return Mic2;
  if (key === "speaker" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒâ€¦Ã‚Â ") return Speaker;
  if (key === "sofa" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂºÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¹ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â") return Armchair;
  if (key === "receipt" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€šÃ‚Â§Ãƒâ€šÃ‚Â¾") return ReceiptText;
  if (key === "smoking" || key === "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â¡Ãƒâ€šÃ‚Â¬") return Cigarette;
  if (key === "custom" || key === "ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚Â­Ãƒâ€šÃ‚Â") return Star;
  if (type === "kitchen") return ChefHat;
  if (type === "door") return DoorOpen;
  if (type === "bar") return Wine;
  if (type === "cashier") return Banknote;
  if (type === "service") return Bell;
  if (type === "washroom") return Bath;
  if (type === "plant") return TreePine;
  if (type === "pillar") return CircleDot;
  return Package;
}
function getIconColorClass(color: LayoutItemColor) {
  if (color === "violet") return "text-violet-600 dark:text-violet-300";
  if (color === "amber") return "text-amber-600 dark:text-amber-300";
  if (color === "emerald" || color === "green") return "text-emerald-600 dark:text-emerald-300";
  if (color === "red") return "text-red-600 dark:text-red-300";
  if (color === "sky" || color === "blue") return "text-sky-600 dark:text-sky-300";
  if (color === "orange") return "text-orange-600 dark:text-orange-300";
  return "text-slate-600 dark:text-white/70";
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














