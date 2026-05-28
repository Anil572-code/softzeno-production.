const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "orders",
  "services",
  "orders.service.ts"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find orders.service.ts at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-auto-complete-tickets-on-payment-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
const guardRegex =
  /\s+const hasUnfinishedTickets = order\.productionTickets\.some\([\s\S]*?if \(hasUnfinishedTickets\) \{[\s\S]*?\n\s+\}\n\n\s+return this\.prisma\.\$transaction\(async \(tx: Prisma\.TransactionClient\) => \{/;
if (guardRegex.test(text)) {
  text = text.replace(
    guardRegex,
    "\n\n  return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {"
  );
}
const marker = "Auto-complete unfinished production tickets during payment completion";
if (!text.includes(marker)) {
  const transactionStart =
    "return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {\n";
  const autoCompleteBlock = `    // ${marker}.
    await tx.productionTicket.updateMany({
      where: {
        businessId,
        orderId,
        status: {
          notIn: [
            ProductionTicketStatus.COMPLETED,
            ProductionTicketStatus.CANCELLED,
          ],
        },
      },
      data: {
        status: ProductionTicketStatus.COMPLETED,
        completedAt: new Date(),
      },
    });
`;
  const consumeNeedle =
    transactionStart + "    await this.consumeInventoryReservations(tx, businessId, orderId);\n";
  const orderUpdateNeedle =
    transactionStart + "    const completedOrder = await tx.order.update({\n";
  if (text.includes(consumeNeedle)) {
    text = text.replace(
      consumeNeedle,
      transactionStart +
        autoCompleteBlock +
        "    await this.consumeInventoryReservations(tx, businessId, orderId);\n"
    );
  } else if (text.includes(orderUpdateNeedle)) {
    text = text.replace(
      orderUpdateNeedle,
      transactionStart + autoCompleteBlock + "    const completedOrder = await tx.order.update({\n"
    );
  } else {
    throw new Error("Could not find completeOrder transaction body.");
  }
}
fs.writeFileSync(file, text, "utf8");
console.log("Patched completeOrder to auto-complete tickets during payment.");
console.log("Backup created:");
console.log(backup);
