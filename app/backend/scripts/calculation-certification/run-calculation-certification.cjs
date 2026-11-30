"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const backendRoot = path.resolve(__dirname, "..", "..");
const projectRoot = path.resolve(backendRoot, "..", "..");
process.env.TS_NODE_PROJECT = path.join(backendRoot, "tsconfig.json");
require("ts-node/register/transpile-only");

const { parseCanonicalBillingPreview, parseCanonicalInvoicePreview } = require(
  path.join(projectRoot, "app/frontend/src/app/pos/canonical-billing.ts"),
);
const { calculateCanonicalCashTotals } = require(
  path.join(backendRoot, "src/common/utils/cash-authority.util.ts"),
);
const { summarizeCanonicalPayments } = require(
  path.join(backendRoot, "src/common/utils/payment-reporting.util.ts"),
);
const {
  weightedAverageInventoryUnitCost,
  calculateCanonicalInventoryStockValue,
  deductTrackedInventoryCost,
  requirePositiveInventoryUnitCost,
} = require(path.join(backendRoot, "src/common/utils/inventory-costing.util.ts"));
const {
  allocateRemainingCorrectionLine,
  correctionLineGrandPaisa,
} = require(path.join(backendRoot, "src/common/utils/correction-rounding.util.ts"));
const { Prisma } = require("@prisma/client");

const results = [];

function money(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function decimal(value) {
  return new Prisma.Decimal(value);
}

function fixed(value, scale = 2) {
  return new Prisma.Decimal(value).toFixed(scale);
}

function read(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), "utf8");
}

async function check(name, run) {
  const startedAt = Date.now();
  try {
    await run();
    results.push({ name, status: "PASS", durationMs: Date.now() - startedAt });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    results.push({
      name,
      status: "FAIL",
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    });
    console.error(`[FAIL] ${name}`);
    throw error;
  }
}

async function main() {
  await check("C1 canonical billing preview preserves authoritative totals", () => {
    const preview = parseCanonicalBillingPreview({
      data: {
        tax: { vatRate: 0.13 },
        totals: {
          subtotal: 199.12,
          taxableAmount: 199.12,
          nonTaxableAmount: 0,
          vatAmount: 25.88,
          discountAmount: 0,
          discountPercent: 0,
          grandTotal: 225,
        },
      },
    });
    assert.ok(preview);
    assert.equal(preview.vatRateLabel, "13%");
    assert.equal(preview.totals.grandTotal, 225);
    assert.equal(money(preview.totals.taxableAmount + preview.totals.vatAmount), 225);

    const invoice = parseCanonicalInvoicePreview({
      invoice: {
        vatRate: 13,
        subtotal: 199.12,
        taxableAmount: 199.12,
        vatAmount: 25.88,
        nonTaxableAmount: 0,
        discountAmount: 0,
        grandTotal: 225,
      },
    });
    assert.ok(invoice);
    assert.equal(invoice.totals.grandTotal, 225);
    assert.equal(parseCanonicalBillingPreview({ totals: { grandTotal: -1 } }), null);
  });

  await check("C2 canonical cash authority applies source-aware direction", () => {
    const totals = calculateCanonicalCashTotals({
      openingCash: 1000,
      payments: [
        { status: "Completed", source: "PosInvoice", method: "Cash", amount: 500 },
        { status: "Completed", source: "SupplierPayment", method: "Cash", amount: 100 },
        { status: "Completed", source: "StaffSettlement", method: "Cash", amount: 50 },
        {
          status: "Completed",
          source: "PosInvoice",
          method: "Mixed",
          amount: 225,
          parts: [
            { method: "Cash", amount: 100 },
            { method: "QR", amount: 125 },
          ],
        },
        { status: "Voided", source: "PosInvoice", method: "Cash", amount: 999 },
        {
          status: "Refunded",
          source: "PosInvoice",
          method: "Cash",
          amount: 100,
          refundedAmount: 20,
        },
      ],
      movements: [
        { direction: "CashIn", amount: 20, note: "Float top-up" },
        { direction: "CashOut", amount: 30, note: "Petty cash" },
        { direction: "CashIn", amount: 1000, note: "Opening cash" },
      ],
    });
    assert.deepEqual(totals, {
      openingCash: 1000,
      paymentCashIn: 700,
      paymentCashOut: 150,
      refundCashIn: 0,
      refundCashOut: 20,
      movementCashIn: 20,
      movementCashOut: 30,
      cashIn: 720,
      cashOut: 200,
      expectedCash: 1520,
    });
  });

  await check("C3 reporting excludes invalid receipts and splits mixed tender", () => {
    const summary = summarizeCanonicalPayments([
      { status: "Completed", source: "PosInvoice", method: "Cash", amount: 500 },
      {
        status: "Completed",
        source: "PosInvoice",
        method: "Mixed",
        amount: 225,
        parts: [
          { method: "Cash", amount: 100, settlementStatus: "NotRequired" },
          { method: "QR", amount: 125, settlementStatus: "Settled" },
        ],
      },
      { status: "Voided", source: "PosInvoice", method: "Cash", amount: 500 },
      { status: "Failed", source: "PosInvoice", method: "Card", amount: 300 },
      { status: "Pending", source: "PosInvoice", method: "QR", amount: 200 },
      { status: "Completed", source: "SupplierPayment", method: "Cash", amount: 100 },
      { status: "Completed", source: "StaffSettlement", method: "Cash", amount: 50 },
      {
        status: "Refunded",
        source: "PosInvoice",
        method: "Cash",
        amount: 100,
        refundedAmount: 20,
      },
    ]);
    assert.equal(summary.total, 805);
    assert.equal(summary.cash, 680);
    assert.equal(summary.qr, 125);
    assert.equal(summary.nonCash, 125);
    assert.equal(summary.outgoing, 150);
    assert.equal(summary.cashIn, 700);
    assert.equal(summary.cashOut, 170);
    assert.equal(summary.netCash, 530);
    assert.equal(summary.voided, 500);
    assert.equal(summary.failedCount, 1);
    assert.equal(summary.excludedCount, 3);
  });

  await check("C4 weighted-average and canonical valuation remain deterministic", () => {
    const weighted = weightedAverageInventoryUnitCost({
      currentQuantity: 10,
      currentUnitCost: 50,
      incomingQuantity: 5,
      incomingUnitCost: 80,
    });
    assert.equal(weighted.toFixed(6), "60.000000");
    assert.throws(
      () => requirePositiveInventoryUnitCost(0, "Certification stock"),
      /positive unit cost/i,
    );

    const valuation = calculateCanonicalInventoryStockValue(
      [
        { id: "NB", batchTracking: false, currentStock: 10, costPrice: 50 },
        { id: "BT", batchTracking: true, currentStock: 5, costPrice: 0 },
        { id: "UNKNOWN", batchTracking: false, currentStock: 2, costPrice: 0 },
      ],
      [
        { itemId: "BT", quantityRemaining: 2, unitCost: 20 },
        { itemId: "BT", quantityRemaining: 3, unitCost: 30 },
      ],
    );
    assert.equal(valuation.value.toFixed(6), "630.000000");
    assert.deepEqual(valuation.incompleteItemIds, ["UNKNOWN"]);
  });

  await check("C4 tracked inventory uses FEFO then FIFO actual batch cost", async () => {
    const updates = [];
    const tx = {
      inventoryStockBatch: {
        findMany: async () => [
          {
            id: "A",
            batchNo: "A",
            quantityRemaining: decimal(2),
            unitCost: decimal(10),
            expiryDate: new Date("2026-08-02T00:00:00Z"),
            createdAt: new Date("2026-07-01T00:00:00Z"),
          },
          {
            id: "B",
            batchNo: "B",
            quantityRemaining: decimal(3),
            unitCost: decimal(20),
            expiryDate: new Date("2026-08-01T00:00:00Z"),
            createdAt: new Date("2026-07-02T00:00:00Z"),
          },
        ],
        updateMany: async (args) => {
          updates.push(args);
          return { count: 1 };
        },
      },
    };
    const allocation = await deductTrackedInventoryCost(tx, {
      businessId: "CERT",
      itemId: "ITEM",
      quantity: 4,
      context: "certification deduction",
    });
    assert.equal(allocation.totalCost.toFixed(6), "70.000000");
    assert.equal(allocation.unitCost.toFixed(6), "17.500000");
    assert.deepEqual(updates.map((row) => row.where.id), ["B", "A"]);
  });

  await check("C5 partial corrections allocate final paisa exactly", () => {
    const source = {
      totalPrice: decimal("100.00"),
      taxableAmount: decimal("88.50"),
      nonTaxableAmount: decimal("0.00"),
      vatAmount: decimal("11.50"),
    };
    let previous = {
      totalPrice: decimal(0),
      taxableAmount: decimal(0),
      nonTaxableAmount: decimal(0),
      vatAmount: decimal(0),
    };
    const allocations = [];
    for (let index = 0; index < 3; index += 1) {
      const allocation = allocateRemainingCorrectionLine({
        sourceQuantity: 3,
        previouslyCorrectedQuantity: index,
        requestedQuantity: 1,
        source,
        previous,
        vatIncluded: true,
        itemLabel: "Certification line",
      });
      allocations.push(allocation);
      previous = {
        totalPrice: previous.totalPrice.plus(allocation.totalPrice),
        taxableAmount: previous.taxableAmount.plus(allocation.taxableAmount),
        nonTaxableAmount: previous.nonTaxableAmount.plus(allocation.nonTaxableAmount),
        vatAmount: previous.vatAmount.plus(allocation.vatAmount),
      };
      assert.equal(
        correctionLineGrandPaisa(allocation).toString(),
        BigInt(Math.round(Number(allocation.grandTotal) * 100)).toString(),
      );
    }
    assert.deepEqual(allocations.map((row) => row.grandTotal.toFixed(2)), ["33.33", "33.33", "33.34"]);
    assert.equal(previous.taxableAmount.plus(previous.vatAmount).toFixed(2), "100.00");
    assert.throws(
      () => allocateRemainingCorrectionLine({
        sourceQuantity: 3,
        previouslyCorrectedQuantity: 3,
        requestedQuantity: 1,
        source,
        previous,
        vatIncluded: true,
        itemLabel: "Certification line",
      }),
      /exceeds the remaining invoice quantity/i,
    );
  });

  await check("C1-C5 production services remain wired to canonical authorities", () => {
    const contracts = [
      ["app/backend/src/modules/payments/services/payments.service.ts", ["calculateCanonicalCashTotals", "summarizeCanonicalPayments"]],
      ["app/backend/src/modules/business-days/services/business-days.service.ts", ["calculateCanonicalCashTotals"]],
      ["app/backend/src/modules/ledger/services/ledger.service.ts", ["calculateCanonicalCashTotals"]],
      ["app/backend/src/modules/reports/services/reports.service.ts", ["summarizeCanonicalPayments", "calculateCanonicalInventoryStockValue"]],
      ["app/backend/src/modules/dashboard/services/dashboard.service.ts", ["summarizeCanonicalPayments", "calculateCanonicalInventoryStockValue"]],
      ["app/backend/src/modules/inventory/services/inventory.service.ts", ["weightedAverageInventoryUnitCost", "deductTrackedInventoryCost"]],
      ["app/backend/src/modules/billing/services/billing.service.ts", ["allocateRemainingCorrectionLine", "Prisma.TransactionIsolationLevel.Serializable"]],
      ["app/frontend/src/app/pos/pos-workspace-client.tsx", ["parseCanonicalBillingPreview", "parseCanonicalInvoicePreview"]],
    ];
    for (const [relativePath, tokens] of contracts) {
      const source = read(relativePath);
      for (const token of tokens) {
        assert.ok(source.includes(token), `${relativePath} is missing canonical contract ${token}`);
      }
    }
    for (const relativePath of [
      "app/frontend/src/app/pos/pos-workspace-client.tsx",
      "app/frontend/src/app/pos/components/order-portal.tsx",
      "app/frontend/src/app/pos/components/billing-portal.tsx",
      "app/frontend/src/app/ledger/page.tsx",
    ]) {
      const source = read(relativePath);
      assert.ok(!/(?:[+\-*/]\s*1\.13|1\.13\s*[+\-*/])/.test(source), `${relativePath} contains a forbidden 1.13 monetary calculation`);
      assert.ok(!/(?:[+\-*/]\s*0\.13|0\.13\s*[+\-*/])/.test(source), `${relativePath} contains a forbidden 0.13 monetary calculation`);
      assert.ok(!/VAT\s*13%/i.test(source), `${relativePath} contains a hard-coded VAT 13% label`);
    }
  });

  await check("C6 legacy register is explicit and non-mutating", () => {
    const registerPath = path.join(projectRoot, "docs/certification/C6-LEGACY-RECONCILIATION-REGISTER-20260807.csv");
    const text = fs.readFileSync(registerPath, "utf8").replace(/^\uFEFF/, "");
    const lines = text.trim().split(/\r?\n/);
    assert.equal(lines.length, 17, "Expected one header plus 16 registered legacy records");
    assert.equal(lines.filter((line) => line.includes("BLOCKS_FULL_CERTIFICATION")).length, 15);
    assert.equal(lines.filter((line) => line.includes("REVIEW_REQUIRED")).length, 1);
    assert.ok(text.includes("DO_NOT_AUTOMATICALLY_REWRITE"));
  });

  const report = {
    suite: "Softzeno CALC C6.1 Automated Calculation Certification",
    generatedAt: new Date().toISOString(),
    status: results.every((result) => result.status === "PASS") ? "PASS" : "FAIL",
    tests: results,
    limitations: [
      "This suite performs deterministic in-memory and source-contract checks only.",
      "It does not write to or certify production database records.",
      "Full C6 certification still requires a controlled non-production transaction chain and a repeated read-only reconciliation.",
    ],
  };
  const outputDir = path.join(projectRoot, "certification-output", "calculation-integrity");
  fs.mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, "C6.1-AUTOMATED-SUITE-LATEST.json");
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Automated calculation report: ${outputPath}`);
  console.log(`Softzeno CALC C6.1 automated calculation suite passed ${results.length}/${results.length} checks.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
