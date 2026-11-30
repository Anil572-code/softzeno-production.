const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
async function main() {
  console.log("\n--- Phase 1M-A Ledger Credit Due Sync DB Audit ---");
  const accounts = await prisma.ledgerAccount.findMany({
    where: {
      OR: [
        { name: { contains: "Anil", mode: "insensitive" } },
        { phone: { contains: "9865354410" } },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
  console.log("\nLedger Accounts:");
  console.dir(accounts, { depth: null });
  for (const account of accounts) {
    const entries = await prisma.ledgerEntry.findMany({
      where: {
        accountId: account.id,
      },
      orderBy: { createdAt: "desc" },
      include: {
        allocationsAsSource: true,
        allocationsAsTarget: {
          include: {
            sourceEntry: true,
          },
        },
      },
    });
    console.log(`\nLedger Entries for ${account.name} / ${account.phone}:`);
    console.dir(
      entries.map((entry) => {
        const activeCollected = (entry.allocationsAsTarget || [])
          .filter((allocation) => !allocation.sourceEntry?.isVoided)
          .reduce((sum, allocation) => sum + n(allocation.amount), 0);
        return {
          id: entry.id,
          kind: entry.kind,
          direction: entry.direction,
          debitAmount: entry.debitAmount,
          creditAmount: entry.creditAmount,
          sourceReference: entry.sourceReference,
          taxInvoiceId: entry.taxInvoiceId,
          isVoided: entry.isVoided,
          activeCollected,
          remaining:
            n(entry.debitAmount) > 0
              ? Math.max(n(entry.debitAmount) - activeCollected, 0)
              : 0,
          createdAt: entry.createdAt,
        };
      }),
      { depth: null },
    );
  }
  const invoices = await prisma.taxInvoice.findMany({
    where: {
      OR: [
        { customerName: { contains: "Anil", mode: "insensitive" } },
        { customerPhone: { contains: "9865354410" } },
      ],
    },
    orderBy: { finalizedAt: "desc" },
    take: 20,
    include: {
      paymentReceipts: true,
      creditNotes: true,
      salesReturns: true,
      ledgerEntries: {
        include: {
          allocationsAsTarget: {
            include: {
              sourceEntry: true,
            },
          },
        },
      },
    },
  });
  console.log("\nTax Invoices / Credit Due Cross Check:");
  console.dir(
    invoices.map((invoice) => {
      const received = (invoice.paymentReceipts || []).reduce(
        (sum, payment) => sum + n(payment.receivedAmount ?? payment.amount),
        0,
      );
      const creditNotes = (invoice.creditNotes || [])
        .filter((item) => item.status === "ISSUED")
        .reduce((sum, item) => sum + n(item.grandTotal), 0);
      const salesReturns = (invoice.salesReturns || [])
        .filter((item) => item.status === "ISSUED")
        .reduce((sum, item) => sum + n(item.grandTotal), 0);
      const creditEntries = (invoice.ledgerEntries || []).filter(
        (entry) => entry.kind === "CreditSale" && !entry.isVoided,
      );
      const ledgerCredit = creditEntries.reduce(
        (sum, entry) => sum + n(entry.debitAmount),
        0,
      );
      const ledgerCollected = creditEntries.reduce((sum, entry) => {
        const collected = (entry.allocationsAsTarget || [])
          .filter((allocation) => !allocation.sourceEntry?.isVoided)
          .reduce((inner, allocation) => inner + n(allocation.amount), 0);
        return sum + collected;
      }, 0);
      return {
        invoiceCode: invoice.invoiceCode,
        status: invoice.status,
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        grandTotal: invoice.grandTotal,
        received,
        creditNotes,
        salesReturns,
        ledgerCredit,
        ledgerCollected,
        expectedCreditRemaining: Math.max(
          ledgerCredit - ledgerCollected - creditNotes - salesReturns,
          0,
        ),
        ledgerEntryCount: creditEntries.length,
        finalizedAt: invoice.finalizedAt,
      };
    }),
    { depth: null },
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
