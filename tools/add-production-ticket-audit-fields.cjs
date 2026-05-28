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
const backup = `${schemaFile}.bak-production-ticket-audit-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(schemaFile, backup);
// 1) Add IN_PROGRESS enum value if missing.
const enumPattern = /enum\s+ProductionTicketStatus\s*\{([\s\S]*?)\}/;
const enumMatch = schema.match(enumPattern);
if (!enumMatch) {
  throw new Error("Could not find enum ProductionTicketStatus.");
}
if (!enumMatch[1].includes("IN_PROGRESS")) {
  const nextEnumBody = enumMatch[1].includes("PENDING")
    ? enumMatch[1].replace(/PENDING/, "PENDING\n  IN_PROGRESS")
    : "\n  PENDING\n  IN_PROGRESS" + enumMatch[1];
  schema = schema.replace(enumPattern, `enum ProductionTicketStatus {${nextEnumBody}}`);
}
// 2) Add audit fields to ProductionTicket if missing.
const modelStart = schema.indexOf("model ProductionTicket {");
if (modelStart === -1) {
  throw new Error("Could not find model ProductionTicket.");
}
const modelEnd = schema.indexOf("\nmodel ProductionTicketItem {", modelStart);
if (modelEnd === -1) {
  throw new Error("Could not find ProductionTicketItem after ProductionTicket.");
}
let modelBlock = schema.slice(modelStart, modelEnd);
if (!modelBlock.includes("startedAt")) {
  modelBlock = modelBlock.replace(
    /  printedAt\s+DateTime\?\s*\n/,
    `  printedAt         DateTime?
  startedAt         DateTime?
  startedByUserId   String?
`
  );
}
if (!modelBlock.includes("completedByUserId")) {
  modelBlock = modelBlock.replace(
    /  completedAt\s+DateTime\?\s*\n/,
    `  completedAt       DateTime?
  completedByUserId String?
`
  );
}
if (!modelBlock.includes("cancelledByUserId")) {
  modelBlock = modelBlock.replace(
    /  cancelledAt\s+DateTime\?\s*\n/,
    `  cancelledAt       DateTime?
  cancelledByUserId String?
  cancelReason      String?
`
  );
}
schema = schema.slice(0, modelStart) + modelBlock + schema.slice(modelEnd);
fs.writeFileSync(schemaFile, schema, "utf8");
console.log("Production ticket audit fields added safely.");
console.log("Backup created:");
console.log(backup);
