const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "payments",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find payments page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-fix-settlement-payload-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
const oldBlock = `      await softzenoApi.markPaymentsSettled({
        paymentIds: modalSelectedIds,
        settlementReference: reference,
        bankName: settlementBankName.trim() || undefined,
          ? new Date(\`\${settlementDate}T12:00:00\`).toISOString()
          : undefined,
        settledByName: "Softzeno Admin",
        note: settlementNote.trim() || undefined,
      });`;
const newBlock = `      const combinedSettlementNote = [
        settlementDate ? \`Settlement date: \${settlementDate}\` : "",
        settlementNote.trim(),
      ]
        .filter(Boolean)
        .join("\\n");
      await softzenoApi.markPaymentsSettled({
        paymentIds: modalSelectedIds,
        settlementReference: reference,
        bankName: settlementBankName.trim() || undefined,
        settlementNote: combinedSettlementNote || undefined,
      });`;
if (!text.includes(oldBlock)) {
  const fallbackPattern =
    /      await softzenoApi\.markPaymentsSettled\(\{\s*paymentIds:\s*modalSelectedIds,\s*settlementReference:\s*reference,\s*bankName:\s*settlementBankName\.trim\(\)\s*\|\|\s*undefined,\s*\?\s*new Date\(`\$\{settlementDate\}T12:00:00`\)\.toISOString\(\)\s*:\s*undefined,\s*settledByName:\s*"Softzeno Admin",\s*note:\s*settlementNote\.trim\(\)\s*\|\|\s*undefined,\s*\}\);/;
  if (!fallbackPattern.test(text)) {
    throw new Error("Could not find broken settlement payload block. Send lines 3028-3045.");
  }
  text = text.replace(fallbackPattern, newBlock);
} else {
  text = text.replace(oldBlock, newBlock);
}
fs.writeFileSync(file, text, "utf8");
console.log("Fixed broken settlement payload.");
console.log("Backup created:");
console.log(backup);
