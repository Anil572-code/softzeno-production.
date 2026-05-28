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
const backup = `${file}.bak-connect-pos-complete-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
if (text.includes("Backend order completed successfully before payment close")) {
  console.log("No patch needed. POS complete payment backend call already exists.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const start = text.indexOf("async function completePayment()");
const next = text.indexOf("  function openReceiptPrintWindow()", start);
if (start === -1 || next === -1) {
  throw new Error("Could not locate completePayment() block. Send current POS page.tsx.");
}
const newCompletePayment = `async function completePayment() {
    if (!activeOrder || remainingAmount > 0 || placedItems.length === 0) return;
    if (!activeOrder.backendOrderId) {
      addAdminLog("Payment blocked", "Backend order ID is missing. Refresh POS and try again.");
      return;
    }
    const paidTable = activeOrder.table;
    try {
      await apiRequest<BackendOrder>(\\\`/orders/\\\${activeOrder.backendOrderId}/complete\\\`, {
        method: "PATCH",
      });
      addAdminLog(
        "Payment completed",
        \\\`\\\${paidTable.name} - Rs. \\\${formatMoney(grandTotal)} paid. Backend order completed successfully before payment close.\\\`
      );
      openReceiptPrintWindow();
      setTables((current) =>
        current.map((table) =>
          table.id === paidTable.id
            ? {
                ...table,
                status: "Free",
                activeOrder: undefined,
                amount: undefined,
                guests: undefined,
                lastOrderAtISO: undefined,
              }
            : table
        )
      );
      await updateTableStatusBestEffort(paidTable.id, "Free");
      closeOrderView();
      await loadPOSData();
    } catch (error) {
      addAdminLog(
        "Payment failed",
        error instanceof Error
          ? error.message
          : "Could not complete backend order. Make sure all KOT tickets are completed first."
      );
    }
  }
`;
text = text.slice(0, start) + newCompletePayment + text.slice(next);
fs.writeFileSync(file, text, "utf8");
console.log("Patched POS completePayment to call backend order complete.");
console.log("Backup created:");
console.log(backup);
