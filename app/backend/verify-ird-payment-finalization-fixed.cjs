const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
function n(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object" && typeof value.toString === "function") {
    return Number(value.toString());
  }
  return Number(value);
}
async function main() {
  const orderId = process.argv[2];
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      table: true,
      taxInvoice: true,
      productionTickets: true,
    },
  });
  const payments = await prisma.paymentReceipt.findMany({
    where: { orderId },
    include: { parts: true },
    orderBy: { receivedAt: "desc" },
  });
  const reservations = await prisma.inventoryStockReservation.findMany({
    where: { orderId },
  });
  const coke = await prisma.inventoryItem.findUnique({
    where: { id: "cmpl1jd8q0001tut8n6qrgatu" },
  });
  const batches = await prisma.inventoryStockBatch.findMany({
    where: {
      itemId: "cmpl1jd8q0001tut8n6qrgatu",
    },
    orderBy: { createdAt: "asc" },
  });
  const movements = await prisma.inventoryStockMovement.findMany({
    where: {
      referenceId: orderId,
    },
    orderBy: { createdAt: "desc" },
  });
  const cbmsLogs = await prisma.cbmsSyncLog.findMany({
    where: {
      taxInvoiceId: order?.taxInvoice?.id,
    },
    orderBy: { createdAt: "desc" },
  });
  const cashSession = await prisma.cashSession.findFirst({
    where: { status: "Open" },
    orderBy: { openedAt: "desc" },
  });
  const sessionPayments = cashSession
    ? await prisma.paymentReceipt.findMany({
        where: {
          cashSessionId: cashSession.id,
          status: { in: ["Completed", "PartiallySettled", "Settled"] },
        },
        include: { parts: true },
      })
    : [];
  const cashPaymentTotal = sessionPayments.reduce((sum, payment) => {
    return (
      sum +
      payment.parts
        .filter((part) => part.method === "Cash")
        .reduce((partSum, part) => partSum + n(part.amount), 0)
    );
  }, 0);
  console.log("\n===== FINAL ORDER =====");
  console.dir({
    id: order?.id,
    orderNumber: order?.orderNumber,
    status: order?.status,
    tableStatus: order?.table?.status,
    taxInvoiceId: order?.taxInvoice?.id,
    invoiceCode: order?.taxInvoice?.invoiceCode,
    invoiceStatus: order?.taxInvoice?.status,
    payments: payments.map((p) => ({
      id: p.id,
      taxInvoiceId: p.taxInvoiceId,
      receiptNumber: p.receiptNumber,
      method: p.method,
      amount: n(p.amount),
      receivedAmount: n(p.receivedAmount),
      changeReturn: n(p.changeReturn),
      status: p.status,
      settlementStatus: p.settlementStatus,
      parts: p.parts.map((part) => ({
        method: part.method,
        amount: n(part.amount),
        settlementStatus: part.settlementStatus,
      })),
    })),
    tickets: order?.productionTickets?.map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      status: t.status,
    })),
  }, { depth: null });
  console.log("\n===== RESERVATIONS =====");
  console.dir(reservations.map((r) => ({
    id: r.id,
    status: r.status,
    quantity: n(r.quantity),
    consumedMovementId: r.consumedMovementId,
    consumedAt: r.consumedAt,
  })), { depth: null });
  console.log("\n===== COKE STOCK =====");
  console.dir({
    currentStock: n(coke?.currentStock),
    batches: batches.map((b) => ({
      id: b.id,
      quantityIn: n(b.quantityIn),
      quantityRemaining: n(b.quantityRemaining),
    })),
  }, { depth: null });
  console.log("\n===== INVENTORY MOVEMENTS =====");
  console.dir(movements.map((m) => ({
    id: m.id,
    actionType: m.actionType,
    quantity: n(m.quantity),
    stockBefore: n(m.stockBefore),
    stockAfter: n(m.stockAfter),
    referenceType: m.referenceType,
    referenceId: m.referenceId,
  })), { depth: null });
  console.log("\n===== CBMS LOGS =====");
  console.dir(cbmsLogs.map((log) => ({
    id: log.id,
    status: log.status,
    taxInvoiceId: log.taxInvoiceId,
  })), { depth: null });
  console.log("\n===== OPEN CASH SESSION =====");
  console.dir(cashSession ? {
    id: cashSession.id,
    sessionNumber: cashSession.sessionNumber,
    openingCash: n(cashSession.openingCash),
    storedExpectedCash: n(cashSession.expectedCash),
    storedCashIn: n(cashSession.cashIn),
    storedCashOut: n(cashSession.cashOut),
    cashPaymentTotal,
    computedExpectedCash: n(cashSession.openingCash) + cashPaymentTotal,
  } : null, { depth: null });
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
