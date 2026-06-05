"use client";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  ReceiptText,
  RefreshCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../../services/api";
type RangeMode = "today" | "thisWeek" | "thisMonth" | "30days" | "custom";
type IrdSection = "Overview" | "Tax Invoices" | "CBMS Queue" | "Void Review" | "Exports";
type RowTone = "success" | "warning" | "danger" | "info";
type FiscalKpiKey =
  | "taxInvoices"
  | "taxableSales"
  | "vat"
  | "voided"
  | "cbmsFailed";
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
  cbms: {
    pending: number;
    success: number;
    failed: number;
    skipped: number;
  };
  certificationNote: string;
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
type IrdData = {
  overview: ReportOverview;
  invoices: TaxInvoiceReport;
  cbms: CbmsSyncReport;
};
type FiscalRow = {
  id: string;
  type: "Invoice" | "CBMS";
  primary: string;
  secondary: string;
  amount: string;
  status: string;
  tone: RowTone;
  createdAt: string;
  raw: Record<string, unknown>;
};
type SectionConfig = {
  key: IrdSection;
  label: string;
  description: string;
  icon: LucideIcon;
};
const sections: SectionConfig[] = [
  {
    key: "Overview",
    label: "Overview",
    description: "Fiscal totals, VAT, and compliance health.",
    icon: ShieldCheck,
  },
  {
    key: "Tax Invoices",
    label: "Tax Invoices",
    description: "Finalized invoice register and VAT visibility.",
    icon: ReceiptText,
  },
  {
    key: "CBMS Queue",
    label: "CBMS Queue",
    description: "Pending, synced, failed, and skipped CBMS records.",
    icon: Database,
  },
  {
    key: "Void Review",
    label: "Void Review",
    description: "Voided fiscal invoices needing audit review.",
    icon: AlertTriangle,
  },
  {
    key: "Exports",
    label: "Exports",
    description: "Download and print fiscal report data.",
    icon: Download,
  },
];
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
function cleanFiscalDisplayText(value: string | number | null | undefined) {
  return String(value ?? "")
    .replace(/Ã¢â‚¬Â¢|Ã¢â‚¬Â¢|Ã‚Â·/g, "Ã¢â‚¬Â¢")
    .replace(/ÃƒÆ’[\s\S]*?(?=\sVAT|\sRs\.|$)/g, " Ã¢â‚¬Â¢ ")
    .replace(/[^\S\r\n]+/g, " ")
    .replace(/\s*Ã¢â‚¬Â¢\s*/g, " Ã¢â‚¬Â¢ ")
    .replace(/(?:\s*Ã¢â‚¬Â¢\s*){2,}/g, " Ã¢â‚¬Â¢ ")
    .replace(/\s+/g, " ")
    .trim();
}function getRange(rangeMode: RangeMode, customDate = "") {
  const to = new Date();
  const from = new Date();
  if (rangeMode === "today") {
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }
  if (rangeMode === "thisWeek") {
    const day = from.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    from.setDate(from.getDate() + diffToMonday);
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }
  if (rangeMode === "thisMonth") {
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }
  if (rangeMode === "custom" && customDate) {
    const custom = new Date(`${customDate}T00:00:00`);
    if (!Number.isNaN(custom.getTime())) {
      from.setTime(custom.getTime());
      from.setHours(0, 0, 0, 0);
      to.setTime(custom.getTime());
      to.setHours(23, 59, 59, 999);
      return { from, to };
    }
  }
  from.setDate(from.getDate() - 30);
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  return { from, to };
}
function toneClass(tone: RowTone) {
  if (tone === "danger") {
    return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/15 dark:bg-rose-500/[0.08] dark:text-rose-300";
  }
  if (tone === "warning") {
    return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/15 dark:bg-amber-500/[0.08] dark:text-amber-300";
  }
  if (tone === "info") {
    return "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/15 dark:bg-sky-500/[0.08] dark:text-sky-300";
  }
  return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/15 dark:bg-emerald-500/[0.08] dark:text-emerald-300";
}
function csvEscape(value: unknown) {
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}
function exportBlob(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
export default function IrdFiscalPage() {
  const [activeSection, setActiveSection] = useState<IrdSection>("Overview");
  const [rangeMode, setRangeMode] = useState<RangeMode>("today");
  const [customDate, setCustomDate] = useState("");
  const [data, setData] = useState<IrdData | null>(null);
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<"all" | "invoice" | "pending" | "failed" | "voided">("all");
  const [activeKpi, setActiveKpi] = useState<FiscalKpiKey>("taxInvoices");
  const [selectedRow, setSelectedRow] = useState<FiscalRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hasLoadedRef = useRef(false);
  const pageRootRef = useRef<HTMLElement | null>(null);
  const loadIrdData = useCallback(
    async (silent = false) => {
      const keepScreen = silent || hasLoadedRef.current;
      if (keepScreen) {
        setSaving(true);
      } else {
        setLoading(true);
      }
      setError("");
      try {
        const { from, to } = getRange(rangeMode, customDate);
        const reportQuery = {
          range: rangeMode,
          from: from.toISOString(),
          to: to.toISOString(),
          limit: 250,
          take: 250,
        } as any;
        const [overviewResponse, invoiceResponse, cbmsResponse] = await Promise.all([
          api.irdOverview(reportQuery),
          api.irdTaxInvoices(reportQuery),
          api.irdCbmsSyncLogs(reportQuery),
        ]);
        const realOverview = overviewResponse as any;
        const realInvoices = invoiceResponse as any;
        const realCbms = cbmsResponse as any;
        const invoiceItems: Array<Record<string, unknown>> = Array.isArray(realInvoices.items)
          ? realInvoices.items
          : Array.isArray(realInvoices.invoices)
            ? realInvoices.invoices
            : [];
        const cbmsItems: Array<Record<string, unknown>> = Array.isArray(realCbms.items)
          ? realCbms.items
          : Array.isArray(realCbms.logs)
            ? realCbms.logs
            : [];
        const totals = realOverview.totals ?? {};
        const cbmsTotals = realOverview.cbms ?? {};
        const invoiceTotals = invoiceItems.reduce(
          (
            acc: {
              grandTotal: number;
              vatAmount: number;
              taxableAmount: number;
              nonTaxableAmount: number;
              voidedInvoiceCount: number;
            },
            invoice,
          ) => {
            acc.grandTotal += n(invoice.grandTotal);
            acc.vatAmount += n(invoice.vatAmount);
            acc.taxableAmount += n(invoice.taxableAmount);
            acc.nonTaxableAmount += n(invoice.nonTaxableAmount);
            if (s(invoice.status).toUpperCase() === "VOIDED") {
              acc.voidedInvoiceCount += 1;
            }
            return acc;
          },
          {
            grandTotal: 0,
            vatAmount: 0,
            taxableAmount: 0,
            nonTaxableAmount: 0,
            voidedInvoiceCount: 0,
          },
        );
        const cbmsCounts = cbmsItems.reduce(
          (
            acc: {
              pending: number;
              success: number;
              failed: number;
              skipped: number;
            },
            log,
          ) => {
            const status = s(log.status).toUpperCase();
            if (status === "PENDING") acc.pending += 1;
            if (status === "SUCCESS") acc.success += 1;
            if (status === "FAILED") acc.failed += 1;
            if (status === "SKIPPED") acc.skipped += 1;
            return acc;
          },
          {
            pending: 0,
            success: 0,
            failed: 0,
            skipped: 0,
          },
        );
        const normalizedOverview: ReportOverview = {
          range: {
            from: s(realOverview.range?.from, from.toISOString()),
            to: s(realOverview.range?.to, to.toISOString()),
          },
          sales: {
            invoiceCount: n(totals.invoiceCount ?? invoiceItems.length),
            voidedInvoiceCount: n(totals.voidedCount ?? invoiceTotals.voidedInvoiceCount),
            taxableAmount: String(totals.taxableSales ?? invoiceTotals.taxableAmount),
            vatAmount: String(totals.vatTotal ?? invoiceTotals.vatAmount),
            grandTotal: String(totals.grandTotal ?? invoiceTotals.grandTotal),
            averageTicket:
              invoiceItems.length > 0
                ? String(n(totals.grandTotal ?? invoiceTotals.grandTotal) / invoiceItems.length)
                : "0",
          },
          cbms: {
            pending: n(cbmsTotals.pending ?? cbmsCounts.pending),
            success: n(cbmsTotals.success ?? cbmsCounts.success),
            failed: n(cbmsTotals.failed ?? cbmsCounts.failed),
            skipped: n(cbmsTotals.skipped ?? cbmsCounts.skipped),
          },
          certificationNote: "Fiscal data is loaded from the dedicated IRD backend module.",
        };
        const normalizedInvoices: TaxInvoiceReport = {
          range: {
            from: s(realOverview.range?.from, from.toISOString()),
            to: s(realOverview.range?.to, to.toISOString()),
          },
          count: invoiceItems.length,
          totals: {
            grandTotal: String(realInvoices.totals?.grandTotal ?? invoiceTotals.grandTotal),
            vatAmount: String(realInvoices.totals?.vatAmount ?? invoiceTotals.vatAmount),
            taxableAmount: String(realInvoices.totals?.taxableAmount ?? invoiceTotals.taxableAmount),
            nonTaxableAmount: String(
              realInvoices.totals?.nonTaxableAmount ?? invoiceTotals.nonTaxableAmount,
            ),
          },
          invoices: invoiceItems,
        };
        const normalizedCbms: CbmsSyncReport = {
          range: {
            from: s(realOverview.range?.from, from.toISOString()),
            to: s(realOverview.range?.to, to.toISOString()),
          },
          counts: {
            pending: n(cbmsTotals.pending ?? cbmsCounts.pending),
            success: n(cbmsTotals.success ?? cbmsCounts.success),
            failed: n(cbmsTotals.failed ?? cbmsCounts.failed),
            skipped: n(cbmsTotals.skipped ?? cbmsCounts.skipped),
          },
          logs: cbmsItems,
        };
        setData({
          overview: normalizedOverview,
          invoices: normalizedInvoices,
          cbms: normalizedCbms,
        });
        hasLoadedRef.current = true;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Failed to load IRD reports.");
      } finally {
        setLoading(false);
        setSaving(false);
      }
    },
    [rangeMode, customDate],
  );
  useEffect(() => {
    const softzenoIrdLockedElements: Array<{
      element: HTMLElement;
      overflow: string;
      overflowY: string;
      overscrollBehavior: string;
      minHeight: string;
    }> = [];

    const lockElement = (element: HTMLElement) => {
      const alreadyLocked = softzenoIrdLockedElements.some((entry) => entry.element === element);
      if (alreadyLocked) return;

      softzenoIrdLockedElements.push({
        element,
        overflow: element.style.overflow,
        overflowY: element.style.overflowY,
        overscrollBehavior: element.style.overscrollBehavior,
        minHeight: element.style.minHeight,
      });

      element.style.overflow = "hidden";
      element.style.overflowY = "hidden";
      element.style.overscrollBehavior = "contain";
      element.style.minHeight = "0";
    };

    lockElement(document.documentElement);
    lockElement(document.body);

    let parent = pageRootRef.current?.parentElement ?? null;

    while (parent && parent !== document.body && parent !== document.documentElement) {
      const computed = window.getComputedStyle(parent);
      const isScrollableParent =
        computed.overflowY === "auto" ||
        computed.overflowY === "scroll" ||
        computed.overflowY === "overlay" ||
        parent.scrollHeight > parent.clientHeight;

      if (isScrollableParent) {
        lockElement(parent);
      }

      parent = parent.parentElement;
    }

    return () => {
      [...softzenoIrdLockedElements].reverse().forEach((entry) => {
        entry.element.style.overflow = entry.overflow;
        entry.element.style.overflowY = entry.overflowY;
        entry.element.style.overscrollBehavior = entry.overscrollBehavior;
        entry.element.style.minHeight = entry.minHeight;
      });
    };
  }, []);

  useEffect(() => {
    void loadIrdData();
  }, [loadIrdData]);
  useEffect(() => {
    setQuery("");
    if (activeSection === "Tax Invoices") {
      setActiveFilter("invoice");
      setActiveKpi("taxInvoices");
      return;
    }
    if (activeSection === "CBMS Queue") {
      setActiveFilter("pending");
      setActiveKpi("cbmsFailed");
      return;
    }
    if (activeSection === "Void Review") {
      setActiveFilter("voided");
      setActiveKpi("voided");
      return;
    }
    setActiveFilter("all");
    setActiveKpi("taxInvoices");
  }, [activeSection]);
  useEffect(() => {
    if (!selectedRow) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedRow(null);
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [selectedRow]);
  const rows = useMemo<FiscalRow[]>(() => {
    if (!data) return [];
    const invoiceRows = data.invoices.invoices.map<FiscalRow>((invoice, index) => {
      const status = s(invoice.status, "Unknown");
      const isVoided = status.toLowerCase().includes("void");
      return {
        id: s(invoice.id, `invoice-${index}`),
        type: "Invoice",
        primary: s(invoice.invoiceCode ?? invoice.invoiceNumber, "Tax invoice"),
        secondary: `${s(invoice.customerName, "Walk-in")} Ã¢â‚¬Â¢ VAT ${money(invoice.vatAmount)}`,
        amount: money(invoice.grandTotal),
        status,
        tone: isVoided ? "danger" : "success",
        createdAt: s(invoice.finalizedAt ?? invoice.createdAt),
        raw: invoice,
      };
    });
    const cbmsRows = data.cbms.logs.map<FiscalRow>((log, index) => {
      const status = s(log.status, "Unknown");
      const invoice =
        log.taxInvoice && typeof log.taxInvoice === "object"
          ? (log.taxInvoice as Record<string, unknown>)
          : null;
      const upper = status.toUpperCase();
      return {
        id: s(log.id, `cbms-${index}`),
        type: "CBMS",
        primary: invoice
          ? s(invoice.invoiceCode ?? invoice.invoiceNumber, "Invoice sync")
          : "CBMS sync log",
        secondary: s(log.lastError, "No error"),
        amount: invoice ? money(invoice.grandTotal) : "-",
        status,
        tone: upper.includes("FAILED")
          ? "danger"
          : upper.includes("PENDING")
            ? "warning"
            : "info",
        createdAt: s(log.createdAt),
        raw: log,
      };
    });
    return [...invoiceRows, ...cbmsRows].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [data]);
  const filteredRows = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const { from, to } = getRange(rangeMode, customDate);
    const fromTime = from.getTime();
    const toTime = to.getTime();
    return rows.filter((row) => {
      const rowTime = new Date(row.createdAt).getTime();
      const matchesDateRange =
        Number.isFinite(rowTime) && rowTime >= fromTime && rowTime <= toTime;
      if (!matchesDateRange) {
        return false;
      }
      const status = row.status.toLowerCase();
      const matchesFilter =
        activeFilter === "all" ||
        (activeFilter === "invoice" && row.type === "Invoice") ||
        (activeFilter === "pending" && status.includes("pending")) ||
        (activeFilter === "failed" && status.includes("failed")) ||
        (activeFilter === "voided" && status.includes("void"));
      const searchable = [
        row.id,
        row.type,
        row.primary,
        cleanFiscalDisplayText(row.secondary),
        row.amount,
        row.status,
        row.createdAt,
        JSON.stringify(row.raw),
      ]
        .join(" ")
        .toLowerCase();
      const matchesSearch =
        tokens.length === 0 || tokens.every((token) => searchable.includes(token));
      return matchesFilter && matchesSearch;
    });
  }, [activeFilter, customDate, query, rangeMode, rows]);
  const summary = useMemo(() => {
    return {
      invoiceCount: data?.invoices.count ?? 0,
      voidedCount: data?.overview.sales.voidedInvoiceCount ?? 0,
      cbmsPending: data?.cbms.counts.pending ?? 0,
      cbmsSuccess: data?.cbms.counts.success ?? 0,
      cbmsFailed: data?.cbms.counts.failed ?? 0,
      taxableAmount: data?.invoices.totals.taxableAmount ?? "0",
      vatAmount: data?.invoices.totals.vatAmount ?? "0",
      grandTotal: data?.invoices.totals.grandTotal ?? "0",
    };
  }, [data]);
  const activeConfig = sections.find((item) => item.key === activeSection) ?? sections[0];
  function exportCsv() {
    const csv = [
      ["Type", "Invoice / Sync", "Details", "Amount", "Status", "Created At", "Record ID"],
      ...filteredRows.map((row) => [
        row.type,
        row.primary,
        cleanFiscalDisplayText(row.secondary),
        row.amount,
        row.status,
        formatDateTime(row.createdAt),
        row.id,
      ]),
    ]
      .map((row) => row.map(csvEscape).join(","))
      .join("\n");
    exportBlob(`softzeno-ird-${rangeMode}.csv`, csv, "text/csv;charset=utf-8");
  }
  function exportJson() {
    exportBlob(
      `softzeno-ird-${rangeMode}.json`,
      JSON.stringify({ rangeMode, activeSection, activeFilter, data, rows: filteredRows }, null, 2),
      "application/json;charset=utf-8",
    );
  }
  function printReport() {
    const htmlRows = filteredRows
      .map(
        (row) => `
          <tr>
            <td>${row.type}</td>
            <td>${row.primary}</td>
            <td>${cleanFiscalDisplayText(row.secondary)}</td>
            <td>${row.amount}</td>
            <td>${row.status}</td>
            <td>${formatDateTime(row.createdAt)}</td>
          </tr>
        `,
      )
      .join("");
    const win = window.open("", "_blank", "width=980,height=720");
    if (!win) return;
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Softzeno IRD Fiscal Report</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111827; }
            h1 { margin: 0 0 4px; font-size: 22px; }
            .muted { color: #6b7280; font-size: 12px; margin-bottom: 18px; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th, td { border: 1px solid #e5e7eb; padding: 7px; text-align: left; vertical-align: top; }
            th { background: #f9fafb; font-size: 10px; text-transform: uppercase; letter-spacing: .08em; }
          </style>
        </head>
        <body>
          <h1>Softzeno IRD / Fiscal Report</h1>
          <div class="muted">Generated ${new Date().toLocaleString()} Ã¢â‚¬Â¢ ${filteredRows.length} rows</div>
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Invoice / Sync</th>
                <th>Details</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>${htmlRows}</tbody>
          </table>
          <script>window.onload = function () { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  }
  return (
    <main
      ref={pageRootRef}
      data-softzeno-ird="true"
      className="box-border h-[calc(100dvh-64px)] max-h-[calc(100dvh-64px)] min-h-0 overflow-hidden bg-transparent px-3 py-2 text-slate-950 dark:text-white md:px-3"
    >
      <section className="mx-auto grid h-full min-h-0 max-w-[1720px] grid-cols-1 gap-3 overflow-hidden xl:grid-cols-[238px_minmax(0,1fr)]">
        <aside className="relative hidden h-full min-h-0 w-[224px] shrink-0 overflow-hidden bg-transparent pr-4 xl:block">
          <div className="absolute right-0 top-1 h-[calc(100%-0.5rem)] w-px bg-gradient-to-b from-transparent via-white/[0.12] to-transparent" />
          <div className="flex h-full min-h-0 flex-col">
            <div className="mb-4 flex items-center gap-2.5 px-1.5">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600 shadow-sm shadow-amber-100/40 dark:border-amber-400/15 dark:bg-amber-500/[0.055] dark:text-amber-300 dark:shadow-none">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-500 dark:text-amber-300">
                  IRD / Fiscal
                </p>
                <h1 className="text-sm font-medium leading-tight text-slate-950 dark:text-white">
                  Workspace
                </h1>
              </div>
            </div>
            <div className="grid w-full gap-1">
              {sections.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.key;
                return (
                  <button
                    key={section.key}
                    type="button"
                    onClick={() => setActiveSection(section.key)}
                    className={`group flex h-[38px] w-full items-center gap-2.5 rounded-xl px-2.5 text-left transition ${
                      active
                        ? "border border-amber-200 bg-amber-50/80 text-amber-700 shadow-sm shadow-amber-100/30 dark:border-amber-400/15 dark:bg-amber-500/[0.07] dark:text-amber-200 dark:shadow-none"
                        : "border border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.055] dark:hover:text-white"
                    }`}
                  >
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
                        active ? "text-amber-600 dark:text-amber-200" : "text-slate-500 group-hover:text-slate-950 dark:text-slate-400 dark:group-hover:text-white"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[12px] font-semibold leading-none">{section.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-auto rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-500/10 dark:bg-emerald-500/[0.035]">
              <p className="flex items-center justify-center gap-2 text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>IRD-safe fiscal history enabled</span>
              </p>
            </div>
          </div>
        </aside>
        <section className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overflow-x-hidden pb-6 pr-1 overscroll-contain [scrollbar-width:thin]">
          <div className="px-1">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-500 dark:text-amber-300">
                  {activeSection}
                </p>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
                  Fiscal Control Center
                </h2>
                <p className="mt-1 max-w-3xl text-sm font-semibold text-slate-600 dark:text-slate-500">
                  {activeConfig.description}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton onClick={() => void loadIrdData(true)} disabled={loading || saving} icon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}>
                  Refresh
                </ActionButton>
                <ActionButton onClick={exportCsv} tone="cyan" icon={<FileSpreadsheet className="h-4 w-4" />}>
                  Export CSV
                </ActionButton>
                <ActionButton onClick={printReport} icon={<Printer className="h-4 w-4" />}>
                  Print
                </ActionButton>
                <ActionButton onClick={exportJson} tone="purple" icon={<Download className="h-4 w-4" />}>
                  Export JSON
                </ActionButton>
              </div>
            </div>
          </div>
          {error ? (
            <div className="rounded-2xl border border-red-400/20 bg-red-500/[0.07] px-4 py-3 text-sm font-bold text-red-300">
              {error}
            </div>
          ) : null}
          <div className="grid shrink-0 grid-cols-2 gap-3 xl:grid-cols-5">
            <MetricCard
              label="Tax Invoices"
              value={String(summary.invoiceCount)}
              helper="Fiscal rows"
              icon={<ReceiptText className="h-4 w-4" />}
              tone="cyan"
              active={activeKpi === "taxInvoices"}
              onClick={() => {
                setActiveKpi("taxInvoices");
                setActiveFilter("invoice");
              }}
            />
            <MetricCard
              label="Taxable Sales"
              value={money(summary.taxableAmount)}
              helper="Before VAT"
              icon={<ShieldCheck className="h-4 w-4" />}
              tone="emerald"
              active={activeKpi === "taxableSales"}
              onClick={() => {
                setActiveKpi("taxableSales");
                setActiveFilter("all");
              }}
            />
            <MetricCard
              label="VAT"
              value={money(summary.vatAmount)}
              helper="VAT total"
              icon={<FileText className="h-4 w-4" />}
              tone="amber"
              active={activeKpi === "vat"}
              onClick={() => {
                setActiveKpi("vat");
                setActiveFilter("all");
              }}
            />
            <MetricCard
              label="Voided"
              value={String(summary.voidedCount)}
              helper="Void review"
              icon={<XCircle className="h-4 w-4" />}
              tone="red"
              active={activeKpi === "voided"}
              onClick={() => {
                setActiveKpi("voided");
                setActiveFilter("voided");
              }}
            />
            <MetricCard
              label="CBMS Failed"
              value={String(summary.cbmsFailed)}
              helper="Needs retry"
              icon={<AlertTriangle className="h-4 w-4" />}
              tone="red"
              active={activeKpi === "cbmsFailed"}
              onClick={() => {
                setActiveKpi("cbmsFailed");
                setActiveFilter("failed");
              }}
            />
          </div>
          <div className="grid grid-cols-1 gap-4">
            <section className="min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white/90 shadow-sm dark:border-white/[0.08] dark:bg-[#0b0f19]/70">
              <div className="border-b border-slate-200 p-3 dark:border-slate-800/80">
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_auto_auto]">
                  <label className="flex h-10 min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 transition focus-within:border-amber-300 dark:border-slate-800 dark:bg-[#090d14] dark:focus-within:border-amber-500/25">
                    <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/35" />
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search invoice number, customer, PAN, CBMS status..."
                      className="h-full w-full bg-transparent text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/28"
                    />
                  </label>
                <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 shadow-sm shadow-slate-200/40 dark:border-slate-800 dark:bg-[#090d14] dark:shadow-none">
                  <select
                    value={rangeMode}
                    onChange={(event) => {
                      setRangeMode(event.target.value as RangeMode);
                      setTimeout(() => void loadIrdData(true), 0);
                    }}
                    className="h-9 min-w-[142px] cursor-pointer rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-800 outline-none transition hover:bg-slate-50 focus:border-amber-300 focus:bg-white focus:text-slate-950 dark:border-slate-800 dark:bg-[#090d14] dark:text-slate-200 dark:hover:bg-[#101621] dark:focus:border-amber-500/40 dark:focus:bg-[#101621]"
                  >
                    <option className="bg-white text-slate-900 dark:bg-[#090d14] dark:text-slate-100" value="today">Today</option>
                    <option className="bg-white text-slate-900 dark:bg-[#090d14] dark:text-slate-100" value="thisWeek">This Week</option>
                    <option className="bg-white text-slate-900 dark:bg-[#090d14] dark:text-slate-100" value="thisMonth">This Month</option>
                    <option className="bg-white text-slate-900 dark:bg-[#090d14] dark:text-slate-100" value="30days">30 Days</option>
                    <option className="bg-white text-slate-900 dark:bg-[#090d14] dark:text-slate-100" value="custom">Custom Date</option>
                  </select>
                  {rangeMode === "custom" ? (
                    <input
                      type="date"
                      value={customDate}
                      onChange={(event) => {
                        setCustomDate(event.target.value);
                        setTimeout(() => void loadIrdData(true), 0);
                      }}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 outline-none shadow-sm shadow-slate-200/40 dark:border-slate-800 dark:bg-[#0b0f19] dark:text-slate-200 dark:shadow-none"
                    />
                  ) : null}
                </div>
                <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setActiveFilter("all");
                      setActiveKpi("taxInvoices");
                    }}
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#090d14] dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-[#101621] dark:hover:text-slate-200"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                {loading ? (
                  <div className="flex min-h-[170px] items-center justify-center text-sm font-bold text-slate-500">
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Loading IRD fiscal data...
                  </div>
                ) : (
                  <table className="w-full min-w-[900px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-black uppercase tracking-[0.22em] text-slate-500 dark:border-slate-800 dark:bg-[#0d1118] dark:text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-left">Type</th>
                        <th className="px-4 py-3 text-left">Invoice / Sync</th>
                        <th className="px-4 py-3 text-left">Details</th>
                        <th className="px-4 py-3 text-left">Amount</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-900">
                      {filteredRows.map((row) => (
                        <tr key={`${row.type}-${row.id}`} className="transition hover:bg-slate-50 dark:hover:bg-[#101621]/70">
                          <td className="px-4 py-3">
                            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-sm shadow-slate-200/40 dark:border-slate-800 dark:bg-[#0b0f19] dark:text-slate-300 dark:shadow-none">
                              {row.type}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-sm font-normal tracking-[-0.01em] text-slate-900 dark:text-white/90">{row.primary}</p>
                            <p className="mt-0.5 text-xs font-normal text-slate-500 dark:text-white/40">
                              {formatDateTime(row.createdAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="max-w-[420px] truncate text-xs font-normal text-slate-500 dark:text-white/50">
                              {cleanFiscalDisplayText(row.secondary)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-sm font-normal tracking-[-0.01em] text-slate-800 dark:text-white/80">{row.amount}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-normal tracking-[0.01em] ${toneClass(row.tone)}`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedRow(row)}
                              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0b0f19] dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-[#101621] dark:hover:text-slate-200"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center">
                            <XCircle className="mx-auto h-8 w-8 text-slate-300 dark:text-white/25" />
                            <p className="mt-3 text-sm font-bold text-slate-500">
                              No matching fiscal records.
                            </p>
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          <section className="shrink-0 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 shadow-sm dark:border-amber-400/12 dark:bg-amber-500/[0.035]">
            <div className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-500 dark:text-amber-300">
                  Compliance Note
                </p>
                <p className="mt-1 max-w-4xl text-xs font-semibold leading-5 text-slate-600 dark:text-slate-400">
                  {data?.overview.certificationNote ||
                    "This dashboard is an IRD/CBMS-ready reporting foundation. Actual certification or approval must come from IRD or an authorized approval process."}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:min-w-[480px]">
                <CompactStat label="Pending" value={summary.cbmsPending} tone="amber" />
                <CompactStat label="Success" value={summary.cbmsSuccess} tone="emerald" />
                <CompactStat label="Failed" value={summary.cbmsFailed} tone="rose" />
                <CompactStat label="Voided" value={summary.voidedCount} tone="rose" />
              </div>
            </div>
          </section></div>
        </section>
      </section>
      {selectedRow ? (
        <DetailModal row={selectedRow} onClose={() => setSelectedRow(null)} />
      ) : null}
    </main>
  );
}
function ActionButton({
  children,
  icon,
  tone = "default",
  disabled,
  onClick,
}: {
  children: ReactNode;
  icon: ReactNode;
  tone?: "default" | "cyan" | "purple";
  disabled?: boolean;
  onClick: () => void;
}) {
  const toneClassName =
    tone === "cyan"
      ? "border-cyan-200 bg-cyan-50 text-cyan-700 hover:border-cyan-300 hover:bg-cyan-100 dark:border-cyan-500/20 dark:bg-cyan-500/[0.04] dark:text-cyan-300 dark:hover:border-cyan-500/35 dark:hover:bg-cyan-500/[0.07]"
      : tone === "purple"
        ? "border-violet-500/35 bg-violet-600/90 text-white hover:bg-violet-600"
        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0b0f19] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-[#101621]";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-3.5 text-[12px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${toneClassName}`}
    >
      {icon}
      {children}
    </button>
  );
}
function MetricCard({
  label,
  value,
  helper,
  icon,
  tone = "default",
  active = false,
  onClick,
}: {
  label: string;
  value: string | number;
  helper: string;
  icon?: ReactNode;
  tone?: "cyan" | "blue" | "default" | "emerald" | "amber" | "red" | "rose";
  active?: boolean;
  onClick?: () => void;
}) {
  const normalizedTone:
    | "blue"
    | "default"
    | "emerald"
    | "amber"
    | "rose" =
    tone === "cyan" ? "blue" : tone === "red" ? "rose" : tone;
  const toneMap = {
    blue: {
      idle: "border-slate-200 bg-white text-slate-950 shadow-sm hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-[#0b0f19] dark:text-white dark:hover:border-blue-500/25",
      active: "border-blue-300 bg-blue-50 text-slate-950 dark:border-blue-500/35 dark:bg-blue-500/[0.055] dark:text-white",
      icon: "border-blue-200 bg-blue-50 text-blue-600 dark:border-blue-500/18 dark:bg-blue-500/[0.055] dark:text-blue-300",
      label: "text-blue-600 dark:text-blue-300",
    },
    default: {
      idle: "border-slate-200 bg-white text-slate-950 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0b0f19] dark:text-white dark:hover:border-slate-700",
      active: "border-slate-300 bg-slate-100 text-slate-950 dark:border-slate-600 dark:bg-[#101621] dark:text-white",
      icon: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-500/[0.04] dark:text-slate-300",
      label: "text-slate-600 dark:text-slate-300",
    },
    emerald: {
      idle: "border-slate-200 bg-white text-slate-950 shadow-sm hover:border-emerald-300 hover:shadow-md dark:border-slate-800 dark:bg-[#0b0f19] dark:text-white dark:hover:border-emerald-500/25",
      active: "border-emerald-300 bg-emerald-50 text-slate-950 dark:border-emerald-500/35 dark:bg-emerald-500/[0.055] dark:text-white",
      icon: "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/18 dark:bg-emerald-500/[0.055] dark:text-emerald-300",
      label: "text-emerald-600 dark:text-emerald-300",
    },
    amber: {
      idle: "border-slate-200 bg-white text-slate-950 shadow-sm hover:border-amber-300 hover:shadow-md dark:border-slate-800 dark:bg-[#0b0f19] dark:text-white dark:hover:border-amber-500/25",
      active: "border-amber-300 bg-amber-50 text-slate-950 dark:border-amber-500/35 dark:bg-amber-500/[0.055] dark:text-white",
      icon: "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-500/18 dark:bg-amber-500/[0.055] dark:text-amber-300",
      label: "text-amber-600 dark:text-amber-300",
    },
    rose: {
      idle: "border-slate-200 bg-white text-slate-950 shadow-sm hover:border-rose-300 hover:shadow-md dark:border-slate-800 dark:bg-[#0b0f19] dark:text-white dark:hover:border-rose-500/25",
      active: "border-rose-300 bg-rose-50 text-slate-950 dark:border-rose-500/35 dark:bg-rose-500/[0.055] dark:text-white",
      icon: "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/18 dark:bg-rose-500/[0.055] dark:text-rose-300",
      label: "text-rose-600 dark:text-rose-300",
    },
  };
  const styles = toneMap[normalizedTone];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-[96px] rounded-2xl border p-4 text-left shadow-sm transition active:scale-[0.99] focus:outline-none focus-visible:outline-none focus-visible:ring-0 ${
        active ? styles.active : styles.idle
      }`}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${styles.icon}`}>
          {icon}
        </div>
        <p title={String(value)} className="min-w-0 max-w-[118px] overflow-hidden text-ellipsis whitespace-nowrap text-right text-[13px] font-normal leading-5 tracking-[-0.01em] text-slate-800 antialiased dark:text-white/80">{value}</p>
      </div>
      <p className={`mt-3 text-[10px] font-medium uppercase tracking-[0.16em] ${styles.label}`}>
        {label}
      </p>
      <p className="mt-1 line-clamp-1 text-xs font-medium text-slate-500 dark:text-slate-400">
        {helper}
      </p>
    </button>
  );
}
function MiniStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: "blue" | "amber" | "emerald" | "red" | "rose";
}) {
  const toneMap: Record<"blue" | "amber" | "emerald" | "red" | "rose", string> = {
    blue: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/12 dark:bg-blue-500/[0.03] dark:text-blue-300",
    amber: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/12 dark:bg-amber-500/[0.03] dark:text-amber-300",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/12 dark:bg-emerald-500/[0.03] dark:text-emerald-300",
    red: "border-red-200 bg-red-50 text-red-700 dark:border-red-500/12 dark:bg-red-500/[0.03] dark:text-red-300",
    rose: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/12 dark:bg-rose-500/[0.03] dark:text-rose-300",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${toneMap[tone]}`}>
      <p className="text-[9px] font-bold uppercase tracking-[0.18em]">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">{value}</p>
    </div>
  );
}
function SmallAction({
  children,
  tone,
  onClick,
}: {
  children: ReactNode;
  tone: "amber" | "red";
  onClick: () => void;
}) {
  const toneMap = {
    amber: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-400/20 dark:bg-amber-500/[0.055] dark:text-amber-300 dark:hover:bg-amber-500/[0.09]",
    red: "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/[0.055] dark:text-red-300 dark:hover:bg-red-500/[0.09]",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-10 rounded-xl border text-xs font-medium transition ${toneMap[tone]}`}
    >
      {children}
    </button>
  );
}
function InfoPanel({
  title,
  tone,
  children,
}: {
  title: string;
  tone: "amber";
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-400/12 dark:bg-amber-500/[0.035]">
      <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-500 dark:text-amber-300">
        {title}
      </p>
      <p className="mt-2 text-sm font-bold leading-6 text-amber-700 dark:text-amber-100/80">
        {children}
      </p>
    </div>
  );
}
function CompactStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: "amber" | "emerald" | "rose";
}) {
  const toneMap = {
    amber: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/12 dark:bg-amber-500/[0.03] dark:text-amber-300",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/12 dark:bg-emerald-500/[0.03] dark:text-emerald-300",
    rose: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/12 dark:bg-rose-500/[0.03] dark:text-rose-300",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${toneMap[tone]}`}>
      <p className="text-[9px] font-bold uppercase tracking-[0.18em]">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">{value}</p>
    </div>
  );
}
function DetailStat({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 shadow-sm shadow-slate-200/40 dark:border-white/[0.08] dark:bg-white/[0.035] dark:shadow-none">
      <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <p className="mt-1 truncate text-[15px] font-medium tracking-[-0.015em] text-slate-900 dark:text-white/85">
        {value}
      </p>
    </div>
  );
}
function DetailModal({
  row,
  onClose,
}: {
  row: FiscalRow;
  onClose: () => void;
}) {
  const raw = row.raw ?? {};
  const isCbms = row.type === "CBMS";
  const invoice = isCbms ? ((raw.taxInvoice ?? {}) as Record<string, unknown>) : raw;
  const printLogs = Array.isArray(raw.printLogs) ? raw.printLogs : [];
  const cbmsLogs = Array.isArray(raw.cbmsSyncLogs)
    ? raw.cbmsSyncLogs
    : isCbms
      ? [raw]
      : [];
  const customerName = s(invoice.customerName, "Walk-in");
  const invoiceCode = s(invoice.invoiceCode, row.primary);
  const invoiceStatus = s(invoice.status, row.status);
  const fiscalYear = s((invoice.fiscalYear as Record<string, unknown> | undefined)?.name, "-");
  const order = invoice.order as Record<string, unknown> | undefined;
  const table = order?.table as Record<string, unknown> | undefined;
  const createdBy = invoice.createdByUser as Record<string, unknown> | undefined;
  const detailRows = isCbms
    ? [
        ["Sync Status", s(raw.status, row.status)],
        ["Invoice", invoiceCode],
        ["Customer", customerName],
        ["Retry Count", String(n(raw.retryCount))],
        ["Last Error", s(raw.lastError, "-")],
        ["Created", formatDateTime(raw.createdAt)],
        ["Synced", raw.syncedAt ? formatDateTime(raw.syncedAt) : "-"],
      ]
    : [
        ["Invoice Code", invoiceCode],
        ["Invoice Number", String(s(invoice.invoiceNumber, "-"))],
        ["Status", invoiceStatus],
        ["Fiscal Year", fiscalYear],
        ["Customer", customerName],
        ["Customer PAN/VAT", s(invoice.customerPanOrVat, "-")],
        ["Order", order?.orderNumber ? `#${order.orderNumber}` : "-"],
        ["Table", s(table?.name, "-")],
        ["Created By", s(createdBy?.name, s(createdBy?.email, "-"))],
        ["Finalized", formatDateTime(invoice.finalizedAt)],
        ["Voided", invoice.voidedAt ? formatDateTime(invoice.voidedAt) : "-"],
      ];
  return (
    <div
      className="fixed inset-0 z-[999] flex justify-end bg-slate-950/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="h-full w-full max-w-[760px] overflow-hidden border-l border-slate-200 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#080b12]">
        <div className="flex h-full min-h-0 flex-col">
          <header className="shrink-0 border-b border-slate-200 px-5 py-4 dark:border-white/[0.08]">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-purple-500 dark:text-purple-300">
                  IRD Fiscal Detail
                </p>
                <h2 className="mt-1 truncate text-xl font-semibold tracking-[-0.02em] text-slate-950 dark:text-white">
                  {invoiceCode}
                </h2>
                <p className="mt-1 text-sm font-normal text-slate-500 dark:text-slate-400">
                  {row.type} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ {invoiceStatus} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ {formatDateTime(row.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-rose-400/30 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                aria-label="Close fiscal detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-5 [scrollbar-width:thin]">
            <div className="grid gap-3 sm:grid-cols-3">
              <DetailStat label="Grand Total" value={money(invoice.grandTotal ?? row.amount)} />
              <DetailStat label="Taxable" value={money(invoice.taxableAmount)} />
              <DetailStat label="VAT" value={money(invoice.vatAmount)} />
            </div>
            {invoiceStatus.toUpperCase() === "VOIDED" || raw.voidReason ? (
              <section className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-500/15 dark:bg-rose-500/[0.06]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-300">
                  Void Review
                </p>
                <p className="mt-2 text-sm font-normal leading-6 text-rose-700 dark:text-rose-200/80">
                  {s(raw.voidReason ?? invoice.voidReason, "No void reason recorded.")}
                </p>
              </section>
            ) : null}
            <section className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                Fiscal Information
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {detailRows.map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.06] dark:bg-[#0b0f19]"
                  >
                    <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
                      {label}
                    </p>
                    <p className="mt-1 break-words text-sm font-normal text-slate-800 dark:text-white/85">
                      {String(value)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
            <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                  Print Logs
                </p>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-normal text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-400">
                  {printLogs.length}
                </span>
              </div>
              <div className="mt-3 grid gap-2">
                {printLogs.length > 0 ? (
                  printLogs.map((log, index) => {
                    const item = log as Record<string, unknown>;
                    const user = item.printedByUser as Record<string, unknown> | undefined;
                    return (
                      <div
                        key={s(item.id, `print-${index}`)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.06] dark:bg-[#0b0f19]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm font-normal text-slate-800 dark:text-white/85">
                            Print #{s(item.printNumber, String(index + 1))}
                          </p>
                          <p className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            {formatDateTime(item.printedAt)}
                          </p>
                        </div>
                        <p className="mt-1 text-xs font-normal text-slate-500 dark:text-slate-400">
                          By {s(user?.name, s(user?.email, s(item.printedByUserId, "-")))} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢{" "}
                          {s(item.note, "No note")}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-sm font-normal text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                    No print logs recorded.
                  </p>
                )}
              </div>
            </section>
            <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                  CBMS Logs
                </p>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-normal text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-400">
                  {cbmsLogs.length}
                </span>
              </div>
              <div className="mt-3 grid gap-2">
                {cbmsLogs.length > 0 ? (
                  cbmsLogs.map((log, index) => {
                    const item = log as Record<string, unknown>;
                    const status = s(item.status, "-").toUpperCase();
                    const tone: RowTone =
                      status === "FAILED"
                        ? "danger"
                        : status === "PENDING"
                          ? "warning"
                          : status === "SUCCESS"
                            ? "success"
                            : "info";
                    return (
                      <div
                        key={s(item.id, `cbms-${index}`)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/[0.06] dark:bg-[#0b0f19]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className={`rounded-full border px-2.5 py-1 text-xs font-normal ${toneClass(tone)}`}>
                            {status}
                          </span>
                          <p className="text-xs font-normal text-slate-500 dark:text-slate-400">
                            {formatDateTime(item.createdAt)}
                          </p>
                        </div>
                        <p className="mt-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                          Retry {s(item.retryCount, "0")} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¢ Synced{" "}
                          {item.syncedAt ? formatDateTime(item.syncedAt) : "-"}
                        </p>
                        {item.lastError ? (
                          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-normal text-rose-700 dark:border-rose-500/15 dark:bg-rose-500/[0.06] dark:text-rose-300">
                            {s(item.lastError)}
                          </p>
                        ) : null}
                      </div>
                    );
                  })
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-3 text-sm font-normal text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                    No CBMS logs recorded.
                  </p>
                )}
              </div>
            </section>
            <section className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/[0.08] dark:bg-black/20">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                Raw Audit Payload
              </p>
              <pre className="mt-3 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-3 text-xs font-normal leading-relaxed text-slate-600 dark:border-white/[0.06] dark:bg-[#05070c] dark:text-slate-400">
                {JSON.stringify(raw, null, 2)}
              </pre>
            </section>
          </div>
        </div>
      </aside>
    </div>
  );
}