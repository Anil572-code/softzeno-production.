import { resolveCbmsOfficialDocumentDate } from "../../../common/utils/fiscal-year.util";

// Annex 5, Electronic Billing Procedure 2082, p.17 (indexed official text).
// This is a preview, not a certification of the missing historical authorities.
export const ANNEX5_FIELDS = [
  "Fiscal Year", "Bill_no.", "Customer_name", "Customer PAN", "Bill_Date",
  "Amount", "Discount", "Taxable_Amount", "Tax_Amount", "Total_Amount",
  "Sync with IRD", "Is_Bill_Printed", "Is_bill_Active", "Printed_Time",
  "Entered_By", "Printed_by", "Is_realtime", "Payment_Method",
  "VAT_Refund_Amount (if any)", "Transaction Id (if any)",
] as const;
export const ANNEX5_LIMIT = 10000;
export const ANNEX5_NOTES = [
  "PREVIEW — not certified for statutory submission. Original invoice amounts are preserved; issued credit notes and sales returns are linked separately.",
  "Bill_Date uses the existing certified BS date authority, based on finalizedAt and the historical business-day timezone. Unsupported dates are blank.",
  "Sync with IRD is true only for an accepted official BILL attempt with response code 200 and a successful BILL log; manual verification and return sync do not qualify. False means official evidence was not established.",
  "Is_Bill_Printed represents recorded print logs, not physical printer confirmation. Printed_Time and Printed_by identify the latest recorded print. User display names may be current rather than historical.",
  "Is_realtime is unknown; the outbound request flag alone is not proof of real-time submission. VAT refund and transaction ID are blank until their dedicated statutory authorities are established. Customer relief is not a VAT refund.",
  "Payment_Method is the immutable invoice payment mode, not a reconstruction of later settlement. Reverse Entry issuance is not yet implemented.",
] as const;

type Money = { toFixed(digits: number): string };
type UserReference = { name: string | null } | null;
export type Annex5Source = {
  invoiceCode: string; fiscalYear: { name: string }; finalizedAt: Date;
  businessDay: { timezone: string | null } | null;
  customerName: string | null; customerPanOrVat: string | null;
  subtotal: Money; discountAmount: Money; taxableAmount: Money;
  vatAmount: Money; grandTotal: Money; status: string; paymentMode: string;
  createdByUserId: string | null; createdByUser: UserReference;
  printLogs: { printNumber: number; printedAt: Date; printedByUserId: string | null; printedByUser: UserReference }[];
  cbmsSyncLogs: { status: string; officialDocumentType: string | null; officialResponseCode: number | null; attempts: { outcome: string; documentType: string; officialResponseCode: number | null }[] }[];
};
export function annex5Row(invoice: Annex5Source): Record<typeof ANNEX5_FIELDS[number], string | boolean | null> {
  let date: string | null = null;
  if (invoice.businessDay?.timezone === "Asia/Kathmandu") {
    try {
      date = resolveCbmsOfficialDocumentDate({ reference: invoice.finalizedAt, timezone: invoice.businessDay.timezone, fiscalYearName: invoice.fiscalYear.name }).officialDate;
    } catch { /* Unsupported historical date: never manufacture a BS conversion. */ }
  }
  const latest = [...invoice.printLogs].sort((a,b) => b.printNumber-a.printNumber)[0];
  const official = invoice.cbmsSyncLogs.some(log => log.officialDocumentType === "BILL" && log.status === "SUCCESS" && log.officialResponseCode === 200 && log.attempts.some(attempt => attempt.documentType === "BILL" && attempt.outcome === "ACCEPTED" && attempt.officialResponseCode === 200));
  return {
    "Fiscal Year": invoice.fiscalYear.name,
    "Bill_no.": invoice.invoiceCode,
    "Customer_name": invoice.customerName,
    "Customer PAN": invoice.customerPanOrVat,
    "Bill_Date": date,
    "Amount": invoice.subtotal.toFixed(2),
    "Discount": invoice.discountAmount.toFixed(2),
    "Taxable_Amount": invoice.taxableAmount.toFixed(2),
    "Tax_Amount": invoice.vatAmount.toFixed(2),
    "Total_Amount": invoice.grandTotal.toFixed(2),
    "Sync with IRD": official,
    "Is_Bill_Printed": Boolean(latest),
    "Is_bill_Active": invoice.status === "FINALIZED",
    "Printed_Time": latest?.printedAt.toISOString() ?? null,
    "Entered_By": invoice.createdByUser?.name || invoice.createdByUserId || null,
    "Printed_by": latest?.printedByUser?.name || latest?.printedByUserId || null,
    "Is_realtime": null,
    "Payment_Method": invoice.paymentMode,
    "VAT_Refund_Amount (if any)": null,
    "Transaction Id (if any)": null,
  };
}

// XML 1.0: reject illegal codepoints (including lone surrogates) instead of silently changing fiscal evidence.
function xmlEscape(value: string): string {
  for (const c of value) {
    const n = c.codePointAt(0)!;
    if (!(n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff))) throw new Error("XML_INVALID_CHARACTER");
  }
  return value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;").replace(/\r/g,"&#13;").replace(/\n/g,"&#10;").replace(/\t/g,"&#9;");
}
function xmlValue(tag: string, value: unknown, name?: string): string {
  const attr = name === undefined ? "" : ` name="${xmlEscape(name)}"`;
  if (value == null) return `<${tag}${attr} type="null"/>`;
  if (value instanceof Date) return `<${tag}${attr} type="date">${xmlEscape(value.toISOString())}</${tag}>`;
  if (Array.isArray(value)) return `<${tag}${attr} type="array">${value.map(v=>xmlValue("item",v)).join("")}</${tag}>`;
  if (typeof value === "object") return `<${tag}${attr} type="object">${Object.entries(value).map(([k,v])=>xmlValue("field",v,k)).join("")}</${tag}>`;
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("XML_INVALID_NUMBER");
  if (!["string","number","boolean"].includes(typeof value)) throw new Error("XML_UNSUPPORTED_VALUE");
  return `<${tag}${attr} type="${typeof value}">${xmlEscape(String(value))}</${tag}>`;
}
export function fiscalReportXml(metadata: Record<string,unknown>, summary: Record<string,unknown>, records: Array<Record<string,unknown>>): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<softzenoFiscalEvidence version="1">${xmlValue("metadata",metadata)}${xmlValue("summary",summary)}<records count="${records.length}">${records.map(r=>xmlValue("record",r)).join("")}</records></softzenoFiscalEvidence>\n`;
}
export function fiscalCsvText(value: string): string {
  // CSV quoting alone is not protection from spreadsheet formula execution.
  return /^[\s\uFEFF]*[=+@-]/u.test(value) || /^[\t\r\n]/u.test(value) ? "'" + value : value;
}
function htmlEscape(value: unknown): string {
  return String(value ?? "—").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
export function annex5Html(metadata: Record<string,unknown>, summary: Record<string,unknown>, records: Array<Record<string,unknown>>): string {
  const cells = (row: Record<string,unknown>) => ANNEX5_FIELDS.map(k=>`<td>${htmlEscape(row[k])}</td>`).join("");
  const corrections = Array.isArray(summary.corrections) ? summary.corrections as Record<string,unknown>[] : [];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Annex 5 Standard View — Preview</title><style>body{font:12px Arial,sans-serif;margin:20px;color:#172033}h1{font-size:20px}h2{font-size:15px}table{border-collapse:collapse;width:100%;font-size:10px}td,th{border:1px solid #aab2bf;padding:5px;overflow-wrap:anywhere;vertical-align:top}th{background:#e7edf6;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}.scroll{overflow:auto}.notes{font-size:11px} @page{size:A3 landscape;margin:10mm}@media print{body{margin:0}.scroll{overflow:visible}table{font-size:8pt;table-layout:fixed}td,th{padding:2px}}</style></head><body><h1>Annex 5 Standard View — Preview</h1><p>${htmlEscape(metadata.businessName)} | PAN: ${htmlEscape(metadata.businessPanOrVat)} | Scope: ${htmlEscape(metadata.outletLabel)} | Range: ${htmlEscape(metadata.rangeLabel)}</p><p>Receipt: ${htmlEscape(metadata.receiptId)} | Version: ${htmlEscape(metadata.reportVersion)} | Operator: ${htmlEscape(metadata.actorName ?? metadata.actorEmail)} | Generated: ${htmlEscape(metadata.generatedAt)} | Rows: ${records.length}<br>Dataset SHA-256: ${htmlEscape(metadata.datasetSha256)}</p><ul class="notes">${ANNEX5_NOTES.map(n=>`<li>${htmlEscape(n)}</li>`).join("")}</ul><div class="scroll"><table><thead><tr>${ANNEX5_FIELDS.map(k=>`<th>${htmlEscape(k)}</th>`).join("")}</tr></thead><tbody>${records.length?records.map(r=>`<tr>${cells(r)}</tr>`).join(""):`<tr><td colspan="20">No matching invoices</td></tr>`}</tbody></table></div><h2>Issued correction linkage (original amounts unchanged)</h2><table><thead><tr><th>Invoice</th><th>Credit Notes</th><th>Sales Returns</th><th>Correction total</th></tr></thead><tbody>${corrections.length?corrections.map(r=>`<tr>${["invoiceCode","creditNoteCount","salesReturnCount","correctionGross"].map(k=>`<td>${htmlEscape(r[k])}</td>`).join("")}</tr>`).join(""):`<tr><td colspan="4">No issued corrections linked to this selection</td></tr>`}</tbody></table></body></html>`;
}
