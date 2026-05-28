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
  `page.tsx.force-remove-duplicate-recipe-tail.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const modalStart = text.indexOf("function RecipeMappingEditorModal(");
const metaStart = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (modalStart === -1) {
  throw new Error("Cannot find function RecipeMappingEditorModal.");
}
if (metaStart === -1) {
  throw new Error("Cannot find function getInventoryViewMeta.");
}
if (metaStart <= modalStart) {
  throw new Error("Invalid order: getInventoryViewMeta appears before RecipeMappingEditorModal.");
}
const beforeModal = text.slice(0, modalStart);
let modalBlock = text.slice(modalStart, metaStart);
const afterMeta = text.slice(metaStart);
/**
 * Remove duplicated old prop-type tail like:
 * }: {
 *   menuItems: RecipeMenuItem[];
 *   items: InventoryItem[];
 *   ...
 * }) {
 *   ...
 * }
 *
 * This broken block is exactly what causes line 2944 errors.
 */
const duplicateTailRegex =
  /\n\s*}\s*:\s*\{\s*\n\s*menuItems\s*:\s*RecipeMenuItem\[\]\s*;\s*\n\s*items\s*:\s*InventoryItem\[\]\s*;[\s\S]*$/;
if (!duplicateTailRegex.test(modalBlock)) {
  console.log("Could not find duplicate tail with first regex. Trying fallback...");
  const fallbackIndex = modalBlock.search(/\n\s*}\s*:\s*\{\s*\n\s*menuItems\s*:\s*RecipeMenuItem\[\]\s*;/);
  if (fallbackIndex === -1) {
    const previewStart = Math.max(0, modalBlock.length - 1500);
    console.log("Last modal block preview:");
    console.log(modalBlock.slice(previewStart));
    throw new Error("Duplicate RecipeMappingEditorModal tail not found. Send the preview above.");
  }
  modalBlock = modalBlock.slice(0, fallbackIndex);
} else {
  modalBlock = modalBlock.replace(duplicateTailRegex, "");
}
modalBlock = modalBlock.trimEnd();
/**
 * Ensure the function is closed exactly once.
 */
if (!modalBlock.endsWith("}")) {
  modalBlock += "\n}";
}
text = beforeModal + modalBlock + "\n\n" + afterMeta;
const functionCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
if (functionCount !== 1) {
  throw new Error(`Expected exactly 1 RecipeMappingEditorModal, found ${functionCount}.`);
}
if (/\n\s*}\s*:\s*\{\s*\n\s*menuItems\s*:\s*RecipeMenuItem\[\]\s*;/.test(text)) {
  throw new Error("Broken duplicate prop block still exists after cleanup.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Removed duplicate broken RecipeMappingEditorModal tail.");
console.log("Backup:");
console.log(backupPath);
