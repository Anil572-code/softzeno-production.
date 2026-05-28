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
const backup = `${schemaFile}.bak-force-paymentpart-settlement-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(schemaFile, backup);
const start = schema.indexOf("model PaymentPart {");
if (start === -1) {
  throw new Error("Could not find PaymentPart model.");
}
const end = schema.indexOf("\nmodel CashSession {", start);
if (end === -1) {
  throw new Error("Could not find CashSession model after PaymentPart.");
}
const currentBlock = schema.slice(start, end);
if (currentBlock.includes("settlementBatchId")) {
  console.log("PaymentPart settlement fields already exist inside PaymentPart. No replacement needed.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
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
}
`;
schema = schema.slice(0, start) + newBlock + schema.slice(end);
fs.writeFileSync(schemaFile, schema, "utf8");
console.log("PaymentPart settlement fields force-added safely.");
console.log("Backup created:");
console.log(backup);
