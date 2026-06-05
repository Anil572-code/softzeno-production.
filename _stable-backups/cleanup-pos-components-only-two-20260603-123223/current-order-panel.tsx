"use client";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Minus,
  Plus,
  ReceiptText,
  Send,
  ShoppingCart,
  Trash2,
  Users,
} from "lucide-react";
type TableStatus = "Free" | "Occupied" | "Reserved" | "Billed" | string;
type RestaurantTable = {
  id: string;
  name: string;
  area: string;
  seats: number;
  status: TableStatus;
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
  };
};
type OrderItem = {
  id: string;
  name: string;
  category?: string;
  price: number;
  quantity: number;
  ticketType?: "KOT" | "BOT" | "BILLING_ONLY" | string;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
  isVoided?: boolean;
  voidReason?: string;
};
type ActiveOrder = {
  backendOrderId?: string;
  orderNumber: string;
  table: RestaurantTable;
  kotStatus: string;
  unplacedItems: OrderItem[];
  placedItems: OrderItem[];
  paymentEntries: unknown[];
  discountPercent: number;
};
function formatMoney(value: number) {
  return value.toLocaleString("en-NP", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
function getItemsTotal(items: OrderItem[]) {
  return roundMoney(
    items.reduce(
      (sum, item) => sum + (item.isVoided ? 0 : item.price * item.quantity),
      0
    )
  );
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
function getAreaName(area?: string) {
  const fallback = "Main Floor";
  if (!area) return fallback;
  return String(area).trim() || fallback;
}
function CurrentOrderPanel({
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
  activeOrder: ActiveOrder | null;
  previewTable: RestaurantTable | null;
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
export default CurrentOrderPanel;
