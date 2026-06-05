"use client";
import { useEffect } from "react";
import {
  Banknote,
  CreditCard,
  Loader2,
  Printer,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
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
function getPaymentIcon(mode: PaymentMode) {
  if (mode === "Cash") return Banknote;
  if (mode === "QR") return QrCode;
  return CreditCard;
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
  const isBusy = isFinalizingPayment || isPrintingProvisionalBill;
  const paymentAmountNumber = Number(paymentAmount) || 0;
  const paymentEntries = Array.isArray(activeOrder?.paymentEntries)
    ? activeOrder.paymentEntries
    : [];
  const placedItems = Array.isArray(activeOrder?.placedItems)
    ? activeOrder.placedItems
    : [];
  const qrOrCardOverRemaining =
    paymentMode !== "Cash" && paymentAmountNumber > remainingAmount;
  const canAddPayment =
    paymentAmountNumber > 0 && !qrOrCardOverRemaining && remainingAmount > 0;
  const canCompletePayment = remainingAmount <= 0 && !isFinalizingPayment;
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (event.key === "Escape") {
        if (
          tagName === "input" ||
          tagName === "textarea" ||
          target?.isContentEditable
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (!isBusy) {
          onClose();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopPropagation();
        if (isProvisional && !isPrintingProvisionalBill) {
          onPrintProvisionalBill?.();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    isBusy,
    isProvisional,
    isPrintingProvisionalBill,
    onClose,
    onPrintProvisionalBill,
  ]);
  function handleFillRemaining() {
    setPaymentAmount(String(Math.max(remainingAmount, 0)));
  }
  const title = isProvisional ? "Provisional Bill" : "Billing";
  const label = isProvisional ? "Normal Bill Print" : "Payment Portal";
  return (
    <div className="fixed inset-0 z-[50000] bg-[#f8fafc] text-slate-950 dark:bg-[#090d14] dark:text-white">
      <div className="flex h-[100dvh] flex-col overflow-hidden">
        <header className="shrink-0 border-b border-slate-200 bg-white/95 px-5 py-3 shadow-sm shadow-slate-200/50 dark:border-white/[0.06] dark:bg-[#0d1117]/95 dark:shadow-black/20">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                {label}
              </p>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="truncate text-2xl font-black leading-none">
                  {title}
                </h2>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  {activeOrder?.table?.name || "Table"}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  #{activeOrder?.orderNumber || "ORDER"}
                </span>
              </div>
              <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {formatDateTime()}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
              aria-label="Close billing portal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden p-4">
          <div className="grid h-full min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
            <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-black/20">
              <div className="shrink-0 border-b border-slate-200 px-4 py-3 dark:border-white/[0.06]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-950 dark:text-white">
                      Billable Items
                    </h3>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Voided and cancelled items are excluded.
                    </p>
                  </div>
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                    {placedItems.length} item(s)
                  </span>
                </div>
              </div>
              <div className="grid shrink-0 grid-cols-[42px_minmax(180px,1fr)_70px_90px_110px] border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.035]">
                <span>#</span>
                <span>Item</span>
                <span className="text-center">Qty</span>
                <span className="text-right">Rate</span>
                <span className="text-right">Amount</span>
              </div>
              <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-white/[0.055]">
                {placedItems.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                    <ReceiptText className="h-9 w-9 text-slate-300 dark:text-slate-600" />
                    <p className="mt-3 text-sm font-black">No billable items</p>
                    <p className="mt-1 max-w-sm text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Send KOT/BOT first before completing billing.
                    </p>
                  </div>
                ) : (
                  placedItems.map((item: any, index: number) => (
                    <div
                      key={`${item.id}-${index}`}
                      className="grid grid-cols-[42px_minmax(180px,1fr)_70px_90px_110px] items-center px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.025]"
                    >
                      <span className="text-xs font-black text-slate-400">
                        {index + 1}
                      </span>
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                          {item.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-slate-500">
                          {item.kotNo ? `${item.kotNo} · ` : ""}
                          {item.category || "Item"}
                        </p>
                      </div>
                      <p className="text-center text-sm font-black text-slate-950 dark:text-white">
                        x{item.quantity}
                      </p>
                      <p className="text-right text-sm font-semibold text-slate-600 dark:text-slate-300">
                        {formatMoney(item.price)}
                      </p>
                      <p className="text-right text-sm font-black text-slate-950 dark:text-white">
                        Rs. {formatMoney(item.price * item.quantity)}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/[0.06] dark:bg-white/[0.025]">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                    Discount %
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={String(activeOrder?.discountPercent ?? 0)}
                    disabled={isProvisional}
                    onChange={(event) => {
                      const value = Number(cleanDecimalInput(event.target.value));
                      setDiscountPercent(
                        Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 100)
                      );
                    }}
                    className="h-9 w-28 rounded-xl border border-slate-200 bg-white px-3 text-right text-sm font-black text-slate-950 outline-none transition focus:border-blue-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white"
                  />
                </div>
              </div>
            </section>
            <aside className="flex min-h-0 flex-col gap-4 overflow-hidden">
              <BillSummary
                subtotal={subtotal}
                taxableAmount={taxableAmount}
                vat={vat}
                discountPercent={activeOrder?.discountPercent ?? 0}
                discountAmount={discountAmount}
                grandTotal={grandTotal}
              />
              {isProvisional ? (
                <ProvisionalPrintPanel
                  printNumber={provisionalPrintNumber}
                  error={provisionalPrintError}
                  isPrinting={isPrintingProvisionalBill}
                  onPrint={onPrintProvisionalBill}
                />
              ) : (
                <PaymentPanel
                  grandTotal={grandTotal}
                  paidAmount={paidAmount}
                  remainingAmount={remainingAmount}
                  changeReturn={changeReturn}
                  paymentMode={paymentMode}
                  setPaymentMode={setPaymentMode}
                  paymentAmount={paymentAmount}
                  setPaymentAmount={setPaymentAmount}
                  paymentAmountNumber={paymentAmountNumber}
                  qrOrCardOverRemaining={qrOrCardOverRemaining}
                  canAddPayment={canAddPayment}
                  addPaymentEntry={addPaymentEntry}
                  removePaymentEntry={removePaymentEntry}
                  paymentEntries={paymentEntries}
                  onFillRemaining={handleFillRemaining}
                />
              )}
              {!isProvisional ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-400/15 dark:bg-emerald-400/[0.06]">
                  <div className="flex gap-3">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
                    <div>
                      <p className="text-xs font-black text-emerald-800 dark:text-emerald-100">
                        Fiscal Safety
                      </p>
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-emerald-700 dark:text-emerald-100/75">
                        Final invoice should be created only after complete payment.
                        No editing, deleting, or voiding after finalization.
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="mt-auto shrink-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-black/20">
                {isProvisional ? (
                  <button
                    type="button"
                    onClick={onPrintProvisionalBill}
                    disabled={isPrintingProvisionalBill}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isPrintingProvisionalBill ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Printer className="h-4 w-4" />
                    )}
                    {isPrintingProvisionalBill ? "Printing..." : "Print Normal Bill"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canCompletePayment}
                    onClick={completePayment}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-sm font-black text-white shadow-lg shadow-blue-600/20 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isFinalizingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ReceiptText className="h-4 w-4" />
                    )}
                    {isFinalizingPayment ? "Finalizing..." : "Complete Payment"}
                  </button>
                )}
                <p className="mt-2 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isProvisional
                    ? "Shortcut: Ctrl + P"
                    : remainingAmount > 0
                      ? "Complete payment is available after remaining amount is fully covered."
                      : "Ready to finalize payment and create final invoice."}
                </p>
              </div>
            </aside>
          </div>
        </main>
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
    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-black/20">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
            VAT Included
          </p>
          <h3 className="mt-1 text-base font-black text-slate-950 dark:text-white">
            Bill Summary
          </h3>
        </div>
        <ReceiptText className="h-5 w-5 text-slate-400 dark:text-slate-500" />
      </div>
      <div className="space-y-2.5 text-sm">
        <SummaryRow label="Subtotal" value={`Rs. ${formatMoney(subtotal)}`} />
        <SummaryRow
          label={`Discount ${discountPercent}%`}
          value={`- Rs. ${formatMoney(discountAmount)}`}
        />
        <SummaryRow
          label="Taxable Amount"
          value={`Rs. ${formatMoney(taxableAmount)}`}
        />
        <SummaryRow label="VAT 13%" value={`Rs. ${formatMoney(vat)}`} />
        <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-white/[0.06]">
          <span className="text-sm font-black text-slate-950 dark:text-white">
            Grand Total
          </span>
          <span className="text-2xl font-black text-slate-950 dark:text-white">
            Rs. {formatMoney(grandTotal)}
          </span>
        </div>
      </div>
    </div>
  );
}
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="text-sm font-black text-slate-950 dark:text-white">
        {value}
      </span>
    </div>
  );
}
function PaymentPanel({
  grandTotal,
  paidAmount,
  remainingAmount,
  changeReturn,
  paymentMode,
  setPaymentMode,
  paymentAmount,
  setPaymentAmount,
  paymentAmountNumber,
  qrOrCardOverRemaining,
  canAddPayment,
  addPaymentEntry,
  removePaymentEntry,
  paymentEntries,
  onFillRemaining,
}: {
  grandTotal: number;
  paidAmount: number;
  remainingAmount: number;
  changeReturn: number;
  paymentMode: PaymentMode;
  setPaymentMode: (value: PaymentMode) => void;
  paymentAmount: string;
  setPaymentAmount: (value: string) => void;
  paymentAmountNumber: number;
  qrOrCardOverRemaining: boolean;
  canAddPayment: boolean;
  addPaymentEntry: () => void;
  removePaymentEntry: (id: string) => void;
  paymentEntries: any[];
  onFillRemaining: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-black/20">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-white/[0.06]">
        <h3 className="text-base font-black text-slate-950 dark:text-white">
          Payment
        </h3>
        <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Split payment supported: Cash, QR, and Card.
        </p>
      </div>
      <div className="flex h-full min-h-0 flex-col p-4">
        <div className="grid shrink-0 grid-cols-3 gap-2">
          <AmountCard label="Total" value={grandTotal} color="blue" />
          <AmountCard label="Paid" value={paidAmount} color="emerald" />
          <AmountCard
            label="Due"
            value={remainingAmount}
            color={remainingAmount > 0 ? "amber" : "emerald"}
          />
        </div>
        <div className="mt-4 shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.06] dark:bg-white/[0.025]">
          <label className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            Payment Amount
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={paymentAmount}
            onChange={(event) =>
              setPaymentAmount(cleanDecimalInput(event.target.value))
            }
            placeholder="Enter received amount"
            className={[
              "h-11 w-full rounded-xl border bg-white px-3 text-sm font-black outline-none transition dark:bg-white/[0.045]",
              qrOrCardOverRemaining
                ? "border-rose-400 text-rose-600"
                : "border-slate-200 text-slate-950 focus:border-blue-400 dark:border-white/[0.08] dark:text-white",
            ].join(" ")}
          />
          <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-white/[0.04]">
            {(["Cash", "QR", "Card"] as PaymentMode[]).map((mode) => {
              const Icon = getPaymentIcon(mode);
              const selected = paymentMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={[
                    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-black transition",
                    selected
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
                  ].join(" ")}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {mode}
                </button>
              );
            })}
          </div>
          {qrOrCardOverRemaining ? (
            <p className="mt-2 text-xs font-bold text-rose-600 dark:text-rose-300">
              QR/Card cannot exceed remaining amount. Use Cash for overpayment.
            </p>
          ) : null}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onFillRemaining}
              disabled={remainingAmount <= 0}
              className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
            >
              Fill Due
            </button>
            <button
              type="button"
              onClick={addPaymentEntry}
              disabled={!canAddPayment}
              className="h-10 rounded-xl bg-blue-600 text-sm font-black text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Add Payment
            </button>
          </div>
        </div>
        <div className="mt-4 min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.06]">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.03]">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              Payment Entries
            </p>
            <span className="text-xs font-black text-slate-500">
              {paymentEntries.length}
            </span>
          </div>
          <div className="h-full min-h-0 divide-y divide-slate-100 overflow-y-auto dark:divide-white/[0.055]">
            {paymentEntries.length === 0 ? (
              <div className="flex h-full min-h-[120px] items-center justify-center px-4 text-center">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  No payment added yet.
                </p>
              </div>
            ) : (
              paymentEntries.map((entry: any) => {
                const Icon = getPaymentIcon(entry.mode as PaymentMode);
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-slate-300">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                          {entry.mode}
                        </p>
                        <p className="truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Used Rs. {formatMoney(entry.amount)}
                          {entry.receivedAmount
                            ? ` · Received Rs. ${formatMoney(entry.receivedAmount)}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePaymentEntry(entry.id)}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                      aria-label="Remove payment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="mt-3 grid shrink-0 grid-cols-3 gap-2">
          <AmountCard label="Paid" value={paidAmount} color="emerald" compact />
          <AmountCard
            label="Due"
            value={remainingAmount}
            color={remainingAmount > 0 ? "amber" : "emerald"}
            compact
          />
          <AmountCard label="Change" value={changeReturn} color="blue" compact />
        </div>
      </div>
    </div>
  );
}
function ProvisionalPrintPanel({
  printNumber,
  error,
  isPrinting,
  onPrint,
}: {
  printNumber: string;
  error: string;
  isPrinting: boolean;
  onPrint?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:shadow-black/20">
      <h3 className="text-base font-black text-slate-950 dark:text-white">
        Normal Bill Print
      </h3>
      <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
        Print a normal/provisional bill before final payment. This does not
        create a tax invoice.
      </p>
      <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-3 py-3 dark:border-blue-500/20 dark:bg-blue-500/10">
        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
          Last Print Count
        </p>
        <p className="mt-1 text-xl font-black text-slate-950 dark:text-white">
          {printNumber || "Not printed"}
        </p>
      </div>
      {error ? (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/[0.08] dark:text-rose-100">
          {error}
        </div>
      ) : null}
      <button
        type="button"
        onClick={onPrint}
        disabled={isPrinting}
        className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPrinting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Printer className="h-4 w-4" />
        )}
        {isPrinting ? "Printing..." : "Print Normal Bill"}
      </button>
      <p className="mt-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
        Shortcut: Ctrl + P
      </p>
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
    blue: "border-blue-100 bg-blue-50 text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300",
    emerald:
      "border-emerald-100 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    amber:
      "border-amber-100 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  };
  return (
    <div
      className={`rounded-xl border ${compact ? "p-2.5" : "p-3"} ${classes[color]}`}
    >
      <p className="text-[10px] font-black uppercase tracking-[0.12em]">
        {label}
      </p>
      <p
        className={`${compact ? "text-sm" : "text-base"} mt-0.5 font-black text-slate-950 dark:text-white`}
      >
        Rs. {formatMoney(value)}
      </p>
    </div>
  );
}
