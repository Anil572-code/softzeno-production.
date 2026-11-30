const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const latestCreditPayment = await prisma.paymentReceipt.findFirst({
    where: {
      OR: [
        { method: "Credit" },
        {
          parts: {
            some: {
              method: "Credit",
            },
          },
        },
      ],
    },
    orderBy: {
      createdAt: "desc",
    },
    include: {
      parts: true,
      printableDocuments: true,
    },
  });
  if (!latestCreditPayment) {
    console.log("[FAIL] No credit PaymentReceipt found.");
    process.exit(1);
  }
  console.log("\n=== Latest Credit PaymentReceipt ===");
  console.log({
    id: latestCreditPayment.id,
    receiptNumber: latestCreditPayment.receiptNumber,
    method: latestCreditPayment.method,
    amount: latestCreditPayment.amount?.toString?.() ?? latestCreditPayment.amount,
    accountId: latestCreditPayment.accountId,
    accountName: latestCreditPayment.accountName,
    status: latestCreditPayment.status,
    createdAt: latestCreditPayment.createdAt,
  });
  const ledgerEntries = await prisma.ledgerEntry.findMany({
    where: {
      paymentReceiptId: latestCreditPayment.id,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
  console.log("\n=== LedgerEntry linked to paymentReceiptId ===");
  console.log(
    ledgerEntries.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      accountId: entry.accountId,
      debitAmount: entry.debitAmount?.toString?.() ?? entry.debitAmount,
      creditAmount: entry.creditAmount?.toString?.() ?? entry.creditAmount,
      balanceAfter: entry.balanceAfter?.toString?.() ?? entry.balanceAfter,
      paymentReceiptId: entry.paymentReceiptId,
      taxInvoiceId: entry.taxInvoiceId,
      orderId: entry.orderId,
      createdAt: entry.createdAt,
    })),
  );
  const paymentDocuments = await prisma.printableDocument.findMany({
    where: {
      paymentReceiptId: latestCreditPayment.id,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
  console.log("\n=== PrintableDocument linked to PaymentReceipt ===");
  console.log(
    paymentDocuments.map((doc) => ({
      id: doc.id,
      documentType: doc.documentType,
      documentNumber: doc.documentNumber,
      printNumber: doc.printNumber,
      contentHash: doc.contentHash,
      createdAt: doc.createdAt,
    })),
  );
  if (!latestCreditPayment.accountId) {
    console.log("\n[FAIL] Credit PaymentReceipt does not have accountId.");
    process.exit(1);
  }
  if (ledgerEntries.length === 0) {
    console.log("\n[FAIL] No LedgerEntry found for latest credit payment.");
    process.exit(1);
  }
  if (paymentDocuments.length === 0) {
    console.log("\n[FAIL] No PAYMENT_RECEIPT PrintableDocument found.");
    process.exit(1);
  }
  const account = await prisma.ledgerAccount.findUnique({
    where: {
      id: latestCreditPayment.accountId,
    },
  });
  console.log("\n=== Linked LedgerAccount ===");
  console.log({
    id: account?.id,
    name: account?.name,
    currentBalance: account?.currentBalance?.toString?.() ?? account?.currentBalance,
    creditLimit: account?.creditLimit?.toString?.() ?? account?.creditLimit,
    status: account?.status,
  });
  console.log("\n[PASS] Phase 1B DB verification passed.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
