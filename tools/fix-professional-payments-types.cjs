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
const backup = `${file}.bak-fix-professional-payments-types-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// 1) Add safe unwrap helpers before main page.
if (!text.includes("function unwrapBackendPaymentRows(response: unknown)")) {
  const marker = "/* ─── Main page";
  const helper = `
function unwrapBackendPaymentRows(response: unknown): BackendPaymentReceipt[] {
  if (Array.isArray(response)) {
    return response as BackendPaymentReceipt[];
  }
  if (response && typeof response === "object") {
    const record = response as {
      payments?: unknown;
      data?: unknown;
      items?: unknown;
      results?: unknown;
    };
    if (Array.isArray(record.payments)) return record.payments as BackendPaymentReceipt[];
    if (Array.isArray(record.data)) return record.data as BackendPaymentReceipt[];
    if (Array.isArray(record.items)) return record.items as BackendPaymentReceipt[];
    if (Array.isArray(record.results)) return record.results as BackendPaymentReceipt[];
  }
  return [];
}
function unwrapBackendCashSessionPayload(response: unknown): {
  session: BackendCashSession | null;
  payments: BackendPaymentReceipt[];
} {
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
      payments: unwrapBackendPaymentRows(record.payments || record.data || record.items || []),
    };
  }
  return {
    session: null,
    payments: unwrapBackendPaymentRows(response),
  };
}
function unwrapBackendCashSessionRows(response: unknown): BackendCashSession[] {
  if (Array.isArray(response)) {
    return response as BackendCashSession[];
  }
  if (response && typeof response === "object") {
    const record = response as {
      sessions?: unknown;
      data?: unknown;
      items?: unknown;
      results?: unknown;
    };
    if (Array.isArray(record.sessions)) return record.sessions as BackendCashSession[];
    if (Array.isArray(record.data)) return record.data as BackendCashSession[];
    if (Array.isArray(record.items)) return record.items as BackendCashSession[];
    if (Array.isArray(record.results)) return record.results as BackendCashSession[];
  }
  return [];
}
`;
  if (!text.includes(marker)) {
    throw new Error("Could not find main page marker to insert unwrap helpers.");
  }
  text = text.replace(marker, helper + marker);
}
// 2) Replace wrapped response assumptions.
text = text.replaceAll(
  "response.payments.map(mapBackendPaymentToPaymentRecord)",
  "unwrapBackendPaymentRows(response).map(mapBackendPaymentToPaymentRecord)"
);
text = text.replaceAll(
  "sessionResponse.session",
  "unwrapBackendCashSessionPayload(sessionResponse).session"
);
text = text.replaceAll(
  "sessionResponse.payments.map(mapBackendPaymentToPaymentRecord)",
  "unwrapBackendCashSessionPayload(sessionResponse).payments.map(mapBackendPaymentToPaymentRecord)"
);
text = text.replaceAll(
  "cashSessionResponse.session",
  "unwrapBackendCashSessionPayload(cashSessionResponse).session"
);
text = text.replaceAll(
  "cashSessionResponse.payments.map(mapBackendPaymentToPaymentRecord)",
  "unwrapBackendCashSessionPayload(cashSessionResponse).payments.map(mapBackendPaymentToPaymentRecord)"
);
text = text.replaceAll(
  "sessionsResponse.sessions",
  "unwrapBackendCashSessionRows(sessionsResponse)"
);
text = text.replaceAll(
  "cashSessionsResponse.sessions",
  "unwrapBackendCashSessionRows(cashSessionsResponse)"
);
// 3) Make formatMoney accept backend decimal strings too.
text = text.replace(
  /function formatMoney\(value: number\) \{[\s\S]*?\n\}/,
  `function formatMoney(value: number | string | null | undefined) {
  const numericValue = toNumber(value);
  return \`Rs. \${numericValue.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}\`;
}`
);
// 4) Fix expectedCash arithmetic where backend can return string decimals.
text = text.replaceAll(
  "- currentSession.expectedCash",
  "- toNumber(currentSession.expectedCash)"
);
text = text.replaceAll(
  "currentSession.expectedCash -",
  "toNumber(currentSession.expectedCash) -"
);
// 5) Remove unsupported settlement payload field for current temporary API type.
text = text.replace(/\n\s*settledAt:\s*[^,\n]+,?/g, "");
fs.writeFileSync(file, text, "utf8");
console.log("Professional payments TypeScript patch applied safely.");
console.log("Backup created:");
console.log(backup);
