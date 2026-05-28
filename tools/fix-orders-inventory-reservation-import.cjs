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
const backup = `${file}.bak-fix-inventory-reservation-import-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// Remove InventoryReservationStatus from @nestjs/common import.
text = text.replace(
  /import\s*\{([\s\S]*?)\}\s*from\s*'@nestjs\/common';/,
  (full, imports) => {
    const cleaned = imports
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .filter((x) => x !== "InventoryReservationStatus")
      .join(",\n  ");
    return `import {\n  ${cleaned}\n} from '@nestjs/common';`;
  }
);
// Add InventoryReservationStatus to @prisma/client import.
const prismaImportRegex =
  /import\s*\{([\s\S]*?)\}\s*from\s*'@prisma\/client';/;
if (!prismaImportRegex.test(text)) {
  throw new Error("Could not find @prisma/client import in orders.service.ts");
}
text = text.replace(prismaImportRegex, (full, imports) => {
  const parts = imports
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!parts.includes("InventoryReservationStatus")) {
    parts.unshift("InventoryReservationStatus");
  }
  return `import {\n  ${parts.join(",\n  ")}\n} from '@prisma/client';`;
});
fs.writeFileSync(file, text, "utf8");
console.log("Fixed InventoryReservationStatus import.");
console.log("Backup created:");
console.log(backup);
