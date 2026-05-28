"use client";
import { ChevronLeft, Clock, Plus, Search } from "lucide-react";
import { type RefObject } from "react";
type MenuItemLike = {
  id: string;
  name: string;
  category?: string;
  price: number;
  tag?: string;
};
type OrderItemLike = MenuItemLike & {
  quantity: number;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
};
type ActiveOrderLike = {
  orderNumber: string;
  table: {
    id?: string;
    name: string;
    area?: unknown;
    seats?: number;
  };
  kotStatus?: string;
  unplacedItems?: OrderItemLike[];
  placedItems?: OrderItemLike[];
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
}: OrderPortalProps) {
  const unplacedItems = activeOrder.unplacedItems ?? [];
  const placedItems = activeOrder.placedItems ?? [];
  const unplacedTotal = getItemsTotal(unplacedItems);
  const placedTotal = getItemsTotal(placedItems);
  const table = activeOrder.table;
  return (
    <section className="relative min-w-0 overflow-visible pb-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-5 dark:border-white/[0.06]">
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
        <div className="flex gap-2">
          <div className="min-w-[132px] rounded-2xl border border-orange-500/15 bg-orange-500/[0.055] px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-500 dark:text-orange-300">
              Unplaced
            </p>
            <p className="mt-1 text-base font-bold text-slate-950 dark:text-white">
              Rs. {formatMoney(unplacedTotal)}
            </p>
          </div>
          <div className="min-w-[132px] rounded-2xl border border-emerald-500/15 bg-emerald-500/[0.055] px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-500 dark:text-emerald-300">
              KOT Sent
            </p>
            <p className="mt-1 text-base font-bold text-slate-950 dark:text-white">
              Rs. {formatMoney(placedTotal)}
            </p>
          </div>
        </div>
      </div>
      <div className="relative z-[80] mb-5 grid gap-3 xl:grid-cols-[1fr_124px]">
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
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Placed Orders</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              KOT-sent items with sent time and KOT number.
            </p>
          </div>
          <span className="rounded-xl bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-500 ring-1 ring-emerald-500/20">
            {placedItems.length} placed
          </span>
        </div>
        {placedItems.length === 0 ? (
          <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/50 text-center dark:border-white/[0.08] dark:bg-white/[0.02]">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No placed orders yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Items will appear here after KOT is sent.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/70 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
            <div className="grid grid-cols-[1.4fr_70px_90px_100px_100px] border-b border-slate-200 bg-slate-50/80 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.035]">
              <span>Item</span>
              <span className="text-center">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-center">KOT</span>
              <span className="text-right">Sent Time</span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
              {placedItems.map((item, index) => (
                <div
                  key={`${item.id}-${item.kotNo || index}`}
                  className="grid grid-cols-[1.4fr_70px_90px_100px_100px] items-center px-4 py-3 transition hover:bg-slate-50/80 dark:hover:bg-white/[0.025]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                      {item.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Rs. {formatMoney(item.price * item.quantity)}
                    </p>
                  </div>
                  <p className="text-center text-sm font-bold text-slate-900 dark:text-white">
                    x{item.quantity}
                  </p>
                  <p className="text-right text-sm font-semibold text-slate-700 dark:text-slate-300">
                    Rs. {formatMoney(item.price)}
                  </p>
                  <p className="text-center text-sm font-bold text-blue-600 dark:text-blue-300">
                    {item.kotNo || "KOT"}
                  </p>
                  <p className="flex items-center justify-end gap-1 text-right text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <Clock className="h-3.5 w-3.5" />
                    {formatKOTTime(item)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
export default OrderPortal;