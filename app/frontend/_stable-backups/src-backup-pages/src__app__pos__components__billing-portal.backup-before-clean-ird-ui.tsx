"use client";
import { useEffect, useState } from "react";
import {
  Banknote,
  CreditCard,
  Loader2,
  Printer,
  QrCode,
  ReceiptText,
  Search,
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
  const [paymentReference, setPaymentReference] = useState("");
  const isProvisional = portalMode === "provisional";
  const isBusy = isFinalizingPayment || isPrintingProvisionalBill;
  const placedItems = Array.isArray(activeOrder?.placedItems)
    ? activeOrder.placedItems
    : [];
  const paymentEntries = Array.isArray(activeOrder?.paymentEntries)
    ? activeOrder.paymentEntries
    : [];
  const discountPercent = Number(activeOrder?.discountPercent || 0);
  const paymentAmountNumber = Number(paymentAmount) || 0;
  const isDigitalPayment = paymentMode === "QR" || paymentMode === "Card";
  const qrOrCardOverRemaining =
    isDigitalPayment && paymentAmountNumber > remainingAmount;
  const digitalReferenceMissing =
    isDigitalPayment && paymentAmountNumber > 0 && paymentReference.trim().length < 3;
  const canAddPayment =
    paymentAmountNumber > 0 &&
    !qrOrCardOverRemaining &&
    !digitalReferenceMissing &&
    remainingAmount > 0;
  const canCompletePayment = remainingAmount <= 0 && !isFinalizingPayment;
  // Credit should remain zero until real ledger-account credit is connected.
  const creditAmount = 0;
  const ledgerCreditEnabled = false;
  useEffect(() => {
    if (paymentMode === "Cash") {
      setPaymentReference("");
    }
  }, [paymentMode]);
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
        if (!isBusy) onClose();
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
  function fillRemainingAmount() {
    setPaymentAmount(String(Math.max(remainingAmount, 0)));
  }
  function handleAddPayment() {
    if (!canAddPayment) return;
    addPaymentEntry();
    setPaymentReference("");
  }
  return (
    <div className="fixed inset-0 z-[50000] bg-[#f8fafc] text-slate-950 dark:bg-[#090d14] dark:text-white">
      <div className="flex h-[100dvh] flex-col overflow-hidden">
        <header className="shrink-0 border-b border-slate-200 bg-white px-5 py-3 dark:border-white/[0.06] dark:bg-[#0d1117]">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-blue-600 dark:text-blue-400">
                {isProvisional ? "Normal Bill Print" : "Payment Portal"}
              </p>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-black leading-none">
                  {isProvisional ? "Provisional Bill" : "Billing"}
                </h2>
                <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                  • {activeOrder?.table?.name || "Table"}
                </span>
                <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                  • #{activeOrder?.orderNumber || "ORDER"}
                </span>
                <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                  • {formatDateTime()}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
              aria-label="Close billing portal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden p-4">
          <div className="grid h-full min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
            <section className="flex min-h-0 flex-col gap-3 overflow-hidden">
              <ItemsBox placedItems={placedItems} />
              <DiscountBox
                discountPercent={discountPercent}
                discountAmount={discountAmount}
                disabled={isProvisional}
                setDiscountPercent={setDiscountPercent}
              />
              <BillSummary
                subtotal={subtotal}
                taxableAmount={taxableAmount}
                vat={vat}
                discountPercent={discountPercent}
                discountAmount={discountAmount}
                grandTotal={grandTotal}
              />
              {!isProvisional ? (
                <StatusCards
                  unpaid={Math.max(remainingAmount, 0)}
                  paid={paidAmount}
                  credit={creditAmount}
                />
              ) : null}
            </section>
            <aside className="flex min-h-0 flex-col gap-3 overflow-hidden">
              {isProvisional ? (
                <ProvisionalPrintPanel
                  printNumber={provisionalPrintNumber}
                  error={provisionalPrintError}
                  isPrinting={isPrintingProvisionalBill}
                  onPrint={onPrintProvisionalBill}
                />
              ) : (
                <>
                  <PaymentBox
                    remainingAmount={remainingAmount}
                    paymentMode={paymentMode}
                    setPaymentMode={setPaymentMode}
                    paymentAmount={paymentAmount}
                    setPaymentAmount={setPaymentAmount}
                    paymentReference={paymentReference}
                    setPaymentReference={setPaymentReference}
                    isDigitalPayment={isDigitalPayment}
                    qrOrCardOverRemaining={qrOrCardOverRemaining}
                    digitalReferenceMissing={digitalReferenceMissing}
                    canAddPayment={canAddPayment}
                    addPaymentEntry={handleAddPayment}
                    removePaymentEntry={removePaymentEntry}
                    paymentEntries={paymentEntries}
                    onFillRemaining={fillRemainingAmount}
                  />
                  <CreditBox
                    remainingAmount={remainingAmount}
                    ledgerCreditEnabled={ledgerCreditEnabled}
                  />
                </>
              )}
              <div className="mt-auto shrink-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
                {isProvisional ? (
                  <button
                    type="button"
                    onClick={onPrintProvisionalBill}
                    disabled={isPrintingProvisionalBill}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-sm font-black text-white shadow-lg shadow-blue-600/20 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isFinalizingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ReceiptText className="h-4 w-4" />
                    )}
                    {isFinalizingPayment ? "Finalizing..." : "Complete Payment"}
                  </button>
                )}
                <p className="mt-2 text-center text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isProvisional
                    ? "Shortcut: Ctrl + P"
                    : remainingAmount > 0
                      ? "Cover the full amount to complete payment."
                      : "Ready to finalize and create invoice."}
                </p>
              </div>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
function ItemsBox({ placedItems }: { placedItems: any[] }) {
  const totalQty = placedItems.reduce(
    (sum: number, item: any) => sum + Number(item.quantity || 0),
    0
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-white/[0.035]">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-white/[0.06]">
        <h3 className="text-base font-black">Items</h3>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
          {totalQty} qty
        </span>
      </div>
      <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-white/[0.055]">
        {placedItems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <ReceiptText className="h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-sm font-black">No billable items</p>
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Send KOT/BOT before billing.
            </p>
          </div>
        ) : (
          placedItems.map((item: any, index: number) => (
            <div
              key={`${item.id}-${index}`}
              className="flex min-h-[46px] items-center justify-between gap-4 px-4 py-2 transition hover:bg-slate-50 dark:hover:bg-white/[0.025]"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-black">{item.name}</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  x{item.quantity} · Rs. {formatMoney(item.price)}
                </p>
              </div>
              <p className="shrink-0 text-sm font-black">
                Rs. {formatMoney(item.quantity * item.price)}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
function DiscountBox({
  discountPercent,
  discountAmount,
  disabled,
  setDiscountPercent,
}: {
  discountPercent: number;
  discountAmount: number;
  disabled: boolean;
  setDiscountPercent: (value: number) => void;
}) {
  return (
    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-black">Discount</h3>
          <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Max 10% for staff · applied before VAT breakdown.
          </p>
        </div>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label>
          <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
            Discount %
          </span>
          <div className="flex h-10 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.045]">
            <input
              type="text"
              inputMode="decimal"
              value={String(discountPercent)}
              disabled={disabled}
              onChange={(event) => {
                const value = Number(cleanDecimalInput(event.target.value));
                setDiscountPercent(
                  Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 10)
                );
              }}
              className="min-w-0 flex-1 bg-transparent px-3 text-sm font-black outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="grid w-10 place-items-center text-sm font-black text-slate-500">
              %
            </span>
          </div>
        </label>
        <div>
          <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
            Discount Amount
          </span>
          <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black dark:border-white/[0.08] dark:bg-white/[0.045]">
            Rs. {formatMoney(discountAmount)}
          </div>
        </div>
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
    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
      <h3 className="text-base font-black">Bill Summary</h3>
      <div className="mt-2 space-y-1.5 text-sm">
        <SummaryRow label="Gross Total" value={`Rs. ${formatMoney(subtotal)}`} />
        <SummaryRow
          label="Taxable Subtotal"
          value={`Rs. ${formatMoney(taxableAmount)}`}
        />
        <SummaryRow
          label={`Discount ${discountPercent}%`}
          value={`- Rs. ${formatMoney(discountAmount)}`}
        />
        <SummaryRow
          label="Taxable Amount"
          value={`Rs. ${formatMoney(taxableAmount)}`}
        />
        <SummaryRow label="VAT Included 13%" value={`Rs. ${formatMoney(vat)}`} />
        <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 dark:border-white/[0.06]">
          <span className="font-black">Grand Total</span>
          <span className="text-lg font-black">Rs. {formatMoney(grandTotal)}</span>
        </div>
      </div>
    </div>
  );
}
function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-semibold text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="font-black">{value}</span>
    </div>
  );
}
function StatusCards({
  unpaid,
  paid,
  credit,
}: {
  unpaid: number;
  paid: number;
  credit: number;
}) {
  return (
    <div className="grid shrink-0 grid-cols-3 gap-2">
      <MiniCard label="Unpaid" value={unpaid} tone="amber" />
      <MiniCard label="Paid" value={paid} tone="emerald" />
      <MiniCard label="Credit" value={credit} tone="blue" />
    </div>
  );
}
function MiniCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "amber" | "emerald" | "blue";
}) {
  const tones = {
    amber:
      "border-amber-100 bg-amber-50 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    emerald:
      "border-emerald-100 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    blue:
      "border-blue-100 bg-blue-50 text-blue-800 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${tones[tone]}`}>
      <p className="text-[10px] font-black uppercase tracking-[0.14em]">
        {label}
      </p>
      <p className="mt-0.5 text-sm font-black text-slate-950 dark:text-white">
        Rs. {formatMoney(value)}
      </p>
    </div>
  );
}
function PaymentBox({
  remainingAmount,
  paymentMode,
  setPaymentMode,
  paymentAmount,
  setPaymentAmount,
  paymentReference,
  setPaymentReference,
  isDigitalPayment,
  qrOrCardOverRemaining,
  digitalReferenceMissing,
  canAddPayment,
  addPaymentEntry,
  removePaymentEntry,
  paymentEntries,
  onFillRemaining,
}: {
  remainingAmount: number;
  paymentMode: PaymentMode;
  setPaymentMode: (value: PaymentMode) => void;
  paymentAmount: string;
  setPaymentAmount: (value: string) => void;
  paymentReference: string;
  setPaymentReference: (value: string) => void;
  isDigitalPayment: boolean;
  qrOrCardOverRemaining: boolean;
  digitalReferenceMissing: boolean;
  canAddPayment: boolean;
  addPaymentEntry: () => void;
  removePaymentEntry: (id: string) => void;
  paymentEntries: any[];
  onFillRemaining: () => void;
}) {
  return (
    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
      <h3 className="text-base font-black">Payment</h3>
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.07] dark:bg-white/[0.035]">
        <input
          type="text"
          inputMode="decimal"
          value={paymentAmount}
          onChange={(event) =>
            setPaymentAmount(cleanDecimalInput(event.target.value))
          }
          placeholder="Enter amount"
          className={[
            "h-10 w-full rounded-xl border bg-white px-3 text-sm font-black outline-none transition dark:bg-white/[0.045]",
            qrOrCardOverRemaining
              ? "border-rose-400 text-rose-600"
              : "border-slate-200 text-slate-950 focus:border-blue-400 dark:border-white/[0.08] dark:text-white",
          ].join(" ")}
        />
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-white/[0.04]">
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
        {isDigitalPayment ? (
          <input
            type="text"
            value={paymentReference}
            onChange={(event) => setPaymentReference(event.target.value)}
            placeholder={paymentMode === "QR" ? "QR reference / transaction ID" : "Card reference / approval code"}
            className={[
              "mt-2 h-10 w-full rounded-xl border bg-white px-3 text-sm font-black outline-none transition dark:bg-white/[0.045]",
              digitalReferenceMissing
                ? "border-amber-400 text-amber-700 dark:text-amber-200"
                : "border-slate-200 text-slate-950 focus:border-blue-400 dark:border-white/[0.08] dark:text-white",
            ].join(" ")}
          />
        ) : null}
        {qrOrCardOverRemaining ? (
          <p className="mt-2 text-xs font-bold text-rose-600 dark:text-rose-300">
            QR/Card cannot exceed remaining amount. Use Cash for overpayment.
          </p>
        ) : null}
        {digitalReferenceMissing ? (
          <p className="mt-2 text-xs font-bold text-amber-700 dark:text-amber-300">
            Reference is required for QR/Card payments.
          </p>
        ) : null}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onFillRemaining}
            disabled={remainingAmount <= 0}
            className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            Fill Remaining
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
      {paymentEntries.length > 0 ? (
        <div className="mt-2 max-h-28 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-white/[0.055] dark:border-white/[0.07]">
          {paymentEntries.map((entry: any) => {
            const Icon = getPaymentIcon(entry.mode as PaymentMode);
            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-slate-300">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black">{entry.mode}</p>
                    <p className="truncate text-xs font-semibold text-slate-500">
                      Rs. {formatMoney(entry.amount)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removePaymentEntry(entry.id)}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
function CreditBox({
  remainingAmount,
  ledgerCreditEnabled,
}: {
  remainingAmount: number;
  ledgerCreditEnabled: boolean;
}) {
  return (
    <div className="shrink-0 rounded-2xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-400/15 dark:bg-amber-400/[0.06]">
      <h3 className="text-base font-black text-amber-900 dark:text-amber-100">
        Credit
      </h3>
      <p className="mt-0.5 text-xs font-semibold text-amber-800/75 dark:text-amber-100/70">
        Ledger account required · Available unpaid Rs. {formatMoney(remainingAmount)}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-amber-200 bg-white/70 p-1 dark:border-amber-300/10 dark:bg-black/10">
        <button
          type="button"
          disabled
          className="h-8 rounded-lg bg-orange-500 text-xs font-black text-white disabled:opacity-80"
        >
          Customer
        </button>
        <button
          type="button"
          disabled
          className="h-8 rounded-lg text-xs font-black text-amber-900/60 dark:text-amber-100/50"
        >
          Staff
        </button>
      </div>
      <div className="mt-2 flex h-9 items-center gap-2 rounded-xl border border-amber-200 bg-white/70 px-3 text-sm font-semibold text-amber-900/45 dark:border-amber-300/10 dark:bg-black/10 dark:text-amber-100/40">
        <Search className="h-4 w-4" />
        Search customer ledger account...
      </div>
      <button
        type="button"
        disabled={!ledgerCreditEnabled}
        className="mt-2 h-9 w-full rounded-xl bg-amber-900/20 text-sm font-black text-amber-900/55 transition disabled:cursor-not-allowed dark:bg-amber-100/10 dark:text-amber-100/45"
      >
        Create/select ledger account first
      </button>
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
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.035]">
      <h3 className="text-base font-black">Normal Bill Print</h3>
      <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
        Print a normal/provisional bill before final payment.
      </p>
      <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-3 py-3 dark:border-blue-500/20 dark:bg-blue-500/10">
        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
          Last Print Count
        </p>
        <p className="mt-1 text-xl font-black">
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
        className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white transition hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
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
