const fs = require("fs");
const path = require("path");
const servicePath = path.join(__dirname, "src", "modules", "billing", "services", "billing.service.ts");
const controllerPath = path.join(__dirname, "src", "modules", "billing", "controllers", "billing.controller.ts");
const service = fs.readFileSync(servicePath, "utf8");
const controller = fs.readFileSync(controllerPath, "utf8");
function pass(message) {
  console.log(`[PASS] ${message}`);
}
function fail(message) {
  console.error(`[FAIL] ${message}`);
  process.exitCode = 1;
}
function expectContains(source, needle, message) {
  if (source.includes(needle)) pass(message);
  else fail(message);
}
function expectNotContains(source, needle, message) {
  if (!source.includes(needle)) pass(message);
  else fail(message);
}
console.log("\n=== Phase 1D-D Correction Workflow Hardening Verifier ===\n");
expectContains(service, "async createCreditNote", "Credit note create method exists");
expectContains(service, "async createSalesReturn", "Sales return create method exists");
expectContains(
  service,
  "const correctionItemIds = normalizedItems.map",
  "Credit note uses shared correction item IDs"
);
expectContains(
  service,
  "const previousSalesReturnItems = await tx.salesReturnItem.findMany",
  "Credit note now checks existing sales returns"
);
expectContains(
  service,
  "previousCorrectedQuantityByItemId",
  "Combined corrected quantity map exists"
);
expectContains(
  service,
  "Credit note quantity for",
  "Credit note quantity guard exists"
);
expectContains(
  service,
  "exceeds remaining invoice quantity after credit notes and sales returns",
  "Credit note combined correction message exists"
);
expectNotContains(
  service,
  "const balanceAfter = Prisma.Decimal.max(\n          new Prisma.Decimal(0),\n          currentBalance.minus(grandTotal),\n        );",
  "Ledger reversal no longer silently clamps balance to zero"
);
expectContains(
  service,
  "Credit note ${creditNote.creditNoteCode} cannot reduce ledger account below zero",
  "Credit note ledger over-reversal guard exists"
);
expectContains(
  service,
  "Sales return ${salesReturn.salesReturnCode} cannot reduce ledger account below zero",
  "Sales return ledger over-reversal guard exists"
);
expectContains(service, "creditNoteId: fullCreditNote.id", "Created CREDIT_NOTE printable document links creditNoteId");
expectContains(service, "creditNoteId: creditNote.id", "Printed CREDIT_NOTE printable document links creditNoteId");
expectContains(service, "salesReturnId: fullSalesReturn.id", "Created SALES_RETURN printable document links salesReturnId");
expectContains(service, "salesReturnId: salesReturn.id", "Printed SALES_RETURN printable document links salesReturnId");
expectContains(service, "action: AuditAction.CREDIT_NOTE_CREATED", "Credit note create audit exists");
expectContains(service, "action: AuditAction.CREDIT_NOTE_PRINTED", "Credit note print audit exists");
expectContains(service, "action: AuditAction.SALES_RETURN_CREATED", "Sales return create audit exists");
expectContains(service, "action: AuditAction.SALES_RETURN_PRINTED", "Sales return print audit exists");
expectContains(service, "invoiceId: creditNote.taxInvoiceId", "Credit note print audit includes invoiceId");
expectContains(service, "orderId: creditNote.orderId", "Credit note print audit includes orderId");
expectContains(service, "paymentReceiptId: creditNote.paymentReceiptId ?? null", "Credit note print audit includes paymentReceiptId");
expectContains(service, "ledgerAccountId: creditNote.ledgerAccountId ?? null", "Credit note print audit includes ledgerAccountId");
expectContains(service, "grandTotal: new Prisma.Decimal(creditNote.grandTotal ?? 0).toFixed(2)", "Credit note print audit includes grandTotal");
expectContains(service, "itemCount: creditNote.items?.length ?? 0", "Credit note print audit includes itemCount");
expectContains(service, "invoiceId: salesReturn.taxInvoiceId", "Sales return print audit includes invoiceId");
expectContains(service, "orderId: salesReturn.orderId", "Sales return print audit includes orderId");
expectContains(service, "paymentReceiptId: salesReturn.paymentReceiptId ?? null", "Sales return print audit includes paymentReceiptId");
expectContains(service, "ledgerAccountId: salesReturn.ledgerAccountId ?? null", "Sales return print audit includes ledgerAccountId");
expectContains(service, "grandTotal: new Prisma.Decimal(salesReturn.grandTotal ?? 0).toFixed(2)", "Sales return print audit includes grandTotal");
expectContains(service, "itemCount: salesReturn.items?.length ?? 0", "Sales return print audit includes itemCount");
expectContains(controller, "Post('invoices/:invoiceId/credit-note')", "Credit note create route exists");
expectContains(controller, "Post('credit-notes/:creditNoteId/print')", "Credit note print route exists");
expectContains(controller, "Post('invoices/:invoiceId/sales-return')", "Sales return create route exists");
expectContains(controller, "Post('sales-returns/:salesReturnId/print')", "Sales return print route exists");
if (process.exitCode) {
  console.error("\nPhase 1D-D verifier failed.\n");
  process.exit(process.exitCode);
}
console.log("\nPHASE 1D-D STATIC VERIFIER PASSED\n");
