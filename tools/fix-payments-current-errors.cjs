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
const backup = `${file}.bak-fix-payments-wrappers-and-settledat-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
const start = text.indexOf("const softzenoApi = {");
const end = text.indexOf("function BodyPortal", start);
if (start === -1 || end === -1) {
  throw new Error("Could not find softzenoApi block safely.");
}
const newApiBlock = `const softzenoApi = {
  async billingPayments() {
    const response = await apiRequest<unknown>("/billing/payments");
    return {
      payments: toApiArray<BackendPaymentReceipt>(response),
    };
  },
  async currentCashSession() {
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
  async cashSessions() {
    const response = await apiRequest<unknown>("/billing/cash-sessions");
    return {
      sessions: toApiArray<BackendCashSession>(response),
    };
  },
  async openCashSession(payload: { openingCash: number }) {
    return apiRequest<BackendCashSession>("/billing/cash-sessions/open", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  async closeCashSession(payload: { countedCash: number; closeNote?: string }) {
    return apiRequest<BackendCashSession>("/billing/cash-sessions/close", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  async markPaymentsSettled(payload: {
    paymentIds: string[];
    settlementReference: string;
    bankName?: string;
    settlementNote?: string;
  }) {
    return apiRequest<unknown>("/billing/payments/settle", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
};
`;
text = text.slice(0, start) + newApiBlock + text.slice(end);
// roundMoney should also support backend decimal strings.
text = text.replace(
  /function roundMoney\(value: number\) \{[\s\S]*?\n\}/,
`function roundMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return Math.round((numericValue + Number.EPSILON) * 100) / 100;
}`
);
// Remove any broken settlement timestamp property/leftover line.
text = text.replace(/^\s*settledAt:\s*new Date\(\)\.toISOString\(\),?\s*$/gm, "");
text = text.replace(/^\s*new Date\(\)\.toISOString\(\),?\s*$/gm, "");
// Extra safety: remove accidental payload key named "new" if malformed.
text = text.replace(/^\s*new\s+Date\(\)\.toISOString\(\),?\s*$/gm, "");
fs.writeFileSync(file, text, "utf8");
console.log("Fixed Payments API wrappers and removed broken settlement timestamp line.");
console.log("Backup created:");
console.log(backup);
