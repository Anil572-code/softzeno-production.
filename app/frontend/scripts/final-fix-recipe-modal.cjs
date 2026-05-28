const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.final-fix-recipe-modal.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const modalStart = text.indexOf("function RecipeMappingEditorModal(");
const metaStart = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (modalStart === -1) {
  throw new Error("Cannot find RecipeMappingEditorModal.");
}
if (metaStart === -1) {
  throw new Error("Cannot find getInventoryViewMeta.");
}
if (metaStart <= modalStart) {
  throw new Error("Invalid order: getInventoryViewMeta is before RecipeMappingEditorModal.");
}
/**
 * Find the duplicated old prop block inside the RecipeMappingEditorModal section.
 * There are two prop blocks:
 * 1. Valid one near the function start.
 * 2. Broken duplicate near line 2944.
 * We remove the LAST one before getInventoryViewMeta.
 */
const beforeMeta = text.slice(0, metaStart);
const duplicateStart = beforeMeta.lastIndexOf("\n}: {\n menuItems: RecipeMenuItem[];");
if (duplicateStart === -1 || duplicateStart <= modalStart) {
  throw new Error("Could not find the broken duplicate modal prop block.");
}
const beforeDuplicate = text.slice(0, duplicateStart).trimEnd();
const afterMeta = text.slice(metaStart);
/**
 * The full-screen modal currently ends with:
 * document.body,
 * );
 *
 * It needs the function closing brace after that.
 */
let fixedBeforeDuplicate = beforeDuplicate;
if (!fixedBeforeDuplicate.endsWith("}")) {
  fixedBeforeDuplicate += "\n}";
}
text = fixedBeforeDuplicate + "\n\n" + afterMeta;
const duplicateStillExists = text
  .slice(text.indexOf("function RecipeMappingEditorModal("), text.indexOf("function getInventoryViewMeta(view: InventoryView)"))
  .match(/\n}: \{\n menuItems: RecipeMenuItem\[\];/g);
if (duplicateStillExists && duplicateStillExists.length > 1) {
  throw new Error("Duplicate modal prop block still exists.");
}
const modalCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
const metaCount = (text.match(/function getInventoryViewMeta\(view: InventoryView\)/g) || []).length;
if (modalCount !== 1) {
  throw new Error(`Expected 1 RecipeMappingEditorModal, found ${modalCount}`);
}
if (metaCount !== 1) {
  throw new Error(`Expected 1 getInventoryViewMeta, found ${metaCount}`);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Removed broken duplicate modal tail and closed RecipeMappingEditorModal.");
console.log("Backup:");
console.log(backupPath);
