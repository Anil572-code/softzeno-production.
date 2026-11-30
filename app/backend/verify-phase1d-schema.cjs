const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const checks = [
    ["creditNote", typeof prisma.creditNote],
    ["creditNoteItem", typeof prisma.creditNoteItem],
    ["creditNoteSequence", typeof prisma.creditNoteSequence],
    ["salesReturn", typeof prisma.salesReturn],
    ["salesReturnItem", typeof prisma.salesReturnItem],
    ["salesReturnSequence", typeof prisma.salesReturnSequence],
  ];
  console.log("\n=== Phase 1D Schema Verification ===");
  for (const [name, type] of checks) {
    if (type !== "object") {
      console.log(`[FAIL] Missing Prisma model: ${name}`);
      process.exit(1);
    }
    console.log(`[PASS] Prisma model exists: ${name}`);
  }
  console.log("\n[PASS] Phase 1D-A schema foundation verified.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
