"use client";
import {
 AlertTriangle,
 ArchiveRestore,
 Boxes,
 CheckCircle2,
 ClipboardList,
 History,
 Loader2,
 PackagePlus,
 Pencil,
 Plus,
 RefreshCw,
 Search,
 ShieldCheck,
 SlidersHorizontal,
 Trash2,
 Truck,
 Warehouse,
 X,
 ChefHat,
 ChevronDown,
 Check,
} from "lucide-react";
import {
 Children,
 isValidElement,
 useCallback,
 useEffect,
 useMemo,
 useRef,
 useState,
 type ElementType,
 type ReactElement,
 type ReactNode,
} from "react";
import { apiRequest } from "../../services/api";
import { createPortal } from "react-dom";
type InventorySection = "Kitchen" | "Bar" | "Store" | "General";
type StockActionType =
 | "OPENING_STOCK"
 | "PURCHASE"
 | "CONSUMPTION"
 | "WASTAGE"
 | "ADJUSTMENT"
 | "RETURN_TO_SUPPLIER";
type InventoryKpiFilter =
 | "ALL"
 | "TOTAL_ITEMS"
 | "STOCK_VALUE"
 | "LOW_STOCK"
 | "OUT_OF_STOCK"
 | "EXPIRY_ALERTS"
 | "ACTIVE_ITEMS"
 | "KITCHEN_ITEMS"
 | "BAR_ITEMS"
 | "STORE_ITEMS"
 | "GENERAL_ITEMS"
 | "TOTAL_SUPPLIERS"
 | "ACTIVE_SUPPLIERS"
 | "LINKED_SUPPLIERS"
 | "UNLINKED_SUPPLIERS"
 | "TOTAL_BATCHES"
 | "REMAINING_BATCHES"
 | "EMPTY_BATCHES"
 | "TOTAL_MOVEMENTS"
 | "STOCK_IN"
 | "STOCK_OUT"
 | "ADJUSTMENTS"
 | "CRITICAL_ALERTS"
 | "MAPPED_MENUS"
 | "UNMAPPED_MENUS"
 | "TRASHED_ITEMS";


type InventoryView =
 | "Overview"
 | "Kitchen Stock"
 | "Bar Stock"
 | "Low Stock"
 | "Stock Actions"
 | "Recipe Mapping"
 | "Supplier Overview"
 | "Movements"
 | "Smart Suggestions"
 | "Trash"
 | "Settings"
 | "Items"
 | "Batches"
 | "Alerts"
 | "Setup";
type InventorySummary = {
 totalItems: number;
 activeItems: number;
 lowStockItems: number;
 outOfStockItems: number;
 stockValue: number;
 reservedStock: number;
 availableStock: number;
};
type InventoryUnit = {
 id: string;
 businessId?: string;
 name: string;
 value: string;
 description?: string | null;
 section?: InventorySection | "Shared" | null;
 isActive: boolean;
 sortOrder?: number;
 createdAt?: string;
 updatedAt?: string;
};type InventoryManagedSetting = {
 id: string;
 businessId: string;
 name: string;
 description?: string | null;
 section?: InventorySection | null;
 actionType?: string | null;
 isActive: boolean;
 sortOrder: number;
 createdAt: string;
 updatedAt: string;
};
type InventorySupplier = {
 id: string;
 businessId: string;
 name: string;
 phone?: string | null;
 email?: string | null;
 address?: string | null;
 note?: string | null;
 isActive: boolean;
 createdAt: string;
 updatedAt: string;
};
type InventoryItem = {
 id: string;
 businessId: string;
 categoryId?: string | null;
 itemTypeId?: string | null;
 locationId?: string | null;
 supplierId?: string | null;
 name: string;
 description?: string | null;
 section: InventorySection;
 unit: string;
 currentStock: number | string;
 reservedStock?: number | string;
 availableStock?: number | string;
 lowStockLimit: number | string;
 costPrice: number | string;
 expiryTracking: boolean;
 batchTracking: boolean;
 imageUrl?: string | null;
 sortOrder: number;
 isActive: boolean;
 isTrashed: boolean;
 createdAt: string;
 updatedAt: string;
 supplier?: InventorySupplier | null;
};
type InventoryStockBatch = {
 id: string;
 businessId: string;
 itemId: string;
 supplierId?: string | null;
 locationId?: string | null;
 batchNo?: string | null;
 quantityIn: number | string;
 quantityRemaining: number | string;
 unitCost: number | string;
 totalCost: number | string;
 expiryDate?: string | null;
 note?: string | null;
 createdAt: string;
 updatedAt: string;
 item?: InventoryItem;
 supplier?: InventorySupplier | null;
 location?: InventoryManagedSetting | null;
};
type InventoryStockMovement = {
 id: string;
 businessId: string;
 itemId: string;
 batchId?: string | null;
 actionType: string;
 quantity: number | string;
 unitCost: number | string;
 totalCost: number | string;
 stockBefore: number | string;
 stockAfter: number | string;
 reasonId?: string | null;
 note?: string | null;
 referenceType?: string | null;
 referenceId?: string | null;
 performedByUserId?: string | null;
 createdAt: string;
 updatedAt: string;
 item?: InventoryItem;
 batch?: InventoryStockBatch | null;
 reason?: InventoryManagedSetting | null;
};
type RecipeMenuItem = {
 id: string;
 name: string;
 price: number | string;
 costPrice?: number | string | null;
 isAvailable?: boolean;
 showInPOS?: boolean;
 category?: {
 id: string;
 name: string;
 } | null;
 department?: {
 id: string;
 name: string;
 ticketType?: string;
 } | null;
};
type InventoryRecipeIngredient = {
 id: string;
 businessId: string;
 menuItemId: string;
 inventoryItemId: string;
 quantity: number | string;
 unit: string;
 wastePercent: number | string;
 isActive: boolean;
 createdAt: string;
 updatedAt: string;
 menuItem?: RecipeMenuItem | null;
 inventoryItem?: InventoryItem | null;
};
type RecipeFormState = {
 menuItemId: string;
 inventoryItemId: string;
 quantity: string;
 unit: string;
 wastePercent: string;
};
type RecipeIngredientDraftRow = {
 clientId: string;
 id?: string;
 inventoryItemId: string;
 quantity: string;
 unit: string;
 wastePercent: string;
};
function createRecipeDraftClientId() {
 return "recipe-row-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}
function createEmptyRecipeDraftRow(unit = "kg"): RecipeIngredientDraftRow {
 return {
 clientId: createRecipeDraftClientId(),
 inventoryItemId: "",
 quantity: "",
 unit,
 wastePercent: "0",
 };
}const views: Array<{
 label: InventoryView;
 icon: ElementType;
 description: string;
}> = [
 {
 label: "Overview",
 icon: Boxes,
 description: "Live stock summary",
 },
 {
 label: "Kitchen Stock",
 icon: ChefHat,
 description: "Raw food materials",
 },
 {
 label: "Bar Stock",
 icon: Warehouse,
 description: "Beverage and hookah stock",
 },
 {
 label: "Low Stock",
 icon: AlertTriangle,
 description: "Needs restock or expiry review",
 },
 {
 label: "Stock Actions",
 icon: PackagePlus,
 description: "Add, reduce, wastage, adjust",
 },
 {
 label: "Recipe Mapping",
 icon: ClipboardList,
 description: "Menu to raw stock mapping",
 },
 {
 label: "Supplier Overview",
 icon: Truck,
 description: "Supplier-stock relationship",
 },
 {
 label: "Movements",
 icon: History,
 description: "Stock audit logs",
 },
 {
 label: "Smart Suggestions",
 icon: SlidersHorizontal,
 description: "Inventory decision support",
 },
 {
 label: "Trash",
 icon: Trash2,
 description: "Removed stock items",
 },
 {
 label: "Settings",
 icon: ShieldCheck,
 description: "Categories, locations, reasons",
 },
];
const sections: Array<InventorySection | "All"> = [
 "All",
 "Kitchen",
 "Bar",
];
const fallbackInventoryUnits = [
 {
 value: "kg",
 label: "Kilogram",
 helper: "Rice, meat, vegetables, dry goods",
 section: "Kitchen",
 },
 {
 value: "g",
 label: "Gram",
 helper: "Spices, tea, coffee, small ingredients",
 section: "Kitchen",
 },
 {
 value: "liter",
 label: "Liter",
 helper: "Oil, milk, juice, liquid stock",
 section: "Kitchen",
 },
 {
 value: "ml",
 label: "Milliliter",
 helper: "Sauce, syrup, measured liquids",
 section: "Kitchen",
 },
 {
 value: "pcs",
 label: "Pieces",
 helper: "Eggs, countable stock, packed stock",
 section: "Shared",
 },
 {
 value: "packet",
 label: "Packet",
 helper: "Snacks, masala, packaged stock",
 section: "Shared",
 },
 {
 value: "box",
 label: "Box",
 helper: "Cartons, bulk packs, storage boxes",
 section: "Shared",
 },
 {
 value: "bottle",
 label: "Bottle",
 helper: "Soft drinks, beer, water, beverages",
 section: "Bar",
 },
 {
 value: "can",
 label: "Can",
 helper: "Canned drinks and bar stock",
 section: "Bar",
 },
 {
 value: "glass",
 label: "Glass",
 helper: "Serving-level bar recipe unit",
 section: "Bar",
 },
] as const;
const CUSTOM_REASON_VALUE = "__CUSTOM_REASON__";
const STOCK_ACTION_OTHER_REASON_VALUE = "__OTHER_STOCK_ACTION_REASON__";
const REMOVE_REASON_OPTIONS = [
 { value: "Wastage", label: "Wastage" },
 { value: "Expired", label: "Expired" },
 { value: "Unpurchased", label: "Unpurchased" },
 { value: CUSTOM_REASON_VALUE, label: "Other" },
] as const;
const stockActions: Array<{
 value: StockActionType;
 label: string;
}> = [
 { value: "OPENING_STOCK", label: "Opening Stock" },
 { value: "PURCHASE", label: "Purchase" },
 { value: "CONSUMPTION", label: "Consumption" },
 { value: "WASTAGE", label: "Wastage" },
 { value: "ADJUSTMENT", label: "Adjustment" },
 { value: "RETURN_TO_SUPPLIER", label: "Return to Supplier" },
];
function toNumber(value: number | string | null | undefined) {
 const parsed = Number(value ?? 0);
 return Number.isFinite(parsed) ? parsed : 0;
}
function formatMoney(value: number | string | null | undefined) {
 return `Rs. ${toNumber(value).toLocaleString("en-NP", {
 maximumFractionDigits: 2,
 })}`;
}
function formatQty(value: number | string | null | undefined) {
 return toNumber(value).toLocaleString("en-NP", {
 maximumFractionDigits: 3,
 });
}
function getPhysicalStock(item: InventoryItem) {
 return toNumber(item.currentStock);
}
function getReservedStock(item: InventoryItem) {
 return toNumber(item.reservedStock);
}
function getAvailableStock(item: InventoryItem) {
 const fallbackAvailable = getPhysicalStock(item) - getReservedStock(item);
 return Math.max(
  toNumber(item.availableStock ?? fallbackAvailable),
  0,
 );
}
function getStockMetaLine(item: InventoryItem) {
 const reserved = getReservedStock(item);
 const physical = getPhysicalStock(item);
 if (reserved <= 0) {
  return "Physical " + formatQty(physical) + " " + item.unit;
 }
 return (
  "Physical " +
  formatQty(physical) +
  " " +
  item.unit +
  " • Reserved " +
  formatQty(reserved) +
  " " +
  item.unit
 );
}
function formatDate(value?: string | null) {
 if (!value) return "-";
 return new Date(value).toLocaleString("en-NP", {
 month: "short",
 day: "2-digit",
 year: "numeric",
 hour: "2-digit",
 minute: "2-digit",
 });
}
function getErrorMessage(error: unknown) {
 if (error instanceof Error) return error.message;
 return "Something went wrong";
}
function stockStatus(item: InventoryItem) {
 const current = getAvailableStock(item);
 const low = toNumber(item.lowStockLimit);
 if (item.isTrashed) {
 return {
 label: "Trashed",
 className: "border-rose-500/20 bg-rose-500/10 text-rose-300",
 };
 }
 if (current <= 0) {
 return {
 label: "Out",
 className: "border-rose-500/20 bg-rose-500/10 text-rose-300",
 };
 }
 if (low > 0 && current <= low) {
 return {
 label: "Low",
 className: "border-amber-500/20 bg-amber-500/10 text-amber-300",
 };
 }
 return {
 label: "Healthy",
 className: "border-emerald-500/20 bg-emerald-500/10 text-emerald-300",
 };
}
function actionLabel(value: string) {
 return (stockActions.find((action) => action.value === value)?.label ||
 value.replaceAll("_", " "));
}
function actionTone(value: string) {
 if (value === "PURCHASE" || value === "OPENING_STOCK") {
 return "border-emerald-500/20 bg-emerald-500/10 text-emerald-300";
 }
 if (value === "CONSUMPTION") {
 return "border-blue-500/20 bg-blue-500/10 text-blue-300";
 }
 if (value === "WASTAGE" || value === "RETURN_TO_SUPPLIER") {
 return "border-rose-500/20 bg-rose-500/10 text-rose-300";
 }
 return "border-violet-500/20 bg-violet-500/10 text-violet-300";
}

let inventoryDropdownOpenCount = 0;
function registerInventoryDropdownOpen() {
  inventoryDropdownOpenCount += 1;
}
function unregisterInventoryDropdownOpen() {
  inventoryDropdownOpenCount = Math.max(0, inventoryDropdownOpenCount - 1);
}
function hasInventoryDropdownOpen() {
  return inventoryDropdownOpenCount > 0;
}
function closeInventoryDropdownsOnly() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("softzeno-inventory-close-dropdowns"));
}

function Modal({
 title,
 subtitle,
 onClose,
 onSaveShortcut,
 canSave = true,
 hasUnsavedChanges = false,
 children,
}: {
 title: string;
 subtitle: string;
 onClose: () => void;
 onSaveShortcut?: () => void;
 canSave?: boolean;
 hasUnsavedChanges?: boolean;
 children: ReactNode;
}) {
 const [confirmClose, setConfirmClose] = useState(false);
 const savingShortcutLock = useRef(false);
 const requestClose = useCallback(() => {
 window.dispatchEvent(new CustomEvent("softzeno-inventory-close-dropdowns"));
 if (hasUnsavedChanges) {
 setConfirmClose(true);
 return;
 }
 onClose();
 }, [hasUnsavedChanges, onClose]);
 const saveFromShortcut = useCallback(() => {
 if (!canSave || savingShortcutLock.current) return;
 savingShortcutLock.current = true;
 onSaveShortcut?.();
 window.setTimeout(() => {
 savingShortcutLock.current = false;
 }, 600);
 }, [canSave, onSaveShortcut]);
 useEffect(() => {
 function handleKeyDown(event: KeyboardEvent) {
 if (event.key === "Escape") {
        event.preventDefault();
        if (hasInventoryDropdownOpen()) {
          closeInventoryDropdownsOnly();
          return;
        }
        if (confirmClose) {
          setConfirmClose(false);
          return;
        }
        requestClose();
        return;
      }
 if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
 event.preventDefault();
 if (confirmClose) {
 if (canSave) {
 setConfirmClose(false);
 saveFromShortcut();
 }
 return;
 }
 saveFromShortcut();
 }
 }
 function handleModalCancelRequest() {
 requestClose();
 }
 window.addEventListener("keydown", handleKeyDown);
 window.addEventListener("softzeno-inventory-modal-request-close",
 handleModalCancelRequest,);
 return () => {
 window.removeEventListener("keydown", handleKeyDown);
 window.removeEventListener("softzeno-inventory-modal-request-close",
 handleModalCancelRequest,);
 };
 }, [canSave, confirmClose, requestClose, saveFromShortcut]);
 if (typeof document === "undefined") return null;
 return createPortal(<div className="fixed inset-0 z-[2147483647] flex items-end justify-center bg-black/80 p-3 backdrop-blur-xl md:items-center">
 <div
 className="relative max-h-[92vh] w-full max-w-2xl overflow-visible rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_30px_120px_rgba(15,23,42,0.22)] dark:border-white/[0.08] dark:bg-[#111118] dark:shadow-[0_30px_120px_rgba(0,0,0,0.75)]"
 onPointerDown={(event) => {
 const target = event.target as HTMLElement | null;
 if (target?.closest("[data-inventory-select-root='true']")) return;
 window.dispatchEvent(new CustomEvent("softzeno-inventory-close-dropdowns"),);
 }}
 >
 <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/[0.07]">
 <div>
 <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-purple-400">
 SoftZeno Inventory
 </p>
 <h2 className="mt-1 text-lg font-bold text-slate-950 dark:text-white">{title}</h2>
 <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
 {subtitle}
 </p>
 </div>
 <button
 type="button"
 onClick={requestClose}
 className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-white/[0.07] dark:bg-transparent dark:text-slate-400 dark:hover:border-rose-400/30 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 {children}
 {confirmClose ? (<div className="absolute inset-0 z-[300] grid place-items-center rounded-[28px] bg-black/70 p-4 backdrop-blur-md">
 <div className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-[#111118] p-5 shadow-2xl">
 <p className="text-[10px] font-black uppercase tracking-[0.26em] text-amber-300">
 Unsaved Changes
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 Save changes before closing?
 </h3>
 <p className="mt-2 text-sm font-semibold leading-6 text-slate-400">
 You have unsaved changes in this form. Save them, discard them,
 or cancel and continue editing.
 </p>
 <div className="mt-5 grid grid-cols-3 gap-2">
 <button
 type="button"
 disabled={!canSave}
 onClick={() => {
 setConfirmClose(false);
 saveFromShortcut();
 }}
 className="h-10 rounded-xl border border-violet-400/20 bg-violet-500/15 text-sm font-black text-white transition hover:bg-violet-500/22 disabled:cursor-not-allowed disabled:opacity-40"
 >
 Save
 </button>
 <button
 type="button"
 onClick={onClose}
 className="h-10 rounded-xl border border-rose-400/20 bg-rose-500/10 text-sm font-black text-rose-200 transition hover:bg-rose-500/15"
 >
 Discard
 </button>
 <button
 type="button"
 onClick={() => setConfirmClose(false)}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 </div>
 <p className="mt-3 text-center text-[11px] font-semibold text-slate-500">
 Press Esc to cancel and return to the form.
 </p>
 </div>
 </div>) : null}
 </div>
 </div>,
 document.body,);
}
function Field({
 label,
 value,
 onChange,
 placeholder,
 type = "text",
}: {
 label: string;
 value: string;
 onChange: (value: string) => void;
 placeholder?: string;
 type?: string;
}) {
 return (<label className="block">
 <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 {label}
 </span>
 <input
 type={type}
 value={value}
 placeholder={placeholder}
 onChange={(event) => onChange(event.target.value)}
 className="mt-2 h-10 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-bold text-slate-950 shadow-inner shadow-slate-200/40 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-500/10 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:shadow-none dark:placeholder:text-white/28 dark:focus:border-violet-400/50 dark:focus:bg-white/[0.065]"
 />
 </label>);
}
type SelectOptionElement = ReactElement<{
 value?: string;
 children?: ReactNode;
}>;
function getSelectOptionText(children: ReactNode) {
 return Children.toArray(children)
 .map((part) => {
 if (typeof part === "string" || typeof part === "number") {
 return String(part);
 }
 return "";
 })
 .join("")
 .replace(/\s+/g, " ")
 .trim();
}
function SelectField({
 label,
 value,
 onChange,
 children,
}: {
 label: string;
 value: string;
 onChange: (value: string) => void;
 children: ReactNode;
}) {
 const rootRef = useRef<HTMLDivElement | null>(null);
 const inputRef = useRef<HTMLInputElement | null>(null);
 const selectIdRef = useRef(`inventory-select-${label}-${Math.random().toString(36).slice(2)}`,);
 const [open, setOpen] = useState(false);
 useEffect(() => {
   if (!open) return;
   registerInventoryDropdownOpen();
   return () => {
     unregisterInventoryDropdownOpen();
   };
 }, [open]);
 const [query, setQuery] = useState("");
 const options = Children.toArray(children)
 .filter((child): child is SelectOptionElement => {
 return isValidElement(child) && child.type === "option";
 })
 .map((child) => {
 const optionValue = String(child.props.value ?? "");
 const rawOptionLabel =
 getSelectOptionText(child.props.children) ||
 (optionValue ? optionValue : `No ${label.toLowerCase()}`);
 const optionLabel =
 label === "Unit"
 ? rawOptionLabel
 .replace(/\s+-\s+.*$/g, "")
 .replace(/\s+ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢\s+.*$/g, "")
 .replace(/\s+ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¾ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¾ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢\s+.*$/g, "")
 .trim()
 : rawOptionLabel;
 return {
 value: optionValue,
 label: optionLabel,
 };
 });
 const selectedOption = options.find((option) => option.value === value);
 const filteredOptions = options.filter((option) =>
 option.label.toLowerCase().includes(query.trim().toLowerCase()),);
 const closeThisDropdown = useCallback(() => {
 setOpen(false);
 setQuery("");
 }, []);
 const openThisDropdown = useCallback(() => {
 window.dispatchEvent(new CustomEvent("softzeno-inventory-dropdown-open", {
 detail: selectIdRef.current,
 }),);
 setOpen(true);
 setQuery("");
 }, []);
 useEffect(() => {
 function handleOutsidePointerDown(event: PointerEvent) {
 const target = event.target as Node | null;
 if (!rootRef.current || !target) return;
 if (!rootRef.current.contains(target)) {
 closeThisDropdown();
 }
 }
 function handleAnotherDropdownOpen(event: Event) {
 const customEvent = event as CustomEvent<string>;
 if (customEvent.detail !== selectIdRef.current) {
 closeThisDropdown();
 }
 }
 function handleForceCloseDropdowns() {
 closeThisDropdown();
 }
 document.addEventListener("pointerdown", handleOutsidePointerDown, true);
 window.addEventListener("softzeno-inventory-dropdown-open",
 handleAnotherDropdownOpen,);
 window.addEventListener("softzeno-inventory-close-dropdowns",
 handleForceCloseDropdowns,);
 return () => {
 document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
 window.removeEventListener("softzeno-inventory-dropdown-open",
 handleAnotherDropdownOpen,);
 window.removeEventListener("softzeno-inventory-close-dropdowns",
 handleForceCloseDropdowns,);
 };
 }, [closeThisDropdown]);
 useEffect(() => {
 if (!open) return;
 const timer = window.setTimeout(() => {
 inputRef.current?.focus();
 }, 0);
 return () => window.clearTimeout(timer);
 }, [open]);
 return (<div
 ref={rootRef}
 data-inventory-select-root="true"
 className="relative block"
 >
 <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 {label}
 </span>
 <div
 className={[
 "mt-2 flex h-10 w-full items-center gap-2 rounded-xl border px-3 transition",
 "border-slate-200 bg-slate-50/80 text-slate-950 shadow-inner shadow-slate-200/40",
 "hover:border-violet-300 hover:bg-white",
 "dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:shadow-none",
 "dark:hover:border-purple-400/40 dark:hover:bg-white/[0.07]",
 open
 ? "border-violet-400/70 bg-white ring-2 ring-violet-500/10 dark:border-violet-400/55 dark:bg-white/[0.065]"
 : "",
 ].join(" ")}
 onClick={openThisDropdown}
 >
 {open ? (<>
 <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/35" />
 <input
 ref={inputRef}
 value={query}
 onClick={(event) => event.stopPropagation()}
 onChange={(event) => setQuery(event.target.value)}
 placeholder={`Search ${label.toLowerCase()}...`}
 className="h-full min-w-0 flex-1 bg-transparent text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/30"
 />
 </>) : (<button
 type="button"
 className="flex h-full min-w-0 flex-1 items-center text-left"
 >
 <span
 className={[
 "min-w-0 truncate text-sm font-bold",
 selectedOption
 ? "text-slate-950 dark:text-white"
 : "text-slate-400 dark:text-white/35",
 ].join(" ")}
 >
 {selectedOption?.label || `Select ${label.toLowerCase()}`}
 </span>
 </button>)}
 <button
 type="button"
 onClick={(event) => {
 event.stopPropagation();
 if (open) {
 closeThisDropdown();
 return;
 }
 openThisDropdown();
 }}
 className={[
 "grid h-7 w-7 shrink-0 place-items-center rounded-lg border transition",
 "border-slate-200 bg-slate-50 text-slate-500",
 "dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45",
 open ? "rotate-180 text-purple-500 dark:text-purple-300" : "",
 ].join(" ")}
 >
 <ChevronDown className="h-4 w-4" />
 
 </button>
 </div>
 {open ? (<div className="absolute left-0 right-0 top-[calc(100%+3px)] z-[2147483647] overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-[0_26px_80px_rgba(88,28,135,0.20)] ring-1 ring-violet-100/80 dark:border-violet-400/20 dark:bg-[#0d1018] dark:shadow-[0_26px_90px_rgba(0,0,0,0.68)] dark:ring-white/[0.04]">
 <div className="max-h-60 overflow-y-auto p-1.5 [scrollbar-width:thin]">
 {filteredOptions.length === 0 ? (<div className="px-3 py-4 text-center text-xs font-bold text-slate-400 dark:text-white/35">
 No {label.toLowerCase()} found
 </div>) : (filteredOptions.map((option) => {
 const active = option.value === value;
 return (<button
 key={`${label}-${option.value}-${option.label}`}
 type="button"
 onClick={(event) => {
 event.stopPropagation();
 onChange(option.value);
 closeThisDropdown();
 }}
 className={[
 "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition",
 active
 ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm shadow-violet-300/30 dark:from-violet-500/20 dark:to-indigo-500/20 dark:text-violet-100 dark:shadow-none"
 : "text-slate-600 hover:bg-violet-50 hover:text-violet-700 dark:text-white/65 dark:hover:bg-white/[0.055] dark:hover:text-white",
 ].join(" ")}
 >
 <span className="min-w-0 truncate">{option.label}</span>
 {active ? (<span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-purple-600 text-[10px] text-white">
 
 <Check className="h-3 w-3" />
 
 </span>) : null}
 </button>);
 }))}
 </div>
 </div>) : null}
 </div>);
}
function ModalActions({
 saving,
 onCancel,
 onSave,
 saveLabel,
 disabled = false,
}: {
 saving: boolean;
 onCancel: () => void;
 onSave: () => void;
 saveLabel: string;
 disabled?: boolean;
}) {
 const blocked = saving || disabled;
 return (<div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
 <button
 type="button"
 onClick={() => {
 window.dispatchEvent(new CustomEvent("softzeno-inventory-modal-request-close"),);
 }}
 className="h-10 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-600 shadow-sm shadow-slate-200/50 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white/65 dark:shadow-none dark:hover:bg-white/[0.07] dark:hover:text-white"
 >
 Cancel
 </button>
 <button
 type="button"
 onClick={onSave}
 disabled={blocked}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-5 text-sm font-black text-white shadow-sm shadow-violet-300/40 transition hover:border-violet-400 hover:bg-violet-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:bg-violet-500/22"
 >
 {saving && <Loader2 className="h-4 w-4 animate-spin" />}
 {saveLabel}
 </button>
 </div>);
}
function isLowStockItem(item: InventoryItem) {
 const current = getAvailableStock(item);
 const low = toNumber(item.lowStockLimit);
 return current > 0 && low > 0 && current <= low;
}
function isOutOfStockItem(item: InventoryItem) {
 return getAvailableStock(item) <= 0;
}
function itemHasExpiryAlert(item: InventoryItem,
 expiryAlerts: InventoryStockBatch[],) {
 return expiryAlerts.some((batch) => batch.itemId === item.id);
}
function supplierHasLinkedItems(supplierId: string,
 items: InventoryItem[],) {
 return items.some((item) => item.supplierId === supplierId && !item.isTrashed);
}
function itemMatchesSearch(item: InventoryItem, keyword: string) {
 if (!keyword) return true;
 return (item.name.toLowerCase().includes(keyword) ||
 item.unit.toLowerCase().includes(keyword) ||
 item.section.toLowerCase().includes(keyword) ||
 item.supplier?.name?.toLowerCase().includes(keyword) ||
 item.description?.toLowerCase().includes(keyword));
}
function supplierMatchesSearch(supplier: InventorySupplier, keyword: string) {
 if (!keyword) return true;
 return (supplier.name.toLowerCase().includes(keyword) ||
 supplier.phone?.toLowerCase().includes(keyword) ||
 supplier.email?.toLowerCase().includes(keyword) ||
 supplier.address?.toLowerCase().includes(keyword));
}
function movementMatchesSearch(movement: InventoryStockMovement,
 keyword: string,) {
 if (!keyword) return true;
 return (movement.item?.name?.toLowerCase().includes(keyword) ||
 movement.actionType.toLowerCase().includes(keyword) ||
 movement.note?.toLowerCase().includes(keyword));
}
function batchMatchesSearch(batch: InventoryStockBatch, keyword: string) {
 if (!keyword) return true;
 return (batch.item?.name?.toLowerCase().includes(keyword) ||
 batch.batchNo?.toLowerCase().includes(keyword) ||
 batch.supplier?.name?.toLowerCase().includes(keyword));
}
function recipeMatchesSearch(recipe: InventoryRecipeIngredient,
 keyword: string,) {
 if (!keyword) return true;
 return (recipe.menuItem?.name?.toLowerCase().includes(keyword) ||
 recipe.inventoryItem?.name?.toLowerCase().includes(keyword) ||
 recipe.inventoryItem?.section?.toLowerCase().includes(keyword));
}export default function InventoryPage() {
 const [view, setView] = useState<InventoryView>("Overview");
 const [section, setSection] = useState<InventorySection | "All">("All");
 const [search, setSearch] = useState("");
 const [activeKpiFilter, setActiveKpiFilter] =
 useState<InventoryKpiFilter>("ALL");
 const [summary, setSummary] = useState<InventorySummary | null>(null);
 const [items, setItems] = useState<InventoryItem[]>([]);
 const [suppliers, setSuppliers] = useState<InventorySupplier[]>([]);
 const [categories, setCategories] = useState<InventoryManagedSetting[]>([]);
 const [itemTypes, setItemTypes] = useState<InventoryManagedSetting[]>([]);
 const [locations, setLocations] = useState<InventoryManagedSetting[]>([]);
 const [reasons, setReasons] = useState<InventoryManagedSetting[]>([]);
 const [inventoryUnits, setInventoryUnits] = useState<InventoryUnit[]>([]);
 const [movements, setMovements] = useState<InventoryStockMovement[]>([]);
 const [batches, setBatches] = useState<InventoryStockBatch[]>([]);
 const [expiryAlerts, setExpiryAlerts] = useState<InventoryStockBatch[]>([]);
 const [menuItems, setMenuItems] = useState<RecipeMenuItem[]>([]);
 const [recipes, setRecipes] = useState<InventoryRecipeIngredient[]>([]);
 const [recipeSection, setRecipeSection] = useState<InventorySection | "All">("All");
 const [recipeForm, setRecipeForm] = useState<RecipeFormState>({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 const [recipeDraftRows, setRecipeDraftRows] = useState<RecipeIngredientDraftRow[]>(() => [
 createEmptyRecipeDraftRow(),
 ]);
 const [recipeEditingMenuItemId, setRecipeEditingMenuItemId] = useState<string | null>(null);
 const [loading, setLoading] = useState(true);
 const [saving, setSaving] = useState(false);
 const [notice, setNotice] = useState("");
 const [error, setError] = useState("");
 const [supplierModal, setSupplierModal] = useState(false);
const [itemModal, setItemModal] = useState(false);
const [itemEditingId, setItemEditingId] = useState<string | null>(null);
const [itemInitialSnapshot, setItemInitialSnapshot] = useState("");
const [stockModal, setStockModal] = useState(false);
 const [removeItemModal, setRemoveItemModal] = useState<InventoryItem | null>(null);
 const [removeItemMode, setRemoveItemMode] = useState<"TRASH_ONLY" | "WASTAGE_AND_TRASH">("TRASH_ONLY");
 const [removeItemQuantity, setRemoveItemQuantity] = useState("");
 const [removeItemReasonId, setRemoveItemReasonId] = useState("");
 const [removeItemNote, setRemoveItemNote] = useState("");
 const [removeItemError, setRemoveItemError] = useState("");
 const [movementCorrectionModal, setMovementCorrectionModal] = useState<InventoryStockMovement | null>(null);
 const [movementCorrectionQuantity, setMovementCorrectionQuantity] = useState("");
 const [movementCorrectionReasonId, setMovementCorrectionReasonId] = useState("");
 const [movementCorrectionNote, setMovementCorrectionNote] = useState("");
 const [movementCorrectionError, setMovementCorrectionError] = useState("");
 const [setupModal, setSetupModal] = useState<"Kitchen" | "Bar" | null>(null);
 const [recipeModal, setRecipeModal] = useState(false);
const [supplierForm, setSupplierForm] = useState({
 name: "",
 phone: "",
 email: "",
 address: "",
 note: "",
 });
 const [itemForm, setItemForm] = useState({
 name: "",
 description: "",
 section: "Kitchen" as InventorySection,
 categoryId: "",
 itemTypeId: "",
 locationId: "",
 supplierId: "",
 unit: "kg",
 currentStock: "0",
 lowStockLimit: "0",
 costPrice: "0",
 expiryTracking: false,
 batchTracking: true,
 });
 const [stockForm, setStockForm] = useState({
 itemId: "",
 actionType: "PURCHASE" as StockActionType,
 quantity: "",
 finalStock: "",
 reasonId: "",
 batchNo: "",
 expiryDate: "",
 unitCost: "",
 note: "",
 });
 function getDefaultItemForm(section: InventorySection = "Kitchen") {
 return {
 name: "",
 description: "",
 section,
 categoryId: "",
 itemTypeId: "",
 locationId: "",
 supplierId: "",
 unit: section === "Bar" ? "bottle" : "kg",
 currentStock: "0",
 lowStockLimit: "0",
 costPrice: "0",
 expiryTracking: false,
 batchTracking: true,
 };
}
function getItemFormSnapshot(form: typeof itemForm) {
 return JSON.stringify({
 name: form.name.trim(),
 description: form.description.trim(),
 section: form.section,
 categoryId: form.categoryId || "",
 itemTypeId: form.itemTypeId || "",
 locationId: form.locationId || "",
 supplierId: form.supplierId || "",
 unit: form.unit.trim(),
 currentStock: String(Number(form.currentStock || 0)),
 lowStockLimit: String(Number(form.lowStockLimit || 0)),
 costPrice: String(Number(form.costPrice || 0)),
 expiryTracking: Boolean(form.expiryTracking),
 batchTracking: Boolean(form.batchTracking),
 });
}
const itemFormSnapshot = getItemFormSnapshot(itemForm);
const itemFormDirty = itemEditingId
 ? itemInitialSnapshot !== "" && itemFormSnapshot !== itemInitialSnapshot
 : itemFormSnapshot !== getItemFormSnapshot(getDefaultItemForm(itemForm.section));
const canSaveItem =
 itemForm.name.trim().length >= 2 &&
 ["Kitchen", "Bar"].includes(itemForm.section) &&
 itemForm.unit.trim().length > 0 &&
 Number(itemForm.currentStock || 0) >= 0 &&
 Number(itemForm.lowStockLimit || 0) >= 0 &&
 Number(itemForm.costPrice || 0) >= 0;
 const canSubmitItem = canSaveItem && itemFormDirty;

 const supplierFormDirty =
 supplierForm.name.trim() !== "" ||
 supplierForm.phone.trim() !== "" ||
 supplierForm.email.trim() !== "" ||
 supplierForm.address.trim() !== "" ||
 supplierForm.note.trim() !== "";

 const canSaveSupplier = supplierForm.name.trim().length >= 2;

 const stockFormDirty =
 stockForm.itemId !== "" ||
 stockForm.quantity.trim() !== "" ||
 stockForm.finalStock.trim() !== "" ||
 stockForm.reasonId !== "" ||
 stockForm.batchNo.trim() !== "" ||
 stockForm.expiryDate.trim() !== "" ||
 stockForm.unitCost.trim() !== "" ||
 stockForm.note.trim() !== "";

 const canSaveStockAction =
 stockForm.itemId !== "" &&
 (stockForm.actionType === "ADJUSTMENT"
 ? Number(stockForm.finalStock || -1) >= 0
 : Number(stockForm.quantity || 0) > 0) &&
 (!stockForm.unitCost || Number(stockForm.unitCost) >= 0);

 const recipeFormDirty =
 recipeForm.menuItemId !== "" ||
 recipeDraftRows.some(
 (row) =>
 row.inventoryItemId !== "" ||
 row.quantity.trim() !== "" ||
 row.unit.trim() !== "kg" ||
 Number(row.wastePercent || 0) !== 0,
 );
 const canSaveRecipeMapping =
 recipeForm.menuItemId !== "" &&
 recipeDraftRows.length > 0 &&
 recipeDraftRows.every(
 (row) =>
 row.inventoryItemId !== "" &&
 Number(row.quantity || 0) > 0 &&
 row.unit.trim().length > 0 &&
 Number(row.wastePercent || 0) >= 0,
 ) &&
 new Set(recipeDraftRows.map((row) => row.inventoryItemId)).size === recipeDraftRows.length;
 const isTrashView = view === "Trash";
 const clearMessages = useCallback(() => {
 setNotice("");
 setError("");
 }, []);
 const loadInventory = useCallback(async () => {
 setLoading(true);
 clearMessages();
 try {
 const itemParams = new URLSearchParams();
 if (isTrashView) itemParams.set("includeTrashed", "true");
 const itemQuery = itemParams.toString();
 const [
 summaryResult,
 itemsResult,
 suppliersResult,
 categoriesResult,
 itemTypesResult,
 locationsResult,
 reasonsResult,
 unitsResult,
 movementsResult,
 batchesResult,
 alertsResult,
 menuItemsResult,
 recipesResult,
 ] = await Promise.all([
 apiRequest<InventorySummary>("/inventory/summary"),
 apiRequest<InventoryItem[]>(`/inventory/items${itemQuery ? `?${itemQuery}` : ""}`,),
 apiRequest<InventorySupplier[]>("/inventory/suppliers"),
 apiRequest<InventoryManagedSetting[]>("/inventory/categories"),
 apiRequest<InventoryManagedSetting[]>("/inventory/item-types"),
 apiRequest<InventoryManagedSetting[]>("/inventory/locations"),
 apiRequest<InventoryManagedSetting[]>("/inventory/stock-action-reasons",),
 apiRequest<InventoryUnit[]>("/inventory/units"),
 apiRequest<InventoryStockMovement[]>("/inventory/movements"),
 apiRequest<InventoryStockBatch[]>("/inventory/batches"),
 apiRequest<InventoryStockBatch[]>("/inventory/expiry-alerts?days=30"),
 apiRequest<RecipeMenuItem[]>("/menu/items"),
 apiRequest<InventoryRecipeIngredient[]>("/inventory/recipes"),
 ]);
 setSummary(summaryResult);
 setItems(itemsResult);
 setSuppliers(suppliersResult);
 setCategories(categoriesResult);
 setItemTypes(itemTypesResult);
 setLocations(locationsResult);
 setReasons(reasonsResult);
 setInventoryUnits(unitsResult);
 setMovements(movementsResult);
 setBatches(batchesResult);
 setExpiryAlerts(alertsResult);
 setMenuItems(menuItemsResult);
 setRecipes(recipesResult);
 } catch (loadError) {
 setError(getErrorMessage(loadError));
 } finally {
 setLoading(false);
 }
 }, [clearMessages, isTrashView]);
   useEffect(() => {
    if (!notice) return;
    const noticeAutoClearTimer = window.setTimeout(() => {
      setNotice("");
    }, 2500);
    return () => {
      window.clearTimeout(noticeAutoClearTimer);
    };
  }, [notice]);useEffect(() => {
 void loadInventory();
 }, [loadInventory]);
 const defaultKpiByView: Partial<Record<InventoryView, InventoryKpiFilter>> = {
 Overview: "TOTAL_ITEMS",
 Items: "ACTIVE_ITEMS",
 "Kitchen Stock": "KITCHEN_ITEMS",
 "Bar Stock": "BAR_ITEMS",
 "Low Stock": "LOW_STOCK",
 "Stock Actions": "TOTAL_MOVEMENTS",
 "Recipe Mapping": "MAPPED_MENUS",
 "Supplier Overview": "TOTAL_SUPPLIERS",
 Movements: "TOTAL_MOVEMENTS",
 Trash: "TRASHED_ITEMS",
 Settings: "ALL",
 "Smart Suggestions": "LOW_STOCK",
 };

 const changeInventoryView = useCallback((nextView: InventoryView) => {
 clearMessages();
 setSearch("");
 setActiveKpiFilter(defaultKpiByView[nextView] ?? "ALL");
 setView(nextView);
 }, [clearMessages]);
 useEffect(() => {
 setActiveKpiFilter(defaultKpiByView[view] ?? "ALL");
 if (view === "Kitchen Stock") {
 setSection("Kitchen");
 return;
 }
 if (view === "Bar Stock") {
 setSection("Bar");
 return;
 }
 setSection("All");
 }, [view]); useEffect(() => {
 if (["Store", "General"].includes(section)) {
 setSection("All");
 }
 }, [section]);
 const filteredItems = useMemo(() => {
 const keyword = search.trim().toLowerCase();
 let data = items.filter((item) =>
 isTrashView ? item.isTrashed : !item.isTrashed,);
 if (section !== "All") {
 data = data.filter((item) => item.section === section);
 }
 data = data.filter((item) => itemMatchesSearch(item, keyword));
 switch (activeKpiFilter) {
 case "TOTAL_ITEMS":
 case "STOCK_VALUE":
 return data;

 case "TOTAL_MOVEMENTS":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some((movement) => movement.itemId === item.id),
 );
 }
 return data;

 case "STOCK_IN":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id &&
 ["PURCHASE", "OPENING_STOCK"].includes(movement.actionType),
 ),
 );
 }
 return data;

 case "STOCK_OUT":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id &&
 ["CONSUMPTION", "WASTAGE", "RETURN_TO_SUPPLIER"].includes(
 movement.actionType,
 ),
 ),
 );
 }
 return data;

 case "ADJUSTMENTS":
 if (view === "Stock Actions") {
 return data.filter((item) =>
 movements.some(
 (movement) =>
 movement.itemId === item.id && movement.actionType === "ADJUSTMENT",
 ),
 );
 }
 return data;

 case "ACTIVE_ITEMS":
 return data.filter((item) => item.isActive);

 case "LOW_STOCK":
 return data.filter(isLowStockItem);

 case "OUT_OF_STOCK":
 return data.filter(isOutOfStockItem);

 case "EXPIRY_ALERTS":
 return data.filter((item) => itemHasExpiryAlert(item, expiryAlerts));

 case "KITCHEN_ITEMS":
 return data.filter((item) => item.section === "Kitchen");

 case "BAR_ITEMS":
 return data.filter((item) => item.section === "Bar");

 case "CRITICAL_ALERTS":
 return data.filter((item) => isLowStockItem(item) || isOutOfStockItem(item));

 case "TRASHED_ITEMS":
 return items.filter((item) => item.isTrashed && itemMatchesSearch(item, keyword));

 default:
 return data;
}
 }, [activeKpiFilter, expiryAlerts, isTrashView, items, movements, search, section, view]);
 const viewTableItems = useMemo(() => {
 if (view === "Kitchen Stock") {
 return filteredItems.filter((item) => item.section === "Kitchen");
 }
 if (view === "Bar Stock") {
 return filteredItems.filter((item) => item.section === "Bar");
 }
 if (view === "Low Stock") {
 return filteredItems.filter((item) =>
 isLowStockItem(item) ||
 isOutOfStockItem(item) ||
 itemHasExpiryAlert(item, expiryAlerts),);
 }
 return filteredItems;
 }, [expiryAlerts, filteredItems, view]);
 const visibleMovements = useMemo(() => {
 const keyword = search.trim().toLowerCase();
 let data = movements.filter((movement) =>
 movementMatchesSearch(movement, keyword),);
 switch (activeKpiFilter) {
 case "TOTAL_MOVEMENTS":
 return data;
 case "STOCK_IN":
 return data.filter((movement) =>
 ["PURCHASE", "OPENING_STOCK"].includes(movement.actionType),);
 case "STOCK_OUT":
 return data.filter((movement) =>
 ["CONSUMPTION", "WASTAGE", "RETURN_TO_SUPPLIER"].includes(movement.actionType,),);
 case "ADJUSTMENTS":
 return data.filter((movement) => movement.actionType === "ADJUSTMENT");
 default:
 return data;
 }
 }, [activeKpiFilter, movements, search]);
 const visibleSuppliers = useMemo(() => {
 const keyword = search.trim().toLowerCase();
 let data = suppliers.filter((supplier) =>
 supplierMatchesSearch(supplier, keyword),);
 switch (activeKpiFilter) {
 case "TOTAL_SUPPLIERS":
 return data;
 case "ACTIVE_SUPPLIERS":
 return data.filter((supplier) => supplier.isActive);
 case "LINKED_SUPPLIERS":
 return data.filter((supplier) => supplierHasLinkedItems(supplier.id, items));
 case "UNLINKED_SUPPLIERS":
 return data.filter((supplier) => !supplierHasLinkedItems(supplier.id, items),);
 default:
 return data;
 }
 }, [activeKpiFilter, items, search, suppliers]);
 const visibleBatches = useMemo(() => {
 const keyword = search.trim().toLowerCase();
 let data = batches.filter((batch) => batchMatchesSearch(batch, keyword));
 switch (activeKpiFilter) {
 case "TOTAL_BATCHES":
 return data;
 case "REMAINING_BATCHES":
 return data.filter((batch) => toNumber(batch.quantityRemaining) > 0);
 case "EMPTY_BATCHES":
 return data.filter((batch) => toNumber(batch.quantityRemaining) <= 0);
 case "EXPIRY_ALERTS":
 return expiryAlerts.filter((batch) => batchMatchesSearch(batch, keyword));
 default:
 return data;
 }
 }, [activeKpiFilter, batches, expiryAlerts, search]);
 const lowStockItems = useMemo(() =>
 items.filter((item) => {
 const current = toNumber(item.currentStock);
 const low = toNumber(item.lowStockLimit);
 return current > 0 && low > 0 && current <= low;
 }),
 [items],);
 const outOfStockItems = useMemo(() => items.filter((item) => toNumber(item.currentStock) <= 0),
 [items],); const visibleLowStockItems = useMemo(() => {
 if (activeKpiFilter === "ALL" ||
 activeKpiFilter === "LOW_STOCK" ||
 activeKpiFilter === "CRITICAL_ALERTS") {
 return lowStockItems;
 }
 return [];
 }, [activeKpiFilter, lowStockItems]);
 const visibleOutOfStockItems = useMemo(() => {
 if (activeKpiFilter === "ALL" ||
 activeKpiFilter === "OUT_OF_STOCK" ||
 activeKpiFilter === "CRITICAL_ALERTS") {
 return outOfStockItems;
 }
 return [];
 }, [activeKpiFilter, outOfStockItems]);
 const visibleExpiryAlerts = useMemo(() => {
 if (activeKpiFilter === "ALL" || activeKpiFilter === "EXPIRY_ALERTS") {
 return expiryAlerts;
 }
 return [];
 }, [activeKpiFilter, expiryAlerts]);
 const selectedStockItem = useMemo(
    () => items.find((item) => item.id === stockForm.itemId),
    [items, stockForm.itemId],
  );
  const stockActionReasonOptions = useMemo(() => {
    return reasons.filter(
      (reason) =>
        reason.isActive !== false &&
        (!reason.actionType || reason.actionType === stockForm.actionType),
    );
  }, [reasons, stockForm.actionType]);
  const stockActionUsesOtherReason =
    stockForm.reasonId === STOCK_ACTION_OTHER_REASON_VALUE;
  useEffect(() => {
    setStockForm((current) => {
      const options = reasons.filter(
        (reason) =>
          reason.isActive !== false &&
          (!reason.actionType || reason.actionType === current.actionType),
      );
      const alreadyValid =
        current.reasonId === STOCK_ACTION_OTHER_REASON_VALUE ||
        options.some((reason) => reason.id === current.reasonId);
      if (alreadyValid) return current;
      const actionName = actionLabel(current.actionType).toLowerCase().trim();
      const defaultReason =
        options.find((reason) => reason.name.toLowerCase().trim() === actionName) ||
        options.find((reason) => reason.name.toLowerCase().includes(actionName)) ||
        options[0];
      return {
        ...current,
        reasonId: defaultReason?.id || STOCK_ACTION_OTHER_REASON_VALUE,
      };
    });
  }, [reasons, stockForm.actionType]);
 const effectiveInventoryUnits = useMemo<InventoryUnit[]>(() => {
 if (inventoryUnits.length > 0) return inventoryUnits;
 return fallbackInventoryUnits.map((unit, index) => ({
 id: unit.value,
 name: unit.label,
 value: unit.value,
 description: unit.helper,
 section: unit.section as InventoryUnit["section"],
 isActive: true,
 sortOrder: index,
 }));
 }, [inventoryUnits]);
 const itemFormCategoryOptions = useMemo(
 () =>
 categories.filter(
 (category) =>
 category.isActive && category.section === itemForm.section,
 ),
 [categories, itemForm.section],
 );
 const itemFormTypeOptions = useMemo(
 () => itemTypes.filter((itemType) => itemType.isActive),
 [itemTypes],
 );
 const itemFormLocationOptions = useMemo(
 () =>
 locations.filter(
 (location) =>
 location.isActive &&
 (location.section === itemForm.section ||
 location.section === "Store" ||
 location.section === "General" ||
 !location.section),
 ),
 [locations, itemForm.section],
 );
 const itemFormUnitOptions = useMemo(
 () =>
 effectiveInventoryUnits.filter(
 (unit) =>
 unit.isActive &&
 (unit.section === "Shared" ||
 unit.section === "General" ||
 unit.section === itemForm.section),
 ),
 [effectiveInventoryUnits, itemForm.section],
 );
 useEffect(() => {
 setItemForm((current) => {
 const categoryStillValid =
 !current.categoryId ||
 itemFormCategoryOptions.some(
 (category) => category.id === current.categoryId,
 );
 const itemTypeStillValid =
 !current.itemTypeId ||
 itemFormTypeOptions.some(
 (itemType) => itemType.id === current.itemTypeId,
 );
 const locationStillValid =
 !current.locationId ||
 itemFormLocationOptions.some(
 (location) => location.id === current.locationId,
 );
 const unitStillValid =
 current.unit.trim().length > 0 &&
 itemFormUnitOptions.some((unit) => unit.value === current.unit);
 const nextUnit = unitStillValid
 ? current.unit
 : itemFormUnitOptions[0]?.value || "";
 if (
 categoryStillValid &&
 itemTypeStillValid &&
 locationStillValid &&
 current.unit === nextUnit
 ) {
 return current;
 }
 return {
 ...current,
 categoryId: categoryStillValid ? current.categoryId : "",
 itemTypeId: itemTypeStillValid ? current.itemTypeId : "",
 locationId: locationStillValid ? current.locationId : "",
 unit: nextUnit,
 };
 });
 }, [
 itemForm.section,
 itemFormCategoryOptions,
 itemFormTypeOptions,
 itemFormLocationOptions,
 itemFormUnitOptions,
 ]); type SetupModalTab = "Categories" | "Types" | "Locations" | "Units" | "Reasons";
 function setupEndpoint(tab: SetupModalTab) {
 switch (tab) {
 case "Categories":
 return "/inventory/categories";
 case "Types":
 return "/inventory/item-types";
 case "Locations":
 return "/inventory/locations";
 case "Units":
 return "/inventory/units";
 case "Reasons":
 return "/inventory/stock-action-reasons";
 default:
 return "/inventory/categories";
 }
 }
 function setupNoticeLabel(tab: SetupModalTab) {
 switch (tab) {
 case "Categories":
 return "Category";
 case "Types":
 return "Type";
 case "Locations":
 return "Location";
 case "Units":
 return "Unit";
 case "Reasons":
 return "Reason";
 default:
 return "Setup";
 }
 }
 async function createSetupRecord(tab: SetupModalTab,
 payload: Record<string, unknown>,) {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest(setupEndpoint(tab), {
 method: "POST",
 body: JSON.stringify(payload),
 });
 await loadInventory();
 setNotice(`${setupNoticeLabel(tab)} saved successfully.`);
 } catch (setupError) {
 setError(getErrorMessage(setupError));
 } finally {
 setSaving(false);
 }
 }
 async function updateSetupRecord(tab: SetupModalTab,
 id: string,
 payload: Record<string, unknown>,) {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest(`${setupEndpoint(tab)}/${id}`, {
 method: "PATCH",
 body: JSON.stringify(payload),
 });
 await loadInventory();
 setNotice(`${setupNoticeLabel(tab)} updated successfully.`);
 } catch (setupError) {
 setError(getErrorMessage(setupError));
 } finally {
 setSaving(false);
 }
 } async function ensureDefaults() {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest("/inventory/setup/ensure-defaults", {
 method: "POST",
 });
 setNotice("Inventory defaults ensured.");
 await loadInventory();
 } catch (ensureError) {
 setError(getErrorMessage(ensureError));
 } finally {
 setSaving(false);
 }
 }
 async function createSupplier() {
 if (!canSaveSupplier || saving) return;
 setSaving(true);
 clearMessages();
 try {
 await apiRequest<InventorySupplier>("/inventory/suppliers", {
 method: "POST",
 body: JSON.stringify({
 name: supplierForm.name,
 phone: supplierForm.phone || undefined,
 email: supplierForm.email || undefined,
 address: supplierForm.address || undefined,
 note: supplierForm.note || undefined,
 isActive: true,
 }),
 });
 setSupplierForm({
 name: "",
 phone: "",
 email: "",
 address: "",
 note: "",
 });
 setSupplierModal(false);
 setNotice("Supplier created successfully.");
 await loadInventory();
 } catch (supplierError) {
 setError(getErrorMessage(supplierError));
 } finally {
 setSaving(false);
 }
 }
 async function createItem() {
 if (!canSubmitItem || saving) return;
 setSaving(true);
 clearMessages();
 const payload = {
 name: itemForm.name.trim(),
 description: itemForm.description.trim() || undefined,
 section: itemForm.section,
 categoryId: itemForm.categoryId || undefined,
 itemTypeId: itemForm.itemTypeId || undefined,
 locationId: itemForm.locationId || undefined,
 supplierId: itemForm.supplierId || undefined,
 unit: itemForm.unit || "pcs",
 lowStockLimit: Number(itemForm.lowStockLimit || 0),
 costPrice: Number(itemForm.costPrice || 0),
 expiryTracking: itemForm.expiryTracking,
 batchTracking: itemForm.batchTracking,
 ...(itemEditingId ? {} : { currentStock: Number(itemForm.currentStock || 0) }),
 };
 try {
 if (itemEditingId) {
 await apiRequest<InventoryItem>(`/inventory/items/${itemEditingId}`, {
 method: "PATCH",
 body: JSON.stringify(payload),
 });
 setNotice("Inventory item updated successfully.");
 } else {
 await apiRequest<InventoryItem>("/inventory/items", {
 method: "POST",
 body: JSON.stringify(payload),
 });
 setNotice("Inventory item created successfully.");
 }
 resetItemForm(itemForm.section);
 setItemModal(false);
 await loadInventory();
 } catch (itemError) {
 setError(getErrorMessage(itemError));
 } finally {
 setSaving(false);
 }
}
 async function createStockAction() {
 if (!canSaveStockAction || saving) return;
 setSaving(true);
 clearMessages();
 try {
 await apiRequest("/inventory/stock-actions", {
 method: "POST",
 body: JSON.stringify({
 itemId: stockForm.itemId,
 actionType: stockForm.actionType,
 quantity:
 stockForm.actionType === "ADJUSTMENT"
 ? undefined
 : Number(stockForm.quantity || 0),
 finalStock:
 stockForm.actionType === "ADJUSTMENT"
 ? Number(stockForm.finalStock || 0)
 : undefined,
 reasonId:
          stockForm.reasonId &&
          stockForm.reasonId !== STOCK_ACTION_OTHER_REASON_VALUE
            ? stockForm.reasonId
            : undefined,
 batchNo: stockForm.batchNo || undefined,
 expiryDate: stockForm.expiryDate || undefined,
 unitCost: stockForm.unitCost ? Number(stockForm.unitCost) : undefined,
 note: stockForm.note || undefined,
 }),
 });
 setStockForm({
 itemId: "",
 actionType: "PURCHASE",
 quantity: "",
 finalStock: "",
 reasonId: "",
 batchNo: "",
 expiryDate: "",
 unitCost: "",
 note: "",
 });
 setStockModal(false);
 setNotice("Stock action recorded successfully.");
 await loadInventory();
 } catch (stockError) {
 setError(getErrorMessage(stockError));
 } finally {
 setSaving(false);
 }
 }
 function resetItemForm(section: InventorySection = "Kitchen") {
 const nextForm = getDefaultItemForm(section);

 setItemEditingId(null);
 setItemInitialSnapshot(getItemFormSnapshot(nextForm));
 setItemForm(nextForm);
}

function openEditItem(item: InventoryItem) {
 const nextForm = {
 name: item.name || "",
 description: item.description || "",
 section: item.section,
 categoryId: item.categoryId || "",
 itemTypeId: item.itemTypeId || "",
 locationId: item.locationId || "",
 supplierId: item.supplierId || "",
 unit: item.unit || (item.section === "Bar" ? "bottle" : "kg"),
 currentStock: String(Number(item.currentStock || 0)),
 lowStockLimit: String(Number(item.lowStockLimit || 0)),
 costPrice: String(Number(item.costPrice || 0)),
 expiryTracking: Boolean(item.expiryTracking),
 batchTracking: Boolean(item.batchTracking),
 };

 clearMessages();
 setItemEditingId(item.id);
 setItemInitialSnapshot(getItemFormSnapshot(nextForm));
 setItemForm(nextForm);
 setItemModal(true);
}
 function openRemoveItemModal(item: InventoryItem) {
 const currentStock = getAvailableStock(item);
 setRemoveItemModal(item);
 setRemoveItemMode(currentStock > 0 ? "WASTAGE_AND_TRASH" : "TRASH_ONLY");
 setRemoveItemQuantity(currentStock > 0 ? String(currentStock) : "");
 setRemoveItemReasonId("");
 setRemoveItemNote("");
 setRemoveItemError("");
}
async function trashItem(id: string) {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest<InventoryItem>(`/inventory/items/${id}`, {
 method: "DELETE",
 });
 setNotice("Item moved to trash.");
 await loadInventory();
 } catch (trashError) {
 setError(getErrorMessage(trashError));
 } finally {
 setSaving(false);
 }
 }
 async function confirmRemoveItem() {
 if (!removeItemModal || saving) return;
 const item = removeItemModal;
 const currentStock = getAvailableStock(item);
 const selectedQuantity = Number(removeItemQuantity || 0);
 setRemoveItemError("");
 clearMessages();
 if (removeItemMode === "WASTAGE_AND_TRASH") {
 if (!selectedQuantity || selectedQuantity <= 0) {
 setRemoveItemError("Enter quantity to remove from stock.");
 return;
 }
 if (selectedQuantity > currentStock) {
 setRemoveItemError("Remove quantity cannot be greater than current stock.");
 return;
 }
 if (!removeItemReasonId) {
 setRemoveItemError("Select a remove reason.");
 return;
 }
 if (removeItemReasonId === CUSTOM_REASON_VALUE && !removeItemNote.trim()) {
 setRemoveItemError("Write custom reason before removing stock.");
 return;
 }
 }
 setSaving(true);
 try {
 if (removeItemMode === "WASTAGE_AND_TRASH" && selectedQuantity > 0) {
 await apiRequest("/inventory/stock-actions", {
 method: "POST",
 body: JSON.stringify({
 itemId: item.id,
 actionType: "WASTAGE",
 quantity: selectedQuantity,
 unitCost: toNumber(item.costPrice),
 reasonId: undefined,
 note:
 removeItemReasonId === CUSTOM_REASON_VALUE
 ? removeItemNote.trim()
 : removeItemNote.trim() ||
 `${removeItemReasonId}: Removed ${formatQty(selectedQuantity)} ${item.unit} from stock.`,
 }),
 });
 if (selectedQuantity >= currentStock) {
 await apiRequest<InventoryItem>(`/inventory/items/${item.id}`, {
 method: "DELETE",
 });
 setNotice("Selected stock moved to wastage and empty item moved to trash.");
 } else {
 setNotice("Selected quantity moved to wastage successfully.");
 }
 } else {
 await apiRequest<InventoryItem>(`/inventory/items/${item.id}`, {
 method: "DELETE",
 });
 setNotice("Item moved to trash.");
 }
 setRemoveItemModal(null);
 setRemoveItemQuantity("");
 setRemoveItemReasonId("");
 setRemoveItemNote("");
 setRemoveItemError("");
 setRemoveItemMode("TRASH_ONLY");
 await loadInventory();
 } catch (removeError) {
 setRemoveItemError(getErrorMessage(removeError));
 } finally {
 setSaving(false);
 }
}

async function restoreItem(id: string) {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest<InventoryItem>(`/inventory/items/${id}/restore`, {
 method: "PATCH",
 });
 setNotice("Item restored successfully.");
 await loadInventory();
 } catch (restoreError) {
 setError(getErrorMessage(restoreError));
 } finally {
 setSaving(false);
 }
 }
 async function reverseMovement(movement: InventoryStockMovement) {
 if (saving) return;
 const quantity = Math.abs(toNumber(movement.quantity));
 if (!movement.itemId || quantity <= 0) {
 setError("This movement cannot be corrected automatically.");
 return;
 }
 setMovementCorrectionModal(movement);
 setMovementCorrectionQuantity(String(quantity));
 setMovementCorrectionReasonId("");
 setMovementCorrectionNote("");
 setMovementCorrectionError("");
}
async function confirmMovementCorrection() {
 if (!movementCorrectionModal || saving) return;
 const movement = movementCorrectionModal;
 const itemId = movement.itemId;
 const quantity = Number(movementCorrectionQuantity || 0);
 const stockBefore = toNumber(movement.stockBefore);
 const stockAfter = toNumber(movement.stockAfter);
 setMovementCorrectionError("");
 clearMessages();
 if (!itemId) {
 setMovementCorrectionError("This movement has no item reference.");
 return;
 }
 if (movement.actionType !== "ADJUSTMENT") {
 if (!quantity || quantity <= 0) {
 setMovementCorrectionError("Enter correction quantity.");
 return;
 }
 const originalQuantity = Math.abs(toNumber(movement.quantity));
 if (quantity > originalQuantity) {
 setMovementCorrectionError("Correction quantity cannot be greater than the original movement quantity.");
 return;
 }
 }
 if (!movementCorrectionReasonId && !movementCorrectionNote.trim()) {
 setMovementCorrectionError("Select a correction reason or write a correction note.");
 return;
 }
 if (movementCorrectionReasonId === CUSTOM_REASON_VALUE && !movementCorrectionNote.trim()) {
 setMovementCorrectionError("Write your custom correction reason in note.");
 return;
 }
 setSaving(true);
 try {
 if (movement.actionType === "ADJUSTMENT") {
 await apiRequest("/inventory/stock-actions", {
 method: "POST",
 body: JSON.stringify({
 itemId,
 actionType: "ADJUSTMENT",
 finalStock: stockBefore,
 reasonId:
 movementCorrectionReasonId && movementCorrectionReasonId !== CUSTOM_REASON_VALUE
 ? movementCorrectionReasonId
 : undefined,
 unitCost: movement.unitCost ? Number(movement.unitCost) : undefined,
 note:
 movementCorrectionNote ||
 `Correction: restored stock before adjustment movement ${movement.id}.`,
 }),
 });
 } else {
 const reverseAction: StockActionType =
 stockAfter < stockBefore ? "PURCHASE" : "WASTAGE";
 await apiRequest("/inventory/stock-actions", {
 method: "POST",
 body: JSON.stringify({
 itemId,
 actionType: reverseAction,
 quantity,
 unitCost: movement.unitCost ? Number(movement.unitCost) : undefined,
 reasonId: movementCorrectionReasonId,
 note:
 movementCorrectionNote ||
 `Correction for ${actionLabel(movement.actionType)} movement. Corrected quantity: ${formatQty(quantity)}.`,
 }),
 });
 }
 setMovementCorrectionModal(null);
 setMovementCorrectionQuantity("");
 setMovementCorrectionReasonId("");
 setMovementCorrectionNote("");
 setMovementCorrectionError("");
 setNotice("Movement correction recorded successfully.");
 await loadInventory();
 } catch (reverseError) {
 setMovementCorrectionError(getErrorMessage(reverseError));
 } finally {
 setSaving(false);
 }
}

function resetRecipeMappingDraft() {
 setRecipeEditingMenuItemId(null);
 setRecipeForm({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeDraftRows([createEmptyRecipeDraftRow()]);
}
function loadRecipeDraftForMenu(menuItemId: string) {
 const existingRows = recipes.filter((recipe) => recipe.menuItemId === menuItemId);
 setRecipeForm({
 menuItemId,
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeEditingMenuItemId(existingRows.length > 0 ? menuItemId : null);
 setRecipeDraftRows(
 existingRows.length > 0
 ? existingRows.map((recipe) => ({
 clientId: createRecipeDraftClientId(),
 id: recipe.id,
 inventoryItemId: recipe.inventoryItemId,
 quantity: String(recipe.quantity ?? ""),
 unit: recipe.unit || recipe.inventoryItem?.unit || "kg",
 wastePercent: String(recipe.wastePercent ?? "0"),
 }))
 : [createEmptyRecipeDraftRow()],
 );
}
function openRecipeMappingModal(menuItemId?: string) {
 clearMessages();
 if (menuItemId) {
 loadRecipeDraftForMenu(menuItemId);
 } else {
 resetRecipeMappingDraft();
 }
 setRecipeModal(true);
}
function closeRecipeMappingModal() {
 setRecipeModal(false);
 resetRecipeMappingDraft();
}
function changeRecipeMappingMenu(menuItemId: string) {
 if (!menuItemId) {
 resetRecipeMappingDraft();
 return;
 }
 loadRecipeDraftForMenu(menuItemId);
}
function updateRecipeDraftRow(
 clientId: string,
 patch: Partial<RecipeIngredientDraftRow>,
) {
 setRecipeDraftRows((current) =>
 current.map((row) =>
 row.clientId === clientId
 ? {
 ...row,
 ...patch,
 }
 : row,
 ),
 );
}
function addRecipeDraftRow() {
 setRecipeDraftRows((current) => {
 const last = current[current.length - 1];
 if (last && (!last.inventoryItemId || Number(last.quantity || 0) <= 0)) {
 return current;
 }
 return [...current, createEmptyRecipeDraftRow("kg")];
 });
}
function removeRecipeDraftRow(clientId: string) {
 setRecipeDraftRows((current) => {
 if (current.length <= 1) {
 return [createEmptyRecipeDraftRow()];
 }
 return current.filter((row) => row.clientId !== clientId);
 });
}
async function createRecipeMapping() {
 if (!canSaveRecipeMapping || saving) return;
 setSaving(true);
 clearMessages();
 try {
 if (!recipeForm.menuItemId) {
 throw new Error("Select a menu item first.");
 }
 const duplicateCheck = new Set(recipeDraftRows.map((row) => row.inventoryItemId));
 if (duplicateCheck.size !== recipeDraftRows.length) {
 throw new Error("Same ingredient cannot be added twice in one recipe.");
 }
 const existingForMenu = recipes.filter(
 (recipe) => recipe.menuItemId === recipeForm.menuItemId,
 );
 const keepIds = new Set(
 recipeDraftRows
 .map((row) => row.id)
 .filter((id): id is string => Boolean(id)),
 );
 for (const row of recipeDraftRows) {
 const payload = {
 quantity: Number(row.quantity),
 unit: row.unit,
 wastePercent: Number(row.wastePercent || 0),
 };
 if (row.id) {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes/" + row.id, {
 method: "PATCH",
 body: JSON.stringify(payload),
 });
 } else {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes", {
 method: "POST",
 body: JSON.stringify({
 menuItemId: recipeForm.menuItemId,
 inventoryItemId: row.inventoryItemId,
 ...payload,
 }),
 });
 }
 }
 if (recipeEditingMenuItemId) {
 const removedRows = existingForMenu.filter((recipe) => !keepIds.has(recipe.id));
 for (const removed of removedRows) {
 await apiRequest("/inventory/recipes/" + removed.id, {
 method: "DELETE",
 });
 }
 }
 const wasEditMode = Boolean(recipeEditingMenuItemId);
 closeRecipeMappingModal();
 setNotice(
 wasEditMode
 ? "Recipe mapping updated successfully."
 : "Recipe mapping saved successfully.",
 );
 await loadInventory();
 } catch (recipeError) {
 setError(getErrorMessage(recipeError));
 } finally {
 setSaving(false);
 }
}
 
async function deleteRecipeMapping(id: string) {
 setSaving(true);
 clearMessages();
 try {
 await apiRequest(`/inventory/recipes/${id}`, {
 method: "DELETE",
 });
 setNotice("Recipe ingredient removed from mapping.");
 await loadInventory();
 } catch (recipeError) {
 setError(getErrorMessage(recipeError));
 } finally {
 setSaving(false);
 }
 } return (<main
 data-softzeno-inventory="true"
 className="box-border h-full max-h-full min-h-0 overflow-hidden bg-transparent px-3 py-2 text-slate-950 dark:text-white md:px-3"
 >
 <section className="mx-auto grid h-full min-h-0 max-w-[1720px] grid-cols-1 gap-3 xl:grid-cols-[238px_minmax(0,1fr)]">
 <aside className="relative hidden h-full min-h-0 w-[224px] shrink-0 bg-transparent pr-4 xl:sticky xl:top-2 xl:block xl:h-[calc(100%-0.25rem)]">
 <div className="absolute right-0 top-1 h-[calc(100%-0.5rem)] w-px bg-gradient-to-b from-transparent via-white/[0.12] to-transparent" />
 <div className="flex h-full min-h-0 flex-col">
 <div className="mb-4 flex items-center gap-2.5 px-1.5">
 <div className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-violet-400/20 bg-violet-500/15 text-white shadow-[0_10px_24px_rgba(124,58,237,0.22)]">
 <Boxes className="h-5 w-5" />
 </div>
 <div className="min-w-0">
 <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-purple-400">
 Inventory
 </p>
 <h1 className="text-sm font-semibold leading-tight text-slate-950 dark:text-white">
 Workspace
 </h1>
 </div>
 </div>
 <div className="grid w-full gap-1">
 {views.map((item) => {
 const Icon = item.icon;
 const active = view === item.label;
 return (<button
 key={item.label}
 type="button"
 onClick={() => changeInventoryView(item.label)}
 className={`group flex h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left ${
 active
 ? "border border-purple-200 bg-purple-50 text-purple-700 shadow-sm shadow-purple-100/70 dark:border-purple-500/25 dark:bg-purple-500/[0.16] dark:text-purple-100 dark:shadow-none"
 : "border border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.055] dark:hover:text-white"
 }`}
 >
 <span
 className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
 active
 ? "text-purple-500 dark:text-purple-200"
 : "text-slate-500 group-hover:text-slate-950 dark:text-slate-400 dark:group-hover:text-white"
 }`}
 >
 <Icon className="h-4 w-4" />
 </span>
 <span className="block flex-1 whitespace-nowrap text-[12.5px] font-medium leading-none">
 {item.label}
 </span>
 </button>);
 })}
 </div>
 <div className="mt-auto rounded-xl border border-emerald-500/10 bg-emerald-500/[0.045] px-3 py-2">
 <p className="flex items-center justify-center gap-2 text-[10.5px] font-bold text-emerald-400">
 <CheckCircle2 className="h-4 w-4 shrink-0" />
 <span>IRD-safe stock history enabled</span>
 </p>
 </div>
 </div>
 </aside>
 <section className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
 <HeaderBar
 view={view}
 loading={loading}
 saving={saving}
 onEnsureDefaults={() => void ensureDefaults()}
 onRefresh={() => void loadInventory()}
 onSupplier={() => setView("Supplier Overview")}
 onStockAction={() => {
 const defaultItem =
 view === "Kitchen Stock"
 ? items.find((item) => item.section === "Kitchen" && !item.isTrashed)
 : view === "Bar Stock"
 ? items.find((item) => item.section === "Bar" && !item.isTrashed)
 : undefined;
 if (defaultItem) {
 setStockForm((current) => ({
 ...current,
 itemId: defaultItem.id,
 unitCost: String(toNumber(defaultItem.costPrice)),
 }));
 }
 setStockModal(true);
 }}
 onAddItem={() => {
 const nextSection = view === "Bar Stock" ? "Bar" : "Kitchen";
 resetItemForm(nextSection);
 setItemModal(true);
}}
 onSetupSection={(setupSection) => setSetupModal(setupSection)}
 />
 {(notice || error) && (<div
 className={`shrink-0 rounded-xl border px-3 py-2 text-sm font-bold ${
 error
 ? "border-rose-500/25 bg-rose-500/10 text-rose-300"
 : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
 }`}
 >
 {error || notice}
 </div>)}
 <SectionMetrics
 view={view}
 summary={summary}
 items={items}
 suppliers={suppliers}
 batches={batches}
 movements={movements}
 recipes={recipes}
 menuItems={menuItems}
 lowStockItems={lowStockItems}
 outOfStockItems={outOfStockItems}
 expiryAlerts={expiryAlerts}
 categories={categories}
 locations={locations}
 reasons={reasons}
 activeKpiFilter={activeKpiFilter}
 setActiveKpiFilter={setActiveKpiFilter}
/>
 <SearchAndFilters
 view={view}
 search={search}
 setSearch={setSearch}
 section={section}
 setSection={setSection}
 onAddRecipeMapping={() => openRecipeMappingModal()}
 onSetupSection={(setupSection) => setSetupModal(setupSection)}
 onStockAction={() => setStockModal(true)}
 />
 <section
 data-inventory-scroll-area="true"
 className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-transparent pr-1 [scrollbar-width:thin]"
 >
 {loading ? (<div className="grid h-full min-h-[260px] place-items-center">
 <Loader2 className="h-8 w-8 animate-spin text-purple-400" />
 </div>) : view === "Overview" ||
 view === "Items" ||
 view === "Kitchen Stock" ||
 view === "Bar Stock" ||
 view === "Low Stock" ? (<ItemsTable
 items={viewTableItems}
  onEdit={(item) => openEditItem(item)}
 onStock={(item) => {
 setStockForm((current) => ({
 ...current,
 itemId: item.id,
 unitCost: String(toNumber(item.costPrice)),
 }));
 setStockModal(true);
 }}
 onTrash={(id) => {
 const item = items.find((inventoryItem) => inventoryItem.id === id);
 if (item) openRemoveItemModal(item);
 }}
 />) : view === "Supplier Overview" ? (<SuppliersGrid suppliers={visibleSuppliers} items={items} batches={batches} movements={movements} />) : view === "Stock Actions" ? (<StockActionContent
 items={filteredItems.filter((item) => !item.isTrashed)}
  onEditItem={(item) => openEditItem(item)}
 onOpen={() => setStockModal(true)}
 setStockItem={(item) => {
 setStockForm((current) => ({
 ...current,
 itemId: item.id,
 unitCost: String(toNumber(item.costPrice)),
 }));
 setStockModal(true);
 }}
 onTrashItem={(item) => openRemoveItemModal(item)}
 />) : view === "Batches" ? (<BatchesTable batches={visibleBatches} />) : view === "Movements" ? (<MovementsTable
 movements={visibleMovements}
 onReverseMovement={(movement) => void reverseMovement(movement)}
 saving={saving}
 />) : view === "Alerts" ? (<AlertsContent
 lowStockItems={visibleLowStockItems}
 outOfStockItems={visibleOutOfStockItems}
 expiryAlerts={visibleExpiryAlerts}
 />) : view === "Settings" || view === "Setup" ? (<SetupContent
 categories={categories}
 itemTypes={itemTypes}
 locations={locations}
 reasons={reasons}
 onEnsureDefaults={ensureDefaults}
 onSetupSection={(setupSection) => setSetupModal(setupSection)}
 saving={saving}
 />) : view === "Smart Suggestions" ? (<SmartSuggestionsContent
 lowStockItems={lowStockItems}
 outOfStockItems={outOfStockItems}
 expiryAlerts={expiryAlerts}
 menuItems={menuItems}
 recipes={recipes}
 />) : view === "Recipe Mapping" ? (<RecipeMappingContent
 menuItems={menuItems}
 recipes={recipes}
 items={items.filter((item) => !item.isTrashed && item.isActive)}
 section={recipeSection}
 search={search}
 activeKpiFilter={activeKpiFilter}
 onCreate={() => openRecipeMappingModal()}
 onEditMapping={(menuItemId) => openRecipeMappingModal(menuItemId)}
 onDelete={(id) => void deleteRecipeMapping(id)}
 />) : (<ItemsTable
 items={filteredItems}
 trashMode
 onRestore={(id) => void restoreItem(id)}
 />)}
 </section>
 </section>
 </section>
 {supplierModal && (<Modal
 title="Create Supplier"
 subtitle="Supplier is reference/contact only. Payments will be handled in Ledger later."
 onClose={() => setSupplierModal(false)}
 hasUnsavedChanges={supplierFormDirty}
 canSave={canSaveSupplier}
 onSaveShortcut={() => void createSupplier()}
 >
 <div className="grid gap-4 py-5 md:grid-cols-2">
 <Field
 label="Supplier Name"
 value={supplierForm.name}
 onChange={(name) =>
 setSupplierForm((current) => ({ ...current, name }))
 }
 placeholder="e.g. Chitwan Fresh Supplier"
 />
 <Field
 label="Phone"
 value={supplierForm.phone}
 onChange={(phone) =>
 setSupplierForm((current) => ({ ...current, phone }))
 }
 placeholder="9800000000"
 />
 <Field
 label="Email"
 type="email"
 value={supplierForm.email}
 onChange={(email) =>
 setSupplierForm((current) => ({ ...current, email }))
 }
 placeholder="supplier@example.com"
 />
 <Field
 label="Address"
 value={supplierForm.address}
 onChange={(address) =>
 setSupplierForm((current) => ({ ...current, address }))
 }
 placeholder="Bharatpur, Chitwan"
 />
 <div className="md:col-span-2">
 <Field
 label="Note"
 value={supplierForm.note}
 onChange={(note) =>
 setSupplierForm((current) => ({ ...current, note }))
 }
 placeholder="Optional note"
 />
 </div>
 </div>
 <ModalActions
 saving={saving}
 disabled={!canSaveSupplier}
 onCancel={() => setSupplierModal(false)}
 onSave={() => void createSupplier()}
 saveLabel="Save Supplier"
 />
 </Modal>)}
 {itemModal && (<Modal
 title={itemEditingId ? "Edit Inventory Item" : "Create Inventory Item"}
 subtitle={
 itemEditingId
 ? "Update item name, supplier, section, cost price and tracking options."
 : "Create item with supplier, section, stock limits and tracking options."
 }
 onClose={() => {
 setItemModal(false);
 resetItemForm(itemForm.section);
 }}
 hasUnsavedChanges={itemFormDirty}
 canSave={canSubmitItem}
 onSaveShortcut={() => void createItem()}
 >
 <div className="grid gap-4 py-5 md:grid-cols-2">
 <Field
 label="Item Name"
 value={itemForm.name}
 onChange={(name) =>
 setItemForm((current) => ({ ...current, name }))
 }
 placeholder="e.g. Basmati Rice"
 />
 <SelectField
 label="Section"
 value={itemForm.section}
 onChange={(value) =>
 setItemForm((current) => ({
 ...current,
 section: value as InventorySection,
 }))
 }
 >
 {sections
 .filter((item) => item !== "All")
 .map((item) => (<option key={item} value={item}>
 {item}
 </option>))}
 </SelectField>
 <Field
 label="Description"
 value={itemForm.description}
 onChange={(description) =>
 setItemForm((current) => ({ ...current, description }))
 }
 placeholder="Optional description"
 />
 <SelectField
 label="Unit"
 value={itemForm.unit}
 onChange={(unit) =>
 setItemForm((current) => ({ ...current, unit }))
 }
 >
 {itemFormUnitOptions.map((unit) => (<option key={unit.id || unit.value} value={unit.value}>
 {unit.name} ({unit.value})
 </option>))}
 </SelectField>
 <SelectField
 label="Category"
 value={itemForm.categoryId}
 onChange={(categoryId) =>
 setItemForm((current) => ({ ...current, categoryId }))
 }
 >
 <option value="">No category</option>
 {itemFormCategoryOptions.map((category) => (<option key={category.id} value={category.id}>
 {category.name}
 </option>))}
 </SelectField>
 <SelectField
 label="Item Type"
 value={itemForm.itemTypeId}
 onChange={(itemTypeId) =>
 setItemForm((current) => ({ ...current, itemTypeId }))
 }
 >
 <option value="">No item type</option>
 {itemFormTypeOptions.map((itemType) => (<option key={itemType.id} value={itemType.id}>
 {itemType.name}
 </option>))}
 </SelectField>
 <SelectField
 label="Location"
 value={itemForm.locationId}
 onChange={(locationId) =>
 setItemForm((current) => ({ ...current, locationId }))
 }
 >
 <option value="">No location</option>
 {itemFormLocationOptions.map((location) => (<option key={location.id} value={location.id}>
 {location.name}
 </option>))}
 </SelectField>
 <SelectField
 label="Supplier"
 value={itemForm.supplierId}
 onChange={(supplierId) =>
 setItemForm((current) => ({ ...current, supplierId }))
 }
 >
 <option value="">No supplier</option>
 {suppliers.map((supplier) => (<option key={supplier.id} value={supplier.id}>
 {supplier.name}
 </option>))}
 </SelectField>
 {itemEditingId ? (
 <label className="block">
 <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 Current Stock
 </span>

 <input
 type="number"
 value={itemForm.currentStock}
 readOnly
 className="mt-2 h-10 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100/80 px-3 text-sm font-bold text-slate-500 shadow-inner shadow-slate-200/40 outline-none dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-400 dark:shadow-none"
 />

 <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-500">
 Use Stock Actions to change quantity with audit history.
 </p>
 </label>
) : (
 <Field
 label="Opening Stock"
 type="number"
 value={itemForm.currentStock}
 onChange={(currentStock) =>
 setItemForm((current) => ({ ...current, currentStock }))
 }
 />
)}
 <Field
 label="Low Stock Limit"
 type="number"
 value={itemForm.lowStockLimit}
 onChange={(lowStockLimit) =>
 setItemForm((current) => ({ ...current, lowStockLimit }))
 }
 />
 <Field
 label="Cost Price"
 type="number"
 value={itemForm.costPrice}
 onChange={(costPrice) =>
 setItemForm((current) => ({ ...current, costPrice }))
 }
 />
 <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/[0.08] dark:bg-white/[0.055]">
 <label className="flex items-center justify-between gap-4 text-sm font-semibold text-slate-950 dark:text-white">
 Batch Tracking
 <input
 type="checkbox"
 checked={itemForm.batchTracking}
 onChange={(event) =>
 setItemForm((current) => ({
 ...current,
 batchTracking: event.target.checked,
 }))
 }
 />
 </label>
 <label className="flex items-center justify-between gap-4 text-sm font-semibold text-slate-950 dark:text-white">
 Expiry Tracking
 <input
 type="checkbox"
 checked={itemForm.expiryTracking}
 onChange={(event) =>
 setItemForm((current) => ({
 ...current,
 expiryTracking: event.target.checked,
 }))
 }
 />
 </label>
 </div>
 </div>
 <ModalActions
 saving={saving}
 disabled={!canSubmitItem}
 onCancel={() => {
 setItemModal(false);
 resetItemForm(itemForm.section);
 }}
 onSave={() => void createItem()}
 saveLabel={itemEditingId ? "Update Item" : "Save Item"}
/>
 </Modal>)}
 {stockModal && (<Modal
 title="Record Stock Action"
 subtitle="Purchase, consumption, wastage, adjustment or return with audit history."
 onClose={() => setStockModal(false)}
 hasUnsavedChanges={stockFormDirty}
 canSave={canSaveStockAction}
 onSaveShortcut={() => void createStockAction()}
 >
 <div className="grid gap-4 py-5 md:grid-cols-2">
 <SelectField
 label="Item"
 value={stockForm.itemId}
 onChange={(itemId) =>
 setStockForm((current) => ({ ...current, itemId }))
 }
 >
 <option value="">Select item</option>
 {items
 .filter((item) => !item.isTrashed)
 .map((item) => (<option key={item.id} value={item.id}>
 {item.name} - {formatQty(getAvailableStock(item))} {item.unit}
 </option>))}
 </SelectField>
 <SelectField
 label="Action"
 value={stockForm.actionType}
 onChange={(actionType) =>
 setStockForm((current) => ({
 ...current,
 actionType: actionType as StockActionType,
                  reasonId: "",
                  note: "",
                }))
 }
 >
 {stockActions.map((action) => (<option key={action.value} value={action.value}>
 {action.label}
 </option>))}
 </SelectField>
 {stockForm.actionType === "ADJUSTMENT" ? (<Field
 label="Final Stock"
 type="number"
 value={stockForm.finalStock}
 onChange={(finalStock) =>
 setStockForm((current) => ({ ...current, finalStock }))
 }
 />) : (<Field
 label="Quantity"
 type="number"
 value={stockForm.quantity}
 onChange={(quantity) =>
 setStockForm((current) => ({ ...current, quantity }))
 }
 />)}
 <Field
 label="Unit Cost"
 type="number"
 value={stockForm.unitCost}
 onChange={(unitCost) =>
 setStockForm((current) => ({ ...current, unitCost }))
 }
 />
 <Field
 label="Batch No"
 value={stockForm.batchNo}
 onChange={(batchNo) =>
 setStockForm((current) => ({ ...current, batchNo }))
 }
 placeholder="Optional"
 />
 <Field
 label="Expiry Date"
 type="date"
 value={stockForm.expiryDate}
 onChange={(expiryDate) =>
 setStockForm((current) => ({ ...current, expiryDate }))
 }
 />
 <SelectField
              label="Reason"
              value={stockForm.reasonId}
              onChange={(reasonId) =>
                setStockForm((current) => ({
                  ...current,
                  reasonId,
                  note:
                    reasonId === STOCK_ACTION_OTHER_REASON_VALUE
                      ? current.note
                      : "",
                }))
              }
            >
              {stockActionReasonOptions.map((reason) => (
                <option key={reason.id} value={reason.id}>
                  {reason.name}
                </option>
              ))}
              <option value={STOCK_ACTION_OTHER_REASON_VALUE}>Other</option>
            </SelectField>
 <Field
 label="Note"
 value={stockForm.note}
 onChange={(note) =>
 setStockForm((current) => ({ ...current, note }))
 }
 placeholder={stockActionUsesOtherReason ? "Write custom reason..." : "Optional action note"}
 />
 {selectedStockItem && (
<div className="md:col-span-2 rounded-xl border border-violet-200 bg-violet-50/80 p-4 text-sm font-black text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
<div>
Available stock: {formatQty(getAvailableStock(selectedStockItem))}{" "}
{selectedStockItem.unit}
</div>
<p className="mt-1 text-xs font-bold text-violet-600/70 dark:text-violet-200/65">
{getStockMetaLine(selectedStockItem)}
</p>
</div>
)}
 </div>
 <ModalActions
 saving={saving}
 disabled={!canSaveStockAction}
 onCancel={() => setStockModal(false)}
 onSave={() => void createStockAction()}
 saveLabel="Record Action"
 />
 </Modal>)}
 {setupModal && (<SectionSetupModal
 section={setupModal}
 categories={categories}
 itemTypes={itemTypes}
 locations={locations}
 reasons={reasons}
 units={effectiveInventoryUnits}
 saving={saving}
 onCreateSetup={createSetupRecord}
 onUpdateSetup={updateSetupRecord}
 onEnsureDefaults={ensureDefaults}
 onSectionChange={(nextSection) => setSetupModal(nextSection)}
 onClose={() => setSetupModal(null)}
 />)}
 
 {movementCorrectionModal ? (<MovementCorrectionModal
 movement={movementCorrectionModal}
 reasons={reasons}
 quantity={movementCorrectionQuantity}
 setQuantity={setMovementCorrectionQuantity}
 reasonId={movementCorrectionReasonId}
 setReasonId={setMovementCorrectionReasonId}
 note={movementCorrectionNote}
 setNote={setMovementCorrectionNote}
 errorMessage={movementCorrectionError}
 saving={saving}
 onCancel={() => {
 setMovementCorrectionModal(null);
 setMovementCorrectionQuantity("");
 setMovementCorrectionReasonId("");
 setMovementCorrectionNote("");
 setMovementCorrectionError("");
 }}
 onConfirm={() => void confirmMovementCorrection()}
 />) : null}
 {removeItemModal ? (<RemoveInventoryItemModal
 item={removeItemModal}
 reasons={reasons}
 mode={removeItemMode}
 setMode={setRemoveItemMode}
 quantity={removeItemQuantity}
 setQuantity={setRemoveItemQuantity}
 reasonId={removeItemReasonId}
 setReasonId={setRemoveItemReasonId}
 note={removeItemNote}
 setNote={setRemoveItemNote}
 errorMessage={removeItemError}
 saving={saving}
 onCancel={() => {
 setRemoveItemModal(null);
 setRemoveItemQuantity("");
 setRemoveItemReasonId("");
 setRemoveItemNote("");
 setRemoveItemError("");
 setRemoveItemMode("TRASH_ONLY");
 }}
 onConfirm={() => void confirmRemoveItem()}
 />) : null}
{recipeModal && (<RecipeMappingEditorModal
 menuItems={menuItems}
 items={items.filter((item) => !item.isTrashed && item.isActive)}
 units={effectiveInventoryUnits}
 form={recipeForm}
 rows={recipeDraftRows}
 saving={saving}
 canSave={canSaveRecipeMapping}
 isEditMode={Boolean(recipeEditingMenuItemId)}
 onClose={closeRecipeMappingModal}
 onSave={() => void createRecipeMapping()}
 onMenuChange={changeRecipeMappingMenu}
 onUpdateRow={updateRecipeDraftRow}
 onAddRow={addRecipeDraftRow}
 onRemoveRow={removeRecipeDraftRow}
 />)}
 </main>);
}
function RecipeInlineSearchSelect({
 label,
 value,
 placeholder,
 options,
 onChange,
 compact = false,
}: {
 label?: string;
 value: string;
 placeholder: string;
 options: Array<{
 value: string;
 label: string;
 meta?: string;
 }>;
 onChange: (value: string) => void;
 compact?: boolean;
}) {
 const [open, setOpen] = useState(false);
 const [query, setQuery] = useState("");
 const selected = options.find((option) => option.value === value);
 const filteredOptions = options.filter((option) => {
 const keyword = query.trim().toLowerCase();
 if (!keyword) return true;
 return (
 option.label.toLowerCase().includes(keyword) ||
 option.meta?.toLowerCase().includes(keyword)
 );
 });
 return (
 <div className="relative" data-recipe-inline-select="true">
 {label ? (
 <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
 {label}
 </p>
 ) : null}
 <button
 type="button"
 onClick={() => setOpen((current) => !current)}
 className={[
 "flex w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-black outline-none transition",
 compact ? "h-10" : "h-10",
 open
 ? "border-violet-400/45 bg-white/[0.075] ring-2 ring-violet-500/10"
 : "border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.07]",
 ].join(" ")}
 >
 <span className={selected?.value ? "truncate text-white" : "truncate text-slate-500"}>
 {selected?.label || placeholder}
 </span>
 <ChevronDown
 className={[
 "h-4 w-4 shrink-0 text-slate-500 transition",
 open ? "rotate-180 text-violet-300" : "",
 ].join(" ")}
 />
 </button>
 {open ? (
 <div className="absolute left-0 top-[calc(100%+8px)] z-[2147483647] w-full min-w-[320px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#12131b] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
 <div className="border-b border-white/[0.08] p-2">
 <div className="flex h-10 items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 px-3">
 <Search className="h-4 w-4 text-slate-500" />
 <input
 autoFocus
 value={query}
 onChange={(event) => setQuery(event.target.value)}
 placeholder="Search..."
 className="h-full min-w-0 flex-1 bg-transparent text-sm font-bold text-white outline-none placeholder:text-slate-500"
 />
 </div>
 </div>
 <div className="max-h-64 overflow-y-auto p-2">
 {filteredOptions.length === 0 ? (
 <div className="px-3 py-4 text-center text-xs font-black text-slate-500">
 No result found
 </div>
 ) : (
 filteredOptions.map((option) => {
 const active = option.value === value;
 return (
 <button
 key={option.value || "__empty"}
 type="button"
 onClick={() => {
 onChange(option.value);
 setOpen(false);
 setQuery("");
 }}
 className={[
 "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition",
 active
 ? "bg-violet-600 text-white"
 : "text-slate-300 hover:bg-white/[0.06]",
 ].join(" ")}
 >
 <span className="min-w-0">
 <span className="block truncate text-sm font-black">
 {option.label}
 </span>
 {option.meta ? (
 <span
 className={[
 "mt-0.5 block truncate text-[11px] font-bold",
 active ? "text-violet-100" : "text-slate-500",
 ].join(" ")}
 >
 {option.meta}
 </span>
 ) : null}
 </span>
 {active ? <Check className="h-4 w-4 shrink-0" /> : null}
 </button>
 );
 })
 )}
 </div>
 </div>
 ) : null}
 </div>
 );
}
function RecipeReadOnlyUnit({
 unit,
}: {
 unit: string;
}) {
 return (
 <div className="flex h-10 items-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-sm font-black text-slate-200">
 {unit || "kg"}
 </div>
 );
}
function RecipeMetricCard({
 label,
 value,
}: {
 label: string;
 value: string;
}) {
 return (
 <div className="flex h-11 flex-col justify-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3">
 <p className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
 {label}
 </p>
 <p className="mt-0.5 text-sm font-black text-white">
 {value}
 </p>
 </div>
 );
}
function RecipeMappingEditorModal({
 menuItems,
 items,
 units,
 form,
 rows,
 saving,
 canSave,
 isEditMode,
 onClose,
 onSave,
 onMenuChange,
 onUpdateRow,
 onAddRow,
 onRemoveRow,
}: {
 menuItems: RecipeMenuItem[];
 items: InventoryItem[];
 units: InventoryUnit[];
 form: RecipeFormState;
 rows: RecipeIngredientDraftRow[];
 saving: boolean;
 canSave: boolean;
 isEditMode: boolean;
 onClose: () => void;
 onSave: () => void;
 onMenuChange: (menuItemId: string) => void;
 onUpdateRow: (clientId: string, patch: Partial<RecipeIngredientDraftRow>) => void;
 onAddRow: () => void;
 onRemoveRow: (clientId: string) => void;
}) {
 const selectedMenuItem = menuItems.find((item) => item.id === form.menuItemId);
 const activeItems = items.filter((item) => item.isActive && !item.isTrashed);
 const menuOptions = menuItems
 .filter((item) => item.isAvailable !== false && item.showInPOS !== false)
 .map((item) => ({
 value: item.id,
 label: item.name,
 meta: (item.category?.name || "Menu") + " · Rs. " + toNumber(item.price),
 }));
 const ingredientOptions = activeItems.map((item) => ({
 value: item.id,
 label: item.name,
 meta:
 item.section +
 " · Available " +
 formatQty(getAvailableStock(item)) +
 " " +
 item.unit +
 (getReservedStock(item) > 0
  ? " · Reserved " + formatQty(getReservedStock(item)) + " " + item.unit
  : "") +
 " · Cost " +
 formatMoney(item.costPrice) +
 " / " +
 item.unit,
 }));
 const totalCost = rows.reduce((sum, row) => {
 const inventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 const qty = Number(row.quantity || 0);
 const waste = Number(row.wastePercent || 0);
 const cost = Number(inventoryItem?.costPrice || 0);
 return sum + qty * (1 + waste / 100) * cost;
 }, 0);
 const sellingPrice = Number(selectedMenuItem?.price || 0);
 const margin = sellingPrice - totalCost;
 const marginPercent = sellingPrice > 0 ? (margin / sellingPrice) * 100 : 0;
 const [recipeSaveConfirmOpen, setRecipeSaveConfirmOpen] = useState(false);
 const [recipeExitConfirmOpen, setRecipeExitConfirmOpen] = useState(false);
 const recipeCurrentSnapshot = useMemo(
 () =>
 JSON.stringify({
 menuItemId: form.menuItemId,
 rows: rows.map((row) => ({
 id: row.id || "",
 inventoryItemId: row.inventoryItemId,
 quantity: row.quantity,
 unit: row.unit,
 wastePercent: row.wastePercent,
 })),
 }),
 [form.menuItemId, rows],
 );
 const recipeInitialSnapshotRef = useRef<string | null>(null);
 useEffect(() => {
 if (recipeInitialSnapshotRef.current === null) {
 recipeInitialSnapshotRef.current = recipeCurrentSnapshot;
 }
 }, [recipeCurrentSnapshot]);
 const recipeHasUnsavedChanges =
 recipeInitialSnapshotRef.current !== null &&
 recipeInitialSnapshotRef.current !== recipeCurrentSnapshot;
 const handleRecipeRequestClose = useCallback(() => {
 if (recipeHasUnsavedChanges) {
 setRecipeExitConfirmOpen(true);
 return;
 }
 onClose();
 }, [onClose, recipeHasUnsavedChanges]);
 const handleRecipeConfirmSave = useCallback(() => {
 setRecipeSaveConfirmOpen(false);
 void onSave();
 }, [onSave]);
 const handleRecipeSaveAndClose = useCallback(() => {
 setRecipeExitConfirmOpen(false);
 void onSave();
 }, [onSave]);
 const handleRecipeDiscardAndClose = useCallback(() => {
 setRecipeExitConfirmOpen(false);
 onClose();
 }, [onClose]);
 useEffect(() => {
 function handleRecipeEscape(event: KeyboardEvent) {
 if (event.key !== "Escape") return;
 event.preventDefault();
 event.stopPropagation();
 if (recipeSaveConfirmOpen) {
 setRecipeSaveConfirmOpen(false);
 return;
 }
 if (recipeExitConfirmOpen) {
 setRecipeExitConfirmOpen(false);
 return;
 }
 handleRecipeRequestClose();
 }
 window.addEventListener("keydown", handleRecipeEscape, true);
 return () => {
 window.removeEventListener("keydown", handleRecipeEscape, true);
 };
 }, [handleRecipeRequestClose, recipeExitConfirmOpen, recipeSaveConfirmOpen]);
 if (typeof document === "undefined") return null;
 return createPortal(
 <div className="fixed inset-0 z-[2147483647] bg-[#050509]/90 p-3 backdrop-blur-xl">
 <div
 className="flex h-full min-h-0 flex-col overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#090a10] shadow-[0_40px_140px_rgba(0,0,0,0.82)]"
 onPointerDown={(event) => {
 const target = event.target as HTMLElement | null;
 if (target?.closest("[data-recipe-inline-select='true']")) return;
 }}
 >
 <header className="shrink-0 border-b border-white/[0.08] bg-[#101119]/95 px-5 py-4">
 <div className="flex items-start justify-between gap-4">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-purple-300">
 Recipe Control
 </p>
 <h2 className="mt-1 text-xl font-black text-white">
 {isEditMode ? "Edit Recipe Mapping" : "Add Recipe Mapping"}
 </h2>
 <p className="mt-1 text-sm font-semibold text-slate-400">
 Map one menu item with all raw ingredients deducted after POS billing.
 </p>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 <button
 type="button"
 onClick={handleRecipeRequestClose}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={() => setRecipeSaveConfirmOpen(true)}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : isEditMode ? "Update Mapping" : "Save Mapping"}
 </button>
 <button
 type="button"
 onClick={handleRecipeRequestClose}
 className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400 transition hover:border-rose-400/30 hover:bg-rose-500/10 hover:text-rose-300"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 </div>
 <div className="mt-4 grid items-end gap-3 xl:grid-cols-[minmax(330px,430px)_minmax(520px,1fr)_auto]">
 <RecipeInlineSearchSelect
 label="Menu Item"
 value={form.menuItemId}
 placeholder="Select menu item"
 options={[{ value: "", label: "Select menu item" }, ...menuOptions]}
 onChange={onMenuChange}
 />
 <div className="grid grid-cols-4 gap-2">
 <RecipeMetricCard label="Selling" value={formatMoney(sellingPrice)} />
 <RecipeMetricCard label="Raw Cost" value={formatMoney(totalCost)} />
 <RecipeMetricCard label="Margin" value={formatMoney(margin)} />
 <RecipeMetricCard label="Margin %" value={marginPercent.toFixed(1) + "%"} />
 </div>
 <button
 type="button"
 onClick={onAddRow}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-400/25 bg-violet-500/20 px-4 text-xs font-black text-violet-100 transition hover:bg-violet-500/28"
 >
 <Plus className="h-4 w-4" />
 Add Ingredient
 </button>
 </div>
 </header>
 <main className="min-h-0 flex-1 overflow-auto p-4">
 <div className="relative overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]">
 <div className="grid grid-cols-[52px_minmax(480px,1fr)_120px_96px_105px_125px_64px] gap-3 border-b border-white/[0.08] bg-white/[0.04] px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">
 <div>#</div>
 <div>Ingredient</div>
 <div>Qty / Sale</div>
 <div>Unit</div>
 <div>Waste %</div>
 <div>Line Cost</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-white/[0.07]">
 {rows.map((row, index) => {
 const selectedInventoryItem = activeItems.find((item) => item.id === row.inventoryItemId);
 const qty = Number(row.quantity || 0);
 const waste = Number(row.wastePercent || 0);
 const unitCost = Number(selectedInventoryItem?.costPrice || 0);
 const lineCost = qty * (1 + waste / 100) * unitCost;
 return (
 <div
 key={row.clientId}
 className="grid grid-cols-[52px_minmax(480px,1fr)_120px_96px_105px_125px_64px] items-start gap-3 px-4 py-2.5 transition hover:bg-white/[0.035]"
 >
 <div className="grid h-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-xs font-black text-slate-300">
 {index + 1}
 </div>
 <div className="min-w-0">
 <RecipeInlineSearchSelect
 value={row.inventoryItemId}
 placeholder="Select raw inventory item"
 compact
 options={[{ value: "", label: "Select raw inventory item" }, ...ingredientOptions]}
 onChange={(inventoryItemId) => {
 const item = activeItems.find((current) => current.id === inventoryItemId);
 onUpdateRow(row.clientId, {
 inventoryItemId,
 unit: item?.unit || "kg",
 });
 }}
 />
 {selectedInventoryItem ? (
 <p className="mt-1 truncate text-[11px] font-bold text-slate-500">
 Stock {formatQty(selectedInventoryItem.currentStock)} {selectedInventoryItem.unit} · Cost {formatMoney(selectedInventoryItem.costPrice)} / {selectedInventoryItem.unit}
 </p>
 ) : null}
 </div>
 <input
 type="number"
 value={row.quantity}
 onChange={(event) => onUpdateRow(row.clientId, { quantity: event.target.value })}
 placeholder="0.25"
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"
 />
 <RecipeReadOnlyUnit unit={selectedInventoryItem?.unit || row.unit || "kg"} />
 <input
 type="number"
 value={row.wastePercent}
 onChange={(event) => onUpdateRow(row.clientId, { wastePercent: event.target.value })}
 placeholder="0"
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"
 />
 <div className="flex h-10 items-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3">
 <p className="text-sm font-black text-white">{formatMoney(lineCost)}</p>
 </div>
 <button
 type="button"
 onClick={() => onRemoveRow(row.clientId)}
 className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-400/20 bg-rose-500/10 text-rose-200 transition hover:bg-rose-500/15"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </div>
 );
 })}
 </div>
 </div>
 </main>
 </div>
 {recipeSaveConfirmOpen ? (
 <div className="fixed inset-0 z-[2147483647] grid place-items-center bg-black/55 p-4 backdrop-blur-sm">
 <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#12131b] p-5 shadow-[0_24px_90px_rgba(0,0,0,0.7)]">
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-violet-300">
 Confirm Recipe Mapping
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 {isEditMode ? "Update this recipe mapping?" : "Save this recipe mapping?"}
 </h3>
 <p className="mt-2 text-sm font-semibold leading-6 text-slate-400">
 This will save the selected menu item and all mapped raw ingredients used for POS stock deduction.
 </p>
 <div className="mt-5 flex justify-end gap-2">
 <button
 type="button"
 onClick={() => setRecipeSaveConfirmOpen(false)}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={handleRecipeConfirmSave}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : isEditMode ? "Yes, Update" : "Yes, Save"}
 </button>
 </div>
 </div>
 </div>
 ) : null}
 {recipeExitConfirmOpen ? (
 <div className="fixed inset-0 z-[2147483647] grid place-items-center bg-black/55 p-4 backdrop-blur-sm">
 <div className="w-full max-w-lg rounded-2xl border border-white/[0.08] bg-[#12131b] p-5 shadow-[0_24px_90px_rgba(0,0,0,0.7)]">
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-300">
 Unsaved Recipe Changes
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 You have unfinished recipe mapping changes
 </h3>
 <p className="mt-2 text-sm font-semibold leading-6 text-slate-400">
 Save your changes, discard them, or cancel to continue editing.
 </p>
 <div className="mt-5 grid gap-2 sm:grid-cols-3">
 <button
 type="button"
 onClick={() => setRecipeExitConfirmOpen(false)}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 onClick={handleRecipeDiscardAndClose}
 className="h-10 rounded-xl border border-rose-400/20 bg-rose-500/10 px-4 text-sm font-black text-rose-200 transition hover:bg-rose-500/15"
 >
 Discard
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={handleRecipeSaveAndClose}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-4 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : "Save"}
 </button>
 </div>
 </div>
 </div>
 ) : null}
 </div>,
 document.body,
 );
}
function getInventoryViewMeta(view: InventoryView) {
 const meta: Partial<Record<
 InventoryView,
 {
 eyebrow: string;
 title: string;
 subtitle: string;
 }
 >> = {
 Overview: {
 eyebrow: "Inventory Control",
 title: "Overview",
 subtitle: "Live stock position, value, low stock and expiry alerts.",
 },
 Items: {
 eyebrow: "Item Master",
 title: "Inventory Items",
 subtitle: "Manage Kitchen and Bar raw stock items.",
 },
 "Kitchen Stock": {
 eyebrow: "Kitchen Inventory",
 title: "Kitchen Stock",
 subtitle: "Manage raw food materials, kitchen categories, locations and stock levels.",
 },
 "Bar Stock": {
 eyebrow: "Bar Inventory",
 title: "Bar Stock",
 subtitle: "Manage beverage, hookah, mixer and bar storage stock.",
 },
 "Low Stock": {
 eyebrow: "Restock Control",
 title: "Low Stock",
 subtitle: "Review stock that needs restock, expiry attention or immediate action.",
 },
 "Supplier Overview": {
 eyebrow: "Supplier Overview",
 title: "Supplier Overview",
 subtitle: "View supplier-stock relationships only. Payments stay in Ledger.",
 },
 "Stock Actions": {
 eyebrow: "Stock Operations",
 title: "Stock Actions",
 subtitle: "Record purchases, wastage, consumption, returns and stock adjustments.",
 },
 Batches: {
 eyebrow: "Batch Tracking",
 title: "Stock Batches",
 subtitle: "Track batch numbers, remaining stock, supplier source and expiry dates.",
 },
 Movements: {
 eyebrow: "Audit Trail",
 title: "Stock Movements",
 subtitle: "View every stock increase, decrease and adjustment with before-after history.",
 },
 Alerts: {
 eyebrow: "Inventory Alerts",
 title: "Alerts",
 subtitle: "Review low stock, out-of-stock and near-expiry inventory warnings.",
 },
 "Recipe Mapping": {
 eyebrow: "Recipe Control",
 title: "Recipe Mapping",
 subtitle: "Connect POS menu items with raw inventory ingredients for auto stock deduction.",
 },
 Setup: {
 eyebrow: "Inventory Setup",
 title: "Setup",
 subtitle: "Configure categories, item types, locations and stock action reasons.",
 },
 Settings: {
 eyebrow: "Inventory Settings",
 title: "Settings",
 subtitle: "Manage default stock structure, reasons and system-level inventory settings.",
 },
 "Smart Suggestions": {
 eyebrow: "Inventory Intelligence",
 title: "Smart Suggestions",
 subtitle: "Review stock improvement ideas, reorder hints and inventory decision support.",
 },
 Trash: {
 eyebrow: "Deleted Records",
 title: "Trash",
 subtitle: "Restore soft-deleted inventory items when needed.",
 },
 };
 return (meta[view] ?? {
 eyebrow: "Inventory",
 title: view,
 subtitle: "Manage inventory workspace.",
 });
}function HeaderBar({
 view,
 loading,
 saving,
 onEnsureDefaults,
 onRefresh,
 onSupplier,
 onStockAction,
 onAddItem,
 onSetupSection,
}: {
 view: InventoryView;
 loading: boolean;
 saving: boolean;
 onEnsureDefaults: () => void;
 onRefresh: () => void;
 onSupplier: () => void;
 onStockAction: () => void;
 onAddItem: () => void;
 onSetupSection: (section: "Kitchen" | "Bar") => void;
}) {
 const meta = getInventoryViewMeta(view);
 const isKitchenStock = view === "Kitchen Stock";
 const isBarStock = view === "Bar Stock";
 const isOverview = view === "Overview";
 const isItems = view === "Items";
 const isLowStock = view === "Low Stock" || view === "Alerts";
 const isRecipeMapping = view === "Recipe Mapping";
 const isSupplierOverview = view === "Supplier Overview";
 const isStockActions = view === "Stock Actions";
 const isMovements = view === "Movements";
 const isTrash = view === "Trash";
 const isSettings = view === "Settings" || view === "Setup";
 const isSmartSuggestions = view === "Smart Suggestions";
 const canAddItem = isOverview || isItems || isKitchenStock || isBarStock;
 const canStockAction =
 isOverview || isItems || isKitchenStock || isBarStock || isLowStock || isStockActions;
 return (<section className="shrink-0 bg-transparent px-1 pt-1">
 <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
 <div>
 <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-purple-400">
 {meta.eyebrow}
 </p>
 <h2 className="mt-0 text-base font-bold leading-tight text-slate-950 dark:text-white">
 {meta.title}
 </h2>
 <p className="mt-0.5 max-w-2xl text-xs font-semibold text-slate-500 dark:text-slate-400">
 {meta.subtitle}
 </p>
 </div>
 <div className="flex shrink-0 items-center justify-end gap-2 whitespace-nowrap">
 {(isOverview || isSettings) && (<ActionButton
 onClick={onEnsureDefaults}
 disabled={saving}
 tone="sky"
 icon={saving ? Loader2 : ShieldCheck}
 label="Defaults"
 spin={saving}
 />)}
 {isSettings && (<>
 <ActionButton
 onClick={() => onSetupSection("Kitchen")}
 tone="violet"
 icon={SlidersHorizontal}
 label="Kitchen Setup"
 />
 <ActionButton
 onClick={() => onSetupSection("Bar")}
 tone="violet"
 icon={SlidersHorizontal}
 label="Bar Setup"
 />
 </>)}
 <ActionButton
 onClick={onRefresh}
 disabled={loading}
 tone="neutral"
 icon={RefreshCw}
 label="Refresh"
 spin={loading}
 />
 {isKitchenStock && (<ActionButton
 onClick={() => onSetupSection("Kitchen")}
 tone="violet"
 icon={SlidersHorizontal}
 label="Setup Kitchen"
 />)}
 {isBarStock && (<ActionButton
 onClick={() => onSetupSection("Bar")}
 tone="violet"
 icon={SlidersHorizontal}
 label="Setup Bar"
 />)}
 {isSupplierOverview && (<ActionButton
 onClick={onSupplier}
 tone="emerald"
 icon={Truck}
 label="Supplier Overview"
 />)}
 {canStockAction && (<ActionButton
 onClick={onStockAction}
 tone="emerald"
 icon={PackagePlus}
 label={isStockActions ? "New Action" : "Stock Action"}
 />)}
 {isRecipeMapping && (<ActionButton
 onClick={() => undefined}
 tone="violet"
 icon={ClipboardList}
 label="Recipe Mode"
 />)}
 {isMovements && (<ActionButton
 onClick={() => undefined}
 tone="sky"
 icon={History}
 label="Audit Trail"
 />)}
 {isSmartSuggestions && (<ActionButton
 onClick={() => undefined}
 tone="sky"
 icon={SlidersHorizontal}
 label="Insights"
 />)}
 {isTrash && (<ActionButton
 onClick={() => undefined}
 tone="neutral"
 icon={Trash2}
 label="Restore Mode"
 />)}
 {canAddItem && (<button
 type="button"
 onClick={onAddItem}
 className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-violet-400/20 bg-violet-500/15 px-3.5 text-[11.5px] font-bold text-white shadow-sm shadow-purple-500/20 transition hover:bg-violet-500/22"
 >
 <Plus className="h-3.5 w-3.5" />
 {isKitchenStock
 ? "Add Kitchen Item"
 : isBarStock
 ? "Add Bar Item"
 : "Add Item"}
 </button>)}
 </div>
 </div>
 </section>);
}function ActionButton({
 onClick,
 disabled,
 tone,
 icon: Icon,
 label,
 spin = false,
}: {
 onClick: () => void;
 disabled?: boolean;
 tone: "sky" | "neutral" | "emerald" | "violet";
 icon: ElementType;
 label: string;
 spin?: boolean;
}) {
 const toneClass =
 tone === "sky"
 ? "border-sky-500/25 bg-sky-500/10 text-sky-300"
 : tone === "emerald"
 ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
 : tone === "violet"
 ? "border-violet-500/25 bg-violet-500/10 text-violet-300"
 : "border-white/[0.08] bg-transparent text-slate-950 dark:text-white";
 return (<button
 type="button"
 onClick={onClick}
 disabled={disabled}
 className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-3 text-[11.5px] font-bold transition hover:bg-slate-50 dark:bg-white/[0.055] disabled:opacity-60 ${toneClass}`}
 >
 <Icon className={`h-3.5 w-3.5 ${spin ? "animate-spin" : ""}`} />
 {label}
 </button>);
}
function SectionMetrics({
 view,
 summary,
 items,
 suppliers,
 batches,
 movements,
 recipes,
 menuItems,
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
 categories,
 locations,
 reasons,
 activeKpiFilter,
 setActiveKpiFilter,
}: {
 view: InventoryView;
 summary: InventorySummary | null;
 items: InventoryItem[];
 suppliers: InventorySupplier[];
 batches: InventoryStockBatch[];
 movements: InventoryStockMovement[];
 recipes: InventoryRecipeIngredient[];
 menuItems: RecipeMenuItem[];
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
 categories: InventoryManagedSetting[];
 locations: InventoryManagedSetting[];
 reasons: InventoryManagedSetting[];
 activeKpiFilter: InventoryKpiFilter;
 setActiveKpiFilter: (value:
 | InventoryKpiFilter
 | ((previous: InventoryKpiFilter) => InventoryKpiFilter),) => void;
}) {
 const activeItems = items.filter((item) => !item.isTrashed && item.isActive);
 const trashedItems = items.filter((item) => item.isTrashed);

 const sectionCards: Partial<Record<
 InventoryView,
 Array<{
 id: InventoryKpiFilter;
 label: string;
 value: string | number;
 helper: string;
 tone?: "blue" | "default" | "emerald" | "amber" | "rose" | "purple";
 }>
 >> = {
 Overview: [
 {
 id: "TOTAL_ITEMS",
 label: "Total Items",
 value: summary?.totalItems ?? items.length,
 helper: `Active ${summary?.activeItems ?? activeItems.length}`,
 tone: "blue",
 },
 {
 id: "STOCK_VALUE",
 label: "Stock Value",
 value: formatMoney(summary?.stockValue ?? 0),
 helper: "Based on cost price",
 tone: "emerald",
 },
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.length,
 helper: "Needs attention",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.length,
 helper: "Blocked from use",
 tone: "rose",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.length,
 helper: "Within 30 days",
 tone: "purple",
 },
 ],

 Items: [
 {
 id: "ACTIVE_ITEMS",
 label: "Active Items",
 value: activeItems.length,
 helper: "Kitchen + Bar inventory",
 tone: "blue",
 },
 {
 id: "KITCHEN_ITEMS",
 label: "Kitchen",
 value: activeItems.filter((item) => item.section === "Kitchen").length,
 helper: "Food ingredients",
 tone: "emerald",
 },
 {
 id: "BAR_ITEMS",
 label: "Bar",
 value: activeItems.filter((item) => item.section === "Bar").length,
 helper: "Beverage and hookah stock",
 tone: "purple",
 },
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.length,
 helper: "Needs restock",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.length,
 helper: "Blocked from use",
 tone: "rose",
 },
 ],

 "Kitchen Stock": [
 {
 id: "KITCHEN_ITEMS",
 label: "Kitchen Items",
 value: activeItems.filter((item) => item.section === "Kitchen").length,
 helper: "Raw food materials",
 tone: "emerald",
 },
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.filter((item) => item.section === "Kitchen").length,
 helper: "Kitchen restock",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.filter((item) => item.section === "Kitchen").length,
 helper: "Unavailable kitchen items",
 tone: "rose",
 },
 {
 id: "STOCK_VALUE",
 label: "Kitchen Value",
 value: formatMoney(activeItems
 .filter((item) => item.section === "Kitchen")
 .reduce((sum, item) => sum + toNumber(item.currentStock) * toNumber(item.costPrice), 0),),
 helper: "Cost based stock value",
 tone: "blue",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.filter((batch) => batch.item?.section === "Kitchen").length,
 helper: "Kitchen expiry tracking",
 tone: "purple",
 },
 ],
 "Bar Stock": [
 {
 id: "BAR_ITEMS",
 label: "Bar Items",
 value: activeItems.filter((item) => item.section === "Bar").length,
 helper: "Beverage and hookah stock",
 tone: "purple",
 },
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.filter((item) => item.section === "Bar").length,
 helper: "Bar restock",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.filter((item) => item.section === "Bar").length,
 helper: "Unavailable bar items",
 tone: "rose",
 },
 {
 id: "STOCK_VALUE",
 label: "Bar Value",
 value: formatMoney(activeItems
 .filter((item) => item.section === "Bar")
 .reduce((sum, item) => sum + toNumber(item.currentStock) * toNumber(item.costPrice), 0),),
 helper: "Cost based stock value",
 tone: "blue",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.filter((batch) => batch.item?.section === "Bar").length,
 helper: "Bar expiry tracking",
 tone: "emerald",
 },
 ],
 "Low Stock": [
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.length,
 helper: "Need reorder",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.length,
 helper: "Unavailable items",
 tone: "rose",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.length,
 helper: "Near expiry stock",
 tone: "purple",
 },
 {
 id: "CRITICAL_ALERTS",
 label: "Critical",
 value: lowStockItems.length + outOfStockItems.length,
 helper: "Urgent issues",
 tone: "blue",
 },
 {
 id: "ALL",
 label: "Monitor",
 value: "Live",
 helper: "Stock monitoring active",
 tone: "default",
 },
 ],
 "Supplier Overview": [
 {
 id: "TOTAL_SUPPLIERS",
 label: "Total Suppliers",
 value: suppliers.length,
 helper: "All supplier records",
 tone: "blue",
 },
 {
 id: "ACTIVE_SUPPLIERS",
 label: "Active Suppliers",
 value: suppliers.filter((s) => s.isActive).length,
 helper: "Currently active",
 tone: "emerald",
 },
 {
 id: "LINKED_SUPPLIERS",
 label: "Linked",
 value: suppliers.filter((s) =>
 items.some((item) => item.supplierId === s.id && !item.isTrashed),).length,
 helper: "Linked with items",
 tone: "purple",
 },
 {
 id: "UNLINKED_SUPPLIERS",
 label: "Unlinked",
 value: suppliers.filter((s) => !items.some((item) => item.supplierId === s.id && !item.isTrashed),).length,
 helper: "Not used yet",
 tone: "amber",
 },
 {
 id: "ALL",
 label: "Reference",
 value: "Ledger safe",
 helper: "Payments stay in ledger",
 tone: "default",
 },
 ],

 "Stock Actions": [
 {
 id: "TOTAL_MOVEMENTS",
 label: "Movements",
 value: movements.length,
 helper: "Audit trail entries",
 tone: "blue",
 },
 {
 id: "STOCK_IN",
 label: "Stock In",
 value: movements.filter((m) =>
 ["PURCHASE", "OPENING_STOCK"].includes(m.actionType),).length,
 helper: "Incoming stock",
 tone: "emerald",
 },
 {
 id: "STOCK_OUT",
 label: "Stock Out",
 value: movements.filter((m) =>
 ["CONSUMPTION", "WASTAGE", "RETURN_TO_SUPPLIER"].includes(m.actionType),).length,
 helper: "Outgoing stock",
 tone: "rose",
 },
 {
 id: "ADJUSTMENTS",
 label: "Adjustments",
 value: movements.filter((m) => m.actionType === "ADJUSTMENT").length,
 helper: "Manual changes",
 tone: "purple",
 },
 {
 id: "ALL",
 label: "Coverage",
 value: "100%",
 helper: "Tracked in audit log",
 tone: "default",
 },
 ],

 Batches: [
 {
 id: "TOTAL_BATCHES",
 label: "Total Batches",
 value: batches.length,
 helper: "All batch entries",
 tone: "blue",
 },
 {
 id: "REMAINING_BATCHES",
 label: "Remaining Qty",
 value: formatQty(batches.reduce((sum, batch) => sum + Number(batch.quantityRemaining ?? 0), 0),),
 helper: "Remaining in batches",
 tone: "emerald",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.length,
 helper: "Batches expiring soon",
 tone: "amber",
 },
 {
 id: "EMPTY_BATCHES",
 label: "Empty Batches",
 value: batches.filter((b) => Number(b.quantityRemaining ?? 0) <= 0).length,
 helper: "Fully consumed",
 tone: "rose",
 },
 {
 id: "ALL",
 label: "Tracked",
 value: "Yes",
 helper: "Batch control enabled",
 tone: "default",
 },
 ],

 Movements: [
 {
 id: "TOTAL_MOVEMENTS",
 label: "Total Movements",
 value: movements.length,
 helper: "All stock activity",
 tone: "blue",
 },
 {
 id: "STOCK_IN",
 label: "Stock In",
 value: movements.filter((m) =>
 ["PURCHASE", "OPENING_STOCK"].includes(m.actionType),).length,
 helper: "Incoming stock",
 tone: "emerald",
 },
 {
 id: "STOCK_OUT",
 label: "Stock Out",
 value: movements.filter((m) =>
 ["CONSUMPTION", "WASTAGE", "RETURN_TO_SUPPLIER"].includes(m.actionType),).length,
 helper: "Outgoing stock",
 tone: "rose",
 },
 {
 id: "ADJUSTMENTS",
 label: "Adjustments",
 value: movements.filter((m) => m.actionType === "ADJUSTMENT").length,
 helper: "Correction entries",
 tone: "purple",
 },
 {
 id: "ALL",
 label: "Audit",
 value: "Live",
 helper: "Realtime movement trail",
 tone: "default",
 },
 ],

 Alerts: [
 {
 id: "LOW_STOCK",
 label: "Low Stock",
 value: lowStockItems.length,
 helper: "Need reorder",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Out of Stock",
 value: outOfStockItems.length,
 helper: "Unavailable items",
 tone: "rose",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Alerts",
 value: expiryAlerts.length,
 helper: "Expiring soon",
 tone: "purple",
 },
 {
 id: "CRITICAL_ALERTS",
 label: "Critical",
 value: lowStockItems.length + outOfStockItems.length,
 helper: "Urgent stock issues",
 tone: "blue",
 },
 {
 id: "ALL",
 label: "Monitor",
 value: "On",
 helper: "Alert system running",
 tone: "default",
 },
 ],

 "Recipe Mapping": [
 {
 id: "MAPPED_MENUS",
 label: "Mapped Menus",
 value: new Set(recipes.map((r) => r.menuItemId)).size,
 helper: "Menus with recipe links",
 tone: "blue",
 },
 {
 id: "TOTAL_ITEMS",
 label: "Ingredients",
 value: recipes.length,
 helper: "Mapped ingredient rows",
 tone: "emerald",
 },
 {
 id: "UNMAPPED_MENUS",
 label: "Unmapped Menus",
 value: Math.max(menuItems.length - new Set(recipes.map((r) => r.menuItemId)).size, 0),
 helper: "Need setup",
 tone: "rose",
 },
 {
 id: "ACTIVE_ITEMS",
 label: "Linked Stock",
 value: new Set(recipes.map((r) => r.inventoryItemId)).size,
 helper: "Inventory items used",
 tone: "purple",
 },
 {
 id: "ALL",
 label: "Auto Consume",
 value: "Ready",
 helper: "After billing flow",
 tone: "default",
 },
 ],

 Setup: [
 {
 id: "ALL",
 label: "Defaults",
 value: "Ready",
 helper: "Default setup enabled",
 tone: "blue",
 },
 {
 id: "ACTIVE_ITEMS",
 label: "Stock Structure",
 value: "Live",
 helper: "Categories and locations",
 tone: "emerald",
 },
 {
 id: "TOTAL_ITEMS",
 label: "Item Types",
 value: "Ready",
 helper: "Reusable item setup",
 tone: "purple",
 },
 {
 id: "TOTAL_MOVEMENTS",
 label: "Reasons",
 value: "Ready",
 helper: "Stock action reasons",
 tone: "amber",
 },
 {
 id: "TOTAL_SUPPLIERS",
 label: "Ledger Safe",
 value: "Yes",
 helper: "Supplier payments excluded",
 tone: "default",
 },
 ],
 Settings: [
 {
 id: "ALL",
 label: "Defaults",
 value: "Ready",
 helper: "Inventory defaults",
 tone: "blue",
 },
 {
 id: "ALL",
 label: "Categories",
 value: categories?.length ?? "Live",
 helper: "Kitchen and Bar groups",
 tone: "emerald",
 },
 {
 id: "ALL",
 label: "Locations",
 value: locations?.length ?? "Live",
 helper: "Store lives here",
 tone: "purple",
 },
 {
 id: "ALL",
 label: "Reasons",
 value: reasons?.length ?? "Live",
 helper: "Stock actions",
 tone: "amber",
 },
 {
 id: "ALL",
 label: "Ledger Safe",
 value: "Yes",
 helper: "Supplier payments excluded",
 tone: "default",
 },
 ],
 "Smart Suggestions": [
 {
 id: "LOW_STOCK",
 label: "Restock Ideas",
 value: lowStockItems.length,
 helper: "Based on low stock",
 tone: "amber",
 },
 {
 id: "OUT_OF_STOCK",
 label: "Urgent Items",
 value: outOfStockItems.length,
 helper: "Out of stock",
 tone: "rose",
 },
 {
 id: "EXPIRY_ALERTS",
 label: "Expiry Risk",
 value: expiryAlerts.length,
 helper: "Near expiry batches",
 tone: "purple",
 },
 {
 id: "UNMAPPED_MENUS",
 label: "Recipe Gaps",
 value: Math.max(menuItems.length - new Set(recipes.map((r) => r.menuItemId)).size, 0),
 helper: "Menu items not mapped",
 tone: "blue",
 },
 {
 id: "ALL",
 label: "AI Ready",
 value: "Next",
 helper: "Decision support",
 tone: "default",
 },
 ],
 Trash: [
 {
 id: "TRASHED_ITEMS",
 label: "Trashed Items",
 value: trashedItems.length,
 helper: "Soft deleted items",
 tone: "blue",
 },
 {
 id: "ACTIVE_ITEMS",
 label: "Active Items",
 value: activeItems.length,
 helper: "Still available",
 tone: "emerald",
 },
 {
 id: "TOTAL_ITEMS",
 label: "Total Records",
 value: items.length,
 helper: "Including trash",
 tone: "purple",
 },
 {
 id: "ALL",
 label: "Restore",
 value: "Available",
 helper: "Safe recover option",
 tone: "amber",
 },
 {
 id: "ALL",
 label: "Hard Delete",
 value: "Disabled",
 helper: "Protected by design",
 tone: "rose",
 },
 ],
 };

 return (<section className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-5">
 {(sectionCards[view] ?? sectionCards.Overview ?? []).map((card, index) => (<MetricCard
 key={`${view}-${card.label}-${index}`}
 label={card.label}
 value={card.value}
 helper={card.helper}
 tone={card.tone}
 active={activeKpiFilter === card.id}
 onClick={() =>
 setActiveKpiFilter((prev) => (prev === card.id ? "ALL" : card.id))
 }
 />))}
 </section>);
}
function MetricCard({
 label,
 value,
 helper,
 tone = "default",
 active = false,
 onClick,
}: {
 label: string;
 value: string | number;
 helper: string;
 tone?: "blue" | "default" | "emerald" | "amber" | "rose" | "purple";
 active?: boolean;
 onClick?: () => void;
}) {
 const normalizedLabel = label.toLowerCase();
 const Icon =
 normalizedLabel.includes("stock value")
 ? PackagePlus
 : normalizedLabel.includes("low") ||
 normalizedLabel.includes("critical") ||
 normalizedLabel.includes("alert")
 ? AlertTriangle
 : normalizedLabel.includes("out") ||
 normalizedLabel.includes("empty") ||
 normalizedLabel.includes("unlinked") ||
 normalizedLabel.includes("disabled")
 ? X
 : normalizedLabel.includes("supplier")
 ? Truck
 : normalizedLabel.includes("batch") ||
 normalizedLabel.includes("remaining")
 ? Warehouse
 : normalizedLabel.includes("movement") ||
 normalizedLabel.includes("audit") ||
 normalizedLabel.includes("stock in") ||
 normalizedLabel.includes("stock out") ||
 normalizedLabel.includes("adjust")
 ? History
 : normalizedLabel.includes("recipe") ||
 normalizedLabel.includes("mapped") ||
 normalizedLabel.includes("ingredient") ||
 normalizedLabel.includes("consume")
 ? ChefHat
 : normalizedLabel.includes("trash") ||
 normalizedLabel.includes("delete")
 ? Trash2
 : normalizedLabel.includes("active") ||
 normalizedLabel.includes("healthy") ||
 normalizedLabel.includes("ready") ||
 normalizedLabel.includes("tracked") ||
 normalizedLabel.includes("monitor")
 ? CheckCircle2
 : Boxes;
 const toneMap = {
 blue: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-blue-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-blue-400/35",
 activeCard:
 "border-blue-400/55 bg-blue-50/90 shadow-[0_14px_36px_rgba(59,130,246,0.10)] dark:border-blue-400/65 dark:bg-[rgba(37,99,235,0.16)] dark:shadow-[0_0_34px_rgba(37,99,235,0.12)]",
 icon: "border-blue-300/60 bg-blue-500/10 text-blue-600 dark:border-blue-400/35 dark:bg-blue-400/12 dark:text-blue-200",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-blue-800 dark:text-blue-100",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-blue-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-blue-700/80 dark:text-blue-100/70",
 },
 default: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-slate-300/80 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-white/20",
 activeCard:
 "border-slate-300 bg-slate-100/90 shadow-[0_14px_36px_rgba(100,116,139,0.08)] dark:border-white/16 dark:bg-white/[0.08] dark:shadow-none",
 icon: "border-slate-300/70 bg-slate-500/10 text-slate-600 dark:border-white/15 dark:bg-white/8 dark:text-white/75",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-slate-700 dark:text-white/85",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-slate-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-slate-600 dark:text-white/65",
 },
 emerald: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-emerald-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-emerald-400/35",
 activeCard:
 "border-emerald-400/55 bg-emerald-50/90 shadow-[0_14px_36px_rgba(16,185,129,0.10)] dark:border-emerald-400/65 dark:bg-[rgba(16,185,129,0.16)] dark:shadow-[0_0_34px_rgba(16,185,129,0.11)]",
 icon: "border-emerald-300/60 bg-emerald-500/10 text-emerald-600 dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-200",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-emerald-800 dark:text-emerald-100",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-emerald-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-emerald-700/80 dark:text-emerald-100/70",
 },
 amber: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-amber-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-amber-400/35",
 activeCard:
 "border-amber-400/55 bg-amber-50/90 shadow-[0_14px_36px_rgba(245,158,11,0.10)] dark:border-amber-400/65 dark:bg-[rgba(245,158,11,0.16)] dark:shadow-[0_0_34px_rgba(245,158,11,0.11)]",
 icon: "border-amber-300/60 bg-amber-500/10 text-amber-600 dark:border-amber-400/35 dark:bg-amber-400/12 dark:text-amber-200",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-amber-800 dark:text-amber-100",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-amber-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-amber-700/80 dark:text-amber-100/70",
 },
 rose: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-rose-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-rose-400/35",
 activeCard:
 "border-rose-400/55 bg-rose-50/90 shadow-[0_14px_36px_rgba(244,63,94,0.10)] dark:border-rose-400/65 dark:bg-[rgba(244,63,94,0.16)] dark:shadow-[0_0_34px_rgba(244,63,94,0.11)]",
 icon: "border-rose-300/60 bg-rose-500/10 text-rose-600 dark:border-rose-400/35 dark:bg-rose-400/12 dark:text-rose-200",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-rose-800 dark:text-rose-100",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-rose-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-rose-700/80 dark:text-rose-100/70",
 },
 purple: {
 inactiveCard:
 "border-slate-200/80 bg-white/90 hover:border-purple-300/60 dark:border-white/10 dark:bg-[#0b0f19] dark:hover:border-purple-400/35",
 activeCard:
 "border-purple-400/55 bg-purple-50/90 shadow-[0_14px_36px_rgba(139,92,246,0.10)] dark:border-purple-400/65 dark:bg-[rgba(168,85,247,0.16)] dark:shadow-[0_0_34px_rgba(168,85,247,0.11)]",
 icon: "border-purple-300/60 bg-purple-500/10 text-purple-600 dark:border-purple-400/35 dark:bg-purple-400/12 dark:text-purple-200",
 labelInactive: "text-slate-500 dark:text-white/48",
 labelActive: "text-purple-800 dark:text-purple-100",
 valueInactive: "text-slate-950 dark:text-white",
 valueActive: "text-purple-950 dark:text-white",
 helperInactive: "text-slate-500 dark:text-white/42",
 helperActive: "text-purple-700/80 dark:text-purple-100/70",
 },
 } as const;
 const current = toneMap[tone];
 return (<button
 type="button"
 onClick={onClick}
 className={[
 "group relative overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200",
 "min-h-[104px] shadow-none hover:-translate-y-0.5",
 active ? current.activeCard : current.inactiveCard,
 ].join(" ")}
 >
 <div className="flex h-full min-h-[72px] flex-col justify-between gap-3">
 <div className="flex items-start justify-between gap-3">
 <div
 className={[
 "grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition-transform duration-200 group-hover:scale-[1.03]",
 current.icon,
 ].join(" ")}
 >
 <Icon className="h-5 w-5" />
 </div>
 <p
 className={[
 "min-w-0 max-w-[62%] truncate text-right text-[21px] font-black leading-none tracking-[-0.04em]",
 active ? current.valueActive : current.valueInactive,
 ].join(" ")}
 title={String(value)}
 >
 {value}
 </p>
 </div>
 <div className="min-w-0">
 <p
 className={[
 "truncate text-[10.5px] font-black uppercase leading-none tracking-[0.22em]",
 active ? current.labelActive : current.labelInactive,
 ].join(" ")}
 title={label}
 >
 {label}
 </p>
 <p
 className={[
 "mt-2 line-clamp-1 text-[11px] font-semibold leading-4",
 active ? current.helperActive : current.helperInactive,
 ].join(" ")}
 title={helper}
 >
 {helper}
 </p>
 </div>
 </div>
 </button>);
}function SearchAndFilters({
 view,
 search,
 setSearch,
 section,
 setSection,
 onAddRecipeMapping,
 onSetupSection,
 onStockAction,
}: {
 view: InventoryView;
 search: string;
 setSearch: (value: string) => void;
 section: InventorySection | "All";
 setSection: (value: InventorySection | "All") => void;
 onAddRecipeMapping: () => void;
 onSetupSection: (section: "Kitchen" | "Bar") => void;
 onStockAction: () => void;
}) {
 const isRecipeMapping = view === "Recipe Mapping";
 const isStockActions = view === "Stock Actions";
 const isKitchenStock = view === "Kitchen Stock";
 const isBarStock = view === "Bar Stock";
 const showSectionTabs =
 view === "Overview" ||
 view === "Items" ||
 view === "Low Stock" ||
 view === "Alerts";
 const placeholder =
 isKitchenStock
 ? "Search kitchen item, category, supplier or stock..."
 : isBarStock
 ? "Search bar item, beverage, hookah, supplier or stock..."
 : view === "Low Stock"
 ? "Search low stock, out of stock or expiring item..."
 : view === "Supplier Overview"
 ? "Search supplier, phone, email or linked stock..."
 : view === "Stock Actions"
 ? "Search item for stock action..."
 : view === "Movements"
 ? "Search movement, item, action type or note..."
 : view === "Recipe Mapping"
 ? "Search mapped menu item or ingredient..."
 : view === "Smart Suggestions"
 ? "Search inventory suggestions..."
 : view === "Trash"
 ? "Search removed stock items..."
 : "Search item, supplier, batch or movement...";
 return (<div className="flex shrink-0 flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
 <div className="relative min-w-0 flex-1">
 <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
 <input
 value={search}
 onChange={(event) => setSearch(event.target.value)}
 placeholder={placeholder}
 className="h-10 w-full rounded-xl border border-slate-200 bg-white px-4 pl-11 text-sm font-medium text-slate-900 shadow-sm shadow-slate-200/60 outline-none transition placeholder:text-slate-400 focus:border-purple-400 dark:border-white/[0.08] dark:bg-white/[0.055] dark:text-white dark:placeholder:text-slate-500 dark:shadow-none"
 />
 </div>
 {isKitchenStock || isBarStock ? (<button
 type="button"
 onClick={() => onSetupSection(isKitchenStock ? "Kitchen" : "Bar")}
 className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-200/60 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.055] dark:text-white dark:shadow-none dark:hover:bg-white/[0.08]"
 >
 <SlidersHorizontal className="h-4 w-4" />
 Setup {isKitchenStock ? "Kitchen" : "Bar"}
 </button>) : isRecipeMapping ? (<button
 type="button"
 onClick={onAddRecipeMapping}
 className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-5 text-sm font-black text-white shadow-sm shadow-violet-300/40 transition hover:border-violet-400 hover:bg-violet-700 active:scale-[0.99] dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:bg-violet-500/22"
 >
 <Plus className="h-4 w-4" />
 Add Mapping
 </button>) : isStockActions ? (<button
 type="button"
 onClick={onStockAction}
 className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-gradient-to-r from-violet-600 to-indigo-600 px-5 text-sm font-black text-white shadow-sm shadow-violet-300/35 transition hover:border-violet-400 hover:from-violet-700 hover:to-indigo-700 active:scale-[0.99] dark:border-violet-400/20 dark:bg-violet-500/15 dark:from-violet-500/20 dark:to-indigo-500/20 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:from-violet-500/28 dark:hover:to-indigo-500/28"
 >
 <PackagePlus className="h-4 w-4" />
 New Stock Action
 </button>) : showSectionTabs ? (<div className="flex gap-2 overflow-x-auto">
 {sections.map((item) => (<button
 key={item}
 type="button"
 onClick={() => setSection(item)}
 className={`h-9 shrink-0 rounded-xl border px-4 text-xs font-semibold transition ${
 section === item
 ? "border-blue-500/30 bg-blue-600 text-white shadow-[0_10px_28px_rgba(37,99,235,0.22)] dark:border-blue-400/30 dark:bg-blue-500 dark:text-white"
 : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:text-slate-400 dark:hover:bg-white/[0.055] dark:hover:text-white"
 }`}
 >
 {item}
 </button>))}
 </div>) : null}
 </div>);
}function EmptyState({
 title,
 description,
 icon: Icon = Boxes,
}: {
 title: string;
 description: string;
 icon?: ElementType;
}) {
 return (<div className="grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-white/[0.08] bg-transparent p-6 text-center">
 <div>
 <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-purple-500/20 bg-purple-500/10 text-purple-300">
 <Icon className="h-5 w-5" />
 </div>
 <h3 className="mt-4 text-base font-bold text-slate-950 dark:text-white">{title}</h3>
 <p className="mx-auto mt-2 max-w-md text-sm font-semibold leading-6 text-slate-500 dark:text-slate-400">
 {description}
 </p>
 </div>
 </div>);
}
function ItemsTable({
 items,
 trashMode = false,
 onStock,
 onEdit,
 onTrash,
 onRestore,
}: {
 items: InventoryItem[];
 trashMode?: boolean;
 onStock?: (item: InventoryItem) => void;
 onEdit?: (item: InventoryItem) => void;
 onTrash?: (id: string) => void;
 onRestore?: (id: string) => void;
}) {
 if (items.length === 0) {
 return (<EmptyState
 title={trashMode ? "Trash is empty" : "No items found"}
 description={
 trashMode
 ? "Soft-deleted inventory items will appear here."
 : "Create inventory items to start stock tracking."
 }
 />);
 }
 return (<div className="h-full min-h-0 overflow-auto pr-1 [scrollbar-width:thin]">
 <table className="w-full min-w-[900px] border-separate border-spacing-y-1.5">
 <thead>
 <tr className="text-left text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 <th className="px-3 py-2">Item</th>
 <th className="px-3 py-2">Section</th>
 <th className="px-3 py-2">Stock</th>
 <th className="px-3 py-2">Cost</th>
 <th className="px-3 py-2">Supplier</th>
 <th className="px-3 py-2">Status</th>
 <th className="px-3 py-2 text-right">Action</th>
 </tr>
 </thead>
 <tbody>
 {items.map((item) => {
 const status = stockStatus(item);
 return (<tr key={item.id}>
 <td className="rounded-l-xl border-y border-l border-white/[0.08] bg-transparent px-3 py-2">
 <p className="text-sm font-semibold text-slate-950 dark:text-white">{item.name}</p>
 <p className="mt-0.5 line-clamp-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 {item.description || "No description"}
 </p>
 </td>
 <td className="border-y border-white/[0.08] bg-transparent px-3 py-2">
 <span className="rounded-full border border-purple-500/20 bg-purple-500/10 px-3 py-1 text-[11px] font-bold text-purple-200">
 {item.section}
 </span>
 </td>
 <td className="border-y border-white/[0.08] bg-transparent px-3 py-2">
 <p className="text-sm font-semibold text-slate-950 dark:text-white">
 {formatQty(getAvailableStock(item))} {item.unit}
 </p>
 <p className="mt-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 Low: {formatQty(item.lowStockLimit)}
 </p>
 </td>
 <td className="border-y border-white/[0.08] bg-transparent px-3 py-2">
 <p className="text-sm font-semibold text-slate-950 dark:text-white">
 {formatMoney(item.costPrice)}
 </p>
 <p className="mt-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 Value:{" "}
 {formatMoney(toNumber(item.currentStock) * toNumber(item.costPrice),)}
 </p>
 </td>
 <td className="border-y border-white/[0.08] bg-transparent px-3 py-2">
 <p className="text-sm font-semibold text-slate-950 dark:text-white">
 {item.supplier?.name || "-"}
 </p>
 </td>
 <td className="border-y border-white/[0.08] bg-transparent px-3 py-2">
 <span
 className={`rounded-full border px-3 py-1 text-[11px] font-bold ${status.className}`}
 >
 {status.label}
 </span>
 </td>
 <td className="rounded-r-xl border-y border-r border-white/[0.08] bg-transparent px-3 py-2">
 <div className="flex justify-end gap-2">
 {!trashMode && (<>
 <button
 type="button"
 title="Edit item"
 onClick={() => onEdit?.(item)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-violet-500/20 bg-violet-500/10 text-violet-300 transition hover:bg-violet-500/15"
 >
 <Pencil className="h-4 w-4" />
 </button>

 <button
 type="button"
 title="Stock action"
 onClick={() => onStock?.(item)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300 transition hover:bg-emerald-500/15"
 >
 <PackagePlus className="h-4 w-4" />
 </button>

 <button
 type="button"
 title="Remove item"
 onClick={() => onTrash?.(item.id)}
 className="grid h-9 w-9 place-items-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-300 transition hover:bg-rose-500/15"
 >
 <Trash2 className="h-4 w-4" />
 </button>
 </>)}
 {trashMode && (<button
 type="button"
 onClick={() => onRestore?.(item.id)}
 className="inline-flex h-9 items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300"
 >
 <ArchiveRestore className="h-4 w-4" />
 Restore
 </button>)}
 </div>
 </td>
 </tr>);
 })}
 </tbody>
 </table>
 </div>);
}
function SectionSetupModal({
 section,
 categories,
 itemTypes,
 locations,
 reasons,
 units,
 saving,
 onCreateSetup,
 onUpdateSetup,
 onEnsureDefaults,
 onSectionChange,
 onClose,
}: {
 section: "Kitchen" | "Bar";
 categories: InventoryManagedSetting[];
 itemTypes: InventoryManagedSetting[];
 locations: InventoryManagedSetting[];
 reasons: InventoryManagedSetting[];
 units: InventoryUnit[];
 saving: boolean;
 onCreateSetup: (tab: "Categories" | "Types" | "Locations" | "Units" | "Reasons",
 payload: Record<string, unknown>,) => Promise<void>;
 onUpdateSetup: (tab: "Categories" | "Types" | "Locations" | "Units" | "Reasons",
 id: string,
 payload: Record<string, unknown>,) => Promise<void>;
 onEnsureDefaults: () => Promise<void>;
 onSectionChange: (section: "Kitchen" | "Bar") => void;
 onClose: () => void;
}) {
 type SetupTab = "Categories" | "Types" | "Locations" | "Units" | "Reasons";
 type SetupRecord = {
 id: string;
 name: string;
 value?: string;
 description?: string | null;
 meta: string;
 section?: string | null;
 actionType?: string | null;
 active: boolean;
 };
 const [tab, setTab] = useState<SetupTab>("Categories");
 const [editingRecord, setEditingRecord] = useState<SetupRecord | null>(null);
 const [panelMode, setPanelMode] = useState<"create" | "view" | "edit">("create");
 const [setupSearch, setSetupSearch] = useState("");
 const [setupStatusFilter, setSetupStatusFilter] = useState<"All" | "Active" | "Inactive">("All");
 const [form, setForm] = useState<{
 name: string;
 value: string;
 description: string;
 section: "Kitchen" | "Bar" | "Store" | "General";
 actionType: string;
 }>({
 name: "",
 value: "",
 description: "",
 section,
 actionType: "PURCHASE",
 });
 useEffect(() => {
 const handleKeyDown = (event: KeyboardEvent) => {
 if (event.key !== "Escape") return;
      event.preventDefault();
      if (hasInventoryDropdownOpen()) {
        closeInventoryDropdownsOnly();
        return;
      }
      onClose();
 };
 window.addEventListener("keydown", handleKeyDown);
 return () => {
 window.removeEventListener("keydown", handleKeyDown);
 };
 }, [onClose]);
 useEffect(() => {
 setEditingRecord(null);
 setPanelMode("create");
 setSetupSearch("");
 setSetupStatusFilter("All");
 setForm({
 name: "",
 value: "",
 description: "",
 section,
 actionType: "PURCHASE",
 });
 }, [section]);
 const visibleCategories = categories.filter((item) => item.section === section);
 const visibleLocations = locations.filter((item) =>
 item.section === section ||
 item.section === "Store" ||
 item.section === "General" ||
 !item.section,);
 const visibleUnits = units.filter((unit) => unit.isActive || unit.isActive === false,);
 const tabItems = [
 {
 label: "Categories" as const,
 count: visibleCategories.length,
 icon: ClipboardList,
 description: `${section} stock groups`,
 },
 {
 label: "Types" as const,
 count: itemTypes.length,
 icon: Boxes,
 description: "Reusable item types",
 },
 {
 label: "Locations" as const,
 count: visibleLocations.length,
 icon: Warehouse,
 description: "Storage places",
 },
 {
 label: "Units" as const,
 count: visibleUnits.length,
 icon: SlidersHorizontal,
 description: "Measurement units",
 },
 {
 label: "Reasons" as const,
 count: reasons.length,
 icon: ShieldCheck,
 description: "Stock action reasons",
 },
 ];
 const records: SetupRecord[] =
 tab === "Categories"
 ? visibleCategories.map((item) => ({
 id: item.id,
 name: item.name,
 value: "",
 description: item.description || `${section} category`,
 meta: item.section || section,
 section: item.section || section,
 actionType: null,
 active: item.isActive,
 }))
 : tab === "Types"
 ? itemTypes.map((item) => ({
 id: item.id,
 name: item.name,
 value: "",
 description: item.description || "Shared item type",
 meta: "Shared",
 section: null,
 actionType: null,
 active: item.isActive,
 }))
 : tab === "Locations"
 ? visibleLocations.map((item) => ({
 id: item.id,
 name: item.name,
 value: "",
 description: item.description || "Storage location",
 meta: item.section || "Shared",
 section: item.section || section,
 actionType: null,
 active: item.isActive,
 }))
 : tab === "Units"
 ? visibleUnits.map((item) => ({
 id: item.id || item.value,
 name: item.name,
 value: item.value,
 description: item.description || item.value,
 meta: item.section || "Shared",
 section: item.section || null,
 actionType: null,
 active: item.isActive,
 }))
 : reasons.map((item) => ({
 id: item.id,
 name: item.name,
 value: "",
 description:
 item.description || item.actionType || "Stock action reason",
 meta: item.actionType || "Shared",
 section: null,
 actionType: item.actionType || "PURCHASE",
 active: item.isActive,
 }));
 const activeCount = records.filter((record) => record.active).length;
 const inactiveCount = records.length - activeCount;
 const filteredRecords = records.filter((record) => {
 const keyword = setupSearch.trim().toLowerCase();
 const matchesSearch =
 !keyword ||
 record.name.toLowerCase().includes(keyword) ||
 record.meta.toLowerCase().includes(keyword) ||
 record.value?.toLowerCase().includes(keyword) ||
 record.description?.toLowerCase().includes(keyword);
 const matchesStatus =
 setupStatusFilter === "All" ||
 (setupStatusFilter === "Active" && record.active) ||
 (setupStatusFilter === "Inactive" && !record.active);
 return matchesSearch && matchesStatus;
 });
 const singularLabel =
 tab === "Categories"
 ? "Category"
 : tab === "Types"
 ? "Type"
 : tab === "Locations"
 ? "Location"
 : tab === "Units"
 ? "Unit"
 : "Reason";
 const addTitle = editingRecord
 ? `Edit ${section} ${singularLabel}`
 : `Add ${section} ${singularLabel}`;
 const canSave =
 form.name.trim().length > 0 &&
 (tab !== "Units" || form.value.trim().length > 0) &&
 (tab !== "Reasons" || form.actionType.trim().length > 0);
 const resetForm = (nextTab: SetupTab = tab) => {
 setEditingRecord(null);
 setPanelMode("create");
 setForm({
 name: "",
 value: "",
 description: "",
 section,
 actionType: nextTab === "Reasons" ? "PURCHASE" : "PURCHASE",
 });
 };
 const startEdit = (record: SetupRecord) => {
 setEditingRecord(record);
 setPanelMode("view");
 setForm({
 name: record.name || "",
 value: record.value || "",
 description: record.description || "",
 section:
 (record.section as "Kitchen" | "Bar" | "Store" | "General") ||
 section,
 actionType: record.actionType || "PURCHASE",
 });
 };
 const submitSetup = async () => {
 if (!canSave || saving) return;
 const payload: Record<string, unknown> = {
 name: form.name.trim(),
 description: form.description.trim() || undefined,
 isActive: true,
 };
 if (tab === "Categories") {
 payload.section = section;
 }
 if (tab === "Locations") {
 payload.section = form.section;
 }
 if (tab === "Units") {
 payload.value = form.value.trim().toLowerCase();
 payload.section = form.section;
 }
 if (tab === "Reasons") {
 payload.actionType = form.actionType;
 }
 if (editingRecord) {
 await onUpdateSetup(tab, editingRecord.id, payload);
 } else {
 await onCreateSetup(tab, payload);
 }
 resetForm(tab);
 };
 const toggleRecordStatus = async (record: SetupRecord) => {
 await onUpdateSetup(tab, record.id, { isActive: !record.active });
 if (editingRecord?.id === record.id) {
 setEditingRecord((current) =>
 current ? { ...current, active: !record.active } : current,);
 }
 };
 const selectedTab = tabItems.find((item) => item.label === tab);
 const SelectedIcon = selectedTab?.icon || SlidersHorizontal;
 return (<div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-3 backdrop-blur-xl">
 <div className="grid h-[94vh] min-h-[720px] w-full max-w-[1540px] overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-2xl shadow-slate-300/40 dark:border-white/[0.08] dark:bg-[#070a11] dark:shadow-black/60 lg:grid-cols-[minmax(0,1fr)_420px]">
 <main className="flex min-w-0 min-h-0 flex-col overflow-hidden">
 <header className="flex shrink-0 items-center justify-between gap-5 border-b border-slate-200 px-5 py-3 dark:border-white/[0.08]">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-blue-500 dark:text-blue-300">
 Inventory Setup
 </p>
 <h2 className="mt-0.5 text-xl font-black tracking-[-0.04em] text-slate-950 dark:text-white">
 {section} Setup
 </h2>
 <p className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-white/45">
 Manage categories, reusable item types, storage locations, units and stock action reasons.
 </p>
 </div>
 <div className="flex shrink-0 items-center gap-2">
 <div
 className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-slate-100 p-1 shadow-sm shadow-slate-200/70 backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.035] dark:shadow-inner dark:shadow-black/20"
 aria-label="Switch setup section"
 >
 {(["Kitchen", "Bar"] as const).map((nextSection) => {
 const active = nextSection === section;
 return (
 <button
 key={nextSection}
 type="button"
 onClick={() => {
 if (active || saving) return;
 setEditingRecord(null);
 setPanelMode("create");
 setForm({
 name: "",
 value: "",
 description: "",
 section: nextSection,
 actionType: "PURCHASE",
 });
 onSectionChange(nextSection);
 }}
 disabled={saving}
 className={`h-8 rounded-lg px-3 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-50 ${
 active
 ? "border border-violet-300 bg-white text-violet-700 shadow-sm shadow-violet-200/70 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-100 dark:shadow-blue-500/10"
 : "text-slate-500 hover:bg-white hover:text-slate-900 dark:text-white/45 dark:hover:bg-white/[0.06] dark:hover:text-white/75"
 }`}
 >
 {nextSection}
 </button>
 );
 })}
 </div>
 <button
 type="button"
 onClick={() => resetForm(tab)}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-4 text-xs font-black text-white shadow-sm shadow-violet-300/40 transition hover:border-violet-400 hover:bg-violet-700 active:scale-[0.98] dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:bg-violet-500/22"
 >
 <Plus className="h-4 w-4" />
 Add {singularLabel}
 </button>
 <button
 type="button"
 onClick={() => void onEnsureDefaults()}
 disabled={saving}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-xs font-black text-white/70 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-60"
 >
 {saving ? (<Loader2 className="h-4 w-4 animate-spin" />) : (<ShieldCheck className="h-4 w-4" />)}
 Defaults
 </button>
 <button
 type="button"
 onClick={onClose}
 className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.025] text-white/45 transition hover:border-rose-400/25 hover:bg-rose-500/10 hover:text-rose-200"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 </header>
 <div className="shrink-0 border-b border-slate-200 px-5 py-2.5 dark:border-white/[0.08]">
 <div className="grid gap-2 md:grid-cols-5">
 {tabItems.map((item) => {
 const Icon = item.icon;
 const active = tab === item.label;
 return (<button
 key={item.label}
 type="button"
 onClick={() => {
 setTab(item.label);
 resetForm(item.label);
 }}
 className={`rounded-2xl border px-3 py-2.5 text-left transition ${
 active
 ? "border-blue-400/40 bg-blue-500/10 text-blue-600 shadow-sm shadow-blue-500/10 dark:text-blue-200"
 : "border-slate-200 bg-white/70 text-slate-500 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.025] dark:text-white/45 dark:hover:bg-white/[0.04]"
 }`}
 >
 <div className="flex items-center justify-between gap-3">
 <span className="flex min-w-0 items-center gap-2">
 <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-current/15 bg-current/5">
 <Icon className="h-4 w-4" />
 </span>
 <span className="min-w-0 truncate text-xs font-black">
 {item.label}
 </span>
 </span>
 <span className="shrink-0 rounded-full border border-current/15 px-2 py-0.5 text-[11px] font-black">
 {item.count}
 </span>
 </div>
 <p className="mt-1.5 truncate text-[10px] font-bold opacity-70">
 {item.description}
 </p>
 </button>);
 })}
 </div>
 </div>
 <div className="min-h-0 flex-1 overflow-hidden">
 <section className="h-full min-h-0 overflow-y-auto px-5 py-4 [scrollbar-width:thin]">
 <div className="mb-3 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/65 p-3 dark:border-white/[0.07] dark:bg-white/[0.025] sm:flex-row sm:items-center sm:justify-between">
 <div className="flex items-center gap-3">
 <div className="grid h-10 w-10 place-items-center rounded-xl border border-blue-400/25 bg-blue-500/10 text-blue-500 dark:text-blue-200">
 <SelectedIcon className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-sm font-black text-slate-950 dark:text-white">
 {tab} Library
 </h3>
 <p className="text-xs font-semibold text-slate-500 dark:text-white/45">
 {activeCount} active - {inactiveCount} inactive 
 </p>
 </div>
 </div>
 <button
 type="button"
 onClick={() => resetForm(tab)}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-4 text-xs font-black text-white shadow-sm shadow-violet-300/40 transition hover:border-violet-400 hover:bg-violet-700 active:scale-[0.98] dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:bg-violet-500/22"
 >
 <Plus className="h-4 w-4" />
 Add {singularLabel}
 </button>
 </div>
 <div className="mb-3 grid gap-2 xl:grid-cols-[minmax(0,1fr)_auto]">
 <div className="relative">
 <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-white/30" />
 <input
 value={setupSearch}
 onChange={(event) => setSetupSearch(event.target.value)}
 placeholder={`Search ${tab.toLowerCase()} by name, section or description...`}
 className="h-10 w-full rounded-xl border border-slate-200 bg-white/80 pl-10 pr-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 transition focus:border-violet-400/60 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-white/25"
 />
 </div>
 <div className="flex gap-2 overflow-x-auto">
 {(["All", "Active", "Inactive"] as const).map((filter) => (
 <button
 key={filter}
 type="button"
 onClick={() => setSetupStatusFilter(filter)}
 className={`h-10 shrink-0 rounded-xl border px-3 text-xs font-black transition ${
 setupStatusFilter === filter
 ? "border-violet-300 bg-violet-600 text-white shadow-sm shadow-violet-300/30 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100"
 : "border-slate-200 bg-white/70 text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:border-white/[0.08] dark:bg-white/[0.025] dark:text-white/45 dark:hover:bg-white/[0.05] dark:hover:text-white"
 }`}
 >
 {filter}
 </button>
 ))}
 </div>
 </div>
 {records.length === 0 ? (<EmptyState
 title={`No ${tab.toLowerCase()} found`}
 description="Add your first setup record from the top or right panel."
 icon={SlidersHorizontal}
 />) : filteredRecords.length === 0 ? (<EmptyState
 title="No matching records"
 description="Try changing search text or status filter."
 icon={Search}
 />) : (<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/65 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="grid grid-cols-[minmax(220px,1.1fr)_120px_minmax(260px,1.3fr)_100px_220px] border-b border-slate-200 bg-slate-50/80 px-3 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-white/35">
 <span>Name</span>
 <span>Section</span>
 <span>Description</span>
 <span>Status</span>
 <span className="text-right">Actions</span>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
 {filteredRecords.map((record) => {
 const selected = editingRecord?.id === record.id;
 return (
 <div
 key={record.id}
 role="button"
 tabIndex={0}
 onClick={() => startEdit(record)}
 onKeyDown={(event) => {
 if (event.key === "Enter" || event.key === " ") {
 event.preventDefault();
 startEdit(record);
 }
 }}
 className={`grid cursor-pointer grid-cols-[minmax(220px,1.1fr)_120px_minmax(260px,1.3fr)_100px_220px] items-center gap-3 px-3 py-3 transition ${
 selected
 ? "bg-blue-500/10 dark:bg-blue-500/10"
 : "hover:bg-slate-50/90 dark:hover:bg-white/[0.035]"
 }`}
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {tab === "Units" ? `${record.name} (${record.value})` : record.name}
 </p>
 <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500 dark:text-white/35">
 {selected ? panelMode === "view" ? "Viewing" : "Editing" : "Click to view"}
 </p>
 </div>
 <div className="min-w-0">
 <span className="inline-flex max-w-full rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55">
 <span className="truncate">{record.meta}</span>
 </span>
 </div>
 <p className="line-clamp-1 min-w-0 text-sm font-semibold text-slate-500 dark:text-white/40">
 {record.description || "-"}
 </p>
 <div>
 <span
 className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${
 record.active
 ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
 : "border-rose-400/25 bg-rose-500/10 text-rose-600 dark:text-rose-300"
 }`}
 >
 {record.active ? "Active" : "Inactive"}
 </span>
 </div>
 <div className="flex justify-end gap-2">
 <button
 type="button"
 onClick={(event) => {
 event.stopPropagation();
 startEdit(record);
 }}
 className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-black text-slate-600 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/55 dark:hover:bg-white/[0.06]"
 >
 View
 </button>
 <button
 type="button"
 onClick={(event) => {
 event.stopPropagation();
 startEdit(record);
 setPanelMode("edit");
 }}
 className="h-9 rounded-xl border border-blue-400/20 bg-blue-500/10 px-3 text-xs font-black text-blue-600 transition hover:bg-blue-500/15 dark:text-blue-300"
 >
 Edit
 </button>
 <button
 type="button"
 onClick={(event) => {
 event.stopPropagation();
 void toggleRecordStatus(record);
 }}
 disabled={saving}
 className={`h-9 rounded-xl border px-3 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-45 ${
 record.active
 ? "border-rose-400/20 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 dark:text-rose-300"
 : "border-emerald-400/20 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-300"
 }`}
 >
 {record.active ? "Disable" : "Activate"}
 </button>
 </div>
 </div>
 );
 })}
 </div>
 </div>)}
 </section>
 </div>
 </main>
 <aside className="min-h-0 border-l border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-black/15">
 <div className="flex h-full min-h-0 flex-col rounded-3xl border border-slate-200 bg-white/80 p-4 shadow-sm shadow-slate-200/50 dark:border-white/[0.08] dark:bg-white/[0.035] dark:shadow-none">
 <div className="shrink-0">
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-purple-500 dark:text-purple-300">
 {tab}
 </p>
 <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
 {addTitle}
 </h3>
 <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-white/40">
 {editingRecord
 ? panelMode === "view"
 ? "Viewing selected setup record. Click Edit Record to make changes."
 : "Editing selected setup record."
 : "Create a new setup record for this section."}
 </p>
 <div className="mt-4 grid grid-cols-2 gap-2">
 <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-white/35">
 Mode
 </p>
 <p className="mt-1 text-sm font-black text-slate-950 dark:text-white">
 {editingRecord ? panelMode === "view" ? "Viewing" : "Editing" : "Creating"}
 </p>
 </div>
 <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-white/35">
 Status
 </p>
 <p
 className={`mt-1 text-sm font-black ${
 editingRecord?.active === false
 ? "text-rose-500 dark:text-rose-300"
 : "text-emerald-600 dark:text-emerald-300"
 }`}
 >
 {editingRecord
 ? editingRecord.active
 ? "Active"
 : "Inactive"
 : "New"}
 </p>
 </div>
 </div>
 {editingRecord ? (<div className="mt-3 rounded-2xl border border-blue-400/15 bg-blue-500/10 p-3">
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-500 dark:text-blue-300">
 Selected {singularLabel}
 </p>
 <p className="mt-1 truncate text-sm font-black text-slate-950 dark:text-white">
 {editingRecord.name}
 </p>
 <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-white/40">
 {editingRecord.meta}
 {editingRecord.value ? ` - ${editingRecord.value}` : ""}
 </p>
 </div>
 <span
 className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${
 editingRecord.active
 ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
 : "border-rose-400/25 bg-rose-500/10 text-rose-600 dark:text-rose-300"
 }`}
 >
 {editingRecord.active ? "Active" : "Inactive"}
 </span>
 </div>
 </div>) : null}
 </div>
 <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
 <label className="mt-4 block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Name
 </span>
 <input
 value={form.name}
 disabled={editingRecord ? panelMode === "view" : false}
 onChange={(event) =>
 setForm((current) => ({
 ...current,
 name: event.target.value,
 }))
 }
 placeholder={
 tab === "Units"
 ? "Kilogram, Bottle, Tray"
 : tab === "Reasons"
 ? "Wastage, Return, Adjustment"
 : "Name"
 }
 className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-purple-400/50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/25"
 />
 </label>
 {tab === "Units" ? (<label className="mt-3 block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Unit Value
 </span>
 <input
 value={form.value}
 disabled={editingRecord ? panelMode === "view" : false}
 onChange={(event) =>
 setForm((current) => ({
 ...current,
 value: event.target.value,
 }))
 }
 placeholder="kg, bottle, tray"
 className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-purple-400/50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/25"
 />
 </label>) : null}
 {tab === "Locations" || tab === "Units" ? (<div className="mt-3">
 <SelectField
 label="Section"
 value={form.section}
 onChange={(value) =>
 setForm((current) => ({
 ...current,
 section: value as "Kitchen" | "Bar" | "Store" | "General",
 }))
 }
 >
 <option value="Kitchen">Kitchen</option>
 <option value="Bar">Bar</option>
 {tab === "Locations" ? (
 <>
 <option value="Store">Store</option>
 <option value="General">General</option>
 </>
 ) : (
 <option value="General">General</option>
 )}
 </SelectField>
</div>) : null}
 {tab === "Reasons" ? (<div className="mt-3">
 <SelectField
 label="Action Type"
 value={form.actionType}
 onChange={(value) =>
 setForm((current) => ({
 ...current,
 actionType: value,
 }))
 }
 >
 <option value="OPENING_STOCK">Opening Stock</option>
 <option value="PURCHASE">Purchase</option>
 <option value="CONSUMPTION">Consumption</option>
 <option value="WASTAGE">Wastage</option>
 <option value="ADJUSTMENT">Adjustment</option>
 <option value="RETURN_TO_SUPPLIER">Return To Supplier</option>
 </SelectField>
</div>) : null}
 <label className="mt-3 block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Description
 </span>
 <textarea
 value={form.description}
 disabled={editingRecord ? panelMode === "view" : false}
 onChange={(event) =>
 setForm((current) => ({
 ...current,
 description: event.target.value,
 }))
 }
 placeholder="Optional description"
 className="mt-2 min-h-24 w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-purple-400/50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/25"
 />
 </label>
 </div>
 <div className="shrink-0 border-t border-slate-200 pt-3 dark:border-white/[0.08]">
 <button
 type="button"
 onClick={() => {
 if (editingRecord && panelMode === "view") {
 setPanelMode("edit");
 return;
 }
 void submitSetup();
 }}
 disabled={saving || (panelMode !== "view" && !canSave)}
 className="h-11 w-full rounded-xl border border-violet-300 bg-violet-600 text-sm font-black text-white shadow-sm shadow-violet-300/40 transition hover:border-violet-400 hover:bg-violet-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:border-violet-300/35 dark:hover:bg-violet-500/22"
 >
 {saving
 ? "Saving..."
 : editingRecord
 ? panelMode === "view"
 ? `Edit ${singularLabel}`
 : `Update ${singularLabel}`
 : `+ Add ${singularLabel}`}
 </button>
 {editingRecord && panelMode === "edit" ? (<>
 <button
 type="button"
 onClick={() => void toggleRecordStatus(editingRecord)}
 disabled={saving}
 className={`mt-3 h-10 w-full rounded-xl border text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-45 ${
 editingRecord.active
 ? "border-rose-400/20 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 dark:text-rose-300"
 : "border-emerald-400/20 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-300"
 }`}
 >
 {editingRecord.active ? "Disable Record" : "Activate Record"}
 </button>
 <button
 type="button"
 onClick={() => resetForm(tab)}
 disabled={saving}
 className="mt-3 h-10 w-full rounded-xl border border-slate-200 text-sm font-black text-slate-500 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:text-white/45 dark:hover:bg-white/[0.04]"
 >
 Cancel Edit
 </button>
 </>) : null}
 </div>
 </div>
 </aside>
 </div>
 </div>);
}function SmartSuggestionsContent({
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
 menuItems,
 recipes,
}: {
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
 menuItems: RecipeMenuItem[];
 recipes: InventoryRecipeIngredient[];
}) {
 const mappedMenuIds = new Set(recipes.map((recipe) => recipe.menuItemId));
 const unmappedCount = Math.max(menuItems.length - mappedMenuIds.size, 0);
 const suggestions = [
 {
 title: "Restock low inventory",
 description: `${lowStockItems.length} item(s) are below low stock limit.`,
 tone: "amber",
 },
 {
 title: "Resolve out-of-stock items",
 description: `${outOfStockItems.length} item(s) are currently unavailable.`,
 tone: "rose",
 },
 {
 title: "Review expiry risk",
 description: `${expiryAlerts.length} batch(es) are near expiry.`,
 tone: "purple",
 },
 {
 title: "Complete recipe mapping",
 description: `${unmappedCount} POS menu item(s) may still need raw stock mapping.`,
 tone: "blue",
 },
 ];
 return (<div className="grid gap-3 xl:grid-cols-2">
 {suggestions.map((item) => (<div
 key={item.title}
 className="rounded-2xl border border-slate-200 bg-white/70 p-5 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none"
 >
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-purple-400">
 Suggestion
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 {item.title}
 </h3>
 <p className="mt-2 text-sm font-semibold text-slate-500 dark:text-white/45">
 {item.description}
 </p>
 </div>))}
 </div>);
}function SetupContent({
 categories,
 itemTypes,
 locations,
 reasons,
 onEnsureDefaults,
 onSetupSection,
 saving,
}: {
 categories: InventoryManagedSetting[];
 itemTypes: InventoryManagedSetting[];
 locations: InventoryManagedSetting[];
 reasons: InventoryManagedSetting[];
 onEnsureDefaults: () => Promise<void>;
 onSetupSection: (section: "Kitchen" | "Bar") => void;
 saving: boolean;
}) {
 const setupGroups = [
 {
 title: "Categories",
 subtitle: "Kitchen and bar item grouping",
 icon: ClipboardList,
 items: categories,
 empty: "No categories found",
 },
 {
 title: "Item Types",
 subtitle: "Raw material, bottle, packet, ingredient types",
 icon: Boxes,
 items: itemTypes,
 empty: "No item types found",
 },
 {
 title: "Locations",
 subtitle: "Dry store, chillers, counters, shelves and general storage",
 icon: Warehouse,
 items: locations,
 empty: "No locations found",
 },
 {
 title: "Stock Reasons",
 subtitle: "Purchase, wastage, adjustment and return reasons",
 icon: SlidersHorizontal,
 items: reasons,
 empty: "No stock reasons found",
 },
 ];
 const sectionCards = sections
 .filter((sectionName) => sectionName !== "All")
 .map((sectionName) => {
 const sectionCategories = categories.filter((item) => item.section === sectionName,).length;
 const sectionLocations = locations.filter((item) => item.section === sectionName,).length;
 return {
 section: sectionName,
 categories: sectionCategories,
 locations: sectionLocations,
 };
 });
 return (<div className="space-y-3">
 <div className="rounded-[28px] border border-[var(--border)] bg-transparent p-4">
 <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
 <div>
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-purple-400">
 Inventory Setup
 </p>
 <h3 className="mt-1 text-xl font-black">Stock Structure</h3>
 <p className="mt-1 max-w-2xl text-sm font-semibold text-[var(--muted)]">
 Configure Kitchen/Bar categories, shared item types, storage locations and stock action reasons.
 Supplier payments stay in Ledger.
 </p>
 </div>
 <div className="flex flex-wrap gap-2">
 <button
 type="button"
 onClick={() => onSetupSection("Kitchen")}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-4 text-sm font-black text-violet-400 transition hover:bg-violet-500/15"
 >
 <SlidersHorizontal className="h-4 w-4" />
 Open Kitchen Setup
 </button>
 <button
 type="button"
 onClick={() => onSetupSection("Bar")}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-4 text-sm font-black text-violet-400 transition hover:bg-violet-500/15"
 >
 <SlidersHorizontal className="h-4 w-4" />
 Open Bar Setup
 </button>
 <button
 type="button"
 onClick={() => void onEnsureDefaults()}
 disabled={saving}
 className="inline-flex h-10 items-center justify-center gap-2 rounded-2xl border border-sky-500/25 bg-sky-500/10 px-4 text-sm font-black text-sky-400 transition hover:bg-sky-500/15 disabled:opacity-60"
 >
 {saving ? (<Loader2 className="h-4 w-4 animate-spin" />) : (<ShieldCheck className="h-4 w-4" />)}
 Ensure Defaults
 </button>
 </div>
 </div>
 </div>
 <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
 {sectionCards.map((card) => (<div
 key={card.section}
 className="rounded-[24px] border border-[var(--border)] bg-transparent p-4"
 >
 <div className="flex items-start justify-between gap-3">
 <div className="grid h-10 w-10 place-items-center rounded-2xl border border-purple-500/20 bg-purple-500/10 text-purple-300">
 <Warehouse className="h-5 w-5" />
 </div>
 <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-400">
 Active
 </span>
 </div>
 <h4 className="mt-4 text-lg font-black">{card.section} Setup</h4>
 <p className="mt-1 text-xs font-bold text-[var(--muted)]">
 {card.categories} categories - {card.locations} locations
 </p>
 </div>))}
 </section>
 <section className="grid gap-3 xl:grid-cols-2">
 {setupGroups.map((group) => {
 const Icon = group.icon;
 return (<div
 key={group.title}
 className="rounded-[28px] border border-[var(--border)] bg-transparent p-4"
 >
 <div className="flex items-start justify-between gap-3">
 <div>
 <div className="flex items-center gap-3">
 <div className="grid h-10 w-10 place-items-center rounded-2xl border border-slate-500/20 bg-white/[0.04] text-[var(--foreground)]">
 <Icon className="h-5 w-5" />
 </div>
 <div>
 <h4 className="text-base font-black">{group.title}</h4>
 <p className="text-xs font-bold text-[var(--muted)]">
 {group.subtitle}
 </p>
 </div>
 </div>
 </div>
 <span className="rounded-full border border-[var(--border)] px-3 py-1 text-[10px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
 {group.items.length}
 </span>
 </div>
 <div className="mt-4 grid gap-2">
 {group.items.length === 0 ? (<div className="rounded-2xl border border-dashed border-[var(--border)] p-4 text-sm font-bold text-[var(--muted)]">
 {group.empty}
 </div>) : (group.items.slice(0, 8).map((item) => (<div
 key={item.id}
 className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white/[0.025] px-3 py-2"
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-black">{item.name}</p>
 <p className="text-[11px] font-bold text-[var(--muted)]">
 {item.section || item.actionType || "Shared setup"}
 </p>
 </div>
 <span
 className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black ${
 item.isActive
 ? "border border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
 : "border border-slate-500/20 bg-slate-500/10 text-slate-400"
 }`}
 >
 {item.isActive ? "Active" : "Inactive"}
 </span>
 </div>)))}
 </div>
 {group.items.length > 8 ? (<p className="mt-3 text-xs font-bold text-[var(--muted)]">
 +{group.items.length - 8} more records
 </p>) : null}
 </div>);
 })}
 </section>
 </div>);
}
function SuppliersGrid({
 suppliers,
 items,
 batches,
 movements,
}: {
 suppliers: InventorySupplier[];
 items: InventoryItem[];
 batches: InventoryStockBatch[];
 movements: InventoryStockMovement[];
}) {
 if (suppliers.length === 0) {
 return (<EmptyState
 title="No supplier overview found"
 description="Suppliers should be created from Ledger. Inventory only shows supplier-stock relationship."
 />);
 }
 return (<div className="space-y-3">
 <div className="rounded-[28px] border border-[var(--border)] bg-transparent p-4">
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-emerald-400">
 Supplier Overview
 </p>
 <h3 className="mt-1 text-xl font-black">Supplier Stock Relationship</h3>
 <p className="mt-1 max-w-2xl text-sm font-semibold text-[var(--muted)]">
 Inventory shows which suppliers are connected to stock items, batches and movements.
 Supplier bills and payments should be handled from Ledger.
 </p>
 </div>
 <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
 {suppliers.map((supplier) => {
 const linkedItems = items.filter((item) => item.supplierId === supplier.id && !item.isTrashed,);
 const linkedBatches = batches.filter((batch) => batch.supplierId === supplier.id,);
 const lastMovement = movements.find((movement) => movement.item?.supplierId === supplier.id,);
 const stockValue = linkedItems.reduce((sum, item) =>
 sum + toNumber(item.currentStock) * toNumber(item.costPrice),
 0,);
 return (<div
 key={supplier.id}
 className="rounded-[24px] border border-[var(--border)] bg-transparent p-4"
 >
 <div className="flex items-start justify-between gap-3">
 <div className="min-w-0">
 <h3 className="truncate font-black">{supplier.name}</h3>
 <p className="mt-0.5 text-[11px] font-bold text-[var(--muted)]">
 {supplier.address || "No address"}
 </p>
 </div>
 <span className="shrink-0 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-black text-emerald-400">
 {supplier.isActive ? "Active" : "Inactive"}
 </span>
 </div>
 <div className="mt-4 grid grid-cols-3 gap-2">
 <div className="rounded-2xl border border-[var(--border)] bg-white/[0.025] p-3">
 <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
 Items
 </p>
 <p className="mt-2 text-lg font-black">{linkedItems.length}</p>
 </div>
 <div className="rounded-2xl border border-[var(--border)] bg-white/[0.025] p-3">
 <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
 Batches
 </p>
 <p className="mt-2 text-lg font-black">{linkedBatches.length}</p>
 </div>
 <div className="rounded-2xl border border-[var(--border)] bg-white/[0.025] p-3">
 <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[var(--muted)]">
 Value
 </p>
 <p className="mt-2 text-sm font-black">{formatMoney(stockValue)}</p>
 </div>
 </div>
 <div className="mt-4 space-y-2 text-sm font-bold text-[var(--muted)]">
 <p>Phone: {supplier.phone || "-"}</p>
 <p>Email: {supplier.email || "-"}</p>
 <p>
 Last movement:{" "}
 {lastMovement
 ? new Date(lastMovement.createdAt).toLocaleDateString()
 : "-"}
 </p>
 </div>
 </div>);
 })}
 </div>
 </div>);
}function MovementCorrectionModal({
 movement,
 reasons,
 quantity,
 setQuantity,
 reasonId,
 setReasonId,
 note,
 setNote,
 errorMessage,
 saving,
 onCancel,
 onConfirm,
}: {
 movement: InventoryStockMovement;
 reasons: InventoryManagedSetting[];
 quantity: string;
 setQuantity: (value: string) => void;
 reasonId: string;
 setReasonId: (value: string) => void;
 note: string;
 setNote: (value: string) => void;
 errorMessage?: string;
 saving: boolean;
 onCancel: () => void;
 onConfirm: () => void;
}) {
 const originalQuantity = Math.abs(toNumber(movement.quantity));
 const stockBefore = toNumber(movement.stockBefore);
 const stockAfter = toNumber(movement.stockAfter);
 const isAdjustment = movement.actionType === "ADJUSTMENT";
 const correctionAction: StockActionType =
 isAdjustment ? "ADJUSTMENT" : stockAfter < stockBefore ? "PURCHASE" : "WASTAGE";
 const matchingReasons = reasons.filter(
 (reason) =>
 reason.isActive &&
 (!reason.actionType || reason.actionType === correctionAction),
 );
 return createPortal(
 <div className="fixed inset-0 z-[2147483647] flex items-end justify-center bg-black/75 p-3 backdrop-blur-xl md:items-center">
 <section className="w-full max-w-xl rounded-[28px] border border-slate-200 bg-white p-5 shadow-[0_30px_120px_rgba(15,23,42,0.28)] dark:border-white/[0.08] dark:bg-[#111118] dark:shadow-[0_30px_120px_rgba(0,0,0,0.75)]">
 <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/[0.08]">
 <div>
 <p className="text-[10px] font-black uppercase tracking-[0.26em] text-violet-500 dark:text-violet-300">
 Movement Correction
 </p>
 <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
 Confirm stock correction
 </h3>
 <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-white/45">
 {movement.item?.name || "Item"} - {actionLabel(movement.actionType)}
 </p>
 </div>
 <button
 type="button"
 onClick={onCancel}
 disabled={saving}
 className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/50 dark:hover:bg-rose-500/10 dark:hover:text-rose-200"
 >
 <X className="h-5 w-5" />
 </button>
 </div>
 <div className="mt-4 grid gap-3">
 {errorMessage ? (
 <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-black text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200">
 {errorMessage}
 </div>
 ) : null}
 <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-black text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200">
 Correction reason is recommended. If no reason is available, write the reason in Note.
 </div>

 <div className="grid gap-3 rounded-2xl border border-violet-200 bg-violet-50/70 p-4 dark:border-violet-400/20 dark:bg-violet-500/10 sm:grid-cols-3">
 <Info label="Original Qty" value={formatQty(originalQuantity)} />
 <Info label="Before" value={formatQty(stockBefore)} />
 <Info label="After" value={formatQty(stockAfter)} />
 </div>
 <div className="grid gap-3 sm:grid-cols-2">
 {!isAdjustment ? (
 <label className="block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Correction Quantity
 </span>
 <input
 type="number"
 min="0"
 max={originalQuantity}
 value={quantity}
 onChange={(event) => setQuantity(event.target.value)}
 className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white"
 />
 <p className="mt-1 text-[11px] font-bold text-slate-500 dark:text-white/35">
 Max: {formatQty(originalQuantity)}
 </p>
 </label>
 ) : (
 <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 dark:border-amber-400/20 dark:bg-amber-500/10">
 <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-600 dark:text-amber-300">
 Adjustment Restore
 </p>
 <p className="mt-1 text-sm font-black text-slate-950 dark:text-white">
 Will restore final stock to {formatQty(stockBefore)}
 </p>
 </div>
 )}
 <SelectField
 label="Correction Reason"
 value={reasonId}
 onChange={setReasonId}
>
 <option value="">Select reason</option>
 {matchingReasons.map((reason) => (
 <option key={reason.id} value={reason.id}>
 {reason.name}
 </option>
 ))}
 <option value={CUSTOM_REASON_VALUE}>Custom reason - write in note</option>
</SelectField>
 </div>
 <label className="block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Note
 </span>
 <textarea
 value={note}
 onChange={(event) => setNote(event.target.value)}
 placeholder="Why are you correcting this movement?"
 className="mt-2 min-h-[90px] w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-3 text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30"
 />
 </label>
 </div>
 <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
 <button
 type="button"
 onClick={onCancel}
 disabled={saving}
 className="h-10 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 onClick={onConfirm}
 disabled={saving}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-violet-300 bg-violet-600 px-5 text-sm font-black text-white shadow-sm shadow-violet-300/30 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <History className="h-4 w-4" />}
 Confirm Correction
 </button>
 </div>
 </section>
 </div>,
 document.body,
 );
}

function PremiumCompactSelect({
 label,
 value,
 placeholder,
 options,
 onChange,
}: {
 label: string;
 value: string;
 placeholder: string;
 options: Array<{ value: string; label: string }>;
 onChange: (value: string) => void;
}) {
 const buttonRef = useRef<HTMLButtonElement | null>(null);
 const [open, setOpen] = useState(false);
 useEffect(() => {
   if (!open) return;
   registerInventoryDropdownOpen();
   return () => {
     unregisterInventoryDropdownOpen();
   };
 }, [open]);
 const [menuPosition, setMenuPosition] = useState({
   top: 0,
   left: 0,
   width: 0,
 });
 const selectedOption = options.find((option) => option.value === value);
 const updatePosition = useCallback(() => {
   const button = buttonRef.current;
   if (!button) return;
   const rect = button.getBoundingClientRect();
   setMenuPosition({
     top: rect.bottom + 6,
     left: rect.left,
     width: rect.width,
   });
 }, []);
 useEffect(() => {
   if (!open) return;
   updatePosition();
   function handlePointerDown(event: PointerEvent) {
     const target = event.target as HTMLElement | null;
     if (target?.closest("[data-premium-compact-select='true']")) return;
     setOpen(false);
   }
   function handleCloseDropdowns() {
     setOpen(false);
   }
   window.addEventListener("resize", updatePosition);
   window.addEventListener("scroll", updatePosition, true);
   window.addEventListener("pointerdown", handlePointerDown);
   window.addEventListener("softzeno-inventory-close-dropdowns", handleCloseDropdowns);
   return () => {
     window.removeEventListener("resize", updatePosition);
     window.removeEventListener("scroll", updatePosition, true);
     window.removeEventListener("pointerdown", handlePointerDown);
     window.removeEventListener("softzeno-inventory-close-dropdowns", handleCloseDropdowns);
   };
 }, [open, updatePosition]);
 return (
   <div className="block" data-premium-compact-select="true">
     <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
       {label}
     </span>
     <button
       ref={buttonRef}
       type="button"
       onClick={() => {
         updatePosition();
         setOpen((current) => !current);
       }}
       className={[
         "mt-2 flex h-10 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm font-black outline-none transition",
         open
           ? "border-violet-400 bg-white shadow-[0_0_0_3px_rgba(139,92,246,0.12)] dark:border-violet-400/60 dark:bg-white/[0.07]"
           : "border-slate-200 bg-white shadow-sm shadow-slate-200/40 hover:border-violet-300 dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-none dark:hover:border-violet-400/40",
       ].join(" ")}
     >
       <span
         className={
           selectedOption
             ? "truncate text-slate-950 dark:text-white"
             : "truncate text-slate-400 dark:text-white/35"
         }
       >
         {selectedOption?.label || placeholder}
       </span>
       <ChevronDown
         className={[
           "h-4 w-4 shrink-0 text-slate-400 transition dark:text-white/40",
           open ? "rotate-180" : "",
         ].join(" ")}
       />
     </button>
     {open && typeof document !== "undefined"
       ? createPortal(
           <div
             data-premium-compact-select="true"
             className="fixed z-[2147483647] overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_20px_60px_rgba(15,23,42,0.22)] dark:border-white/[0.08] dark:bg-[#111118] dark:shadow-[0_20px_70px_rgba(0,0,0,0.65)]"
             style={{
               top: menuPosition.top,
               left: menuPosition.left,
               width: menuPosition.width,
             }}
           >
             <button
               type="button"
               onClick={() => {
                 onChange("");
                 setOpen(false);
               }}
               className={[
                 "flex h-9 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-black transition",
                 !value
                   ? "bg-violet-600 text-white"
                   : "text-slate-500 hover:bg-slate-100 dark:text-white/45 dark:hover:bg-white/[0.06]",
               ].join(" ")}
             >
               <span>{placeholder}</span>
               {!value ? <Check className="h-4 w-4" /> : null}
             </button>
             {options.map((option) => {
               const selected = option.value === value;
               return (
                 <button
                   key={option.value}
                   type="button"
                   onClick={() => {
                     onChange(option.value);
                     setOpen(false);
                   }}
                   className={[
                     "mt-1 flex h-9 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-black transition",
                     selected
                       ? "bg-violet-600 text-white"
                       : "text-slate-700 hover:bg-slate-100 dark:text-white/70 dark:hover:bg-white/[0.06]",
                   ].join(" ")}
                 >
                   <span>{option.label}</span>
                   {selected ? <Check className="h-4 w-4" /> : null}
                 </button>
               );
             })}
           </div>,
           document.body,
         )
       : null}
   </div>
 );
}

function RemoveInventoryItemModal({
 item,
 mode,
 setMode,
 quantity,
 setQuantity,
 reasonId,
 setReasonId,
 note,
 setNote,
 errorMessage,
 saving,
 onCancel,
 onConfirm,
}: {
 item: InventoryItem;
 reasons: InventoryManagedSetting[];
 mode: "TRASH_ONLY" | "WASTAGE_AND_TRASH";
 setMode: (mode: "TRASH_ONLY" | "WASTAGE_AND_TRASH") => void;
 quantity: string;
 setQuantity: (value: string) => void;
 reasonId: string;
 setReasonId: (value: string) => void;
 note: string;
 setNote: (value: string) => void;
 errorMessage?: string;
 saving: boolean;
 onCancel: () => void;
 onConfirm: () => void;
}) {
 const currentStock = getAvailableStock(item);
 const hasStock = currentStock > 0;
 const isTrashOnly = mode === "TRASH_ONLY";
 const isOtherReason = reasonId === CUSTOM_REASON_VALUE;
 return createPortal(
 <div className="fixed inset-0 z-[2147483647] grid place-items-center overflow-hidden bg-slate-950/70 p-4 backdrop-blur-xl">
 <section className="w-full max-w-[600px] overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-[0_32px_110px_rgba(15,23,42,0.30)] dark:border-white/[0.08] dark:bg-[#0d1018] dark:shadow-[0_32px_110px_rgba(0,0,0,0.78)]">
 <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-white/[0.08]">
 <div className="min-w-0">
 <p className="text-[10px] font-black uppercase tracking-[0.28em] text-rose-500 dark:text-rose-300">
 Remove Stock
 </p>
 <h3 className="mt-1 text-xl font-black tracking-[-0.03em] text-slate-950 dark:text-white">
 Remove stock safely
 </h3>
 <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-white/45">
 Select quantity and reason before removing stock.
 </p>
 </div>
 <button
 type="button"
 onClick={onCancel}
 disabled={saving}
 className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/50 dark:hover:border-rose-400/25 dark:hover:bg-rose-500/10 dark:hover:text-rose-200"
 >
 <X className="h-5 w-5" />
 </button>
 </header>
 <div className="space-y-3 px-5 py-4">
 <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
 <div className="min-w-0">
 <p className="truncate text-base font-black text-slate-950 dark:text-white">
 {item.name}
 </p>
 <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-white/40">
Available stock
</p>
<p className="mt-1 max-w-xs text-[11px] font-bold text-slate-400 dark:text-white/35">
{getStockMetaLine(item)}
</p>
 </div>
 <div className="shrink-0 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2 text-right text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-200">
 <p className="text-lg font-black leading-none">{formatQty(currentStock)}</p>
 <p className="mt-1 text-[10px] font-black uppercase tracking-[0.16em]">
 {item.unit}
 </p>
 </div>
 </div>
 {errorMessage ? (
 <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-black text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200">
 {errorMessage}
 </div>
 ) : null}
 <div
 className={`rounded-2xl border p-4 transition ${
 isTrashOnly
 ? "border-slate-200 bg-slate-50/70 dark:border-white/[0.08] dark:bg-white/[0.025]"
 : "border-rose-200 bg-rose-50/50 dark:border-rose-400/20 dark:bg-rose-500/[0.055]"
 }`}
 >
 <div className="flex items-start justify-between gap-4">
 <div>
 <h4 className="text-sm font-black text-slate-950 dark:text-white">
 Remove as wastage
 </h4>
 <p className="mt-1 text-xs font-semibold leading-5 text-slate-500 dark:text-white/45">
 Creates stock movement and keeps audit history.
 </p>
 </div>
 <button
 type="button"
 onClick={() => {
 setMode("WASTAGE_AND_TRASH");
 if (!quantity && hasStock) setQuantity(String(currentStock));
 }}
 disabled={!hasStock || saving}
 className={`h-8 rounded-xl px-3 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-45 ${
 !isTrashOnly
 ? "bg-rose-600 text-white shadow-sm shadow-rose-300/40 dark:bg-rose-500/90"
 : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
 }`}
 >
 {!isTrashOnly ? "Selected" : "Use"}
 </button>
 </div>
 {!isTrashOnly ? (
 <div className="mt-4 grid gap-3 md:grid-cols-2">
 <label className="block">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Quantity
 </span>
 <input
 type="number"
 min="0"
 max={currentStock}
 value={quantity}
 onChange={(event) => setQuantity(event.target.value)}
 className="mt-2 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-black text-slate-950 outline-none transition focus:border-rose-400 focus:ring-2 focus:ring-rose-500/10 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white"
 />
 <p className="mt-1 text-[11px] font-bold text-slate-500 dark:text-white/40">
 Max: {formatQty(currentStock)} {item.unit}
 </p>
 </label>
 <PremiumCompactSelect
 label="Reason"
 value={reasonId}
 placeholder="Select reason"
 options={REMOVE_REASON_OPTIONS.map((reason) => ({
   value: reason.value,
   label: reason.label,
 }))}
 onChange={(nextReason) => {
   setReasonId(nextReason);
   if (nextReason !== CUSTOM_REASON_VALUE) {
     setNote("");
   }
 }}
 />
 {isOtherReason ? (
 <label className="block md:col-span-2">
 <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-white/35">
 Other Reason
 </span>
 <textarea
 value={note}
 onChange={(event) => setNote(event.target.value)}
 placeholder="Write custom remove reason..."
 className="mt-2 min-h-[72px] w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:ring-2 focus:ring-violet-500/10 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-white/30"
 />
 </label>
 ) : null}
 </div>
 ) : null}
 </div>
 <div
 className={`rounded-2xl border p-4 transition ${
 isTrashOnly
 ? "border-violet-200 bg-violet-50/70 dark:border-violet-400/20 dark:bg-violet-500/[0.08]"
 : "border-slate-200 bg-slate-50/70 dark:border-white/[0.08] dark:bg-white/[0.025]"
 }`}
 >
 <div className="flex items-start justify-between gap-4">
 <div>
 <h4 className="text-sm font-black text-slate-950 dark:text-white">
 Trash item only
 </h4>
 <p className="mt-1 text-xs font-semibold leading-5 text-slate-500 dark:text-white/45">
 Use only for duplicate or wrong item records. No stock movement is created.
 </p>
 </div>
 <button
 type="button"
 onClick={() => {
 setMode("TRASH_ONLY");
 setReasonId("");
 setNote("");
 }}
 disabled={saving}
 className={`h-8 rounded-xl px-3 text-xs font-black transition disabled:cursor-not-allowed disabled:opacity-45 ${
 isTrashOnly
 ? "bg-violet-600 text-white shadow-sm shadow-violet-300/40 dark:bg-violet-500/90"
 : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
 }`}
 >
 {isTrashOnly ? "Selected" : "Use"}
 </button>
 </div>
 </div>
 </div>
 <footer className="flex justify-end gap-2 border-t border-slate-200 bg-white px-5 py-4 dark:border-white/[0.08] dark:bg-[#0d1018]">
 <button
 type="button"
 onClick={onCancel}
 disabled={saving}
 className="h-10 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-600 shadow-sm shadow-slate-200/40 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:shadow-none dark:hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 onClick={onConfirm}
 disabled={saving}
 className="inline-flex h-10 items-center gap-2 rounded-xl border border-rose-500 bg-rose-600 px-5 text-sm font-black text-white shadow-sm shadow-rose-300/40 transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-400/30 dark:bg-rose-500/90 dark:shadow-none"
 >
 {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
 {isTrashOnly ? "Move to Trash" : "Remove Stock"}
 </button>
 </footer>
 </section>
 </div>,
 document.body,
 );
}




function StockActionContent({
 items,
 setStockItem,
 onEditItem,
 onTrashItem,
}: {
 items: InventoryItem[];
 onOpen: () => void;
 setStockItem: (item: InventoryItem) => void;
 onEditItem: (item: InventoryItem) => void;
 onTrashItem: (item: InventoryItem) => void;
}) {
 const activeItems = items.filter((item) => !item.isTrashed && item.isActive);
 return (
 <ItemsTable
 items={activeItems}
 onStock={setStockItem}
 onEdit={onEditItem}
 onTrash={(id) => {
 const item = activeItems.find((inventoryItem) => inventoryItem.id === id);
 if (item) onTrashItem(item);
 }}
 />
 );
}

function MovementsTable({
 movements,
 onReverseMovement,
 saving,
}: {
 movements: InventoryStockMovement[];
 onReverseMovement: (movement: InventoryStockMovement) => void;
 saving: boolean;
}) {
 if (movements.length === 0) {
 return (<EmptyState
 title="No movements found"
 description="Stock actions will appear here for audit trail."
 icon={History}
 />);
 }
 const canReverse = (movement: InventoryStockMovement) => {
 return ["WASTAGE", "CONSUMPTION", "RETURN_TO_SUPPLIER", "PURCHASE", "OPENING_STOCK", "ADJUSTMENT"].includes(
 movement.actionType,
 );
 };
 const reverseLabel = (movement: InventoryStockMovement) => {
 if (movement.actionType === "ADJUSTMENT") return "Restore Before";
 if (["WASTAGE", "CONSUMPTION", "RETURN_TO_SUPPLIER"].includes(movement.actionType)) {
 return "Move Back to Stock";
 }
 return "Reverse Out";
 };
 return (
 <div className="max-h-[calc(100vh-360px)] overflow-y-auto rounded-2xl border border-slate-200 bg-white/70 shadow-sm shadow-slate-200/50 [scrollbar-width:thin] dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="sticky top-0 z-10 grid grid-cols-[minmax(180px,1.1fr)_120px_90px_90px_90px_110px_180px] gap-3 border-b border-slate-200 bg-slate-50/95 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 backdrop-blur dark:border-white/[0.07] dark:bg-[#0d1018]/95 dark:text-white/35">
 <span>Item</span>
 <span>Action</span>
 <span>Qty</span>
 <span>Before</span>
 <span>After</span>
 <span>Cost</span>
 <span className="text-right">Correction</span>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
 {movements.map((movement) => (
 <div
 key={movement.id}
 className="grid grid-cols-[minmax(180px,1.1fr)_120px_90px_90px_90px_110px_180px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {movement.item?.name || "Item"}
 </p>
 <p className="mt-0.5 truncate text-xs font-bold text-slate-500 dark:text-white/40">
 {formatDate(movement.createdAt)} - {movement.note || "No note"}
 </p>
 </div>
 <span
 className={`w-fit rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] ${actionTone(
 movement.actionType,
 )}`}
 >
 {actionLabel(movement.actionType)}
 </span>
 <span className="text-sm font-black text-slate-950 dark:text-white">
 {formatQty(movement.quantity)}
 </span>
 <span className="text-sm font-black text-slate-700 dark:text-white/70">
 {formatQty(movement.stockBefore)}
 </span>
 <span className="text-sm font-black text-slate-700 dark:text-white/70">
 {formatQty(movement.stockAfter)}
 </span>
 <span className="text-sm font-black text-slate-700 dark:text-white/70">
 {formatMoney(movement.totalCost)}
 </span>
 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onReverseMovement(movement)}
 disabled={saving || !canReverse(movement)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white shadow-sm shadow-violet-300/30 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 {reverseLabel(movement)}
 </button>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
}

function BatchesTable({ batches }: { batches: InventoryStockBatch[] }) {
 if (batches.length === 0) {
 return (<EmptyState
 title="No batches found"
 description="Purchase/opening stock with batch tracking will appear here."
 icon={Warehouse}
 />);
 }
 return (<div className="grid gap-3">
 {batches.map((batch) => (<div
 key={batch.id}
 className="rounded-2xl border border-white/[0.08] bg-transparent p-4"
 >
 <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
 <div>
 <p className="font-bold text-slate-950 dark:text-white">
 {batch.item?.name || "Item"}
 </p>
 <p className="mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
 Batch: {batch.batchNo || "-"} - {" "}
 {batch.supplier?.name || "-"}
 </p>
 </div>
 <span className="w-fit rounded-full border border-blue-500/20 bg-blue-500/10 px-3 py-1 text-[11px] font-bold text-blue-300">
 {batch.expiryDate ? formatDate(batch.expiryDate) : "No expiry"}
 </span>
 </div>
 <div className="mt-4 grid gap-3 text-sm font-bold sm:grid-cols-4">
 <Info label="Quantity In" value={formatQty(batch.quantityIn)} />
 <Info
 label="Remaining"
 value={formatQty(batch.quantityRemaining)}
 />
 <Info label="Unit Cost" value={formatMoney(batch.unitCost)} />
 <Info label="Total" value={formatMoney(batch.totalCost)} />
 </div>
 </div>))}
 </div>);
}
function AlertsContent({
 lowStockItems,
 outOfStockItems,
 expiryAlerts,
}: {
 lowStockItems: InventoryItem[];
 outOfStockItems: InventoryItem[];
 expiryAlerts: InventoryStockBatch[];
}) {
 return (<div className="grid gap-4 xl:grid-cols-3">
 <AlertBox
 title="Low Stock"
 count={lowStockItems.length}
 tone="amber"
 items={lowStockItems.map((item) => `${item.name} - Available ${formatQty(getAvailableStock(item))} ${item.unit}`,)}
 />
 <AlertBox
 title="Out of Stock"
 count={outOfStockItems.length}
 tone="rose"
 items={outOfStockItems.map((item) => `${item.name} - Available ${formatQty(getAvailableStock(item))} ${item.unit}`,)}
 />
 <AlertBox
 title="Expiry Alerts"
 count={expiryAlerts.length}
 tone="purple"
 items={expiryAlerts.map((batch) =>
 `${batch.item?.name || "Item"} - ${batch.batchNo || "-"} - ${formatDate(batch.expiryDate)}`,)}
 />
 </div>);
}
function AlertBox({
 title,
 count,
 tone,
 items,
}: {
 title: string;
 count: number;
 tone: "amber" | "rose" | "purple";
 items: string[];
}) {
 const toneClass =
 tone === "amber"
 ? "border-amber-500/20 bg-amber-500/10 text-amber-300"
 : tone === "rose"
 ? "border-rose-500/20 bg-rose-500/10 text-rose-300"
 : "border-purple-500/20 bg-purple-500/10 text-purple-300";
 return (<div className={`rounded-2xl border p-5 ${toneClass}`}>
 <div className="flex items-center justify-between">
 <h3 className="font-bold">{title}</h3>
 <span className="text-2xl font-bold">{count}</span>
 </div>
 <div className="mt-4 space-y-2">
 {items.slice(0, 8).map((item) => (<p
 key={item}
 className="rounded-xl border border-current/15 bg-black/5 p-3 text-sm font-bold"
 >
 {item}
 </p>))}
 {items.length === 0 && (<p className="rounded-xl border border-current/15 bg-black/5 p-4 text-center text-sm font-bold">
 No alerts.
 </p>)}
 </div>
 </div>);
}
function RecipeMappingContent({
 menuItems,
 recipes,
 section,
 search,
 activeKpiFilter,
 onEditMapping,
}: {
 menuItems: RecipeMenuItem[];
 recipes: InventoryRecipeIngredient[];
 items: InventoryItem[];
 section: InventorySection | "All";
 search: string;
 activeKpiFilter: InventoryKpiFilter;
 onCreate: () => void;
 onEditMapping: (menuItemId: string) => void;
 onDelete: (id: string) => void;
}) {
 const keyword = search.trim().toLowerCase();

 const mappedMenuIds = useMemo(
 () => new Set(recipes.map((recipe) => recipe.menuItemId)),
 [recipes],
 );

 const unmappedMenuItems = useMemo(() => {
 return menuItems.filter((menuItem) => {
 if (mappedMenuIds.has(menuItem.id)) return false;
 if (!keyword) return true;

 return (
 menuItem.name.toLowerCase().includes(keyword) ||
 menuItem.category?.name?.toLowerCase().includes(keyword) ||
 menuItem.department?.name?.toLowerCase().includes(keyword)
 );
 });
 }, [keyword, mappedMenuIds, menuItems]);

 const visibleRecipes = useMemo(() => {
 if (activeKpiFilter === "UNMAPPED_MENUS") return [];

 return recipes.filter((recipe) => {
 if (section !== "All" && recipe.inventoryItem?.section !== section) return false;
 return recipeMatchesSearch(recipe, keyword);
 });
 }, [activeKpiFilter, keyword, recipes, section]);

 const groupedRecipes = useMemo(() => {
 return visibleRecipes.reduce<Record<string, InventoryRecipeIngredient[]>>((acc, recipe) => {
 const key = recipe.menuItemId;
 acc[key] = [...(acc[key] || []), recipe];
 return acc;
 }, {});
 }, [visibleRecipes]);

 const mappedRows = Object.entries(groupedRecipes)
 .map(([menuItemId, ingredients]) => {
 const menuItem = ingredients[0]?.menuItem;

 const totalCost = ingredients.reduce((sum, ingredient) => {
 const quantity = toNumber(ingredient.quantity);
 const waste = toNumber(ingredient.wastePercent);
 const costPrice = toNumber(ingredient.inventoryItem?.costPrice);

 return sum + quantity * (1 + waste / 100) * costPrice;
 }, 0);

 const price = toNumber(menuItem?.price);
 const margin = price - totalCost;
 const marginPercent = price > 0 ? (margin / price) * 100 : 0;

 return {
 menuItemId,
 menuItem,
 ingredients,
 totalCost,
 price,
 margin,
 marginPercent,
 };
 })
 .sort((a, b) => (a.menuItem?.name || "").localeCompare(b.menuItem?.name || ""));

 if (activeKpiFilter === "UNMAPPED_MENUS") {
 if (unmappedMenuItems.length === 0) {
 return (
 <EmptyState
 title="No unmapped menu items"
 description="All visible menu items already have recipe mappings."
 icon={ChefHat}
 />
 );
 }

 return (
 <div className="w-full overflow-visible rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="grid grid-cols-[minmax(420px,1fr)_120px_120px_140px_110px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item & Ingredients</div>
 <div>Selling</div>
 <div>Raw Cost</div>
 <div>Margin</div>
 <div className="text-right">Action</div>
 </div>

 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {unmappedMenuItems.map((menuItem) => (
 <div
 key={menuItem.id}
 className="grid grid-cols-[minmax(340px,1.6fr)_180px_180px_160px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {menuItem.name}
 </p>
 <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
 Selling {formatMoney(menuItem.price)}
 </p>
 </div>

 <p className="truncate text-sm font-bold text-slate-600 dark:text-slate-300">
 {menuItem.category?.name || "Menu"}
 </p>

 <p className="truncate text-sm font-bold text-slate-600 dark:text-slate-300">
 {menuItem.department?.name || "Department"}
 </p>

 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onEditMapping(menuItem.id)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Map Recipe
 </button>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
 }

 if (mappedRows.length === 0) {
 return (
 <EmptyState
 title="No recipe mapping found"
 description="Click Add Mapping to connect menu items with inventory ingredients."
 icon={ChefHat}
 />
 );
 }

 return (
 <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="grid grid-cols-[minmax(0,1fr)_110px_110px_130px_80px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item & Ingredients</div>
 <div>Selling</div>
 <div>Raw Cost</div>
 <div>Margin</div>
 <div className="text-right">Action</div>
 </div> 

 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {mappedRows.map((row) => (
 <div
 key={row.menuItemId}
 className="grid grid-cols-[minmax(0,1fr)_110px_110px_130px_80px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
>
 <div className="min-w-0">
 <div className="flex items-center gap-2">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {row.menuItem?.name || row.menuItemId}
 </p>

 <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>
 </div>

 <p className="mt-0.5 truncate text-xs font-bold text-slate-500 dark:text-slate-400">
 {row.menuItem?.category?.name || "Menu"} · {row.menuItem?.department?.name || "Department"}
 </p>

 <div className="mt-2 flex flex-wrap gap-1.5">
 {row.ingredients.slice(0, 3).map((ingredient) => (
 <span
 key={ingredient.id}
 className="max-w-[210px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-300"
 >
 {ingredient.inventoryItem?.name || "Item"} · {formatQty(ingredient.quantity)} {ingredient.unit}
 </span>
 ))}

 {row.ingredients.length > 3 ? (
 <span className="rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-black text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
 +{row.ingredients.length - 3} more
 </span>
 ) : null}
 </div>
 </div>

 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.price ? formatMoney(row.price) : "-"}
 </p>

 <p className="text-sm font-black text-slate-950 dark:text-white">
 {formatMoney(row.totalCost)}
 </p>

 <div>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.price ? formatMoney(row.margin) : "-"}
 </p>
 <p className="mt-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 {row.price ? row.marginPercent.toFixed(1) + "%" : "-"}
 </p>
 </div>

 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onEditMapping(row.menuItemId)}
 className="inline-flex h-8 min-w-[58px] items-center justify-center rounded-lg border border-violet-300 bg-violet-600 px-2.5 text-[11px] font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Edit
 </button>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
}
function Info({ label, value }: { label: string; value: string }) {
 return (
 <div className="rounded-xl border border-white/[0.08] bg-transparent p-3">
 <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 {label}
 </p>
 <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
 {value}
 </p>
 </div>
 );
}
