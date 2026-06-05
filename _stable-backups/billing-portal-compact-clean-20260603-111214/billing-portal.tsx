"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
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
type PortalMode = "payment" | "provisional" | "finalize" | "settle";
type PosCreditLedgerAccount = {
  id: string;
  type?: string;
  status?: string;
  code?: string;
  name: string;
  phone?: string | null;
  creditLimit?: string | number | null;
  currentBalance?: string | number | null;
  availableCredit?: string | number | null;
  isOverCreditLimit?: boolean;
  riskLevel?: string;
};
type PosCreditSelection = {
  accountId: string;
  amount: number;
  accountName: string;
} | null;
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
  creditAmount?: number;
  creditLedgerAccounts?: PosCreditLedgerAccount[];
  creditLedgerSearch?: string;
  setCreditLedgerSearch?: (value: string) => void;
  selectedCreditLedger?: PosCreditSelection;
  setSelectedCreditLedger?: (value: PosCreditSelection) => void;
  isCreditLedgerLoading?: boolean;
  creditLedgerError?: string;
  creditNote?: string;
  setCreditNote?: (value: string) => void;
  paymentMode: PaymentMode;
  setPaymentMode: (value: PaymentMode) => void;
  paymentAmount: string;
  setPaymentAmount: (value: string) => void;
  addPaymentEntry: (referenceNumber?: string) => void;
  removePaymentEntry: (id: string) => void;
  setDiscountPercent: (value: number) => void;
  completePayment: () => void | Promise<void>;
  isFinalizingPayment?: boolean;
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
  creditAmount = 0,
  creditLedgerAccounts = [],
  creditLedgerSearch = "",
  setCreditLedgerSearch,
  selectedCreditLedger = null,
  setSelectedCreditLedger,
  isCreditLedgerLoading = false,
  creditLedgerError = "",
  creditNote = "",
  setCreditNote,
  paymentMode,
  setPaymentMode,
  paymentAmount,
  setPaymentAmount,
  addPaymentEntry,
  removePaymentEntry,
  setDiscountPercent,
  completePayment,
  isFinalizingPayment = false,
  onPrintProvisionalBill,
  isPrintingProvisionalBill = false,
  provisionalPrintNumber = "",
  provisionalPrintError = "",
  onClose,
}: BillingPortalProps) {
  const [paymentReference, setPaymentReference] = useState("");
  const [confirmPaymentOpen, setConfirmPaymentOpen] = useState(false);
  const isProvisional = portalMode === "provisional";
  const isFinalize = portalMode === "finalize";
  const isSettle = portalMode === "settle" || portalMode === "payment";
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
    isDigitalPayment &&
    paymentAmountNumber > 0 &&
    paymentReference.trim().length < 3;
  const canAddPayment =
    paymentAmountNumber > 0 &&
    !qrOrCardOverRemaining &&
    !digitalReferenceMissing &&
    remainingAmount > 0;
  const canCompletePayment = isFinalize
    ? placedItems.length > 0 && !isFinalizingPayment
    : remainingAmount <= 0 && !isFinalizingPayment;
  const ledgerCreditEnabled = Boolean(selectedCreditLedger);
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
        if (confirmPaymentOpen) {
          setConfirmPaymentOpen(false);
          return;
        }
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
    confirmPaymentOpen,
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
    addPaymentEntry(paymentReference.trim() || undefined);
    setPaymentReference("");
  }
  function updateDiscountByAmount(value: string) {
    const amount = Number(cleanDecimalInput(value));
    const safeGross = Math.max(Number(subtotal || 0), 0);
    if (!safeGross || Number.isNaN(amount)) {
      setDiscountPercent(0);
      return;
    }
    const maxDiscount = safeGross;
    const safeAmount = Math.min(Math.max(amount, 0), maxDiscount);
    const nextPercent = (safeAmount / safeGross) * 100;
    setDiscountPercent(Number(nextPercent.toFixed(2)));
  }
  return (
    <div className="fixed inset-0 z-[50000] bg-[radial-gradient(circle_at_top_left,#dbeafe_0,transparent_34%),linear-gradient(135deg,#f8fafc_0%,#eef2f7_48%,#e2e8f0_100%)] text-slate-950 dark:bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.16)_0,transparent_32%),linear-gradient(135deg,#070b12_0%,#0a1019_48%,#05070b_100%)] dark:text-white">
      <div className="flex h-[100dvh] flex-col overflow-hidden">
        <header className="shrink-0 border-b border-slate-200/80 bg-white/88 px-5 py-3 shadow-sm backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#080d15]/92">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="hidden h-11 w-11 shrink-0 place-items-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-700 shadow-sm dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200 sm:grid">
                <ReceiptText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-blue-600 dark:text-blue-300">
                  {isProvisional ? "Normal Bill Print" : isFinalize ? "Final Tax Invoice" : "Settlement Portal"}
                </p>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 className="truncate text-[21px] font-black leading-none tracking-[-0.02em] text-slate-950 dark:text-white">
                    {isProvisional ? "Provisional Bill" : isFinalize ? "Generate Final Tax Invoice" : "Settle Bill"}
                  </h2>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                    {activeOrder?.table?.name || "Table"}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                    #{activeOrder?.orderNumber || "ORDER"}
                  </span>
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {formatDateTime()}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
              aria-label="Close billing portal"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden p-4">
          <div className="mx-auto grid h-full min-h-0 max-w-[1540px] gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <section className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
              <ItemsBox placedItems={placedItems} />
              <div className="grid shrink-0 gap-3 2xl:grid-cols-[minmax(0,0.92fr)_minmax(360px,0.8fr)]">
                <DiscountBox
                  subtotal={subtotal}
                  discountPercent={discountPercent}
                  discountAmount={discountAmount}
                  disabled={isProvisional || isSettle}
                  setDiscountPercent={setDiscountPercent}
                  updateDiscountByAmount={updateDiscountByAmount}
                />
                <BillSummary
                  subtotal={subtotal}
                  taxableAmount={taxableAmount}
                  vat={vat}
                  discountPercent={discountPercent}
                  discountAmount={discountAmount}
                  grandTotal={grandTotal}
                />
              </div>
              {!isProvisional && !isFinalize ? (
                <StatusCards
                  unpaid={Math.max(remainingAmount, 0)}
                  paid={paidAmount}
                  credit={creditAmount}
                />
              ) : null}
            </section>
            <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto">
              {isProvisional ? (
                <ProvisionalPrintPanel
                  printNumber={provisionalPrintNumber}
                  error={provisionalPrintError}
                  isPrinting={isPrintingProvisionalBill}
                  onPrint={onPrintProvisionalBill}
                />
              ) : isFinalize ? (
                <FinalTaxInvoiceLockPanel grandTotal={grandTotal} />
              ) : (
                <>
                  <PaymentBox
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
                    remainingAmount={remainingAmount}
                  />
                  <CreditBox
                    remainingAmount={remainingAmount}
                    ledgerCreditEnabled={ledgerCreditEnabled}
                    accounts={creditLedgerAccounts}
                    search={creditLedgerSearch}
                    setSearch={setCreditLedgerSearch}
                    selectedCreditLedger={selectedCreditLedger}
                    setSelectedCreditLedger={setSelectedCreditLedger}
                    isLoading={isCreditLedgerLoading}
                    error={creditLedgerError}
                    creditNote={creditNote}
                    setCreditNote={setCreditNote}
                  />
                </>
              )}
              <div className="shrink-0 rounded-[26px] border border-slate-200 bg-white/92 p-3 shadow-xl shadow-slate-950/[0.06] backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.055] dark:shadow-black/40">
                {isProvisional ? (
                  <button
                    type="button"
                    onClick={onPrintProvisionalBill}
                    disabled={isPrintingProvisionalBill}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-600 to-amber-500 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isPrintingProvisionalBill ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Printer className="h-4 w-4" />
                    )}
                    {isPrintingProvisionalBill ? "Printing..." : "Print Normal Bill"}
                  </button>
                ) : isFinalize ? (
                  <button
                    type="button"
                    disabled={!canCompletePayment}
                    onClick={() => {
                      void Promise.resolve(completePayment()).catch(() => undefined);
                    }}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-sky-600 to-cyan-500 text-sm font-black text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isFinalizingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ReceiptText className="h-4 w-4" />
                    )}
                    {isFinalizingPayment ? "Generating..." : "Generate Final Tax Invoice"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canCompletePayment}
                    onClick={() => setConfirmPaymentOpen(true)}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 text-sm font-black text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isFinalizingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ReceiptText className="h-4 w-4" />
                    )}
                    {isFinalizingPayment ? "Settling..." : "Settle Bill"}
                  </button>
                )}
                <p className="mt-2 text-center text-[11px] font-bold leading-5 text-slate-500 dark:text-slate-400">
                  {isProvisional
                    ? "Shortcut: Ctrl + P"
                    : isFinalize
                      ? "Invoice will be locked and printed once. Settlement is done later."
                      : remainingAmount > 0
                        ? "Cover the full amount to settle this billed table."
                        : "Ready to settle this bill."}
                </p>
              </div>
            </aside>
          </div>
        </main>
        {confirmPaymentOpen ? (
          <ConfirmPaymentModal
            grandTotal={grandTotal}
            paidAmount={paidAmount}
            onCancel={() => setConfirmPaymentOpen(false)}
            onConfirm={() => {
              void Promise.resolve(completePayment()).catch(() => undefined);
            }}
            isSaving={isFinalizingPayment}
          />
        ) : null}
      </div>
    </div>
  );
}
function FinalTaxInvoiceLockPanel({ grandTotal }: { grandTotal: number }) {
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-blue-200/80 bg-white/92 p-4 text-slate-950 shadow-xl shadow-blue-950/[0.06] backdrop-blur-xl dark:border-blue-400/20 dark:bg-[#081323]/92 dark:text-blue-50 dark:shadow-black/40">
      <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-blue-500/12 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-20 -left-20 h-48 w-48 rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-blue-600 dark:text-blue-300">
              Final Invoice Lock
            </p>
            <h3 className="mt-1 text-[19px] font-black tracking-[-0.02em]">
              Generate Final Tax Invoice
            </h3>
          </div>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200">
            <ReceiptText className="h-5 w-5" />
          </div>
        </div>
        <p className="mt-3 text-sm font-semibold leading-6 text-slate-600 dark:text-blue-100/72">
          This will create the ORIGINAL fiscal invoice, lock it permanently, and mark this table as <span className="font-black text-blue-700 dark:text-blue-200">Billed / Awaiting Settlement</span>.
        </p>
        <div className="mt-4 rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50 to-cyan-50 px-4 py-4 dark:border-blue-400/20 dark:from-blue-500/12 dark:to-cyan-500/8">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-blue-600 dark:text-blue-300">
            Bill Amount
          </p>
          <p className="mt-1 text-3xl font-black tracking-[-0.04em] text-slate-950 dark:text-white">
            Rs. {formatMoney(grandTotal)}
          </p>
        </div>
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-400/20 dark:bg-amber-500/10">
          <p className="text-[12px] font-bold leading-5 text-amber-800 dark:text-amber-100/85">
            No payment will be recorded now. Use <span className="font-black">Settle Bill</span> after the customer pays.
          </p>
        </div>
      </div>
    </div>
  );
}
function ItemsBox({ placedItems }: { placedItems: any[] }) {
  const totalQty = placedItems.reduce(
    (sum: number, item: any) => sum + Number(item.quantity || 0),
    0
  );
  const totalAmount = placedItems.reduce(
    (sum: number, item: any) =>
      sum + Number(item.quantity || 0) * Number(item.price || 0),
    0
  );
  return (
    <div className="flex max-h-[38dvh] min-h-[210px] shrink-0 flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white/92 shadow-xl shadow-slate-950/[0.045] backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-black/30">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200/80 px-4 dark:border-white/[0.06]">
        <div>
          <h3 className="text-base font-black tracking-[-0.01em]">Invoice Items</h3>
          <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            {placedItems.length} item{placedItems.length === 1 ? "" : "s"} · {totalQty} qty
          </p>
        </div>
        <div className="rounded-2xl border border-blue-100 bg-blue-50 px-3 py-1.5 text-right dark:border-blue-500/20 dark:bg-blue-500/10">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-blue-600 dark:text-blue-300">
            Menu Total
          </p>
          <p className="text-sm font-black text-slate-950 dark:text-white">
            Rs. {formatMoney(totalAmount)}
          </p>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {placedItems.length === 0 ? (
          <div className="flex h-full min-h-[150px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 px-4 text-center dark:border-white/[0.08]">
            <ReceiptText className="h-9 w-9 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-sm font-black">No billable items</p>
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Send KOT/BOT before billing.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {placedItems.map((item: any, index: number) => {
              const quantity = Number(item.quantity || 0);
              const price = Number(item.price || 0);
              const lineTotal = quantity * price;
              const vatLabel = item.vatIncluded === false ? "VAT extra" : "VAT incl.";
              return (
                <div
                  key={`${item.id}-${index}`}
                  className="group flex items-center justify-between gap-4 rounded-2xl border border-transparent px-3 py-2 transition hover:border-slate-200 hover:bg-slate-50 dark:hover:border-white/[0.07] dark:hover:bg-white/[0.035]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                      {quantity}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                        {item.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Rs. {formatMoney(price)} each · {vatLabel}
                      </p>
                    </div>
                  </div>
                  <p className="shrink-0 text-right text-sm font-black text-slate-950 dark:text-white">
                    Rs. {formatMoney(lineTotal)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
function DiscountBox({
  subtotal,
  discountPercent,
  discountAmount,
  disabled,
  setDiscountPercent,
  updateDiscountByAmount,
}: {
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  disabled: boolean;
  setDiscountPercent: (value: number) => void;
  updateDiscountByAmount: (value: string) => void;
}) {
  const [amountDraft, setAmountDraft] = useState("");
  const [amountFocused, setAmountFocused] = useState(false);
  const maxDiscountAmount = Math.max(Number(subtotal || 0), 0);
  useEffect(() => {
    if (!amountFocused) {
      setAmountDraft(formatMoney(discountAmount));
    }
  }, [amountFocused, discountAmount]);
  function handlePercentChange(value: string) {
    const parsed = Number(cleanDecimalInput(value));
    const safePercent = Number.isNaN(parsed)
      ? 0
      : Math.min(Math.max(parsed, 0), 100);
    setDiscountPercent(Number(safePercent.toFixed(2)));
  }
  function handleAmountChange(value: string) {
    const cleanValue = cleanDecimalInput(value);
    setAmountDraft(cleanValue);
    const parsed = Number(cleanValue);
    if (Number.isNaN(parsed)) {
      updateDiscountByAmount("0");
      return;
    }
    const safeAmount = Math.min(Math.max(parsed, 0), maxDiscountAmount);
    updateDiscountByAmount(String(safeAmount));
  }
  function clampAmountDraft() {
    const parsed = Number(cleanDecimalInput(amountDraft));
    const safeAmount = Number.isNaN(parsed)
      ? 0
      : Math.min(Math.max(parsed, 0), maxDiscountAmount);
    setAmountDraft(formatMoney(safeAmount));
    updateDiscountByAmount(String(safeAmount));
  }
  return (
    <div className="shrink-0 rounded-[26px] border border-slate-200 bg-white/92 p-4 shadow-xl shadow-slate-950/[0.045] backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-black/30">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black tracking-[-0.01em]">Discount</h3>
          <p className="mt-1 text-xs font-semibold leading-5 text-slate-500 dark:text-slate-400">
            Applied on Taxable Gross before VAT. Max Rs. {formatMoney(maxDiscountAmount)}.
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400">
          {disabled ? "Locked" : "Editable"}
        </span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label>
          <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
            Discount %
          </span>
          <div className="flex h-11 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-inner dark:border-white/[0.08] dark:bg-black/15">
            <input
              type="text"
              inputMode="decimal"
              value={String(discountPercent)}
              disabled={disabled}
              onChange={(event) => handlePercentChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                }
              }}
              className="min-w-0 flex-1 bg-transparent px-3 text-sm font-black text-slate-950 outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:text-white"
            />
            <span className="grid w-11 place-items-center border-l border-slate-200 text-sm font-black text-slate-500 dark:border-white/[0.07] dark:text-slate-400">
              %
            </span>
          </div>
        </label>
        <label>
          <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
            Discount Amount
          </span>
          <div className="flex h-11 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-inner dark:border-white/[0.08] dark:bg-black/15">
            <span className="grid w-12 place-items-center border-r border-slate-200 text-xs font-black text-slate-500 dark:border-white/[0.07] dark:text-slate-400">
              Rs.
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={amountFocused ? amountDraft : formatMoney(discountAmount)}
              disabled={disabled}
              onFocus={() => {
                setAmountFocused(true);
                setAmountDraft(String(discountAmount || ""));
              }}
              onBlur={() => {
                clampAmountDraft();
                setAmountFocused(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  clampAmountDraft();
                  event.currentTarget.blur();
                }
              }}
              onChange={(event) => handleAmountChange(event.target.value)}
              className="min-w-0 flex-1 bg-transparent px-3 text-sm font-black text-slate-950 outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:text-white"
            />
          </div>
        </label>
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
    <div className="shrink-0 rounded-[26px] border border-slate-200 bg-white/92 p-4 shadow-xl shadow-slate-950/[0.045] backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-black/30">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black tracking-[-0.01em]">Bill Summary</h3>
          <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            IRD-ready VAT calculation
          </p>
        </div>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200">
          VAT 13%
        </span>
      </div>
      <div className="mt-3 space-y-1.5 text-sm">
        <SummaryRow label="Taxable Gross" value={`Rs. ${formatMoney(subtotal)}`} />
        <SummaryRow
          label={`Discount ${discountPercent}%`}
          value={`- Rs. ${formatMoney(discountAmount)}`}
        />
        <SummaryRow
          label="Taxable Amount"
          value={`Rs. ${formatMoney(taxableAmount)}`}
        />
        <SummaryRow label="VAT 13%" value={`Rs. ${formatMoney(vat)}`} />
        <div className="mt-3 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-cyan-50 px-4 py-3 dark:border-blue-400/20 dark:from-blue-500/12 dark:to-cyan-500/8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600 dark:text-blue-300">
                Grand Total
              </p>
              <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                Payable customer amount
              </p>
            </div>
            <p className="text-2xl font-black tracking-[-0.04em] text-slate-950 dark:text-white">
              Rs. {formatMoney(grandTotal)}
            </p>
          </div>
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
      <MiniCard label="Credit" value={credit} tone={credit > 0 ? "blue" : "amber"} />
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
  const paymentGroups = (["Cash", "QR", "Card"] as PaymentMode[]).map((mode) => {
    const entries = paymentEntries.filter((entry: any) => entry.mode === mode);
    const total = entries.reduce(
      (sum: number, entry: any) => sum + Number(entry.amount || 0),
      0
    );

    return {
      mode,
      entries,
      total,
      count: entries.length,
    };
  });

  function clearModePayments(mode: PaymentMode) {
    paymentEntries
      .filter((entry: any) => entry.mode === mode)
      .forEach((entry: any) => removePaymentEntry(entry.id));
  }

  return (
    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.035]">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-black">Payment</h3>
        <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200">
          Due Rs. {formatMoney(remainingAmount)}
        </span>
      </div>

      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-white/[0.07] dark:bg-white/[0.035]">
        <input
          type="text"
          inputMode="decimal"
          value={paymentAmount}
          onChange={(event) =>
            setPaymentAmount(cleanDecimalInput(event.target.value))
          }
          placeholder="Enter amount"
          className={[
            "h-9 w-full rounded-xl border bg-white px-3 text-sm font-black outline-none transition dark:bg-white/[0.045]",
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
                  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-black transition",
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
            placeholder={
              paymentMode === "QR"
                ? "QR reference / transaction ID"
                : "Card reference / approval code"
            }
            className={[
              "mt-2 h-9 w-full rounded-xl border bg-white px-3 text-sm font-black outline-none transition dark:bg-white/[0.045]",
              digitalReferenceMissing
                ? "border-amber-400 text-amber-700 dark:text-amber-200"
                : "border-slate-200 text-slate-950 focus:border-blue-400 dark:border-white/[0.08] dark:text-white",
            ].join(" ")}
          />
        ) : null}

        {qrOrCardOverRemaining || digitalReferenceMissing ? (
          <p
            className={[
              "mt-1.5 text-[11px] font-bold",
              qrOrCardOverRemaining
                ? "text-rose-600 dark:text-rose-300"
                : "text-amber-700 dark:text-amber-300",
            ].join(" ")}
          >
            {qrOrCardOverRemaining
              ? "QR/Card cannot exceed remaining amount. Use Cash for overpayment."
              : "Reference is required for QR/Card payments."}
          </p>
        ) : null}

        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onFillRemaining}
            disabled={remainingAmount <= 0}
            className="h-9 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            Fill Remaining
          </button>

          <button
            type="button"
            onClick={addPaymentEntry}
            disabled={!canAddPayment}
            className="h-9 rounded-xl bg-blue-600 text-sm font-black text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Add Payment
          </button>
        </div>
      </div>

      {paymentEntries.length > 0 ? (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {paymentGroups.map((group) => {
            const Icon = getPaymentIcon(group.mode);
            const hasPayment = group.count > 0;

            return (
              <div
                key={group.mode}
                className={[
                  "min-w-0 rounded-xl border px-2 py-1.5",
                  hasPayment
                    ? "border-emerald-200 bg-emerald-50 dark:border-emerald-400/20 dark:bg-emerald-500/10"
                    : "border-slate-200 bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.03]",
                ].join(" ")}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Icon
                      className={[
                        "h-3.5 w-3.5 shrink-0",
                        hasPayment
                          ? "text-emerald-600 dark:text-emerald-300"
                          : "text-slate-400",
                      ].join(" ")}
                    />
                    <p
                      className={[
                        "truncate text-[11px] font-black",
                        hasPayment
                          ? "text-emerald-800 dark:text-emerald-100"
                          : "text-slate-500 dark:text-slate-400",
                      ].join(" ")}
                    >
                      {group.mode}
                    </p>
                  </div>

                  {hasPayment ? (
                    <button
                      type="button"
                      onClick={() => clearModePayments(group.mode)}
                      className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-emerald-700/70 transition hover:bg-rose-500/10 hover:text-rose-600 dark:text-emerald-200/70 dark:hover:text-rose-300"
                      title={`Clear ${group.mode} payments`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>

                <p
                  className={[
                    "mt-0.5 truncate text-xs font-black",
                    hasPayment
                      ? "text-emerald-900 dark:text-emerald-50"
                      : "text-slate-400 dark:text-slate-500",
                  ].join(" ")}
                >
                  Rs. {formatMoney(group.total)}
                </p>

                <p className="mt-0.5 text-[10px] font-bold text-slate-400 dark:text-slate-500">
                  {group.count} entr{group.count === 1 ? "y" : "ies"}
                </p>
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
  accounts,
  search,
  setSearch,
  selectedCreditLedger,
  setSelectedCreditLedger,
  isLoading,
  error,
  creditNote,
  setCreditNote,
}: {
  remainingAmount: number;
  ledgerCreditEnabled: boolean;
  accounts: PosCreditLedgerAccount[];
  search: string;
  setSearch?: (value: string) => void;
  selectedCreditLedger: PosCreditSelection;
  setSelectedCreditLedger?: (value: PosCreditSelection) => void;
  isLoading: boolean;
  error: string;
  creditNote: string;
  setCreditNote?: (value: string) => void;
}) {
  const [creditParty, setCreditParty] = useState<"Customer" | "Staff">("Customer");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pendingAccount, setPendingAccount] = useState<PosCreditLedgerAccount | null>(null);
  const creditBoxRef = useRef<HTMLDivElement | null>(null);
  const creditSearchRef = useRef<HTMLInputElement | null>(null);
  function stopEscEvent(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }
  function toNumber(value: unknown) {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  function getAccountType(account: PosCreditLedgerAccount) {
    return String(account.type || "").toLowerCase();
  }
  function isMatchingParty(account: PosCreditLedgerAccount) {
    const type = getAccountType(account);
    if (creditParty === "Customer") return type === "customer";
    return type === "staff";
  }
  function isBlocked(account: PosCreditLedgerAccount) {
    const status = String(account.status || "").toLowerCase();
    return (
      status === "blocked" ||
      status === "archived" ||
      account.isOverCreditLimit === true
    );
  }
  function getAvailableCredit(account: PosCreditLedgerAccount) {
    const directAvailable = account.availableCredit;
    if (
      directAvailable !== null &&
      directAvailable !== undefined &&
      directAvailable !== ""
    ) {
      return Math.max(toNumber(directAvailable), 0);
    }
    const limit = toNumber(account.creditLimit);
    const balance = toNumber(account.currentBalance);
    if (limit <= 0) return Math.max(remainingAmount, 0);
    return Math.max(limit - balance, 0);
  }
  const selectableAccounts = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return accounts
      .filter((account) => {
        const status = String(account.status || "Active").toLowerCase();
        if (status === "archived") return false;
        if (!isMatchingParty(account)) return false;
        if (!keyword) return true;
        const haystack = [
          account.name,
          account.code,
          account.phone,
          account.status,
          account.type,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(keyword);
      })
      .slice(0, 8);
  }, [accounts, search, creditParty, remainingAmount]);
  const enabledAccounts = useMemo(() => {
    return selectableAccounts.filter((account) => {
      return (
        !isBlocked(account) &&
        getAvailableCredit(account) > 0 &&
        remainingAmount > 0
      );
    });
  }, [selectableAccounts, remainingAmount]);
  useEffect(() => {
    if (!dropdownOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && creditBoxRef.current?.contains(target)) return;
      setDropdownOpen(false);
      setActiveIndex(0);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      stopEscEvent(event);
      setDropdownOpen(false);
      setActiveIndex(0);
      creditSearchRef.current?.blur();
    }
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [dropdownOpen]);
  useEffect(() => {
    setActiveIndex(0);
  }, [search, creditParty]);
  function resetSelection() {
    setPendingAccount(null);
    setSelectedCreditLedger?.(null);
    setCreditNote?.("");
  }
  function changeParty(nextParty: "Customer" | "Staff") {
    setCreditParty(nextParty);
    setSearch?.("");
    resetSelection();
    setDropdownOpen(false);
    setActiveIndex(0);
  }
  function choosePendingAccount(account: PosCreditLedgerAccount) {
    if (isBlocked(account)) return;
    const availableCredit = getAvailableCredit(account);
    if (availableCredit <= 0 || remainingAmount <= 0) return;
    setPendingAccount(account);
    setSearch?.(account.name);
    setSelectedCreditLedger?.(null);
    setDropdownOpen(false);
    setActiveIndex(0);
  }
  function applyCredit() {
    if (!pendingAccount) return;
    const availableCredit = getAvailableCredit(pendingAccount);
    const creditAmount = Math.min(Math.max(remainingAmount, 0), availableCredit);
    if (creditAmount <= 0) return;
    setSelectedCreditLedger?.({
      accountId: pendingAccount.id,
      accountName: pendingAccount.name,
      amount: creditAmount,
    });
  }
  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (dropdownOpen) {
        stopEscEvent(event.nativeEvent);
        setDropdownOpen(false);
        setActiveIndex(0);
        creditSearchRef.current?.blur();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        return;
      }
      setActiveIndex((current) => {
        if (enabledAccounts.length === 0) return 0;
        return Math.min(current + 1, enabledAccounts.length - 1);
      });
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        return;
      }
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        return;
      }
      const account = enabledAccounts[activeIndex];
      if (account) choosePendingAccount(account);
    }
  }
  const canApplyCredit =
    !!pendingAccount &&
    getAvailableCredit(pendingAccount) > 0 &&
    remainingAmount > 0;
  return (
    <div
      ref={creditBoxRef}
      className="shrink-0 rounded-2xl border border-orange-200 bg-orange-50/80 p-2.5 shadow-sm dark:border-orange-400/20 dark:bg-[#130c05]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-950 dark:text-orange-50">
            Credit
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-orange-800/75 dark:text-orange-200/70">
            Ledger account required · Unpaid Rs. {formatMoney(remainingAmount)}
          </p>
        </div>
        {selectedCreditLedger || pendingAccount ? (
          <button
            type="button"
            onClick={() => {
              setSearch?.("");
              resetSelection();
              setDropdownOpen(false);
              creditSearchRef.current?.focus();
            }}
            className="rounded-lg border border-orange-200 bg-white px-2 py-1 text-[11px] font-black text-orange-700 transition hover:bg-orange-100 dark:border-orange-400/20 dark:bg-white/[0.04] dark:text-orange-100 dark:hover:bg-orange-500/[0.10]"
          >
            Clear
          </button>
        ) : null}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-orange-200 bg-white p-1 dark:border-orange-400/15 dark:bg-white/[0.035]">
        {(["Customer", "Staff"] as const).map((party) => {
          const active = creditParty === party;
          return (
            <button
              key={party}
              type="button"
              onClick={() => changeParty(party)}
              className={[
                "h-8 rounded-lg text-sm font-black transition",
                active
                  ? "bg-orange-500 text-white"
                  : "text-slate-500 hover:bg-orange-50 hover:text-orange-700 dark:text-orange-100/60 dark:hover:bg-orange-500/[0.10] dark:hover:text-orange-100",
              ].join(" ")}
            >
              {party}
            </button>
          );
        })}
      </div>
      <div className="relative mt-2">
        <div className="flex h-9 items-center gap-2 rounded-xl border border-orange-200 bg-white px-3 transition focus-within:border-orange-400 dark:border-orange-400/15 dark:bg-white/[0.035] dark:focus-within:border-orange-300/45">
          <Search className="h-4 w-4 shrink-0 text-orange-500/70 dark:text-orange-300/65" />
          <input
            ref={creditSearchRef}
            value={search}
            onFocus={() => setDropdownOpen(true)}
            onClick={() => setDropdownOpen(true)}
            onKeyDown={handleSearchKeyDown}
            onChange={(event) => {
              setSearch?.(event.target.value);
              setPendingAccount(null);
              setSelectedCreditLedger?.(null);
              setDropdownOpen(true);
              setActiveIndex(0);
            }}
            placeholder={
              creditParty === "Customer"
                ? "Search customer ledger account..."
                : "Search staff ledger account..."
            }
            className="min-w-0 flex-1 bg-transparent text-sm font-bold text-slate-950 outline-none placeholder:text-slate-400 dark:text-orange-50 dark:placeholder:text-orange-200/35"
          />
        </div>
        {dropdownOpen ? (
          <div className="absolute left-0 right-0 top-[42px] z-50 max-h-56 overflow-y-auto rounded-xl border border-orange-200 bg-white p-1 shadow-[0_18px_45px_rgba(15,23,42,0.18)] dark:border-orange-300/[0.16] dark:bg-[#100b07] dark:shadow-[0_18px_45px_rgba(0,0,0,0.62)]">
            {isLoading ? (
              <div className="px-3 py-3 text-xs font-bold text-slate-500 dark:text-orange-200/60">
                Loading {creditParty.toLowerCase()} ledger accounts...
              </div>
            ) : selectableAccounts.length === 0 ? (
              <div className="px-3 py-3 text-xs font-bold text-slate-500 dark:text-orange-200/60">
                No {creditParty.toLowerCase()} ledger account found.
              </div>
            ) : (
              selectableAccounts.map((account) => {
                const blocked = isBlocked(account);
                const availableCredit = getAvailableCredit(account);
                const disabled =
                  blocked || availableCredit <= 0 || remainingAmount <= 0;
                const enabledPosition = enabledAccounts.findIndex(
                  (enabled) => enabled.id === account.id
                );
                const active = enabledPosition === activeIndex && !disabled;
                const selected =
                  pendingAccount?.id === account.id ||
                  selectedCreditLedger?.accountId === account.id;
                return (
                  <button
                    key={account.id}
                    type="button"
                    disabled={disabled}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => {
                      if (enabledPosition >= 0) setActiveIndex(enabledPosition);
                    }}
                    onClick={() => choosePendingAccount(account)}
                    className={[
                      "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
                      active
                        ? "border-orange-400/25 bg-orange-500/[0.12] text-orange-950 dark:border-orange-300/20 dark:bg-orange-500/[0.16] dark:text-orange-50"
                        : selected
                          ? "border-orange-400/20 bg-orange-500/[0.08] text-orange-950 dark:border-orange-300/15 dark:bg-orange-500/[0.10] dark:text-orange-50"
                          : "border-transparent text-orange-950/75 hover:bg-orange-500/[0.07] hover:text-orange-950 dark:text-orange-100/65 dark:hover:bg-orange-500/[0.08] dark:hover:text-orange-50",
                    ].join(" ")}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black">
                        {account.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold opacity-65">
                        {creditParty} · {account.status || "Active"}
                        {account.phone ? ` · ${account.phone}` : ""}
                        {blocked ? " · Disabled" : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs font-black">
                        Rs. {formatMoney(availableCredit)}
                      </p>
                      <p className="text-[10px] font-bold opacity-55">
                        available
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : null}
      </div>
      {error ? (
        <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/10 dark:text-rose-100">
          {error}
        </p>
      ) : null}
      {pendingAccount ? (
        <div className="mt-2 rounded-xl border border-orange-200 bg-white px-3 py-2 dark:border-orange-400/20 dark:bg-white/[0.035]">
          <p className="text-xs font-black text-slate-950 dark:text-orange-50">
            {pendingAccount.name}
          </p>
          <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-orange-200/70">
            Ready to apply credit: Rs.{" "}
            {formatMoney(
              Math.min(
                Math.max(remainingAmount, 0),
                getAvailableCredit(pendingAccount)
              )
            )}
          </p>
        </div>
      ) : selectedCreditLedger ? (
        <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/20 dark:bg-emerald-500/10">
          <p className="text-xs font-black text-emerald-800 dark:text-emerald-100">
            {selectedCreditLedger.accountName}
          </p>
          <p className="mt-0.5 text-xs font-bold text-emerald-700/80 dark:text-emerald-200/75">
            Credit applied: Rs. {formatMoney(selectedCreditLedger.amount)}
          </p>
        </div>
      ) : null}
      <input
        type="text"
        value={creditNote}
        onChange={(event) => setCreditNote?.(event.target.value)}
        placeholder="Credit note..."
        className="mt-2 h-8 w-full rounded-xl border border-orange-200 bg-white px-3 text-sm font-semibold text-slate-950 outline-none placeholder:text-slate-400 focus:border-orange-400 dark:border-orange-400/15 dark:bg-white/[0.035] dark:text-orange-50 dark:placeholder:text-orange-200/35 dark:focus:border-orange-300/45"
      />
      <button
        type="button"
        onClick={applyCredit}
        disabled={!canApplyCredit}
        className="mt-2 h-8 w-full rounded-xl bg-orange-500 text-sm font-black text-white transition hover:bg-orange-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-white/[0.05] dark:disabled:text-white/35"
      >
        {!pendingAccount
          ? "Select valid ledger account first"
          : remainingAmount <= 0
            ? "No remaining amount"
            : getAvailableCredit(pendingAccount) <= 0
              ? "No available credit"
              : "Set Remaining as Credit"}
      </button>
    </div>
  );
}
function ConfirmPaymentModal({
  grandTotal,
  paidAmount,
  onCancel,
  onConfirm,
  isSaving,
}: {
  grandTotal: number;
  paidAmount: number;
  onCancel: () => void;
  onConfirm: () => void;
  isSaving: boolean;
}) {
  return (
    <div className="absolute inset-0 z-[10] flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-sm dark:bg-black/55">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-2xl shadow-slate-950/20 dark:border-white/[0.09] dark:bg-[#101722] dark:text-white dark:shadow-black/60">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600 dark:text-blue-300">
          Confirm Payment
        </p>
        <h3 className="mt-1 text-lg font-black">Finalize this bill?</h3>
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-slate-800 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-slate-200">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Grand Total</span>
            <span>Rs. {formatMoney(grandTotal)}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Paid</span>
            <span>Rs. {formatMoney(paidAmount)}</span>
          </div>
        </div>
        <p className="mt-3 text-[12px] font-semibold leading-5 text-slate-500 dark:text-slate-400">
          This will create the final fiscal invoice, lock the order, and release the table.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            Go Back
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSaving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-black text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ReceiptText className="h-4 w-4" />}
            Finalize
          </button>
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

