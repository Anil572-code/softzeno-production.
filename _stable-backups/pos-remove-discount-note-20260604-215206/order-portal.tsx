"use client";
import {
  Armchair,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  Clock,
  CreditCard,
  Loader2,
  Minus,
  MoreVertical,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Users,
  X
} from "lucide-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
type MenuItemLike = {
  id: string;
  name: string;
  category?: string;
  price: number;
  tag?: string;
};
type OrderItemLike = MenuItemLike & {
  quantity: number;
  menuItemId?: string;
  ticketType?: "KOT" | "BOT" | "BILLING_ONLY" | string;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
  status?: string;
  isVoided?: boolean;
  voidReason?: string;
};
type ActiveOrderLike = {
  orderNumber: string;
  table: {
    id?: string;
    name: string;
    area?: unknown;
    seats?: number;
    status?: string;
    activeOrder?: string;
    guests?: number;
    amount?: number;
    lastOrderAtISO?: string;
    reservation?: {
      id?: string;
      customerName?: string;
      customerPhone?: string;
      reservedAt?: string;
      guests?: number;
      note?: string;
      status?: string;
    };
  };
  kotStatus?: string;
  unplacedItems: OrderItemLike[];
  placedItems: OrderItemLike[];
};
type AdminLogLike = {
  id: string;
  title: string;
  message: string;
  time: string;
};
type OrderPortalProps = {
  activeOrder: ActiveOrderLike;
  itemSearchRef: RefObject<HTMLDivElement | null>;
  itemSearch: string;
  setItemSearch: (value: string) => void;
  isItemDropdownOpen: boolean;
  setIsItemDropdownOpen: (value: boolean) => void;
  dropdownItems: MenuItemLike[];
  menuError?: string;
  addItem: (item: MenuItemLike) => void;
  openCustomItem: () => void;
  adminLogs?: AdminLogLike[];
  closeOrderView: () => void;
  canOpenBilling?: boolean;
  onOpenBilling?: () => void;
  canApplyDiscount?: boolean;
  subtotal?: number;
  discountPercent?: number;
  discountAmount?: number;
  onApplyDiscount?: (value: number) => void;
  onClearDiscount?: () => void;
  onOpenVoidItems?: () => void;
  onPrintProvisionalBill?: () => void;
  onRefreshOrder?: () => void;
  onVoidPlacedItem?: (item: OrderItemLike) => void;
};
function formatMoney(value: number) {
  return Number(value || 0).toLocaleString("en-NP", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function getItemsTotal(items: OrderItemLike[]) {
  return items.reduce((sum, item) => {
    return sum + Number(item.price || 0) * Number(item.quantity || 0);
  }, 0);
}
function getAreaName(area: unknown, fallback = "Main Area") {
  if (typeof area === "string") {
    return area.trim() || fallback;
  }
  if (area && typeof area === "object") {
    const record = area as Record<string, unknown>;
    const value = record.name ?? record.title ?? record.label ?? record.areaName ?? record.floorName;
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return fallback;
}
function EmptyState({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center dark:border-white/[0.08] dark:bg-white/[0.025]">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/[0.06] dark:text-slate-500">
        {icon}
      </div>
      <h3 className="mt-3 text-sm font-black text-slate-950 dark:text-white">
        {title}
      </h3>
      <p className="mt-1 max-w-[220px] text-xs font-semibold leading-5 text-slate-500 dark:text-slate-400">
        {text}
      </p>
    </div>
  );
}
function formatReservationTime(value?: string) {
  if (!value) return "Reserved time not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-NP", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function formatTimeAgo(iso?: string) {
  if (!iso) return "No recent order";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "No recent order";
  const minutes = Math.max(Math.floor((Date.now() - time) / 60000), 0);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
function formatKOTTime(item: OrderItemLike) {
  const raw = item.placedAtISO || item.placedAt;
  if (!raw) return "Just now";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function OrderPortal({
  activeOrder,
  itemSearchRef,
  itemSearch,
  setItemSearch,
  isItemDropdownOpen,
  setIsItemDropdownOpen,
  dropdownItems,
  menuError,
  addItem,
  openCustomItem,
  closeOrderView,
  canOpenBilling,
  onOpenBilling,
  canApplyDiscount,
  subtotal,
  discountPercent,
  discountAmount,
  onApplyDiscount,
  onClearDiscount,
  onOpenVoidItems,
  onPrintProvisionalBill,
  onRefreshOrder,
}: OrderPortalProps) {
  const unplacedItems = activeOrder.unplacedItems ?? [];
  const placedItems = activeOrder.placedItems ?? [];
  const placedTotal = getItemsTotal(placedItems.filter((item) => !item.isVoided));
  const table = activeOrder.table;
  const isBilledOrder = String(table.status || "").toLowerCase() === "billed";
  const activeDiscountPercent = Number(discountPercent || 0);
  const activeDiscountAmount = Number(discountAmount || 0);
  const activeSubtotal = Number(subtotal || 0);
  const [isActionsOpen, setIsActionsOpen] = useState(false);
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState(false);
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !isActionsOpen) return;
      event.preventDefault();
      event.stopPropagation();
      setIsActionsOpen(false);
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [isActionsOpen]);
  // Esc closes actions menu only; it should not close the full POS portal.
  return (
    <>
    <section className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden pb-0">
      <div className="mb-4 shrink-0 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-4 dark:border-white/[0.06]">
        <div className="min-w-0">
          <button
            type="button"
            onClick={closeOrderView}
            className="mb-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-white active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.07]"
          >
            <ChevronLeft className="h-4 w-4" />
            Back to tables
          </button>
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-blue-500 dark:text-blue-400">
            Active Order
          </p>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            {table.name} Order
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {getAreaName(table.area)} - {table.seats || 0} seats - {activeOrder.orderNumber}
          </p>
        </div>
        <div className="relative z-[500] flex items-center justify-end gap-2">
          <div className="inline-flex h-9 items-center gap-2 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.055] px-3 shadow-sm dark:border-emerald-400/10 dark:bg-emerald-400/[0.055]">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-500 dark:text-emerald-300">
              Bill
            </span>
            <span className="text-sm font-bold tabular-nums text-slate-950 dark:text-white">
              Rs. {formatMoney(placedTotal)}
            </span>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsActionsOpen((current) => !current)}
              onBlur={() => window.setTimeout(() => setIsActionsOpen(false), 140)}
              className="group inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-blue-400/25 bg-blue-500/10 px-3 text-xs font-black text-blue-600 shadow-sm shadow-blue-950/10 transition hover:-translate-y-px hover:border-blue-300/40 hover:bg-blue-500/15 active:translate-y-0 active:scale-[0.98] dark:text-blue-200 dark:shadow-black/20"
            >
              <span className="grid h-5 w-5 place-items-center rounded-lg bg-blue-500/10 text-blue-500 ring-1 ring-blue-400/20 transition group-hover:bg-blue-500/15 group-hover:text-blue-400 dark:text-blue-300">
                <MoreVertical className="h-3.5 w-3.5" />
              </span>
              Actions
            </button>
            {isActionsOpen ? (
              <div className="absolute right-0 top-[calc(100%+8px)] z-[9999] w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white/95 p-1.5 text-left shadow-2xl shadow-slate-950/20 backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#10151d]/95 dark:shadow-black/70">
                <button
                  type="button"
                  disabled={placedTotal <= 0}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIsActionsOpen(false);
                    onPrintProvisionalBill?.();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                >
                  <Printer className="h-3.5 w-3.5 text-blue-500 dark:text-blue-300" />
                  Print Provisional Bill
                </button>
                <button
                  type="button"
                  disabled={!canApplyDiscount}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIsActionsOpen(false);
                    setIsDiscountModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                >
                  <CreditCard className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-300" />
                  {activeDiscountPercent > 0 ? `Edit Discount (${activeDiscountPercent}%)` : "Apply Discount"}
                </button>
                {!isBilledOrder ? (
                  <button
                    type="button"
                    disabled={!canOpenBilling}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setIsActionsOpen(false);
                      onOpenBilling?.();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                  >
                    <CreditCard className="h-3.5 w-3.5 text-violet-500 dark:text-violet-300" />
                    Generate Final Tax Invoice
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled
                      onMouseDown={(event) => event.preventDefault()}
                      className="flex w-full cursor-not-allowed items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-emerald-700 opacity-80 dark:text-emerald-300"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Billed
                    </button>
                    <button
                      type="button"
                      disabled={!canOpenBilling}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setIsActionsOpen(false);
                        onOpenBilling?.();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                    >
                      <CreditCard className="h-3.5 w-3.5 text-blue-500 dark:text-blue-300" />
                      Settle Bill
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={placedItems.length === 0}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIsActionsOpen(false);
                    onOpenVoidItems?.();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45 dark:text-rose-300 dark:hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500 dark:text-rose-300" />
                  Cancel / Void Items
                </button>
                <div className="my-1 h-px bg-slate-200 dark:bg-white/[0.08]" />
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIsActionsOpen(false);
                    onRefreshOrder?.();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-amber-500 dark:text-amber-300" />
                  Refresh Order
                </button>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setIsActionsOpen(false);
                    closeOrderView();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-300" />
                  Close Order View
                </button>
              </div>
            ) : null}
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>      </div>
      <div className="relative z-[80] mb-4 grid gap-3 xl:grid-cols-[1fr_124px]">
        <div ref={itemSearchRef} className="relative z-[100]">
          <div className="flex h-11 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm shadow-slate-200/60 transition focus-within:border-blue-300 dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-none dark:focus-within:border-blue-400/40">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              value={itemSearch}
              onChange={(event) => {
                setItemSearch(event.target.value);
                setIsItemDropdownOpen(true);
              }}
              onFocus={() => setIsItemDropdownOpen(true)}
              placeholder="Search backend menu items..."
              className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
            />
          </div>
          {isItemDropdownOpen ? (
            <div className="absolute left-0 right-0 top-[calc(100%+10px)] z-[999] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl shadow-slate-400/40 dark:border-white/[0.10] dark:bg-[#10151d] dark:shadow-black/60">
              {menuError ? (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                  {menuError}
                </p>
              ) : dropdownItems.length === 0 ? (
                <p className="rounded-xl px-3 py-3 text-center text-xs font-medium text-slate-500">
                  No menu item found.
                </p>
              ) : (
                <div className="max-h-[300px] space-y-1 overflow-y-auto pr-1">
                  {dropdownItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        addItem(item);
                        setItemSearch("");
                        setIsItemDropdownOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-blue-50 dark:hover:bg-white/[0.06]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {item.category || "Menu"}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-bold text-slate-950 dark:text-white">
                        Rs. {formatMoney(item.price)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={openCustomItem}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm shadow-slate-200/60 transition hover:border-blue-200 hover:bg-blue-50 active:scale-[0.98] dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:shadow-none dark:hover:border-blue-400/30"
        >
          <Plus className="h-4 w-4" />
          Custom
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="mb-3 shrink-0 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Placed Orders</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Sent items with ticket time and KOT/BOT number.
            </p>
          </div>
          <span className="rounded-xl bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-500 ring-1 ring-emerald-500/20">
            {placedItems.length} placed
          </span>
        </div>
        {placedItems.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/50 text-center dark:border-white/[0.08] dark:bg-white/[0.02]">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No placed orders yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Items will appear here after Send Order is confirmed.
            </p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/70 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
            <div className="grid grid-cols-[1.35fr_105px_58px_82px_92px_95px] border-b border-slate-200 bg-slate-50/80 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.035]">
              <span>Item</span>
              <span className="text-right">Sent Time</span>
              <span className="text-center">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-center">KOT/BOT</span>
              <span className="text-right">Total</span>
            </div>
            <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto dark:divide-white/[0.06]">
              {placedItems.map((item, index) => (
                <div
                  key={`${item.id}-${item.kotNo || index}`}
                  className="grid grid-cols-[1.35fr_105px_58px_82px_92px_95px] items-center px-3 py-2.5 transition hover:bg-slate-50/80 dark:hover:bg-white/[0.025]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                      {item.name}
                    </p>
                  </div>
                  <p className="flex items-center justify-end gap-1 text-right text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Clock className="h-3.5 w-3.5" />
                    {formatKOTTime(item)}
                  </p>
                  <p className="text-center text-sm font-bold text-slate-900 dark:text-white">
                    x{item.quantity}
                  </p>
                  <p className="text-right text-sm font-semibold text-slate-700 dark:text-slate-300">
                    Rs. {formatMoney(item.price)}
                  </p>
                  <p className="text-center text-sm font-bold text-blue-600 dark:text-blue-300">
                    {item.kotNo || "KOT"}
                  </p>
                  <p className="text-right text-sm font-bold text-slate-950 dark:text-white">
                    Rs. {formatMoney(item.price * item.quantity)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
      {isDiscountModalOpen ? (
        <OrderDiscountModal
          subtotal={activeSubtotal}
          discountPercent={activeDiscountPercent}
          discountAmount={activeDiscountAmount}
          onClose={() => setIsDiscountModalOpen(false)}
          onApplyPercent={(value) => {
            onApplyDiscount?.(value);
            setIsDiscountModalOpen(false);
          }}
          onClear={() => {
            onClearDiscount?.();
            setIsDiscountModalOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
function OrderDiscountModal({
  subtotal,
  discountPercent,
  discountAmount,
  onClose,
  onApplyPercent,
  onClear,
}: {
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  onClose: () => void;
  onApplyPercent: (value: number) => void;
  onClear: () => void;
}) {
  const [percentDraft, setPercentDraft] = useState(String(discountPercent || 0));
  const [amountDraft, setAmountDraft] = useState(formatMoney(discountAmount || 0));
  const maxAmount = Math.max(Number(subtotal || 0), 0);
  const vatRate = 0.13;
  const liveDiscountAmount = Math.min(
    Math.max(Number(clean(amountDraft)) || 0, 0),
    maxAmount
  );
  const liveDiscountPercent =
    maxAmount > 0 ? Math.min(Math.max((liveDiscountAmount / maxAmount) * 100, 0), 100) : 0;
  const taxableAfterDiscount = Math.max(maxAmount - liveDiscountAmount, 0);
  const liveVatAmount = taxableAfterDiscount * vatRate;
  const payableAfterDiscount = taxableAfterDiscount + liveVatAmount;
  const originalPayable = maxAmount + maxAmount * vatRate;
  useEffect(() => {
    setPercentDraft(String(discountPercent || 0));
    setAmountDraft(formatMoney(discountAmount || 0));
  }, [discountPercent, discountAmount]);
  function clean(value: string) {
    return value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
  }
  function setFromPercent(value: string) {
    const cleanValue = clean(value);
    const parsed = Number(cleanValue);
    const safePercent = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), 100)
      : 0;
    setPercentDraft(cleanValue);
    setAmountDraft(formatMoney((maxAmount * safePercent) / 100));
  }
  function setFromAmount(value: string) {
    const cleanValue = clean(value);
    const parsed = Number(cleanValue);
    const safeAmount = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), maxAmount)
      : 0;
    const nextPercent = maxAmount > 0 ? (safeAmount / maxAmount) * 100 : 0;
    setAmountDraft(cleanValue);
    setPercentDraft(String(Number(nextPercent.toFixed(2))));
  }
  function apply() {
    const parsed = Number(clean(percentDraft));
    const safePercent = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), 100)
      : 0;
    setPercentDraft(String(Number(safePercent.toFixed(2))));
    setAmountDraft(formatMoney((maxAmount * safePercent) / 100));
    onApplyPercent(Number(safePercent.toFixed(2)));
  }
  return (
    <div className="fixed inset-0 z-[65000] flex items-center justify-center bg-slate-950/60 px-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-white/[0.08] dark:bg-[#0d1117] dark:text-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600 dark:text-blue-300">
              Order Action
            </p>
            <h3 className="mt-0.5 text-base font-black">Apply Discount</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
            aria-label="Close discount modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 px-4 py-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-xs font-black dark:border-white/[0.07]">
              <span className="text-slate-500 dark:text-slate-400">Original Bill</span>
              <span>Rs. {formatMoney(originalPayable)}</span>
            </div>
            <div className="mt-2 space-y-1.5 text-xs font-bold">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Taxable Gross</span>
                <span>Rs. {formatMoney(maxAmount)}</span>
              </div>
              <div className="flex justify-between text-rose-600 dark:text-rose-300">
                <span>Discount Amount ({formatMoney(liveDiscountPercent)}%)</span>
                <span>- Rs. {formatMoney(liveDiscountAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Taxable After Discount</span>
                <span>Rs. {formatMoney(taxableAfterDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">VAT 13%</span>
                <span>Rs. {formatMoney(liveVatAmount)}</span>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 dark:border-blue-500/20 dark:bg-blue-500/10">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-700 dark:text-blue-300">
                  Final Payable
                </span>
                <span className="text-base font-black text-slate-950 dark:text-white">
                  Rs. {formatMoney(payableAfterDiscount)}
                </span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                Discount %
              </span>
              <input
                value={percentDraft}
                inputMode="decimal"
                onChange={(event) => setFromPercent(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") apply();
                  if (event.key === "Escape") onClose();
                }}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black outline-none focus:border-blue-400 dark:border-white/[0.08] dark:bg-black/20 dark:text-white"
              />
            </label>
            <label>
              <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                Discount Amount
              </span>
              <input
                value={amountDraft}
                inputMode="decimal"
                onChange={(event) => setFromAmount(event.target.value)}
                onBlur={() =>
                  setAmountDraft(
                    formatMoney(
                      Math.min(Math.max(Number(clean(amountDraft)) || 0, 0), maxAmount)
                    )
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") apply();
                  if (event.key === "Escape") onClose();
                }}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black outline-none focus:border-blue-400 dark:border-white/[0.08] dark:bg-black/20 dark:text-white"
              />
            </label>
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <button
            type="button"
            onClick={onClear}
            className="h-10 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-700 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={apply}
            className="h-10 rounded-xl bg-blue-600 text-xs font-black text-white transition hover:bg-blue-500"
          >
            Apply Discount
          </button>
        </div>
      </div>
    </div>
  );
}export function CurrentOrderPanel({
  activeOrder,
  previewTable,
  canSendKOT,
  isSendingKOT,
  canOpenBilling,
  onStartOrderFromPreview,
  onSendKOT,
  onOpenBilling,
  onOpenVoidItems,
  onOpenReserveTable,
  onCancelReservation,
  changeUnplacedQuantity,
  commitUnplacedQuantity,
  quantityInputDrafts,
  setQuantityInputDrafts,
  removeUnplacedItem,
}: {
  activeOrder: ActiveOrderLike | null;
  previewTable: ActiveOrderLike["table"] | null;
  canSendKOT: boolean;
  isSendingKOT: boolean;
  canOpenBilling: boolean;
  onStartOrderFromPreview: () => void;
  onSendKOT: () => void;
  onOpenBilling: () => void;
  onOpenVoidItems: () => void;
  onOpenReserveTable: () => void;
  onCancelReservation: () => void;
  changeUnplacedQuantity: (id: string, direction: "up" | "down") => void;
  commitUnplacedQuantity: (id: string, rawValue: string) => void;
  quantityInputDrafts: Record<string, string>;
  setQuantityInputDrafts: (updater: (current: Record<string, string>) => Record<string, string>) => void;
  removeUnplacedItem: (id: string) => void;
}) {
  const table = activeOrder?.table || previewTable;
  const unplacedItems = activeOrder?.unplacedItems ?? [];
  const placedItems = activeOrder?.placedItems ?? [];
  const unplacedTotal = getItemsTotal(unplacedItems);
  const hasUnplacedItems = unplacedItems.length > 0;
  const hasPlacedItems = placedItems.some((item) => !item.isVoided);
  const isFreeTable = table?.status === "Free";
  const isReservedTable = table?.status === "Reserved";
  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-slate-950 dark:bg-[#0d1117] dark:text-white">
      <div className="shrink-0 border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Current Order
            </p>
            <div className="mt-1 flex min-w-0 items-end gap-2">
              <h2 className="truncate text-xl font-black leading-none tracking-tight text-slate-950 dark:text-white">
                {table ? table.name : "Select table"}
              </h2>
              <p className="truncate pb-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                {activeOrder
                  ? activeOrder.orderNumber
                  : table
                    ? `${table.seats} seats`
                    : ""}
              </p>
            </div>
            <p className="mt-1 truncate text-xs font-medium text-slate-500 dark:text-slate-500">
              {table ? getAreaName(table.area) : "Select a table to start."}
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-600 ring-1 ring-blue-500/20 dark:text-blue-300">
            <ShoppingCart className="h-4 w-4" />
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {!table ? (
          <EmptyState
            icon={<Armchair className="h-7 w-7" />}
            title="No table selected"
            text="Select a table from the table grid."
          />
        ) : !activeOrder ? (
          <div className="space-y-3">
            {isReservedTable && table.reservation ? (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3.5 py-3">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-600 dark:text-amber-300">
                  Reservation
                </p>
                <h3 className="mt-1 truncate text-base font-semibold text-slate-950 dark:text-white">
                  {table.reservation.customerName}
                </h3>
                <p className="mt-0.5 text-xs font-bold text-amber-700 dark:text-amber-200">
                  {formatReservationTime(table.reservation.reservedAt)} • {table.reservation.guests} guests
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.055] px-3.5 py-3">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  Ready for order
                </p>
                <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Start backend draft order for {table.name}.
                </p>
              </div>
            )}
          </div>
        ) : (
          <section className="space-y-1.5">
  <div className="mb-1.5 flex items-end justify-between gap-2">
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        Unplaced Items
      </p>
      <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-500">
        Waiting to send
      </p>
    </div>

    <div className="text-right">
      <div className="flex items-center justify-end gap-1.5">
        <span className="inline-flex rounded-full bg-orange-500/10 px-1.5 py-0.5 text-[10px] font-bold text-orange-600 ring-1 ring-orange-500/20 dark:text-orange-300">
          {unplacedItems.length}
        </span>
        <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
          Rs. {formatMoney(unplacedTotal)}
        </p>
      </div>
    </div>
  </div>

  {hasUnplacedItems ? (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-white/[0.02]">
      {unplacedItems.map((item, index) => (
        <div
          key={item.id}
          className={`px-3 py-1.5 ${
            index === unplacedItems.length - 1
              ? ""
              : "border-b border-slate-200 dark:border-white/[0.06]"
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-4 text-slate-900 dark:text-white">
                {item.name}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Rs. {formatMoney(item.price)} Ã— {item.quantity}
              </p>
            </div>

            <p className="shrink-0 text-[13px] font-semibold text-slate-900 dark:text-white">
              Rs. {formatMoney(item.price * item.quantity)}
            </p>
          </div>

          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="inline-flex h-6 items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.04]">
              <button
                type="button"
                onClick={() => changeUnplacedQuantity(item.id, "down")}
                className="grid h-6 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                aria-label={`Decrease ${item.name}`}
              >
                <Minus className="h-3 w-3" />
              </button>

              <input
                value={quantityInputDrafts[item.id] ?? String(item.quantity)}
                inputMode="numeric"
                onChange={(event) => {
                  const nextValue = event.target.value.replace(/\D/g, "");
                  setQuantityInputDrafts((current) => ({
                    ...current,
                    [item.id]: nextValue,
                  }));
                }}
                onBlur={() =>
                  commitUnplacedQuantity(
                    item.id,
                    quantityInputDrafts[item.id] ?? String(item.quantity)
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                  if (event.key === "Escape") {
                    setQuantityInputDrafts((current) => {
                      const next = { ...current };
                      delete next[item.id];
                      return next;
                    });
                    event.currentTarget.blur();
                  }
                }}
                className="h-6 w-9 border-x border-slate-200 bg-transparent text-center text-xs font-semibold text-slate-900 outline-none dark:border-white/[0.07] dark:text-white"
                aria-label={`Quantity for ${item.name}`}
              />

              <button
                type="button"
                onClick={() => changeUnplacedQuantity(item.id, "up")}
                className="grid h-6 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                aria-label={`Increase ${item.name}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => removeUnplacedItem(item.id)}
              className="grid h-6 w-6 place-items-center rounded-lg border border-rose-500/20 bg-rose-500/8 text-rose-500 transition hover:bg-rose-500/15 dark:text-rose-300"
              aria-label={`Remove ${item.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>
      ))}
    </div>
  ) : (
    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center dark:border-white/[0.08] dark:bg-white/[0.025]">
      <ShoppingCart className="mx-auto h-5 w-5 text-slate-300 dark:text-white/20" />
      <p className="mt-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
        No unplaced items
      </p>
      <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-500">
        Add items from the order portal.
      </p>
    </div>
  )}
</section>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-white/[0.07] dark:bg-[#0d1117]">
        {table && !activeOrder ? (
          <>
            <button
              type="button"
              onClick={onStartOrderFromPreview}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-black text-white shadow-lg shadow-blue-600/15 transition hover:bg-blue-500 active:scale-[0.985]"
            >
              <ShoppingCart className="h-4 w-4" />
              {isReservedTable ? "Open Table" : "Start Order"}
            </button>
            {isFreeTable ? (
              <button
                type="button"
                onClick={onOpenReserveTable}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 text-sm font-black text-amber-700 transition hover:bg-amber-500/15 active:scale-[0.985] dark:text-amber-200"
              >
                <CalendarClock className="h-4 w-4" />
                Reserve Table
              </button>
            ) : null}
            {isReservedTable ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenReserveTable}
                  className="h-11 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 active:scale-[0.985] dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={onCancelReservation}
                  className="h-11 rounded-xl border border-rose-500/20 bg-rose-500/10 text-sm font-black text-rose-600 transition hover:bg-rose-500/15 active:scale-[0.985] dark:text-rose-200"
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        {activeOrder ? (
          <div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSendKOT}
                disabled={!canSendKOT || isSendingKOT}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/15 transition hover:bg-orange-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSendingKOT ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                {isSendingKOT ? "Sending..." : "Send Order"}
              </button>
              <button
                type="button"
                onClick={onOpenBilling}
                disabled={!canOpenBilling}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-black text-white shadow-lg shadow-violet-600/15 transition hover:bg-violet-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <CreditCard className="h-4 w-4" />
                {activeOrder.table.status === "Billed" ? "Settle Bill" : "Billing"}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
export function getTicketGroupForItem(item: OrderItemLike) {
  const selectedTicketType = String(item.ticketType || "").toUpperCase();
  if (selectedTicketType === "BOT") return "BOT";
  if (selectedTicketType === "BILLING_ONLY") return "BILLING_ONLY";
  if (selectedTicketType === "KOT") return "KOT";
  const text = `${item.category || ""} ${item.name || ""}`.toLowerCase();
  if (
    text.includes("bar") ||
    text.includes("beer") ||
    text.includes("wine") ||
    text.includes("whisky") ||
    text.includes("vodka") ||
    text.includes("rum") ||
    text.includes("cocktail") ||
    text.includes("mocktail") ||
    text.includes("coke") ||
    text.includes("soft drink") ||
    text.includes("drink")
  ) {
    return "BOT";
  }
  return "KOT";
}
export function SendOrderConfirmModal({
  activeOrder,
  isSending,
  onClose,
  onConfirm,
}: {
  activeOrder: ActiveOrderLike;
  isSending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const kitchenItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "KOT"
  );
  const barItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "BOT"
  );
  const billingOnlyItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "BILLING_ONLY"
  );
  const totalQty = activeOrder.unplacedItems.reduce(
    (sum, item) => sum + item.quantity,
    0
  );
  const totalAmount = getItemsTotal(activeOrder.unplacedItems);
  function CompactTicketGroup({
    label,
    type,
    items,
  }: {
    label: string;
    type: "KOT" | "BOT" | "BILLING_ONLY";
    items: OrderItemLike[];
  }) {
    if (items.length === 0) return null;
    const qty = items.reduce((sum, item) => sum + item.quantity, 0);
    return (
      <section className="rounded-xl border border-slate-200 bg-slate-50/70 dark:border-white/[0.07] dark:bg-white/[0.025]">
        <div className="flex h-9 items-center justify-between border-b border-slate-200 px-3 dark:border-white/[0.06]">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] ${
                type === "KOT"
                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-300"
                  : type === "BOT"
                    ? "bg-violet-500/10 text-violet-600 dark:text-violet-300"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
              }`}
            >
              {type}
            </span>
            <span className="text-xs font-black text-slate-900 dark:text-white">
              {label}
            </span>
          </div>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {items.length} item • {qty} qty
          </span>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-white/[0.05]">
          {items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-[1fr_42px_82px] items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                  {item.name}
                </p>
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-500">
                  {item.category}
                </p>
              </div>
              <p className="text-center text-sm font-black text-slate-950 dark:text-white">
                x{item.quantity}
              </p>
              <p className="text-right text-xs font-bold text-slate-600 dark:text-slate-300">
                Rs. {formatMoney(item.price * item.quantity)}
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/70 px-4 py-6 backdrop-blur-md">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-950/25 dark:border-white/[0.09] dark:bg-[#080d15] dark:text-white dark:shadow-black/70">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-orange-600 dark:text-orange-300">
              Confirm Send Order
            </p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <h2 className="truncate text-lg font-black">
                Send KOT / BOT
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
                {activeOrder.table.name}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-500">
              {activeOrder.orderNumber} • {totalQty} qty • Rs. {formatMoney(totalAmount)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold leading-5 text-amber-800 dark:text-amber-200">
            These items will be locked as placed items and sent to their preparation station.
          </div>
          <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
            <CompactTicketGroup label="Kitchen Ticket" type="KOT" items={kitchenItems} />
            <CompactTicketGroup label="Bar Ticket" type="BOT" items={barItems} />
            <CompactTicketGroup label="Billing Only" type="BILLING_ONLY" items={billingOnlyItems} />
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSending || activeOrder.unplacedItems.length === 0}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" />
            )}
            {isSending ? "Sending..." : "Send & Print"}
          </button>
        </div>
      </div>
    </div>
  );
}



export function VoidPlacedItemsPortal({
  activeOrder,
  selections,
  setSelections,
  note,
  setNote,
  error,
  isSaving,
  onClose,
  onConfirm,
}: {
  activeOrder: ActiveOrderLike;
  selections: Record<string, number>;
  setSelections: (
    value:
      | Record<string, number>
      | ((current: Record<string, number>) => Record<string, number>)
  ) => void;
  note: string;
  setNote: (value: string) => void;
  error: string;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const cancellableItems = activeOrder.placedItems.filter((item) => !item.isVoided);
  const selectedSummary = cancellableItems.reduce(
    (summary, item) => {
      const selectedQty = Math.min(
        Math.max(Math.floor(Number(selections[item.id] || 0)), 0),
        item.quantity
      );
      if (selectedQty <= 0) return summary;
      return {
        lines: summary.lines + 1,
        quantity: summary.quantity + selectedQty,
        amount: summary.amount + selectedQty * item.price,
      };
    },
    { lines: 0, quantity: 0, amount: 0 }
  );
  const canConfirm = selectedSummary.quantity > 0 && !isSaving;
  function setItemVoidQty(item: OrderItemLike, quantity: number) {
    setSelections((current) => {
      const safeQuantity = Math.min(
        Math.max(Math.floor(Number(quantity || 0)), 0),
        item.quantity
      );
      const next = { ...current };
      if (safeQuantity <= 0) {
        delete next[item.id];
      } else {
        next[item.id] = safeQuantity;
      }
      return next;
    });
  }
  function toggleItem(item: OrderItemLike) {
    const selectedQty = selections[item.id] || 0;
    setItemVoidQty(item, selectedQty > 0 ? 0 : 1);
  }
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (confirmOpen) {
        setConfirmOpen(false);
        return;
      }
      if (!isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [confirmOpen, isSaving, onClose]);
  // Esc inside void portal closes nested confirmation first.
  return (
    <div className="fixed inset-0 z-[60000] flex items-center justify-center bg-slate-950/45 px-4 py-5 backdrop-blur-md dark:bg-slate-950/80">
      <div className="relative flex h-[86dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-950/20 dark:border-white/[0.08] dark:bg-[#080d15] dark:text-white dark:shadow-black/70">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-white/[0.07] dark:bg-[#080d15]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-rose-600 dark:text-rose-300">
                Cancel / Void
              </p>
              <div className="mt-1 flex min-w-0 items-center gap-2">
                <h2 className="truncate text-lg font-black leading-none text-slate-950 dark:text-white">
                  Placed Items
                </h2>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  {activeOrder.table.name}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  {activeOrder.orderNumber}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_300px]">
          <section className="flex min-h-0 flex-col overflow-hidden border-r border-slate-200 dark:border-white/[0.07]">
            <div className="grid shrink-0 grid-cols-[32px_minmax(180px,1fr)_74px_54px_76px_104px] items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-[10px] font-black uppercase tracking-[0.13em] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.035]">
              <span />
              <span>Item</span>
              <span className="text-right">Time</span>
              <span className="text-center">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Void Qty</span>
            </div>
            <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto dark:divide-white/[0.055]">
              {cancellableItems.map((item) => {
                const selectedQty = Math.min(
                  Math.max(Math.floor(Number(selections[item.id] || 0)), 0),
                  item.quantity
                );
                const selected = selectedQty > 0;
                return (
                  <div
                    key={item.id}
                    className={[
                      "grid grid-cols-[32px_minmax(180px,1fr)_74px_54px_76px_104px] items-center px-3 py-2.5 transition",
                      selected
                        ? "bg-rose-50 dark:bg-rose-500/[0.07]"
                        : "hover:bg-slate-50 dark:hover:bg-white/[0.025]",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item)}
                      disabled={isSaving}
                      className={[
                        "grid h-5 w-5 place-items-center rounded-md border transition disabled:opacity-50",
                        selected
                          ? "border-rose-500 bg-rose-600 text-white"
                          : "border-slate-300 bg-white text-transparent hover:border-rose-400 dark:border-white/[0.10] dark:bg-white/[0.035] dark:hover:border-rose-300/60",
                      ].join(" ")}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 pr-3">
                      <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                        {item.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-500">
                        {item.kotNo || "KOT/BOT"} • Rs. {formatMoney(item.price * item.quantity)}
                      </p>
                    </div>
                    <p className="text-right text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {item.placedAt || "-"}
                    </p>
                    <p className="text-center text-sm font-black text-slate-950 dark:text-white">
                      x{item.quantity}
                    </p>
                    <p className="text-right text-sm font-semibold text-slate-700 dark:text-slate-300">
                      {formatMoney(item.price)}
                    </p>
                    <div className="flex justify-end">
                      {item.quantity > 1 ? (
                        <div
                          className={[
                            "inline-flex h-7 items-center overflow-hidden rounded-lg border transition",
                            selected
                              ? "border-rose-300 bg-rose-50 dark:border-rose-400/45 dark:bg-rose-500/[0.08]"
                              : "border-slate-200 bg-white dark:border-white/[0.08] dark:bg-white/[0.035]",
                          ].join(" ")}
                        >
                          <button
                            type="button"
                            onClick={() => setItemVoidQty(item, selectedQty - 1)}
                            disabled={isSaving || selectedQty <= 0}
                            className="grid h-7 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            value={selectedQty > 0 ? String(selectedQty) : ""}
                            inputMode="numeric"
                            onChange={(event) =>
                              setItemVoidQty(item, Number(event.target.value.replace(/\D/g, "")))
                            }
                            onFocus={() => {
                              if (selectedQty <= 0) setItemVoidQty(item, 1);
                            }}
                            disabled={isSaving}
                            placeholder="0"
                            className="h-7 w-8 border-x border-slate-200 bg-transparent text-center text-xs font-black text-slate-950 outline-none placeholder:text-slate-400 dark:border-white/[0.08] dark:text-white dark:placeholder:text-slate-600"
                          />
                          <button
                            type="button"
                            onClick={() => setItemVoidQty(item, selectedQty + 1)}
                            disabled={isSaving || selectedQty >= item.quantity}
                            className="grid h-7 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setItemVoidQty(item, selected ? 0 : 1)}
                          disabled={isSaving}
                          className={[
                            "h-7 rounded-lg px-3 text-xs font-black transition disabled:opacity-50",
                            selected
                              ? "bg-rose-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-300 dark:hover:border-rose-300/60 dark:hover:text-white",
                          ].join(" ")}
                        >
                          {selected ? "1" : "Select"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          <aside className="flex min-h-0 flex-col bg-slate-50 p-4 dark:bg-white/[0.025]">
            <div className="shrink-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-500">
                Void Summary
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Lines</p>
                  <p className="mt-0.5 text-base font-black text-slate-950 dark:text-white">{selectedSummary.lines}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Qty</p>
                  <p className="mt-0.5 text-base font-black text-slate-950 dark:text-white">{selectedSummary.quantity}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Value</p>
                  <p className="mt-0.5 text-sm font-black text-slate-950 dark:text-white">Rs. {formatMoney(selectedSummary.amount)}</p>
                </div>
              </div>
              {error ? (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold leading-5 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/[0.08] dark:text-rose-100">
                  {error}
                </div>
              ) : null}
              <label className="mt-4 block">
                <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">
                  Note
                </span>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={isSaving}
                  placeholder="Optional manager/audit note..."
                  rows={4}
                  className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-slate-500"
                />
              </label>
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-400/15 dark:bg-amber-400/[0.06]">
                <p className="text-[11px] font-semibold leading-5 text-amber-800 dark:text-amber-100/80">
                  Selected quantity will be excluded from billing. Partial void keeps remaining quantity active.
                </p>
              </div>
            </div>
            <div className="mt-auto grid shrink-0 grid-cols-2 gap-2 pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={!canConfirm}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-600 text-sm font-black text-white shadow-lg shadow-rose-600/15 transition hover:bg-rose-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-4 w-4" />
                Confirm
              </button>
            </div>
          </aside>
        </div>
        {confirmOpen ? (
          <div className="absolute inset-0 z-[5] flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-sm dark:bg-black/55">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-2xl shadow-slate-950/20 dark:border-white/[0.09] dark:bg-[#101722] dark:text-white dark:shadow-black/60">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-rose-600 dark:text-rose-300">
                Confirm Void
              </p>
              <h3 className="mt-1 text-lg font-black">Void selected quantity?</h3>
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-slate-800 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Lines</span>
                  <span>{selectedSummary.lines}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Qty</span>
                  <span>{selectedSummary.quantity}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Value</span>
                  <span>Rs. {formatMoney(selectedSummary.amount)}</span>
                </div>
              </div>
              <p className="mt-3 text-[12px] font-semibold leading-5 text-slate-500 dark:text-slate-400">
                This will exclude the selected quantity from billing and keep an audit trail.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  disabled={isSaving}
                  className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmOpen(false);
                    onConfirm();
                  }}
                  disabled={isSaving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-600 text-sm font-black text-white transition hover:bg-rose-500 disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Void
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function cleanDecimalInput(value: string) {
  let cleanValue = value.replace(/[^\d.]/g, "");
  const parts = cleanValue.split(".");
  if (parts.length > 2) cleanValue = `${parts[0]}.${parts.slice(1).join("")}`;
  if (cleanValue.startsWith(".")) cleanValue = `0${cleanValue}`;
  return cleanValue;
}
function OrderModal({
  children,
  onClose,
  maxWidth = "max-w-md",
}: {
  children: ReactNode;
  onClose: () => void;
  maxWidth?: string;
}) {
  return (
    <div className="fixed inset-0 z-[65000]">
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
      />
      <div
        className={`absolute left-1/2 top-1/2 flex max-h-[92vh] w-[94%] ${maxWidth} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-950/25 dark:border-white/[0.08] dark:bg-[#0d1117] dark:text-white dark:shadow-black/70`}
      >
        {children}
      </div>
    </div>
  );
}
function OrderFieldInput({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: "text" | "numeric" | "decimal" | "tel";
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <input
        value={value}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-blue-400 dark:border-white/[0.08] dark:bg-black/20 dark:text-white dark:placeholder:text-slate-500"
      />
    </label>
  );
}

export function CustomItemModal({
  name,
  setName,
  price,
  setPrice,
  quantity,
  setQuantity,
  ticketType,
  setTicketType,
  departmentName,
  categoryName,
  setCategoryName,
  reason,
  setReason,
  note,
  setNote,
  isSaving,
  onAdd,
  onClose,
}: {
  name: string;
  setName: (value: string) => void;
  price: string;
  setPrice: (value: string) => void;
  quantity: string;
  setQuantity: (value: string) => void;
  ticketType: "KOT" | "BOT" | "BILLING_ONLY";
  setTicketType: (value: "KOT" | "BOT" | "BILLING_ONLY") => void;
  departmentName: string;
  categoryName: string;
  setCategoryName: (value: string) => void;
  reason: string;
  setReason: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  isSaving: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!categoryName.trim()) setCategoryName("Custom");
    if (!reason.trim() || reason === "Other") setReason("Manual item");
  }, [categoryName, reason, setCategoryName, setReason]);
  const quantityNumber = Math.floor(Number(quantity || 1));
  const priceNumber = Number(price || 0);
  const canAdd =
    name.trim().length >= 2 &&
    Number.isFinite(priceNumber) &&
    priceNumber > 0 &&
    Number.isFinite(quantityNumber) &&
    quantityNumber >= 1 &&
    !isSaving;
  const ticketOptions: Array<{
    value: "KOT" | "BOT" | "BILLING_ONLY";
    label: string;
    description: string;
  }> = [
    { value: "KOT", label: "KOT", description: "Kitchen" },
    { value: "BOT", label: "BOT", description: "Bar" },
    { value: "BILLING_ONLY", label: "Billing", description: "No prep" },
  ];
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [isSaving, onClose]);
  // Esc closes custom item modal.
  return (
    <OrderModal onClose={onClose} maxWidth="max-w-lg">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-white/[0.06]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-blue-500 dark:text-blue-300">
              Custom Item
            </p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <h2 className="truncate text-lg font-black">
                Manual Order Item
              </h2>
              <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                {departmentName}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_105px_74px]">
          <OrderFieldInput
            label="Item"
            value={name}
            onChange={setName}
            placeholder="e.g. Extra Sauce"
          />
          <OrderFieldInput
            label="Price"
            value={price}
            onChange={(value) => setPrice(cleanDecimalInput(value))}
            placeholder="100"
            inputMode="decimal"
          />
          <OrderFieldInput
            label="Qty"
            value={quantity}
            onChange={(value) =>
              setQuantity(value.replace(/\D/g, "").slice(0, 3))
            }
            placeholder="1"
            inputMode="numeric"
          />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-white/[0.025]">
          <div className="grid grid-cols-3 gap-1">
            {ticketOptions.map((option) => {
              const active = ticketType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setTicketType(option.value);
                    setCategoryName("Custom");
                    setReason("Manual item");
                  }}
                  disabled={isSaving}
                  className={[
                    "rounded-lg px-2.5 py-2 text-left transition active:scale-[0.985] disabled:opacity-50",
                    active
                      ? "bg-blue-600 text-white shadow-sm shadow-blue-600/20"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white",
                  ].join(" ")}
                >
                  <span className="block text-xs font-black">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold opacity-75">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-500">
            Discount is applied before VAT. Final payable updates instantly.
          </p>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-slate-400">
            Note
          </span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={isSaving}
            placeholder="Optional preparation or audit note..."
            rows={2}
            className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-blue-400 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-slate-500"
          />
        </label>
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-500">
          KOT/BOT prints after Send Order. Billing items do not create prep ticket.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.06]">
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onAdd}
          disabled={!canAdd}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-black text-white transition hover:bg-blue-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {isSaving ? "Adding..." : "Add Item"}
        </button>
      </div>
    </OrderModal>
  );
}

function ReadOnlyInfo({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-slate-400">
        {label}
      </span>
      <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-slate-200">
        {value}
      </div>
    </div>
  );
}
export default OrderPortal;



