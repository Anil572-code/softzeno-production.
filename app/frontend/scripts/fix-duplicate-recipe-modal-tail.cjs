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
  `page.tsx.fix-duplicate-recipe-modal-tail.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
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
  throw new Error("Invalid structure: getInventoryViewMeta appears before RecipeMappingEditorModal.");
}
const modalSection = text.slice(modalStart, metaStart);
/**
 * There should be one valid prop type block near the start:
 * }: {
 *   menuItems: RecipeMenuItem[];
 *
 * Your file has a second duplicate one after:
 * document.body,
 * );
 *
 * We remove from the SECOND prop block until getInventoryViewMeta.
 */
const regex = /}\s*:\s*\{\s*menuItems\s*:\s*RecipeMenuItem\[\]\s*;/g;
const matches = [...modalSection.matchAll(regex)];
if (matches.length < 2) {
  console.log("Found prop block count:", matches.length);
  throw new Error("Could not find the duplicated old RecipeMappingEditorModal prop block.");
}
const duplicateStartInSection = matches[1].index;
const duplicateStart = modalStart + duplicateStartInSection;
let beforeDuplicate = text.slice(0, duplicateStart).trimEnd();
const afterMeta = text.slice(metaStart);
/**
 * The current first modal must end with:
 * document.body,
 * );
 * }
 */
if (!beforeDuplicate.endsWith("}")) {
  beforeDuplicate += "\n}";
}
text = beforeDuplicate + "\n\n" + afterMeta;
const checkSectionStart = text.indexOf("function RecipeMappingEditorModal(");
const checkMetaStart = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
const checkSection = text.slice(checkSectionStart, checkMetaStart);
const remainingPropBlocks = [...checkSection.matchAll(regex)];
if (remainingPropBlocks.length !== 1) {
  throw new Error(`Expected 1 RecipeMappingEditorModal prop block after fix, found ${remainingPropBlocks.length}.`);
}
const modalCount = (text.match(/function RecipeMappingEditorModal\(/g) || []).length;
if (modalCount !== 1) {
  throw new Error(`Expected 1 RecipeMappingEditorModal function, found ${modalCount}.`);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Removed duplicate old modal tail and closed RecipeMappingEditorModal.");
console.log("Backup:");
console.log(backupPath);
