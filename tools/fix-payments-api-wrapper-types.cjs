const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "payments",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find payments page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-fix-payments-api-wrapper-types-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
function replaceBlock(startNeedle, endNeedle, replacement) {
  const start = text.indexOf(startNeedle);
  if (start === -1) throw new Error("Could not find start block: " + startNeedle);
  const end = text.indexOf(endNeedle, start);
  if (end === -1) throw new Error("Could not find end block after: " + startNeedle);
  text = text.slice(0, start) + replacement + text.slice(end);
}
// 1) Make temporary frontend API wrappers match the professional page expectations.
replaceBlock(
  "  async billingPayments() {",
  "  async currentCashSession() {",
`  async billingPayments() {
    const response = await apiRequest<unknown>("/billing/payments");
    return {
      payments: toApiArray<BackendPaymentReceipt>(response),
    };
  },
`
);
replaceBlock(
  "  async currentCashSession() {",
  "  async cashSessions() {",
`  async currentCashSession() {
    const response = await apiRequest<unknown>("/billing/cash-sessions/current");
    if (response && typeof response === "object" && !Array.isArray(response)) {
      const record = response as {
        session?: unknown;
        currentSession?: unknown;
        cashSession?: unknown;
        payments?: unknown;
        data?: unknown;
        items?: unknown;
      };
      return {
        session: (record.session || record.currentSession || record.cashSession || null) as BackendCashSession | null,
        payments: toApiArray<BackendPaymentReceipt>(record.payments || record.data || record.items || []),
      };
    }
    return {
      session: (response || null) as BackendCashSession | null,
      payments: [],
    };
  },
`
);
replaceBlock(
  "  async cashSessions() {",
  "  async openCashSession(payload:",
`  async cashSessions() {
    const response = await apiRequest<unknown>("/billing/cash-sessions");
    return {
      sessions: toApiArray<BackendCashSession>(response),
    };
  },
`
);
// 2) Make money helpers accept backend decimal strings safely.
text = text.replace(
  /function roundMoney\(value: number\) \{[\s\S]*?\n\}/,
`function roundMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return Math.round((numericValue + Number.EPSILON) * 100) / 100;
}`
);
text = text.replace(
  /function formatMoney\(value: number\) \{[\s\S]*?\n\}/,
`function formatMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return \`Rs. \${numericValue.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}\`;
}`
);
// 3) Fix arithmetic where expectedCash can be a backend decimal string.
text = text.replace(
  /([A-Za-z0-9_$.)\]]+)\s*-\s*currentSession\.expectedCash/g,
  "$1 - toNumber(currentSession.expectedCash)"
);
text = text.replace(
  /currentSession\.expectedCash\s*-/g,
  "toNumber(currentSession.expectedCash) -"
);
// 4) Remove unsupported settlement payload field and any dangling line left by old patch.
text = text.replace(/^\s*settledAt:\s*new Date\(\)\.toISOString\(\),?\s*$/gm, "");
text = text.replace(/^\s*new Date\(\)\.toISOString\(\),?\s*$/gm, "");
fs.writeFileSync(file, text, "utf8");
console.log("Payments API wrapper/type fixes applied safely.");
console.log("Backup created:");
console.log(backup);
