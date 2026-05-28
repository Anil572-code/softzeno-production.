"use client";
import {
  AlertTriangle,
  Archive,
  Banknote,
  BarChart3,
  Boxes,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Database,
  Download,
  FileText,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  WalletCards,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "../../services/api";
type ReportKey =
  | "Overview"
  | "Fiscal / IRD"
  | "Invoices"
  | "Payments"
  | "Cash Drawer"
  | "Ledger"
  | "Inventory"
  | "CBMS Sync"
  | "Exports"
  | "Settings";
type RangeMode = "today" | "30days";
type RowTone = "clear" | "attention" | "danger" | "info";
type DetailKind = "overview" | "invoice" | "payment" | "cash" | "ledger" | "inventory" | "cbms" | "export" | "settings";
type KpiFilter =
  | "all"
  | "clear"
  | "attention"
  | "danger"
  | "pending"
  | "settlement"
  | "voided"
  | "active"
  | "archived"
  | "lowStock"
  | "sales"
  | "payments"
  | "cash"
  | "ledger"
  | "inventory"
  | "cbms"
  | "invoices";
type ReportOverview = {
  range: { from: string; to: string };
  sales: {
    invoiceCount: number;
    voidedInvoiceCount: number;
    taxableAmount: string;
    vatAmount: string;
    grandTotal: string;
    averageTicket: string;
  };
  payments: {
    receiptCount: number;
    total: string;
    cash: string;
    qr: string;
    card: string;
    credit: string;
    mixed: string;
    pendingSettlement: string;
  };
  cash: {
    sessionCount: number;
    openSessions: number;
    closedSessions: number;
    expectedCash: string;
    cashIn: string;
    cashOut: string;
    difference: string;
  };
  cbms: { pending: number; success: number; failed: number; skipped: number };
  ledger: {
    customerDue: string;
    supplierPayable: string;
    activeAccounts: number;
    blockedAccounts: number;
    archivedAccounts: number;
  };
  inventory: {
    activeItems: number;
    lowStockItems: number;
    expiredBatches: number;
    stockValue: string;
  };
  certificationNote: string;
};
type ReportNavItem = {
  label: ReportKey;
  short: string;
  eyebrow: string;
  description: string;
  icon: LucideIcon;
};
type ReportRow = {
  id: string;
  area: string;
  primary: string;
  details: string;
  status: string;
  tone: RowTone;
  target?: ReportKey;
  kind?: DetailKind;
  raw?: Record<string, unknown>;
};
type MetricCardModel = {
  key: string;
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  tone: string;
  filter: KpiFilter;
};
type TaxInvoiceReport = {
  range: { from: string; to: string };
  count: number;
  totals: {
    grandTotal: string;
    vatAmount: string;
    taxableAmount: string;
    nonTaxableAmount: string;
  };
  invoices: Array<Record<string, unknown>>;
};
type TaxInvoiceDetail = Record<string, unknown> & {
  items?: Array<Record<string, unknown>>;
  cbmsSyncLogs?: Array<Record<string, unknown>>;
  printLogs?: Array<Record<string, unknown>>;
  fiscalYear?: Record<string, unknown> | null;
  order?: Record<string, unknown> | null;
};
type PaymentReceiptReport = {
  range: { from: string; to: string };
  count: number;
  totals: {
    total: string;
    cash: string;
    qr: string;
    card: string;
    credit: string;
    mixed: string;
  };
  payments: Array<Record<string, unknown>>;
};
type CashSessionReport = {
  range: { from: string; to: string };
  count: number;
  totals: {
    openingCash: string;
    expectedCash: string;
    countedCash: string;
    cashIn: string;
    cashOut: string;
    difference: string;
  };
  sessions: Array<Record<string, unknown>>;
};
type CashSessionDetail = {
  session?: Record<string, unknown>;
  payments?: Array<Record<string, unknown>>;
  movements?: Array<Record<string, unknown>>;
};
type CbmsSyncReport = {
  range: { from: string; to: string };
  counts: {
    pending: number;
    success: number;
    failed: number;
    skipped: number;
  };
  logs: Array<Record<string, unknown>>;
};
type LedgerSummaryReport = {
  range: { from: string; to: string };
  summary: {
    customerDue: string;
    supplierPayable: string;
    blockedAccounts: number;
    archivedAccounts: number;
    periodDebit: string;
    periodCredit: string;
    voidedEntries: number;
  };
  topAccounts: Array<Record<string, unknown>>;
  recentEntries: Array<Record<string, unknown>>;
};
type InventorySummaryReport = {
  range: { from: string; to: string };
  summary: {
    activeItems: number;
    lowStockItems: number;
    expiredBatches: number;
    stockValue: string;
    movementQuantity: string;
    movementValue: string;
    movementsByAction: Record<string, number>;
  };
  lowStockItems: Array<Record<string, unknown>>;
  expiredBatches: Array<Record<string, unknown>>;
  recentMovements: Array<Record<string, unknown>>;
};
type ReportsData = {
  overview: ReportOverview;
  taxInvoices: TaxInvoiceReport;
  payments: PaymentReceiptReport;
  cashSessions: CashSessionReport;
  cbms: CbmsSyncReport;
  ledger: LedgerSummaryReport;
  inventory: InventorySummaryReport;
};
const views: ReportNavItem[] = [
  {
    label: "Overview",
    short: "Overview",
    eyebrow: "Overview",
    description: "High-level reporting health across sales, payments, cash, ledger, inventory, and CBMS.",
    icon: BarChart3,
  },
  {
    label: "Fiscal / IRD",
    short: "Fiscal",
    eyebrow: "Compliance",
    description: "IRD-ready VAT, finalized invoice, void, print, and CBMS visibility.",
    icon: ShieldCheck,
  },
  {
    label: "Invoices",
    short: "Invoices",
    eyebrow: "Invoice Register",
    description: "Tax invoice register with customer, VAT, total, status, and fiscal audit details.",
    icon: Receipt,
  },
  {
    label: "Payments",
    short: "Payments",
    eyebrow: "Receipt Control",
    description: "Payment receipts, methods, settlement status, cash/QR/card split, and collections.",
    icon: WalletCards,
  },
  {
    label: "Cash Drawer",
    short: "Cash sessions",
    eyebrow: "Cash Control",
    description: "Cash sessions, opening cash, expected cash, cash in/out, and drawer differences.",
    icon: Banknote,
  },
  {
    label: "Ledger",
    short: "Credit control",
    eyebrow: "Credit Control",
    description: "Customer dues, supplier payables, active/blocked/archived accounts, and ledger movement.",
    icon: ClipboardList,
  },
  {
    label: "Inventory",
    short: "Stock reports",
    eyebrow: "Stock Control",
    description: "Stock value, low stock, expiry alerts, movement value, and recent stock history.",
    icon: Archive,
  },
  {
    label: "CBMS Sync",
    short: "Sync queue",
    eyebrow: "Sync Queue",
    description: "Pending, successful, failed, skipped CBMS logs and invoice sync visibility.",
    icon: Database,
  },
  {
    label: "Exports",
    short: "Download files",
    eyebrow: "Exports",
    description: "Export loaded reports for accountant review, backup, and external checking.",
    icon: Download,
  },
  {
    label: "Settings",
    short: "Report setup",
    eyebrow: "Settings",
    description: "Report range, compliance note, and future report configuration area.",
    icon: SlidersHorizontal,
  },
];

type OfficialPageLink = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
};
function getOfficialPageForView(view: ReportKey): OfficialPageLink | null {
  if (view === "Overview") {
    return {
      href: "/dashboard",
      label: "Open Dashboard",
      description: "Go to the main business dashboard.",
      icon: BarChart3,
    };
  }
  if (view === "Fiscal / IRD" || view === "Invoices" || view === "CBMS Sync") {
    return {
      href: "/billing",
      label: "Open Billing",
      description: "Go to billing and fiscal invoice tools.",
      icon: Receipt,
    };
  }
  if (view === "Payments" || view === "Cash Drawer") {
    return {
      href: "/payments",
      label: "Open Payments",
      description: "Go to payment receipts, cash drawer, and settlements.",
      icon: WalletCards,
    };
  }
  if (view === "Ledger") {
    return {
      href: "/ledger",
      label: "Open Ledger",
      description: "Go to ledger and credit control.",
      icon: ClipboardList,
    };
  }
  if (view === "Inventory") {
    return {
      href: "/inventory",
      label: "Open Inventory",
      description: "Go to stock, batches, movements, and suppliers.",
      icon: Boxes,
    };
  }
  if (view === "Settings") {
    return {
      href: "/settings",
      label: "Open Settings",
      description: "Go to system settings.",
      icon: SlidersHorizontal,
    };
  }
  return null;
}
function n(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
function s(value: unknown, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}
function money(value: unknown) {
  return `Rs. ${n(value).toLocaleString("en-NP", {
    minimumFractionDigits: n(value) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
function getNested(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}
function formatDateTime(value?: unknown) {
  if (!value) return "-";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-NP", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function getRange(rangeMode: RangeMode) {
  const to = new Date();
  const from = new Date();
  if (rangeMode === "today") {
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
  } else {
    from.setDate(from.getDate() - 30);
    from.setHours(0, 0, 0, 0);
  }
  return { from, to };
}
function reportUrl(path: string, rangeMode: RangeMode) {
  const { from, to } = getRange(rangeMode);
  const params = new URLSearchParams({
    from: from.toISOString(),
    to: to.toISOString(),
    take: "200",
  });
  return `${path}?${params.toString()}`;
}
function exportJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
function statusClass(tone: RowTone) {
  if (tone === "danger") {
    return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300";
  }
  if (tone === "attention") {
    return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300";
  }
  if (tone === "info") {
    return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300";
  }
  return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300";
}
function rowMatches(row: ReportRow, query: string) {
  if (!query.trim()) return true;
  return [row.area, row.primary, row.details, row.status]
    .join(" ")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
function rowMatchesFilter(row: ReportRow, filter: KpiFilter) {
  const haystack = `${row.area} ${row.status} ${row.details} ${row.kind ?? ""}`.toLowerCase();
  const area = row.area.toLowerCase();
  if (filter === "all") return true;
  if (filter === "sales") return area === "sales";
  if (filter === "payments") return area === "payments" || row.kind === "payment";
  if (filter === "cash") return area === "cash" || row.kind === "cash";
  if (filter === "ledger") return area === "ledger" || row.kind === "ledger";
  if (filter === "inventory") return area === "inventory" || row.kind === "inventory";
  if (filter === "cbms") return area === "cbms" || row.kind === "cbms";
  if (filter === "invoices") return row.kind === "invoice" || area.includes("invoice");
  if (filter === "clear") return row.tone === "clear";
  if (filter === "attention") return row.tone === "attention";
  if (filter === "danger") return row.tone === "danger";
  if (filter === "pending") return haystack.includes("pending");
  if (filter === "settlement") return haystack.includes("settlement");
  if (filter === "voided") return haystack.includes("void");
  if (filter === "active") return haystack.includes("active");
  if (filter === "archived") return haystack.includes("archived");
  if (filter === "lowStock") return haystack.includes("low");
  return true;
}

function overviewRows(overview: ReportOverview): ReportRow[] {
  const ledgerDue = n(overview.ledger.customerDue) + n(overview.ledger.supplierPayable);
  return [
    {
      id: "overview-sales",
      area: "Sales",
      primary: money(overview.sales.grandTotal),
      details: `${overview.sales.invoiceCount} invoices • VAT ${money(overview.sales.vatAmount)}`,
      status: overview.sales.voidedInvoiceCount > 0 ? "Review" : "Clear",
      tone: overview.sales.voidedInvoiceCount > 0 ? "attention" : "clear",
      target: "Fiscal / IRD",
      kind: "overview",
    },
    {
      id: "overview-payments",
      area: "Payments",
      primary: money(overview.payments.total),
      details: `${overview.payments.receiptCount} receipts • QR ${money(overview.payments.qr)}`,
      status: n(overview.payments.pendingSettlement) > 0 ? "Settlement" : "Clear",
      tone: n(overview.payments.pendingSettlement) > 0 ? "attention" : "clear",
      target: "Payments",
      kind: "overview",
    },
    {
      id: "overview-cash",
      area: "Cash",
      primary: money(overview.cash.expectedCash),
      details: `${overview.cash.openSessions} open • ${overview.cash.closedSessions} closed`,
      status: n(overview.cash.difference) !== 0 ? "Difference" : "Clear",
      tone: n(overview.cash.difference) !== 0 ? "danger" : "clear",
      target: "Cash Drawer",
      kind: "overview",
    },
    {
      id: "overview-ledger",
      area: "Ledger",
      primary: money(ledgerDue),
      details: `Due ${money(overview.ledger.customerDue)} • Payable ${money(overview.ledger.supplierPayable)}`,
      status: ledgerDue > 0 ? "Review" : "Clear",
      tone: ledgerDue > 0 ? "attention" : "clear",
      target: "Ledger",
      kind: "overview",
    },
    {
      id: "overview-inventory",
      area: "Inventory",
      primary: money(overview.inventory.stockValue),
      details: `${overview.inventory.activeItems} active • ${overview.inventory.lowStockItems} low stock`,
      status: overview.inventory.lowStockItems > 0 ? "Attention" : "Healthy",
      tone: overview.inventory.lowStockItems > 0 ? "attention" : "clear",
      target: "Inventory",
      kind: "overview",
    },
    {
      id: "overview-cbms",
      area: "CBMS",
      primary: `${overview.cbms.pending} pending`,
      details: `${overview.cbms.success} synced • ${overview.cbms.failed} failed`,
      status: overview.cbms.failed > 0 ? "Failed" : overview.cbms.pending > 0 ? "Pending" : "Clear",
      tone: overview.cbms.failed > 0 ? "danger" : overview.cbms.pending > 0 ? "attention" : "clear",
      target: "CBMS Sync",
      kind: "overview",
    },
  ];
}
function invoiceRows(report: TaxInvoiceReport): ReportRow[] {
  return report.invoices.map<ReportRow>((invoice, index) => ({
    id: s(invoice.id, `invoice-${index}`),
    area: s(invoice.invoiceCode ?? invoice.invoiceNumber, "Invoice"),
    primary: money(invoice.grandTotal),
    details: `${s(invoice.customerName, "Walk-in")} • VAT ${money(invoice.vatAmount)} • ${formatDateTime(invoice.finalizedAt)}`,
    status: s(invoice.status, "Unknown"),
    tone: s(invoice.status).toUpperCase().includes("VOID") ? "danger" : "clear",
    target: "Invoices",
    kind: "invoice",
    raw: invoice,
  }));
}
function paymentRows(report: PaymentReceiptReport): ReportRow[] {
  return report.payments.map<ReportRow>((payment, index) => ({
    id: s(payment.id, `payment-${index}`),
    area: s(payment.receiptNumber, "Receipt"),
    primary: money(payment.amount),
    details: `${s(payment.method)} • ${s(payment.accountName ?? payment.sourceReference, "POS payment")} • ${formatDateTime(payment.receivedAt)}`,
    status: s(payment.settlementStatus ?? payment.status),
    tone: s(payment.settlementStatus).toLowerCase().includes("pending") ? "attention" : "clear",
    target: "Payments",
    kind: "payment",
    raw: payment,
  }));
}
function cashRows(report: CashSessionReport): ReportRow[] {
  return report.sessions.map<ReportRow>((session, index) => ({
    id: s(session.id, `cash-${index}`),
    area: s(session.sessionNumber, "Cash Session"),
    primary: money(session.expectedCash),
    details: `In ${money(session.cashIn)} • Out ${money(session.cashOut)} • Diff ${money(session.difference)}`,
    status: s(session.status, "Unknown"),
    tone: n(session.difference) !== 0 ? "danger" : "clear",
    target: "Cash Drawer",
    kind: "cash",
    raw: session,
  }));
}
function cbmsRows(report: CbmsSyncReport): ReportRow[] {
  return report.logs.map<ReportRow>((log, index) => {
    const invoice = getNested(log, "taxInvoice");
    return {
      id: s(log.id, `cbms-${index}`),
      area: invoice ? s(invoice.invoiceCode ?? invoice.invoiceNumber, "Invoice") : "CBMS Log",
      primary: s(log.status),
      details: `${invoice ? money(invoice.grandTotal) : "No invoice"} • ${s(log.lastError, "No error")} • ${formatDateTime(log.createdAt)}`,
      status: s(log.status),
      tone: s(log.status).toUpperCase().includes("FAILED")
        ? "danger"
        : s(log.status).toUpperCase().includes("PENDING")
          ? "attention"
          : "clear",
      target: "CBMS Sync",
      kind: "cbms",
      raw: log,
    };
  });
}
function ledgerRows(report: LedgerSummaryReport): ReportRow[] {
  if (report.topAccounts.length > 0) {
    return report.topAccounts.map<ReportRow>((account, index) => ({
      id: s(account.id, `ledger-account-${index}`),
      area: s(account.name, "Ledger account"),
      primary: money(account.currentBalance),
      details: `${s(account.type)} • ${s(account.phone, "No phone")} • ${s(account.code, "No code")}`,
      status: s(account.status),
      tone: s(account.status).toLowerCase().includes("blocked") || s(account.status).toLowerCase().includes("archived") ? "attention" : "clear",
      target: "Ledger",
      kind: "ledger",
      raw: account,
    }));
  }
  return report.recentEntries.map<ReportRow>((entry, index) => {
    const account = getNested(entry, "account");
    return {
      id: s(entry.id, `ledger-entry-${index}`),
      area: account ? s(account.name) : s(entry.kind, "Ledger entry"),
      primary: `${money(entry.debitAmount)} / ${money(entry.creditAmount)}`,
      details: `${s(entry.kind)} • ${s(entry.description)} • ${formatDateTime(entry.createdAt)}`,
      status: entry.isVoided ? "Voided" : s(entry.direction),
      tone: entry.isVoided ? "danger" : "info",
      target: "Ledger",
      kind: "ledger",
      raw: entry,
    };
  });
}
function inventoryRows(report: InventorySummaryReport): ReportRow[] {
  const lowRows = report.lowStockItems.map<ReportRow>((item, index) => ({
    id: s(item.id, `low-stock-${index}`),
    area: s(item.name, "Inventory item"),
    primary: `${s(item.currentStock, "0")} ${s(item.unit, "")}`,
    details: `${s(item.section)} • Low ${s(item.lowStockLimit, "0")} • Value ${money(n(item.currentStock) * n(item.costPrice))}`,
    status: "Low Stock",
    tone: "attention",
    target: "Inventory",
    kind: "inventory",
    raw: item,
  }));
  const movementRows = report.recentMovements.slice(0, 80).map<ReportRow>((movement, index) => {
    const item = getNested(movement, "item");
    return {
      id: s(movement.id, `movement-${index}`),
      area: item ? s(item.name) : "Stock movement",
      primary: `${s(movement.quantity, "0")} ${item ? s(item.unit, "") : ""}`,
      details: `${s(movement.actionType)} • ${money(movement.totalCost)} • ${formatDateTime(movement.createdAt)}`,
      status: s(movement.actionType),
      tone: s(movement.actionType).toUpperCase().includes("WASTAGE") ? "attention" : "info",
      target: "Inventory",
      kind: "inventory",
      raw: movement,
    };
  });
  return [...lowRows, ...movementRows];
}
function exportRows(data: ReportsData): ReportRow[] {
  return [
    {
      id: "export-overview",
      area: "Overview Export",
      primary: "JSON",
      details: "Sales, payment, cash, ledger, inventory and CBMS summary",
      status: "Ready",
      tone: "clear",
      target: "Overview",
      kind: "export",
    },
    {
      id: "export-invoices",
      area: "Invoice Register",
      primary: `${data.taxInvoices.count} rows`,
      details: "Tax invoices with VAT and fiscal status",
      status: "Ready",
      tone: "clear",
      target: "Invoices",
      kind: "export",
    },
    {
      id: "export-payments",
      area: "Payment Receipts",
      primary: `${data.payments.count} rows`,
      details: "Cash, QR, card and settlement report",
      status: "Ready",
      tone: "clear",
      target: "Payments",
      kind: "export",
    },
    {
      id: "export-cbms",
      area: "CBMS Logs",
      primary: `${data.cbms.logs.length} rows`,
      details: "Pending, synced, failed and skipped sync logs",
      status: "Ready",
      tone: "clear",
      target: "CBMS Sync",
      kind: "export",
    },
  ];
}
function settingsRows(data: ReportsData): ReportRow[] {
  return [
    {
      id: "settings-range",
      area: "Date Range",
      primary: formatDateTime(data.overview.range.from),
      details: `To ${formatDateTime(data.overview.range.to)}`,
      status: "Active",
      tone: "info",
      kind: "settings",
    },
    {
      id: "settings-fiscal-note",
      area: "Certification Note",
      primary: "IRD/CBMS-ready foundation",
      details: data.overview.certificationNote,
      status: "Review",
      tone: "attention",
      kind: "settings",
    },
  ];
}
function buildRowsForView(view: ReportKey, data: ReportsData) {
  if (view === "Overview") return overviewRows(data.overview);
  if (view === "Fiscal / IRD") return invoiceRows(data.taxInvoices);
  if (view === "Invoices") return invoiceRows(data.taxInvoices);
  if (view === "Payments") return paymentRows(data.payments);
  if (view === "Cash Drawer") return cashRows(data.cashSessions);
  if (view === "Ledger") return ledgerRows(data.ledger);
  if (view === "Inventory") return inventoryRows(data.inventory);
  if (view === "CBMS Sync") return cbmsRows(data.cbms);
  if (view === "Exports") return exportRows(data);
  if (view === "Settings") return settingsRows(data);
  return [];
}
function buildMetricsForView(view: ReportKey, data: ReportsData | null, rangeMode: RangeMode): MetricCardModel[] {
  if (!data) {
    return [
      { key: "loading-1", label: "Loading", value: "—", hint: "Backend report", icon: BarChart3, tone: "blue", filter: "all" },
      { key: "loading-2", label: "Loading", value: "—", hint: "Backend report", icon: WalletCards, tone: "green", filter: "all" },
      { key: "loading-3", label: "Loading", value: "—", hint: "Backend report", icon: ClipboardList, tone: "amber", filter: "all" },
      { key: "loading-4", label: "Loading", value: "—", hint: "Backend report", icon: Boxes, tone: "purple", filter: "all" },
      { key: "loading-5", label: "Loading", value: "—", hint: "Backend report", icon: Database, tone: "blue", filter: "all" },
    ];
  }
  const ledgerDue = n(data.overview.ledger.customerDue) + n(data.overview.ledger.supplierPayable);
  const invoiceRowsList = invoiceRows(data.taxInvoices);
  const paymentRowsList = paymentRows(data.payments);
  const cashRowsList = cashRows(data.cashSessions);
  const ledgerRowsList = ledgerRows(data.ledger);
  const inventoryRowsList = inventoryRows(data.inventory);
  const cbmsRowsList = cbmsRows(data.cbms);
  if (view === "Fiscal / IRD" || view === "Invoices") {
    return [
      { key: "invoice-all", label: "Invoices", value: String(data.taxInvoices.count), hint: "All invoice rows", icon: Receipt, tone: "blue", filter: "all" },
      { key: "invoice-clear", label: "Finalized", value: String(invoiceRowsList.filter((row) => row.tone === "clear").length), hint: "Fiscal invoices", icon: CheckCircle2, tone: "green", filter: "clear" },
      { key: "invoice-void", label: "Voided", value: String(invoiceRowsList.filter((row) => row.tone === "danger").length), hint: "Needs review", icon: XCircle, tone: "red", filter: "danger" },
      { key: "invoice-vat", label: "VAT", value: money(data.taxInvoices.totals.vatAmount), hint: "VAT total", icon: ShieldCheck, tone: "amber", filter: "all" },
      { key: "invoice-total", label: "Total", value: money(data.taxInvoices.totals.grandTotal), hint: "Invoice amount", icon: TrendingUp, tone: "purple", filter: "all" },
    ];
  }
  if (view === "Payments") {
    return [
      { key: "payments-all", label: "Receipts", value: String(data.payments.count), hint: "All receipts", icon: Receipt, tone: "blue", filter: "all" },
      { key: "payments-total", label: "Total", value: money(data.payments.totals.total), hint: "Payment amount", icon: WalletCards, tone: "green", filter: "all" },
      { key: "payments-pending", label: "Pending", value: String(paymentRowsList.filter((row) => row.tone === "attention").length), hint: "Settlement review", icon: AlertTriangle, tone: "amber", filter: "attention" },
      { key: "payments-cash", label: "Cash", value: money(data.payments.totals.cash), hint: "Cash receipts", icon: Banknote, tone: "green", filter: "all" },
      { key: "payments-qr", label: "QR/Card", value: money(n(data.payments.totals.qr) + n(data.payments.totals.card)), hint: "Digital receipts", icon: WalletCards, tone: "purple", filter: "settlement" },
    ];
  }
  if (view === "Cash Drawer") {
    return [
      { key: "cash-all", label: "Sessions", value: String(data.cashSessions.count), hint: "Cash sessions", icon: Banknote, tone: "blue", filter: "all" },
      { key: "cash-clear", label: "Clear", value: String(cashRowsList.filter((row) => row.tone === "clear").length), hint: "No difference", icon: CheckCircle2, tone: "green", filter: "clear" },
      { key: "cash-diff", label: "Difference", value: String(cashRowsList.filter((row) => row.tone === "danger").length), hint: "Needs review", icon: AlertTriangle, tone: "red", filter: "danger" },
      { key: "cash-expected", label: "Expected", value: money(data.cashSessions.totals.expectedCash), hint: "Expected cash", icon: Banknote, tone: "amber", filter: "all" },
      { key: "cash-flow", label: "Cash Flow", value: money(n(data.cashSessions.totals.cashIn) - n(data.cashSessions.totals.cashOut)), hint: "In minus out", icon: TrendingUp, tone: "purple", filter: "all" },
    ];
  }
  if (view === "Ledger") {
    return [
      { key: "ledger-all", label: "Accounts", value: String(ledgerRowsList.length), hint: "Visible accounts", icon: ClipboardList, tone: "blue", filter: "all" },
      { key: "ledger-due", label: "Customer Due", value: money(data.ledger.summary.customerDue), hint: "Receivables", icon: TrendingUp, tone: "amber", filter: "all" },
      { key: "ledger-payable", label: "Supplier Payable", value: money(data.ledger.summary.supplierPayable), hint: "Payables", icon: WalletCards, tone: "purple", filter: "all" },
      { key: "ledger-active", label: "Active", value: String(ledgerRowsList.filter((row) => row.status.toLowerCase().includes("active")).length), hint: "Active rows", icon: CheckCircle2, tone: "green", filter: "active" },
      { key: "ledger-archived", label: "Archived", value: String(data.ledger.summary.archivedAccounts), hint: "Archived accounts", icon: Archive, tone: "amber", filter: "archived" },
    ];
  }
  if (view === "Inventory") {
    return [
      { key: "inventory-active", label: "Active Items", value: String(data.inventory.summary.activeItems), hint: "Inventory items", icon: Boxes, tone: "blue", filter: "all" },
      { key: "inventory-low", label: "Low Stock", value: String(data.inventory.summary.lowStockItems), hint: "Needs attention", icon: AlertTriangle, tone: "amber", filter: "lowStock" },
      { key: "inventory-expired", label: "Expired", value: String(data.inventory.summary.expiredBatches), hint: "Expired batches", icon: XCircle, tone: "red", filter: "danger" },
      { key: "inventory-value", label: "Stock Value", value: money(data.inventory.summary.stockValue), hint: "Cost value", icon: TrendingUp, tone: "green", filter: "all" },
      { key: "inventory-move", label: "Movements", value: money(data.inventory.summary.movementQuantity), hint: "Period movement", icon: Archive, tone: "purple", filter: "all" },
    ];
  }
  if (view === "CBMS Sync") {
    return [
      { key: "cbms-all", label: "Logs", value: String(cbmsRowsList.length), hint: "Sync rows", icon: Database, tone: "blue", filter: "all" },
      { key: "cbms-pending", label: "Pending", value: String(data.cbms.counts.pending), hint: "Waiting sync", icon: AlertTriangle, tone: "amber", filter: "pending" },
      { key: "cbms-success", label: "Success", value: String(data.cbms.counts.success), hint: "Synced", icon: CheckCircle2, tone: "green", filter: "clear" },
      { key: "cbms-failed", label: "Failed", value: String(data.cbms.counts.failed), hint: "Needs retry", icon: XCircle, tone: "red", filter: "danger" },
      { key: "cbms-skipped", label: "Skipped", value: String(data.cbms.counts.skipped), hint: "Skipped logs", icon: Database, tone: "purple", filter: "all" },
    ];
  }
  if (view === "Exports") {
    return [
      { key: "export-all", label: "Exports", value: "JSON", hint: "Current export type", icon: Download, tone: "purple", filter: "all" },
      { key: "export-invoices", label: "Invoices", value: String(data.taxInvoices.count), hint: "Invoice rows", icon: Receipt, tone: "blue", filter: "all" },
      { key: "export-payments", label: "Payments", value: String(data.payments.count), hint: "Receipt rows", icon: WalletCards, tone: "green", filter: "all" },
      { key: "export-cbms", label: "CBMS", value: String(data.cbms.logs.length), hint: "Sync rows", icon: Database, tone: "amber", filter: "all" },
      { key: "export-ledger", label: "Ledger", value: String(ledgerRowsList.length), hint: "Ledger rows", icon: ClipboardList, tone: "purple", filter: "all" },
    ];
  }
  if (view === "Settings") {
    return [
      { key: "settings-range", label: "Range", value: rangeMode === "today" ? "Today" : "30 Days", hint: "Active report range", icon: CalendarDays, tone: "blue", filter: "all" },
      { key: "settings-note", label: "Certification", value: "IRD-ready", hint: "Approval external", icon: ShieldCheck, tone: "amber", filter: "all" },
      { key: "settings-data", label: "Data Source", value: "Backend", hint: "No fake data", icon: Database, tone: "green", filter: "all" },
      { key: "settings-export", label: "Export", value: "JSON", hint: "Current support", icon: Download, tone: "purple", filter: "all" },
      { key: "settings-cbms", label: "CBMS", value: String(data.cbms.counts.pending), hint: "Pending logs", icon: Database, tone: "blue", filter: "pending" },
    ];
  }
  return [
    { key: "overview-sales", label: rangeMode === "today" ? "Today Sales" : "Period Sales", value: money(data.overview.sales.grandTotal), hint: `${data.taxInvoices.count} invoices`, icon: TrendingUp, tone: "blue", filter: "sales" },
    { key: "overview-payments", label: "Payments", value: money(data.payments.totals.total), hint: `${data.payments.count} receipts`, icon: WalletCards, tone: "green", filter: "payments" },
    { key: "overview-ledger", label: "Ledger Due", value: money(ledgerDue), hint: `${data.overview.ledger.activeAccounts} active`, icon: ClipboardList, tone: "amber", filter: "ledger" },
    { key: "overview-inventory", label: "Inventory", value: money(data.inventory.summary.stockValue), hint: `${data.inventory.summary.lowStockItems} low stock`, icon: Boxes, tone: "purple", filter: "inventory" },
    { key: "overview-cbms", label: "CBMS", value: String(data.cbms.counts.pending), hint: `${data.cbms.counts.failed} failed`, icon: Database, tone: data.cbms.counts.failed > 0 ? "red" : "blue", filter: "cbms" },
  ];
}
export default function ReportsPage() {
  const [view, setView] = useState<ReportKey>("Overview");
  const [rangeMode, setRangeMode] = useState<RangeMode>("today");
  const [activeFilter, setActiveFilter] = useState<KpiFilter>("all");
  const [activeMetricKey, setActiveMetricKey] = useState<string | null>(null);
  const [data, setData] = useState<ReportsData | null>(null);
  const hasLoadedReportsRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedRow, setSelectedRow] = useState<ReportRow | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState<TaxInvoiceDetail | null>(null);
  const [cashSessionDetail, setCashSessionDetail] = useState<CashSessionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const router = useRouter();
  const activeNav = useMemo(() => views.find((item) => item.label === view) ?? views[0], [view]);
  const officialPage = useMemo(() => getOfficialPageForView(view), [view]);
  const loadReports = useCallback(
    async (silent = false) => {
      const keepCurrentScreen = silent || hasLoadedReportsRef.current;
      if (keepCurrentScreen) {
        setSaving(true);
      } else {
        setLoading(true);
      }
      setError("");
      try {
        const [
          overview,
          taxInvoices,
          payments,
          cashSessions,
          cbms,
          ledger,
          inventory,
        ] = await Promise.all([
          apiRequest<ReportOverview>(reportUrl("/reports/overview", rangeMode), { method: "GET" }),
          apiRequest<TaxInvoiceReport>(reportUrl("/reports/tax-invoices", rangeMode), { method: "GET" }),
          apiRequest<PaymentReceiptReport>(reportUrl("/reports/payment-receipts", rangeMode), { method: "GET" }),
          apiRequest<CashSessionReport>(reportUrl("/reports/cash-sessions", rangeMode), { method: "GET" }),
          apiRequest<CbmsSyncReport>(reportUrl("/reports/cbms-sync-logs", rangeMode), { method: "GET" }),
          apiRequest<LedgerSummaryReport>(reportUrl("/reports/ledger-summary", rangeMode), { method: "GET" }),
          apiRequest<InventorySummaryReport>(reportUrl("/reports/inventory-summary", rangeMode), { method: "GET" }),
        ]);
        setData({
          overview,
          taxInvoices,
          payments,
          cashSessions,
          cbms,
          ledger,
          inventory,
        });
        hasLoadedReportsRef.current = true;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Failed to load reports.");
      } finally {
        setLoading(false);
        setSaving(false);
      }
    },
    [rangeMode],
  );
  useEffect(() => {
    void loadReports();
  }, [loadReports]);
  useEffect(() => {
    setActiveFilter("all");
    setActiveMetricKey(null);
    setQuery("");
  }, [view]);
  const closeDetail = useCallback(() => {
    setSelectedRow(null);
    setInvoiceDetail(null);
    setCashSessionDetail(null);
    setDetailError("");
    setDetailLoading(false);
  }, []);
  const openRowDetail = useCallback(
    async (row: ReportRow) => {
      if (row.kind === "overview" && row.target) {
        setView(row.target);
        return;
      }
      if (row.kind === "export" && row.target) {
        setView(row.target);
        return;
      }
      setSelectedRow(row);
      setInvoiceDetail(null);
      setCashSessionDetail(null);
      setDetailError("");
      if (row.kind === "invoice") {
        setDetailLoading(true);
        try {
          const response = await apiRequest<TaxInvoiceDetail>(`/reports/tax-invoices/${row.id}`, {
            method: "GET",
          });
          setInvoiceDetail(response);
        } catch (caught) {
          setDetailError(caught instanceof Error ? caught.message : "Failed to load invoice detail.");
        } finally {
          setDetailLoading(false);
        }
        return;
      }
      if (row.kind === "cash") {
        setDetailLoading(true);
        try {
          const response = await apiRequest<CashSessionDetail>(`/reports/cash-sessions/${row.id}`, {
            method: "GET",
          });
          setCashSessionDetail(response);
        } catch (caught) {
          setDetailError(caught instanceof Error ? caught.message : "Failed to load cash session detail.");
        } finally {
          setDetailLoading(false);
        }
        return;
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedRow) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDetail();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeDetail, selectedRow]);
  const rawRows = useMemo(() => {
    if (!data) return [];
    return buildRowsForView(view, data);
  }, [data, view]);
  const rows = useMemo(() => {
    return rawRows
      .filter((row) => rowMatchesFilter(row, activeFilter))
      .filter((row) => rowMatches(row, query));
  }, [activeFilter, query, rawRows]);
  const metricCards = useMemo(() => {
    return buildMetricsForView(view, data, rangeMode);
  }, [data, rangeMode, view]);
  return (
    <main
      data-softzeno-reports="true"
      className="box-border h-full max-h-full min-h-0 overflow-hidden bg-transparent px-3 py-2 text-slate-950 dark:text-white md:px-3"
    >
      <section className="mx-auto grid h-full min-h-0 max-w-[1720px] grid-cols-1 gap-3 xl:grid-cols-[238px_minmax(0,1fr)]">
        <aside className="relative hidden h-full min-h-0 w-[224px] shrink-0 bg-transparent pr-4 xl:sticky xl:top-2 xl:block xl:h-[calc(100%-0.25rem)]">
          <div className="absolute right-0 top-1 h-[calc(100%-0.5rem)] w-px bg-gradient-to-b from-transparent via-white/[0.12] to-transparent" />
          <div className="flex h-full min-h-0 flex-col">
            <div className="mb-4 flex items-center gap-2.5 px-1.5">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-violet-200 bg-violet-600 text-white shadow-[0_10px_24px_rgba(124,58,237,0.22)] dark:border-violet-400/20 dark:bg-violet-500/15">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-purple-600 dark:text-purple-400">
                  Reports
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
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setView(item.label)}
                    className={`group flex h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left ${
                      active
                        ? "border border-purple-200 bg-purple-50 text-purple-700 shadow-sm shadow-purple-100/70 dark:border-purple-500/25 dark:bg-purple-500/[0.16] dark:text-purple-100 dark:shadow-none"
                        : "border border-transparent text-slate-600 hover:bg-white hover:text-slate-950 hover:shadow-sm hover:shadow-slate-200/60 dark:text-slate-400 dark:hover:bg-white/[0.055] dark:hover:text-white dark:hover:shadow-none"
                    }`}
                  >
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
                        active
                          ? "bg-purple-100 text-purple-600 dark:bg-purple-500/20 dark:text-purple-100"
                          : "bg-slate-100 text-slate-500 group-hover:bg-slate-200 group-hover:text-slate-950 dark:bg-white/[0.04] dark:text-slate-500 dark:group-hover:bg-white/[0.06] dark:group-hover:text-white"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="block flex-1 whitespace-nowrap text-[12.5px] font-medium leading-none">
                      {item.label}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-30" />
                  </button>
                );
              })}
            </div>
            <div className="mt-auto rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-500/10 dark:bg-emerald-500/[0.045]">
              <p className="flex items-center justify-center gap-2 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>IRD-safe report history enabled</span>
              </p>
            </div>
          </div>
        </aside>
        <section className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
          <HeaderBar
            view={view}
            eyebrow={activeNav.eyebrow}
            description={activeNav.description}
            loading={loading}
            saving={saving}
            officialPage={officialPage}
            onOpenOfficial={() => {
              if (officialPage) {
                router.push(officialPage.href);
              }
            }}
            onRefresh={() => void loadReports(true)}
            onFiscalQueue={() => setView("CBMS Sync")}
            onExport={() =>
              exportJson(`softzeno-reports-${view.toLowerCase().replaceAll(" ", "-")}.json`, {
                view,
                rangeMode,
                activeFilter,
                rows,
                data,
              })
            }
          />
          {error ? (
            <div className="shrink-0 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-sm font-bold text-rose-300">
              {error}
            </div>
          ) : null}
          <div className="grid shrink-0 gap-2.5 md:grid-cols-2 xl:grid-cols-5">
            {metricCards.map((card) => {
              const { key, ...metricCard } = card;
              const isActive = activeMetricKey === key;
              return (
                <MetricCard
                  key={key}
                  {...metricCard}
                  active={isActive}
                  onClick={() => {
                    if (isActive) {
                      setActiveFilter("all");
                      setActiveMetricKey(null);
                      return;
                    }
                    setActiveFilter(card.filter);
                    setActiveMetricKey(key);
                  }}
                />
              );
            })}
          </div>
          <div className="grid shrink-0 gap-2 xl:grid-cols-[minmax(0,1fr)_auto]">
            <label className="flex h-11 min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-3 shadow-sm shadow-slate-200/50 dark:border-white/[0.08] dark:bg-black/20 dark:shadow-none">
              <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`Search ${view.toLowerCase()} records...`}
                className="h-full w-full bg-transparent text-sm font-medium text-slate-950 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
              />
            </label>
            <div className="flex gap-2">
              {(["today", "30days"] as RangeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRangeMode(mode)}
                  className={`h-11 rounded-xl px-4 text-[12.5px] font-bold transition ${
                    rangeMode === mode
                      ? "bg-blue-600 text-white shadow-lg shadow-blue-500/25 dark:shadow-blue-600/20"
                      : "border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.075]"
                  }`}
                >
                  {mode === "today" ? "Today" : "30 Days"}
                </button>
              ))}
            </div>
          </div>
          <ReportTable
            loading={loading}
            view={view}
            data={data}
            rows={rows}
            rawCount={rawRows.length}
            activeFilter={activeFilter}
            onOpenRow={openRowDetail}
            onClearFilter={() => { setActiveFilter("all"); setActiveMetricKey(null); }}
          />
        </section>
      </section>
      <ReportDetailDrawer
        row={selectedRow}
        invoiceDetail={invoiceDetail}
        cashSessionDetail={cashSessionDetail}
        loading={detailLoading}
        error={detailError}
        onClose={closeDetail}
      />
    </main>
  );
}
function HeaderBar({
  view,
  eyebrow,
  description,
  loading,
  saving,
  officialPage,
  onOpenOfficial,
  onRefresh,
  onFiscalQueue,
  onExport,
}: {
  view: ReportKey;
  eyebrow: string;
  description: string;
  loading: boolean;
  saving: boolean;
  officialPage: OfficialPageLink | null;
  onOpenOfficial: () => void;
  onRefresh: () => void;
  onFiscalQueue: () => void;
  onExport: () => void;
}) {
  const OfficialIcon = officialPage?.icon ?? ChevronRight;
  const officialLabel = officialPage?.label.replace(/^Open\s+/i, "") ?? "";
  const showFiscalQueue =
    view === "Fiscal / IRD" || view === "Invoices" || view === "CBMS Sync";
  return (
    <div className="grid shrink-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-purple-600 dark:text-purple-400">
          {eyebrow}
        </p>
        <h2 className="text-[20px] font-semibold leading-tight text-slate-950 dark:text-white">
          {view}
        </h2>
        <p className="mt-0.5 max-w-[760px] text-[12.5px] font-medium leading-5 text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
      <div className="flex min-w-0 justify-start lg:justify-end">
        <div className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white/80 p-1 shadow-sm shadow-slate-200/60 backdrop-blur-xl dark:border-white/[0.08] dark:bg-white/[0.035] dark:shadow-none">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || saving}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11.5px] font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60 dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Refresh
          </button>
          {showFiscalQueue ? (
            <button
              type="button"
              onClick={onFiscalQueue}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500/10 px-2.5 text-[11.5px] font-bold text-emerald-700 transition hover:bg-emerald-500/15 dark:text-emerald-300"
            >
              <Database className="h-3.5 w-3.5" />
              Queue
            </button>
          ) : null}
          {officialPage ? (
            <button
              type="button"
              onClick={onOpenOfficial}
              title={officialPage.description}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-500/10 px-2.5 text-[11.5px] font-bold text-indigo-700 transition hover:bg-indigo-500/15 dark:text-indigo-300"
            >
              <OfficialIcon className="h-3.5 w-3.5" />
              {officialLabel}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onExport}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-purple-600 px-3 text-[11.5px] font-bold text-white shadow-lg shadow-purple-500/25 transition hover:bg-purple-500 dark:shadow-purple-600/20"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </div>
    </div>
  );
}
function ReportDetailDrawer({
  row,
  invoiceDetail,
  cashSessionDetail,
  loading,
  error,
  onClose,
}: {
  row: ReportRow | null;
  invoiceDetail: TaxInvoiceDetail | null;
  cashSessionDetail: CashSessionDetail | null;
  loading: boolean;
  error: string;
  onClose: () => void;
}) {
  if (!row) return null;
  const detail = (row.kind === "cash"
    ? cashSessionDetail?.session ?? row.raw ?? {}
    : invoiceDetail ?? row.raw ?? {}) as Record<string, unknown>;
  const items = Array.isArray(detail.items) ? (detail.items as Array<Record<string, unknown>>) : [];
  const cbmsLogs = Array.isArray(detail.cbmsSyncLogs) ? (detail.cbmsSyncLogs as Array<Record<string, unknown>>) : [];
  const printLogs = Array.isArray(detail.printLogs) ? (detail.printLogs as Array<Record<string, unknown>>) : [];
  const paymentParts = Array.isArray(detail.parts) ? (detail.parts as Array<Record<string, unknown>>) : [];
  const cashPayments = Array.isArray(cashSessionDetail?.payments) ? cashSessionDetail?.payments ?? [] : [];
  const cashMovements = Array.isArray(cashSessionDetail?.movements) ? cashSessionDetail?.movements ?? [] : [];
  const isInvoice = row.kind === "invoice";
  const isPayment = row.kind === "payment";
  const isCash = row.kind === "cash";
  const isLedger = row.kind === "ledger";
  const isInventory = row.kind === "inventory";
  const isCbms = row.kind === "cbms";
  const title =
    isInvoice ? "Tax Invoice Detail" :
    isPayment ? "Payment Receipt Detail" :
    isCash ? "Cash Session Detail" :
    isLedger ? "Ledger Detail" :
    isInventory ? "Inventory Detail" :
    isCbms ? "CBMS Sync Detail" :
    "Report Detail";
  return (
    <div className="fixed inset-0 z-[80]">
      <button
        type="button"
        aria-label="Close report detail"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm dark:bg-black/60"
      />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[580px] flex-col border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/20 dark:border-white/[0.08] dark:bg-[#080b12] dark:shadow-black/50">
        <div className="shrink-0 border-b border-slate-200 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-purple-600 dark:text-purple-400">
                {title}
              </p>
              <h2 className="mt-1 truncate text-xl font-semibold text-slate-950 dark:text-white">
                {isInvoice
                  ? s(detail.invoiceCode ?? detail.invoiceNumber, row.area)
                  : isPayment
                    ? s(detail.receiptNumber, row.area)
                    : isCash
                      ? s(detail.sessionNumber, row.area)
                      : row.area}
              </h2>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                {row.details}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.075] dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm font-semibold text-slate-500 dark:text-slate-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Loading detail...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailCard label="Status" value={s(detail.status, row.status)} tone={row.tone} />
                <DetailCard label="Amount / Value" value={isInvoice ? money(detail.grandTotal) : row.primary} />
                {isInvoice ? (
                  <>
                    <DetailCard label="Taxable Amount" value={money(detail.taxableAmount)} />
                    <DetailCard label="VAT Amount" value={money(detail.vatAmount)} />
                    <DetailCard label="Subtotal" value={money(detail.subtotal)} />
                    <DetailCard label="Discount" value={money(detail.discountAmount)} />
                  </>
                ) : null}
                {isPayment ? (
                  <>
                    <DetailCard label="Method" value={s(detail.method)} />
                    <DetailCard label="Settlement" value={s(detail.settlementStatus)} />
                    <DetailCard label="Source" value={s(detail.source)} />
                    <DetailCard label="Received By" value={s(detail.receivedByName)} />
                  </>
                ) : null}
                {isCash ? (
                  <>
                    <DetailCard label="Opening Cash" value={money(detail.openingCash)} />
                    <DetailCard label="Expected Cash" value={money(detail.expectedCash)} />
                    <DetailCard label="Counted Cash" value={money(detail.countedCash)} />
                    <DetailCard label="Difference" value={money(detail.difference)} />
                  </>
                ) : null}
              </div>
              <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-slate-500">
                  Record Summary
                </p>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  {isInvoice ? (
                    <>
                      <InfoLine label="Customer" value={s(detail.customerName, "Walk-in")} />
                      <InfoLine label="Phone" value={s(detail.customerPhone)} />
                      <InfoLine label="PAN/VAT" value={s(detail.customerPanOrVat)} />
                      <InfoLine label="Invoice No." value={s(detail.invoiceNumber)} />
                      <InfoLine label="Finalized" value={formatDateTime(detail.finalizedAt)} />
                      <InfoLine label="Voided" value={formatDateTime(detail.voidedAt)} />
                    </>
                  ) : isPayment ? (
                    <>
                      <InfoLine label="Receipt" value={s(detail.receiptNumber)} />
                      <InfoLine label="Reference" value={s(detail.referenceNumber ?? detail.sourceReference)} />
                      <InfoLine label="Account" value={s(detail.accountName)} />
                      <InfoLine label="Received At" value={formatDateTime(detail.receivedAt)} />
                      <InfoLine label="Settlement Batch" value={s(detail.settlementBatchId)} />
                      <InfoLine label="Settlement Ref" value={s(detail.settlementReference)} />
                    </>
                  ) : isCash ? (
                    <>
                      <InfoLine label="Session" value={s(detail.sessionNumber)} />
                      <InfoLine label="Terminal" value={s(detail.terminalId)} />
                      <InfoLine label="Opened By" value={s(detail.openedByName)} />
                      <InfoLine label="Closed By" value={s(detail.closedByName)} />
                      <InfoLine label="Opened At" value={formatDateTime(detail.openedAt)} />
                      <InfoLine label="Closed At" value={formatDateTime(detail.closedAt)} />
                    </>
                  ) : isCbms ? (
                    <>
                      <InfoLine label="Status" value={s(detail.status)} />
                      <InfoLine label="Retry Count" value={s(detail.retryCount ?? detail.attemptCount)} />
                      <InfoLine label="Last Error" value={s(detail.lastError, "No error")} />
                      <InfoLine label="Created At" value={formatDateTime(detail.createdAt)} />
                      <InfoLine label="Synced At" value={formatDateTime(detail.syncedAt)} />
                      <InfoLine label="Updated At" value={formatDateTime(detail.updatedAt)} />
                    </>
                  ) : isLedger ? (
                    <>
                      <InfoLine label="Name / Kind" value={s(detail.name ?? detail.kind)} />
                      <InfoLine label="Type" value={s(detail.type ?? detail.direction)} />
                      <InfoLine label="Code" value={s(detail.code)} />
                      <InfoLine label="Phone" value={s(detail.phone)} />
                      <InfoLine label="Balance" value={money(detail.currentBalance ?? detail.debitAmount ?? detail.creditAmount)} />
                      <InfoLine label="Created At" value={formatDateTime(detail.createdAt)} />
                    </>
                  ) : isInventory ? (
                    <>
                      <InfoLine label="Name" value={s(detail.name ?? detail.actionType)} />
                      <InfoLine label="Section" value={s(detail.section)} />
                      <InfoLine label="Quantity / Stock" value={s(detail.quantity ?? detail.currentStock)} />
                      <InfoLine label="Unit" value={s(detail.unit)} />
                      <InfoLine label="Cost / Value" value={money(detail.totalCost ?? detail.costPrice)} />
                      <InfoLine label="Created At" value={formatDateTime(detail.createdAt)} />
                    </>
                  ) : (
                    <>
                      <InfoLine label="Area" value={row.area} />
                      <InfoLine label="Primary" value={row.primary} />
                      <InfoLine label="Status" value={row.status} />
                      <InfoLine label="Details" value={row.details} />
                    </>
                  )}
                </div>
                {isInvoice && s(detail.voidReason, "") ? (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                    Void reason: {s(detail.voidReason)}
                  </div>
                ) : null}
              </section>
              {isInvoice ? (
                <>
                  <DetailList
                    title="Invoice Items"
                    empty="No invoice items found."
                    rows={items}
                    render={(item, index) => (
                      <div key={s(item.id, `item-${index}`)} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-slate-950 dark:text-white">
                              {s(item.itemName ?? item.name, "Invoice item")}
                            </p>
                            <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                              Qty {s(item.quantity)} × {money(item.unitPrice)}
                            </p>
                          </div>
                          <p className="text-sm font-bold text-slate-950 dark:text-white">
                            {money(item.lineTotal ?? item.total)}
                          </p>
                        </div>
                      </div>
                    )}
                  />
                  <DetailList title="CBMS Sync Logs" empty="No CBMS logs found." rows={cbmsLogs} render={(log, index) => (
                    <SimpleRecord key={s(log.id, `cbms-${index}`)} title={s(log.status)} subtitle={s(log.lastError, "No error")} value={formatDateTime(log.createdAt)} />
                  )} />
                  <DetailList title="Print Logs" empty="No print logs found." rows={printLogs} render={(log, index) => (
                    <SimpleRecord key={s(log.id, `print-${index}`)} title={s(log.printType ?? log.type, "Print")} subtitle={s(log.printedByName ?? log.userName)} value={formatDateTime(log.printedAt ?? log.createdAt)} />
                  )} />
                </>
              ) : null}
              {isPayment ? (
                <DetailList title="Payment Parts" empty="No split payment parts found." rows={paymentParts} render={(part, index) => (
                  <SimpleRecord key={s(part.id, `part-${index}`)} title={s(part.method, "Payment part")} subtitle={s(part.referenceNumber ?? part.note, "No reference")} value={money(part.amount)} />
                )} />
              ) : null}
              {isCash ? (
                <>
                  <DetailList title="Session Payments" empty="No payments found for this cash session." rows={cashPayments} render={(payment, index) => (
                    <SimpleRecord key={s(payment.id, `cash-payment-${index}`)} title={s(payment.receiptNumber, "Receipt")} subtitle={s(payment.method)} value={money(payment.amount)} />
                  )} />
                  <DetailList title="Cash Movements" empty="No cash movements found for this session." rows={cashMovements} render={(movement, index) => (
                    <SimpleRecord key={s(movement.id, `movement-${index}`)} title={s(movement.direction, "Cash movement")} subtitle={s(movement.reason ?? movement.note)} value={money(movement.amount)} />
                  )} />
                </>
              ) : null}
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-slate-200 px-5 py-3 dark:border-white/[0.08]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Press Esc to close this detail panel.
          </p>
        </div>
      </aside>
    </div>
  );
}

function SimpleRecord({
  title,
  subtitle,
  value,
}: {
  title: string;
  subtitle: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
            {title}
          </p>
          <p className="mt-1 truncate text-xs font-medium text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>
        <p className="shrink-0 text-xs font-bold text-slate-600 dark:text-slate-300">
          {value}
        </p>
      </div>
    </div>
  );
}
function DetailCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: RowTone;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm shadow-slate-200/50 dark:border-white/[0.08] dark:bg-white/[0.035] dark:shadow-none">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-slate-500">
        {label}
      </p>
      {tone ? (
        <span className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusClass(tone)}`}>
          {value}
        </span>
      ) : (
        <p className="mt-2 text-sm font-bold text-slate-950 dark:text-white">
          {value}
        </p>
      )}
    </div>
  );
}
function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <p className="mt-1 font-semibold text-slate-800 dark:text-slate-200">
        {value}
      </p>
    </div>
  );
}
function DetailList({
  title,
  empty,
  rows,
  render,
}: {
  title: string;
  empty: string;
  rows: Array<Record<string, unknown>>;
  render: (row: Record<string, unknown>, index: number) => ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-slate-500">
          {title}
        </p>
        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04]">
          {rows.length}
        </span>
      </div>
      <div className="space-y-2">
        {rows.length > 0 ? rows.map(render) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white p-4 text-center text-sm font-medium text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.025]">
            {empty}
          </div>
        )}
      </div>
    </section>
  );
}
function MetricCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  tone: string;
  active: boolean;
  onClick: () => void;
}) {
  const toneMap: Record<
    string,
    {
      card: string;
      activeCard: string;
      icon: string;
      activeIcon: string;
      label: string;
      activeBadge: string;
      activeLine: string;
    }
  > = {
    blue: {
      card: "border-blue-200/50 bg-white/95 hover:border-blue-300 hover:bg-blue-50/35 dark:border-blue-500/15 dark:bg-[#0d1320] dark:hover:border-blue-400/35 dark:hover:bg-blue-500/[0.06]",
      activeCard: "border-blue-400 bg-blue-50/90 shadow-blue-200/70 ring-2 ring-blue-500/20 dark:border-blue-400/65 dark:bg-blue-500/[0.16] dark:shadow-none dark:ring-blue-400/20",
      icon: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300",
      activeIcon: "border-blue-300 bg-blue-600 text-white dark:border-blue-400/50 dark:bg-blue-500 dark:text-white",
      label: "text-blue-700 dark:text-blue-300",
      activeBadge: "border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-200",
      activeLine: "bg-blue-500",
    },
    green: {
      card: "border-emerald-200/50 bg-white/95 hover:border-emerald-300 hover:bg-emerald-50/35 dark:border-emerald-500/15 dark:bg-[#0d1320] dark:hover:border-emerald-400/35 dark:hover:bg-emerald-500/[0.06]",
      activeCard: "border-emerald-400 bg-emerald-50/90 shadow-emerald-200/70 ring-2 ring-emerald-500/20 dark:border-emerald-400/65 dark:bg-emerald-500/[0.16] dark:shadow-none dark:ring-emerald-400/20",
      icon: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
      activeIcon: "border-emerald-300 bg-emerald-600 text-white dark:border-emerald-400/50 dark:bg-emerald-500 dark:text-white",
      label: "text-emerald-700 dark:text-emerald-300",
      activeBadge: "border-emerald-200 bg-emerald-100 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-200",
      activeLine: "bg-emerald-500",
    },
    amber: {
      card: "border-amber-200/50 bg-white/95 hover:border-amber-300 hover:bg-amber-50/35 dark:border-amber-500/15 dark:bg-[#0d1320] dark:hover:border-amber-400/35 dark:hover:bg-amber-500/[0.06]",
      activeCard: "border-amber-400 bg-amber-50/90 shadow-amber-200/70 ring-2 ring-amber-500/20 dark:border-amber-400/65 dark:bg-amber-500/[0.16] dark:shadow-none dark:ring-amber-400/20",
      icon: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
      activeIcon: "border-amber-300 bg-amber-500 text-white dark:border-amber-400/50 dark:bg-amber-500 dark:text-white",
      label: "text-amber-700 dark:text-amber-300",
      activeBadge: "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-200",
      activeLine: "bg-amber-500",
    },
    red: {
      card: "border-rose-200/50 bg-white/95 hover:border-rose-300 hover:bg-rose-50/35 dark:border-rose-500/15 dark:bg-[#0d1320] dark:hover:border-rose-400/35 dark:hover:bg-rose-500/[0.06]",
      activeCard: "border-rose-400 bg-rose-50/90 shadow-rose-200/70 ring-2 ring-rose-500/20 dark:border-rose-400/65 dark:bg-rose-500/[0.16] dark:shadow-none dark:ring-rose-400/20",
      icon: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
      activeIcon: "border-rose-300 bg-rose-600 text-white dark:border-rose-400/50 dark:bg-rose-500 dark:text-white",
      label: "text-rose-700 dark:text-rose-300",
      activeBadge: "border-rose-200 bg-rose-100 text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-200",
      activeLine: "bg-rose-500",
    },
    purple: {
      card: "border-purple-200/50 bg-white/95 hover:border-purple-300 hover:bg-purple-50/35 dark:border-purple-500/15 dark:bg-[#0d1320] dark:hover:border-purple-400/35 dark:hover:bg-purple-500/[0.06]",
      activeCard: "border-purple-400 bg-purple-50/90 shadow-purple-200/70 ring-2 ring-purple-500/20 dark:border-purple-400/65 dark:bg-purple-500/[0.16] dark:shadow-none dark:ring-purple-400/20",
      icon: "border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-500/20 dark:bg-purple-500/10 dark:text-purple-300",
      activeIcon: "border-purple-300 bg-purple-600 text-white dark:border-purple-400/50 dark:bg-purple-500 dark:text-white",
      label: "text-purple-700 dark:text-purple-300",
      activeBadge: "border-purple-200 bg-purple-100 text-purple-700 dark:border-purple-400/25 dark:bg-purple-500/15 dark:text-purple-200",
      activeLine: "bg-purple-500",
    },
  };
  const styles = toneMap[tone] ?? toneMap.blue;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative min-h-[96px] overflow-hidden rounded-xl border p-3 text-left shadow-sm shadow-slate-200/60 transition hover:-translate-y-0.5 hover:shadow-md dark:shadow-none ${
        active ? styles.activeCard : styles.card
      }`}
    >
      <span
        className={`absolute inset-x-3 bottom-0 h-[3px] rounded-t-full transition ${
          active ? styles.activeLine : "bg-transparent"
        }`}
      />
      <div className="flex items-start justify-between gap-3">
        <div
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl border transition ${
            active ? styles.activeIcon : styles.icon
          }`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex flex-col items-end gap-1">
          <p className="text-[13px] font-bold text-slate-950 dark:text-white">
            {value}
          </p>
          {active ? (
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${styles.activeBadge}`}>
              Active
            </span>
          ) : null}
        </div>
      </div>
      <p
        className={`mt-3 text-[10.5px] font-bold uppercase tracking-[0.22em] transition ${
          active ? styles.label : "text-slate-400 dark:text-slate-500"
        }`}
      >
        {label}
      </p>
      <p className="mt-1 text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
        {hint}
      </p>
    </button>
  );
}function ReportTable({
  loading,
  view,
  data,
  rows,
  rawCount,
  activeFilter,
  onOpenRow,
  onClearFilter,
}: {
  loading: boolean;
  view: ReportKey;
  data: ReportsData | null;
  rows: ReportRow[];
  rawCount: number;
  activeFilter: KpiFilter;
  onOpenRow: (row: ReportRow) => void;
  onClearFilter: () => void;
}) {
  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-500 dark:border-white/[0.08] dark:bg-black/10 dark:text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Loading reports data...
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-black/10 p-8 text-center">
        <FileText className="h-8 w-8 text-slate-500" />
        <p className="mt-3 text-sm font-bold">No report data loaded</p>
        <p className="mt-1 text-sm font-medium text-slate-500">Refresh reports to load backend data.</p>
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-sm shadow-slate-200/70 dark:border-white/[0.08] dark:bg-black/10 dark:shadow-none">
      <div className="flex shrink-0 flex-col gap-2 border-b border-slate-200 px-3 py-2 dark:border-white/[0.08] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-500">
            {view} Data
          </p>
          <p className="mt-0.5 text-[12px] font-medium text-slate-500 dark:text-slate-400">
            {formatDateTime(data.overview.range.from)} - {formatDateTime(data.overview.range.to)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeFilter !== "all" ? (
            <button
              type="button"
              onClick={onClearFilter}
              className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] font-bold text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300"
            >
              Showing {rows.length}/{rawCount} • Clear
            </button>
          ) : null}
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Live backend data
          </span>
        </div>
      </div>
      <div className="h-full min-h-0 overflow-auto">
        <table className="w-full min-w-[860px]">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-[10.5px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:border-white/[0.08] dark:bg-[#080b12] dark:text-slate-500">
            <tr>
              <th className="px-3 py-2.5 text-left">Area</th>
              <th className="px-3 py-2.5 text-left">Primary</th>
              <th className="px-3 py-2.5 text-left">Details</th>
              <th className="px-3 py-2.5 text-left">Status</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {rows.map((row) => (
              <tr key={row.id} className="transition hover:bg-slate-50 dark:hover:bg-white/[0.035]">
                <td className="px-3 py-3">
                  <p className="text-[13px] font-semibold text-slate-950 dark:text-white">{row.area}</p>
                </td>
                <td className="px-3 py-3">
                  <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">{row.primary}</p>
                </td>
                <td className="px-3 py-3">
                  <p className="max-w-[520px] truncate text-[12px] font-medium text-slate-500 dark:text-slate-400">
                    {row.details}
                  </p>
                </td>
                <td className="px-3 py-3">
                  <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${statusClass(row.tone)}`}>
                    {row.status}
                  </span>
                </td>
                <td className="px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onOpenRow(row)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-700 shadow-sm shadow-slate-200/50 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:shadow-none dark:hover:bg-white/[0.075]"
                  >
                    View
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center">
                  <XCircle className="mx-auto h-7 w-7 text-slate-500" />
                  <p className="mt-2 text-sm font-semibold text-slate-500">No matching report records.</p>
                  {activeFilter !== "all" ? (
                    <button
                      type="button"
                      onClick={onClearFilter}
                      className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300"
                    >
                      Clear KPI filter
                    </button>
                  ) : null}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {(view === "Fiscal / IRD" || view === "CBMS Sync") && data.overview.certificationNote ? (
          <div className="m-3 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
            <div className="flex gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
              <p className="text-[12px] font-medium leading-5 text-amber-800 dark:text-amber-100/85">
                {data.overview.certificationNote}
              </p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}