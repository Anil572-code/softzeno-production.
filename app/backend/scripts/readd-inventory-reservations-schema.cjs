const fs = require("fs");
const path = require("path");
const schemaPath = path.join(process.cwd(), "prisma", "schema.prisma");
if (!fs.existsSync(schemaPath)) {
  throw new Error("Cannot find prisma/schema.prisma");
}
let schema = fs.readFileSync(schemaPath, "utf8");
const backupDir = path.join(process.cwd(), "backup-recipe-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `schema.prisma.readd-reservations.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, schema, "utf8");
if (!schema.includes("enum InventoryReservationStatus")) {
  const enumBlock = `
enum InventoryReservationStatus {
  DRAFT
  RELEASED
  CONSUMED
  CANCELLED
}
`;
  if (schema.includes("enum OrderItemStatus")) {
    schema = schema.replace(
      /(enum OrderItemStatus \{[\s\S]*?\})/,
      `$1\n${enumBlock}`
    );
  } else {
    schema = enumBlock + "\n" + schema;
  }
  console.log("OK: Added InventoryReservationStatus enum");
} else {
  console.log("SKIP: InventoryReservationStatus already exists");
}
if (!schema.includes("model InventoryStockReservation")) {
  const modelBlock = `
model InventoryStockReservation {
  id                 String                     @id @default(cuid())
  businessId         String
  orderId            String
  orderItemId        String
  menuItemId         String
  inventoryItemId    String
  quantity           Decimal                    @default(0)
  unit               String
  status             InventoryReservationStatus @default(DRAFT)
  note               String?
  consumedMovementId String?
  createdAt          DateTime                   @default(now())
  updatedAt          DateTime                   @updatedAt
  consumedAt         DateTime?
  releasedAt         DateTime?
  @@index([businessId])
  @@index([orderId])
  @@index([orderItemId])
  @@index([menuItemId])
  @@index([inventoryItemId])
  @@index([status])
  @@index([createdAt])
}
`;
  if (schema.includes("model InventoryRecipeIngredient")) {
    schema = schema.replace(
      /model InventoryRecipeIngredient \{/,
      `${modelBlock}\nmodel InventoryRecipeIngredient {`
    );
  } else {
    schema = schema + "\n" + modelBlock;
  }
  console.log("OK: Added InventoryStockReservation model");
} else {
  console.log("SKIP: InventoryStockReservation already exists");
}
fs.writeFileSync(schemaPath, schema, "utf8");
console.log("Backup created:");
console.log(backupPath);
