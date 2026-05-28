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
  throw new Error("Cannot find schema.prisma at: " + schemaFile);
}
let schema = fs.readFileSync(schemaFile, "utf8");
const backup = `${schemaFile}.bak-add-payments-schema-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(schemaFile, backup);
if (schema.includes("model PaymentReceipt")) {
  console.log("Payment schema already exists. No changes made.");
  console.log("Backup created:");
  console.log(backup);
  process.exit(0);
}
const paymentsSchema = `
/// SoftZeno payment and cash-control foundation.
/// Relations to old modules are intentionally stored as IDs first.
/// This avoids Prisma back-relation breakage while Payments backend is being built.
model PaymentReceipt {
  id                  String                  @id @default(cuid())
  businessId          String
  orderId             String?
  taxInvoiceId        String?
  receiptNumber       String
  source              PaymentSource
  sourceReference     String
  accountId           String?
  accountName         String?
  method              PaymentMethod
  amount              Decimal                 @default(0)
  receivedAmount      Decimal?
  changeReturn        Decimal?
  referenceNumber     String?
  provider            String?
  bankName            String?
  terminalId          String?
  status              PaymentStatus           @default(Completed)
  settlementStatus    PaymentSettlementStatus @default(NotRequired)
  receivedById        String?
  receivedByName      String                  @default("System")
  receivedAt          DateTime                @default(now())
  cashSessionId       String?
  settlementBatchId   String?
  settlementReference String?
  settledAt           DateTime?
  settledById         String?
  settledByName       String?
  settlementNote      String?
  voidReason          String?
  voidedById          String?
  voidedAt            DateTime?
  refundReason        String?
  refundedById        String?
  refundedAt          DateTime?
  refundedAmount      Decimal?
  note                String?
  createdAt           DateTime                @default(now())
  updatedAt           DateTime                @updatedAt
  parts PaymentPart[]
  @@unique([businessId, receiptNumber])
  @@index([businessId])
  @@index([orderId])
  @@index([taxInvoiceId])
  @@index([cashSessionId])
  @@index([settlementBatchId])
  @@index([source])
  @@index([method])
  @@index([status])
  @@index([settlementStatus])
  @@index([receivedAt])
}
model PaymentPart {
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
}
model CashSession {
  id            String            @id @default(cuid())
  businessId    String
  sessionNumber String
  status        CashSessionStatus @default(Open)
  terminalId    String?
  openingCash   Decimal           @default(0)
  expectedCash  Decimal           @default(0)
  countedCash   Decimal?
  cashIn        Decimal           @default(0)
  cashOut       Decimal           @default(0)
  difference    Decimal?
  openedAt      DateTime          @default(now())
  closedAt      DateTime?
  openedById    String?
  openedByName  String?
  closedById    String?
  closedByName  String?
  closeNote     String?
  createdAt     DateTime          @default(now())
  updatedAt     DateTime          @updatedAt
  @@unique([businessId, sessionNumber])
  @@index([businessId])
  @@index([status])
  @@index([terminalId])
  @@index([openedAt])
  @@index([closedAt])
}
model CashMovement {
  id              String                @id @default(cuid())
  businessId      String
  cashSessionId   String?
  direction       CashMovementDirection
  source          PaymentSource?
  sourceReference String?
  amount          Decimal               @default(0)
  note            String?
  userId          String?
  userName        String?
  createdAt       DateTime              @default(now())
  @@index([businessId])
  @@index([cashSessionId])
  @@index([direction])
  @@index([createdAt])
}
model PaymentSettlementBatch {
  id                  String                  @id @default(cuid())
  businessId          String
  batchNumber         String
  method              PaymentMethod
  bankName            String?
  settlementReference String
  totalAmount         Decimal                 @default(0)
  status              PaymentSettlementStatus @default(Settled)
  settledAt           DateTime                @default(now())
  settledById         String?
  settledByName       String?
  note                String?
  createdAt           DateTime                @default(now())
  updatedAt           DateTime                @updatedAt
  @@unique([businessId, batchNumber])
  @@index([businessId])
  @@index([method])
  @@index([status])
  @@index([settledAt])
}
model PaymentAuditLog {
  id         String             @id @default(cuid())
  businessId String
  userId     String?
  userName   String?
  action     PaymentAuditAction
  entityType String
  entityId   String
  reason     String?
  beforeData Json?
  afterData  Json?
  createdAt  DateTime           @default(now())
  @@index([businessId])
  @@index([userId])
  @@index([action])
  @@index([entityType, entityId])
  @@index([createdAt])
}
enum PaymentMethod {
  Cash
  QR
  Card
  Credit
  Mixed
}
enum PaymentSource {
  PosInvoice
  LedgerCollection
  SupplierPayment
  StaffSettlement
  Manual
}
enum PaymentStatus {
  Pending
  Completed
  Voided
  Refunded
  PartiallySettled
  Settled
  Failed
}
enum PaymentSettlementStatus {
  NotRequired
  Pending
  Processing
  PartiallySettled
  Settled
  Failed
  Disputed
}
enum CashSessionStatus {
  Open
  Closed
}
enum CashMovementDirection {
  CashIn
  CashOut
}
enum PaymentAuditAction {
  PaymentCreated
  PaymentSettled
  PaymentRefunded
  PaymentVoided
  CashSessionOpened
  CashSessionClosed
  ReceiptReprinted
}
`;
schema = schema.trimEnd() + paymentsSchema + "\n";
fs.writeFileSync(schemaFile, schema, "utf8");
console.log("Payments Prisma schema foundation added.");
console.log("Backup created:");
console.log(backup);
