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
const backup = `${schemaFile}.bak-ledger-phase1a-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(schemaFile, backup);
if (schema.includes("model LedgerAccount {")) {
  console.log("Ledger models already exist. No schema changes made.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const ledgerEnums = `
enum LedgerAccountType {
  Customer
  Supplier
  Staff
  Owner
  Other
}
enum LedgerAccountStatus {
  Active
  Blocked
  Archived
}
enum LedgerEntryDirection {
  Debit
  Credit
}
enum LedgerEntryKind {
  OpeningBalance
  CreditSale
  DueCollection
  SupplierPurchase
  SupplierPayment
  ManualAdjustment
  Refund
  Void
}
enum LedgerSourceType {
  PosInvoice
  TaxInvoice
  PaymentReceipt
  SupplierBill
  Manual
}
`;
const ledgerModels = `
model LedgerAccount {
  id              String              @id @default(cuid())
  businessId      String
  type            LedgerAccountType
  status          LedgerAccountStatus @default(Active)
  code            String
  name            String
  phone           String?
  email           String?
  panOrVat        String?
  address         String?
  contactPerson   String?
  creditLimit     Decimal             @default(0)
  openingBalance  Decimal             @default(0)
  currentBalance  Decimal             @default(0)
  notes           String?
  blockedReason   String?
  archivedAt      DateTime?
  createdById     String?
  createdByName   String?
  createdAt       DateTime            @default(now())
  updatedAt       DateTime            @updatedAt
  entries         LedgerEntry[]
  @@unique([businessId, code])
  @@index([businessId])
  @@index([type])
  @@index([status])
  @@index([name])
  @@index([phone])
}
model LedgerEntry {
  id                 String               @id @default(cuid())
  businessId         String
  accountId          String
  direction          LedgerEntryDirection
  kind               LedgerEntryKind
  sourceType         LedgerSourceType
  sourceId           String?
  sourceReference    String?
  debitAmount        Decimal              @default(0)
  creditAmount       Decimal              @default(0)
  balanceAfter       Decimal              @default(0)
  paymentReceiptId   String?
  taxInvoiceId       String?
  orderId            String?
  description        String
  note               String?
  createdById        String?
  createdByName      String?
  createdAt          DateTime             @default(now())
  account            LedgerAccount        @relation(fields: [accountId], references: [id], onDelete: Restrict)
  @@index([businessId])
  @@index([accountId])
  @@index([kind])
  @@index([sourceType])
  @@index([sourceId])
  @@index([paymentReceiptId])
  @@index([taxInvoiceId])
  @@index([orderId])
  @@index([createdAt])
}
`;
const insertionMarker = "model PaymentReceipt {";
const insertionIndex = schema.indexOf(insertionMarker);
if (insertionIndex === -1) {
  throw new Error("Could not find PaymentReceipt marker to insert Ledger models.");
}
schema =
  schema.slice(0, insertionIndex) +
  ledgerEnums +
  "\n" +
  ledgerModels +
  "\n" +
  schema.slice(insertionIndex);
fs.writeFileSync(schemaFile, schema, "utf8");
console.log("Ledger Phase 1A Prisma models added.");
console.log("Backup created:");
console.log(backup);
