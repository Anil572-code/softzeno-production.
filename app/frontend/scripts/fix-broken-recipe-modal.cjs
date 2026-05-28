const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const original = text;
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.fix-broken-recipe-modal.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
/**
 * Problem:
 * New full-screen RecipeMappingEditorModal ends with:
 *   document.body,
 *   );
 *
 * But old modal tail starts immediately after:
 *   }: {
 *     menuItems: RecipeMenuItem[];
 *
 * We remove that old tail until function getInventoryViewMeta.
 */
const brokenStart = text.indexOf("\n}: {\n menuItems: RecipeMenuItem[];");
const metaStart = text.indexOf("\nfunction getInventoryViewMeta(view: InventoryView)");
if (brokenStart === -1) {
  throw new Error("Could not find duplicated broken modal tail. Send current page.tsx if this fails.");
}
if (metaStart === -1) {
  throw new Error("Could not find function getInventoryViewMeta boundary.");
}
if (metaStart <= brokenStart) {
  throw new Error("Invalid boundaries. getInventoryViewMeta appears before broken modal tail.");
}
text = text.slice(0, brokenStart) + "\n}\n" + text.slice(metaStart);
/**
 * Safety checks.
 */
if (text.includes("\n}: {\n menuItems: RecipeMenuItem[];")) {
  throw new Error("Broken duplicated prop type block still exists.");
}
const recipeFunctionCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
if (recipeFunctionCount !== 1) {
  throw new Error(`Expected exactly 1 RecipeMappingEditorModal, found ${recipeFunctionCount}.`);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Fixed broken RecipeMappingEditorModal duplicate tail.");
console.log("Backup:");
console.log(backupPath);
