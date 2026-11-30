const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
async function main() {
  const invoices = await prisma.taxInvoice.findMany({
    orderBy: { createdAt: "desc" },
    take: 10,
    include: {
      items: {
        select: {
          id: true,
          itemName: true,
          quantity: true,
          totalPrice: true,
          taxableAmount: true,
          vatAmount: true,
        },
      },
    },
  });
  const invoiceIds = invoices.map((invoice) => invoice.id);
  const [ledgerEntries, creditNoteItems, salesReturnItems, creditNotes, salesReturns] =
    await Promise.all([
      prisma.ledgerEntry.findMany({
        where: {
          taxInvoiceId: { in: invoiceIds },
        },
        include: {
          account: {
            select: {
              id: true,
              name: true,
              type: true,
              currentBalance: true,
            },
          },
          allocationsAsTarget: {
            include: {
              sourceEntry: {
                select: {
                  id: true,
                  kind: true,
                  sourceReference: true,
                  isVoided: true,
                },
              },
            },
          },
        },
      }),
      prisma.creditNoteItem.findMany({
        where: {
          creditNote: {
            taxInvoiceId: { in: invoiceIds },
            status: "ISSUED",
          },
        },
        select: {
          taxInvoiceItemId: true,
          quantity: true,
          totalPrice: true,
          creditNote: {
            select: {
              taxInvoiceId: true,
              creditNoteCode: true,
              status: true,
            },
          },
        },
      }),
      prisma.salesReturnItem.findMany({
        where: {
          salesReturn: {
            taxInvoiceId: { in: invoiceIds },
            status: "ISSUED",
          },
        },
        select: {
          taxInvoiceItemId: true,
          quantity: true,
          totalPrice: true,
          salesReturn: {
            select: {
              taxInvoiceId: true,
              salesReturnCode: true,
              status: true,
            },
          },
        },
      }),
      prisma.creditNote.findMany({
        where: {
          taxInvoiceId: { in: invoiceIds },
          status: "ISSUED",
        },
        select: {
          taxInvoiceId: true,
          grandTotal: true,
          creditNoteCode: true,
          ledgerAccountId: true,
        },
      }),
      prisma.salesReturn.findMany({
        where: {
          taxInvoiceId: { in: invoiceIds },
          status: "ISSUED",
        },
        select: {
          taxInvoiceId: true,
          grandTotal: true,
          salesReturnCode: true,
          ledgerAccountId: true,
        },
      }),
    ]);
  console.log("\n=== Phase 1H Credit Note / Sales Return Risk Audit ===");
  for (const invoice of invoices) {
    const invoiceLedgerEntries = ledgerEntries.filter(
      (entry) => entry.taxInvoiceId === invoice.id,
    );
    const creditSaleEntries = invoiceLedgerEntries.filter(
      (entry) => entry.kind === "CreditSale" && !entry.isVoided,
    );
    const creditAmount = creditSaleEntries.reduce(
      (sum, entry) => sum + n(entry.debitAmount),
      0,
    );
    const activeCollected = creditSaleEntries.reduce((sum, entry) => {
      return sum + entry.allocationsAsTarget.reduce((inner, allocation) => {
        if (allocation.sourceEntry?.isVoided) return inner;
        return inner + n(allocation.amount);
      }, 0);
    }, 0);
    const invoiceCreditNotes = creditNotes.filter(
      (note) => note.taxInvoiceId === invoice.id,
    );
    const invoiceSalesReturns = salesReturns.filter(
      (row) => row.taxInvoiceId === invoice.id,
    );
    const correctionTotal =
      invoiceCreditNotes.reduce((sum, note) => sum + n(note.grandTotal), 0) +
      invoiceSalesReturns.reduce((sum, row) => sum + n(row.grandTotal), 0);
    const remainingCreditDue = Math.max(
      creditAmount - activeCollected - correctionTotal,
      0,
    );
    const itemRows = invoice.items.map((item) => {
      const creditedQty = creditNoteItems
        .filter((row) => row.taxInvoiceItemId === item.id)
        .reduce((sum, row) => sum + n(row.quantity), 0);
      const returnedQty = salesReturnItems
        .filter((row) => row.taxInvoiceItemId === item.id)
        .reduce((sum, row) => sum + n(row.quantity), 0);
      return {
        item: item.itemName,
        invoiceQty: item.quantity,
        correctedQty: creditedQty + returnedQty,
        remainingQty: Math.max(item.quantity - creditedQty - returnedQty, 0),
        lineTotal: String(item.totalPrice),
      };
    });
    console.log({
      invoice: invoice.invoiceCode,
      status: invoice.status,
      grandTotal: String(invoice.grandTotal),
      ledgerAccount: creditSaleEntries[0]?.account?.name ?? null,
      accountBalance: creditSaleEntries[0]?.account?.currentBalance
        ? String(creditSaleEntries[0].account.currentBalance)
        : null,
      creditAmount,
      activeCollected,
      correctionTotal,
      remainingCreditDue,
      itemRows,
    });
  }
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
