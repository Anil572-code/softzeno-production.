"use client";
import { useEffect } from "react";
import { Loader2, Printer, Trash2, X } from "lucide-react";
type PaymentMode = "Cash" | "QR" | "Card";
type PortalMode = "payment" | "provisional";
type BillingPortalProps = {
  portalMode?: PortalMode;
  activeOrder: any;
  subtotal: number;
  taxableAmount: number;
  vat: number;
  discountAmount: number;
  grandTotal: number;
  paidAmount: number;
  remainingAmount: number;
  changeReturn: number;
  paymentMode: PaymentMode;
  setPaymentMode: (value: PaymentMode) => void;
  paymentAmount: string;
  setPaymentAmount: (value: string) => void;
  addPaymentEntry: () => void;
  removePaymentEntry: (id: string) => void;
  setDiscountPercent: (value: number) => void;
  completePayment: () => void;
  isFinalizingPayment: boolean;
  onPrintProvisionalBill?: () => void;
  isPrintingProvisionalBill?: boolean;
  provisionalPrintNumber?: string;
  provisionalPrintError?: string;
  onClose: () => void;
};
function formatMoney(value: number) {
  return Number(value || 0).toLocaleString("en-NP", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function cleanDecimalInput(value: string) {
  let cleanValue = value.replace(/[^\d.]/g, "");
  const parts = cleanValue.split(".");
  if (parts.length > 2) cleanValue = `${parts[0]}.${parts.slice(1).join("")}`;
  if (cleanValue.startsWith(".")) cleanValue = `0${cleanValue}`;
  return cleanValue;
}
function formatDateTime() {
  return new Date().toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function BillingPortal({
  portalMode = "payment",
  activeOrder,
  subtotal,
  taxableAmount,
  vat,
  discountAmount,
  grandTotal,
  paidAmount,
  remainingAmount,
  changeReturn,
  paymentMode,
  setPaymentMode,
  paymentAmount,
  setPaymentAmount,
  addPaymentEntry,
  removePaymentEntry,
  setDiscountPercent,
  completePayment,
  isFinalizingPayment,
  onPrintProvisionalBill,
  isPrintingProvisionalBill = false,
  provisionalPrintNumber = "",
  provisionalPrintError = "",
  onClose,
}: BillingPortalProps) {
  const isProvisional = portalMode === "provisional";
  const paymentAmountNumber = Number(paymentAmount) || 0;
  const qrOrCardOverRemaining = paymentMode !== "Cash" && paymentAmountNumber > remainingAmount;
  const isBusy = isFinalizingPayment || isPrintingProvisionalBill;
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (event.key === "Escape") {
        if (tagName === "input" || tagName === "textarea" || target?.isContentEditable) return;
        event.preventDefault();
        event.stopPropagation();
        if (!isBusy) onClose();
        return;
      }
      if (isProvisional && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopPropagation();
        if (!isPrintingProvisionalBill) {
          onPrintProvisionalBill?.();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isBusy, isProvisional, isPrintingProvisionalBill, onClose, onPrintProvisionalBill]);
  const title = isProvisional ? "Provisional Bill" : "Billing";
  const label = isProvisional ? "Normal Bill Print" : "Payment Portal";
  return (
    <div className="fixed inset-0 z-[50000] bg-white text-slate-900 dark:bg-[#0d1117] dark:text-white">
      <div className="relative z-[1] flex h-[100dvh] flex-col">
        <header className="shrink-0 border-b border-slate-100 bg-white px-5 py-4 dark:border-white/[0.06] dark:bg-[#0d1117]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-400">
                {label}
              </p>
              <h2 className="mt-1 text-2xl font-bold">{title}</h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                {activeOrder.table.name} - #{activeOrder.orderNumber} - {formatDateTime()}
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={isBusy}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.04] dark:hover:bg-white/[0.07]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-hidden p-5">
          <div className="grid h-full min-h-0 gap-5 xl:grid-cols-[1fr_420px]">
            <div className="flex min-h-0 flex-col gap-4">
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-900 dark:text-white">Items</h3>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500 dark:bg-white/[0.05] dark:text-slate-300">
                    {activeOrder.placedItems.length} item(s)
                  </span>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-100 dark:border-white/[0.05]">
                  {activeOrder.placedItems.map((item: any, index: number) => (
                    <div
                      key={`${item.id}-${index}`}
                      className="flex items-center justify-between gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0 dark:border-white/[0.05]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          x{item.quantity} - Rs. {formatMoney(item.price)}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-black text-slate-900 dark:text-white">
                        Rs. {formatMoney(item.quantity * item.price)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Discount %
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={activeOrder.discountPercent}
                    disabled={isProvisional}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      setDiscountPercent(Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 100));
                    }}
                    className="h-10 w-32 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition-colors focus:border-blue-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white"
                  />
                </div>
              </div>
            </div>
            <aside className="flex min-h-0 flex-col gap-4">
              <BillSummary
                subtotal={subtotal}
                taxableAmount={taxableAmount}
                vat={vat}
                discountPercent={activeOrder.discountPercent}
                discountAmount={discountAmount}
                grandTotal={grandTotal}
              />
              {isProvisional ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
                  <h3 className="font-semibold text-slate-900 dark:text-white">Normal Bill Print</h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Print a normal/provisional bill before final payment. This does not create a tax invoice.
                  </p>
                  <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-3 py-3 dark:border-blue-500/20 dark:bg-blue-500/10">
                    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
                      Last Print Count
                    </p>
                    <p className="mt-1 text-xl font-black text-slate-950 dark:text-white">
                      {provisionalPrintNumber || "Not printed"}
                    </p>
                  </div>
                  {provisionalPrintError ? (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/[0.08] dark:text-rose-100">
                      {provisionalPrintError}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={onPrintProvisionalBill}
                    disabled={isPrintingProvisionalBill}
                    className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isPrintingProvisionalBill ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Printer className="h-4 w-4" />
                    )}
                    {isPrintingProvisionalBill ? "Printing..." : "Print Normal Bill"}
                  </button>
                  <p className="mt-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Shortcut: Ctrl + P
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
                  <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Payment</h3>
                  <div className="mb-4 grid grid-cols-2 gap-2">
                    <AmountCard label="Grand Total" value={grandTotal} color="blue" />
                    <AmountCard label="Remaining" value={remainingAmount} color={remainingAmount > 0 ? "amber" : "emerald"} />
                  </div>
                  {activeOrder.paymentEntries.length > 0 && (
                    <div className="mb-4 space-y-2">
                      {activeOrder.paymentEntries.map((entry: any) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 dark:border-white/[0.05] dark:bg-white/[0.03]"
                        >
                          <div>
                            <p className="text-sm font-medium text-slate-900 dark:text-white">{entry.mode}</p>
                            <p className="text-xs text-slate-400">
                              Used Rs. {formatMoney(entry.amount)}
                              {entry.receivedAmount ? ` - Received Rs. ${formatMoney(entry.receivedAmount)}` : ""}
                            </p>
                          </div>
                          <button
                            onClick={() => removePaymentEntry(entry.id)}
                            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {remainingAmount > 0 && (
                    <div className="space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-4 dark:border-white/[0.05] dark:bg-white/[0.03]">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={paymentAmount}
                        onChange={(event) => setPaymentAmount(cleanDecimalInput(event.target.value))}
                        placeholder="Enter amount"
                        className={`h-10 w-full rounded-xl border px-3 text-sm font-semibold outline-none transition-colors ${
                          qrOrCardOverRemaining
                            ? "border-red-400 text-red-600"
                            : "border-slate-200 bg-white text-slate-900 focus:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white"
                        }`}
                      />
                      <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-white/[0.04]">
                        {(["Cash", "QR", "Card"] as PaymentMode[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPaymentMode(mode)}
                            className={`flex-1 rounded-lg py-2 text-xs font-bold transition-all ${
                              paymentMode === mode
                                ? "bg-blue-500 text-white shadow-sm"
                                : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                      {qrOrCardOverRemaining && (
                        <p className="text-xs text-red-500">QR/Card cannot exceed remaining amount. Use Cash for overpayment.</p>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPaymentAmount(String(remainingAmount))}
                          className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 transition-all hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-200"
                        >
                          Fill Remaining
                        </button>
                        <button
                          type="button"
                          onClick={addPaymentEntry}
                          disabled={!paymentAmountNumber || qrOrCardOverRemaining}
                          className="h-10 rounded-xl bg-blue-500 text-sm font-semibold text-white transition-all hover:bg-blue-600 disabled:opacity-40"
                        >
                          Add Payment
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <AmountCard label="Paid" value={paidAmount} color="emerald" compact />
                    <AmountCard label="Remaining" value={remainingAmount} color="amber" compact />
                    <AmountCard label="Change" value={changeReturn} color="blue" compact />
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
        <footer className="shrink-0 border-t border-slate-100 bg-white px-5 py-4 dark:border-white/[0.06] dark:bg-[#0d1117]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 dark:bg-white/[0.05] dark:text-slate-300">
                Total: Rs. {formatMoney(grandTotal)}
              </span>
              {isProvisional ? (
                <span className="rounded-lg bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-700 dark:bg-orange-500/10 dark:text-orange-300">
                  Provisional only - not final invoice
                </span>
              ) : (
                <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 dark:bg-white/[0.05] dark:text-slate-300">
                  Remaining: Rs. {formatMoney(remainingAmount)}
                </span>
              )}
            </div>
            {isProvisional ? (
              <button
                type="button"
                onClick={onPrintProvisionalBill}
                disabled={isPrintingProvisionalBill}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-6 py-3 text-sm font-black text-white transition-all hover:bg-orange-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isPrintingProvisionalBill ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                {isPrintingProvisionalBill ? "Printing..." : "Print Normal Bill"}
              </button>
            ) : (
              <button
                disabled={remainingAmount > 0 || isFinalizingPayment}
                onClick={completePayment}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-blue-500 px-6 py-3 text-sm font-semibold text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isFinalizingPayment ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {isFinalizingPayment ? "Finalizing..." : "Complete Payment"}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
function BillSummary({
  subtotal,
  taxableAmount,
  vat,
  discountPercent,
  discountAmount,
  grandTotal,
}: {
  subtotal: number;
  taxableAmount: number;
  vat: number;
  discountPercent: number;
  discountAmount: number;
  grandTotal: number;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
      <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Bill Summary</h3>
      <div className="space-y-2 text-sm">
        {[
          ["Subtotal", `Rs. ${formatMoney(subtotal)}`],
          [`Discount ${discountPercent}%`, `- Rs. ${formatMoney(discountAmount)}`],
          ["Taxable Amount", `Rs. ${formatMoney(taxableAmount)}`],
          ["VAT 13%", `Rs. ${formatMoney(vat)}`],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">{label}</span>
            <span className="font-medium text-slate-900 dark:text-white">{value}</span>
          </div>
        ))}
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-white/[0.06]">
          <span className="font-semibold text-slate-900 dark:text-white">Grand Total</span>
          <span className="text-xl font-bold text-slate-900 dark:text-white">
            Rs. {formatMoney(grandTotal)}
          </span>
        </div>
      </div>
    </div>
  );
}
function AmountCard({
  label,
  value,
  color,
  compact = false,
}: {
  label: string;
  value: number;
  color: "blue" | "emerald" | "amber";
  compact?: boolean;
}) {
  const classes = {
    blue: "border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-400",
    emerald: "border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400",
    amber: "border-amber-100 bg-amber-50 text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400",
  };
  return (
    <div className={`rounded-xl border ${compact ? "p-2.5" : "p-3"} ${classes[color]}`}>
      <p className="text-[10px] font-medium uppercase tracking-wider">{label}</p>
      <p className={`${compact ? "text-sm" : "text-base"} mt-0.5 font-bold text-slate-900 dark:text-white`}>
        Rs. {formatMoney(value)}
      </p>
    </div>
  );
}
