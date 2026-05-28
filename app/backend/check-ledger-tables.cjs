const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  console.log("ledgerAccount delegate:", typeof prisma.ledgerAccount);
  console.log("ledgerEntry delegate:", typeof prisma.ledgerEntry);
  const accountCount = await prisma.ledgerAccount.count();
  const entryCount = await prisma.ledgerEntry.count();
  console.log({ accountCount, entryCount });
}
main()
  .catch((error) => {
    console.error("LEDGER_TABLE_CHECK_FAILED");
    console.error(error.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
