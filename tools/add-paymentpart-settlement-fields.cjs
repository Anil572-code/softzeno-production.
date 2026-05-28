const fs = require("fs");
const path = require("path");
const schemaFile = path.join(
  process.cwd(),
  "app",
  "backend",
  "prisma",
  "schema.prisma"
);
if (!fs.existsSync(schemaFile)) {
  throw new Error("Cannot find schema.prisma");
}
let schema = fs.readFileSync(schemaFile, "utf8");
const backup = `${schemaFile}.bak-paymentpart-settlement-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(schemaFile, backup);
if (schema.includes("settlementStatus PaymentSettlementStatus @default(NotRequired)")) {
  console.log("PaymentPart settlement fields already exist. No changes made.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const oldBlock = `model PaymentPart {
  id               String        @id @default(cuid())
  paymentReceiptId String
  method           PaymentMethod
  amount           Decimal       @default(0)
  referenceNumber  String?
  provider         String?
  bankName         String?
  createdAt        DateTime      @default(now())
  paymentReceipt PaymentReceipt @relation(fields: [paymentReceiptId], references: [id], onDelete: Cascade)
  @@index([paymentReceiptId])
  @@index([method])
}`;
const newBlock = `model PaymentPart {
  id                  String                  @id @default(cuid())
  paymentReceiptId    String
  method              PaymentMethod
  amount              Decimal                 @default(0)
  referenceNumber     String?
  provider            String?
  bankName            String?
  settlementStatus    PaymentSettlementStatus @default(NotRequired)
  settlementBatchId   String?
  settlementReference String?
  settledAt           DateTime?
  settledById         String?
  settledByName       String?
  settlementNote      String?
  createdAt           DateTime                @default(now())
  paymentReceipt PaymentReceipt @relation(fields: [paymentReceiptId], references: [id], onDelete: Cascade)
  @@index([paymentReceiptId])
  @@index([method])
  @@index([settlementStatus])
  @@index([settlementBatchId])
}`;
if (!schema.includes(oldBlock)) {
  throw new Error("Could not find exact PaymentPart block. Send current PaymentPart model.");
}
schema = schema.replace(oldBlock, newBlock);
fs.writeFileSync(schemaFile, schema, "utf8");
console.log("PaymentPart settlement fields added.");
console.log("Backup created:");
console.log(backup);
