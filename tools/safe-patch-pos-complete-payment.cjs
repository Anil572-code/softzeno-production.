const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "pos",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find POS page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-safe-pos-complete-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
if (text.includes("\\`")) {
  throw new Error(
    "This page.tsx still contains broken escaped backticks. Restore the original file first, then run this patch."
  );
}
if (text.includes('"/orders/" + activeOrder.backendOrderId + "/complete"')) {
  console.log("No patch needed. completePayment already calls backend complete safely.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const start = text.indexOf("  async function completePayment()");
const end = text.indexOf("  function openReceiptPrintWindow()", start);
if (start === -1 || end === -1) {
  throw new Error("Could not locate completePayment() block safely.");
}
const currentBlock = text.slice(start, end);
if (!currentBlock.includes('addAdminLog("Payment completed"')) {
  throw new Error("completePayment() does not look like the original clean version. Restore original file first.");
}
const replacement = [
  "  async function completePayment() {",
  "    if (!activeOrder || remainingAmount > 0 || placedItems.length === 0) return;",
  "",
  "    if (!activeOrder.backendOrderId) {",
  '      addAdminLog("Payment blocked", "Backend order ID is missing. Refresh POS and try again.");',
  "      return;",
  "    }",
  "",
  "    const paidTable = activeOrder.table;",
  "",
  "    try {",
  '      await apiRequest<BackendOrder>("/orders/" + activeOrder.backendOrderId + "/complete", {',
  '        method: "PATCH",',
  "      });",
  "",
  "      addAdminLog(",
  '        "Payment completed",',
  '        paidTable.name + " - Rs. " + formatMoney(grandTotal) + " paid. Backend order completed successfully."',
  "      );",
  "",
  "      openReceiptPrintWindow();",
  "",
  "      setTables((current) =>",
  "        current.map((table) =>",
  "          table.id === paidTable.id",
  "            ? {",
  "                ...table,",
  '                status: "Free",',
  "                activeOrder: undefined,",
  "                amount: undefined,",
  "                guests: undefined,",
  "                lastOrderAtISO: undefined,",
  "              }",
  "            : table",
  "        )",
  "      );",
  "",
  '      await updateTableStatusBestEffort(paidTable.id, "Free");',
  "      closeOrderView();",
  "      await loadPOSData();",
  "    } catch (error) {",
  "      addAdminLog(",
  '        "Payment failed",',
  "        error instanceof Error",
  "          ? error.message",
  '          : "Could not complete backend order. Make sure all KOT tickets are completed first."',
  "      );",
  "    }",
  "  }",
  "",
].join("\n");
text = text.slice(0, start) + replacement + text.slice(end);
fs.writeFileSync(file, text, "utf8");
console.log("Safely patched completePayment() only.");
console.log("Backup created:");
console.log(backup);
