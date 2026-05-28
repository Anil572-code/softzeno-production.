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
  `page.tsx.recipe-current-ui-final-fix.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceRequired(label, oldText, newText) {
  if (!text.includes(oldText)) {
    throw new Error(`Could not find: ${label}`);
  }
  text = text.split(oldText).join(newText);
  console.log("OK:", label);
}
/**
 * 1. Do not copy previous row unit. New rows should always start from kg.
 */
replaceRequired(
  "new row default unit kg",
  `return [...current, createEmptyRecipeDraftRow(last?.unit || "kg")];`,
  `return [...current, createEmptyRecipeDraftRow("kg")];`
);
/**
 * 2. Selecting an ingredient should force its own inventory unit.
 * If cleared, return to kg.
 */
replaceRequired(
  "selected ingredient controls unit",
  `unit: item?.unit || row.unit || "kg",`,
  `unit: item?.unit || "kg",`
);
/**
 * 3. Header layout: cleaner balance.
 */
replaceRequired(
  "header layout",
  `xl:grid-cols-[minmax(360px,520px)_1fr_auto]`,
  `xl:grid-cols-[minmax(320px,430px)_minmax(420px,1fr)_auto]`
);
/**
 * 4. Cost cards smaller.
 */
replaceRequired(
  "cost card height",
  `h-[56px] rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2`,
  `h-[48px] rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-1.5`
);
replaceRequired(
  "cost card value margin",
  `mt-1 text-sm font-black text-white`,
  `mt-0.5 text-sm font-black text-white`
);
/**
 * 5. Do not clip dropdowns inside table.
 */
replaceRequired(
  "table overflow visible",
  `overflow-hidden rounded-[22px] border border-white/[0.08] bg-white/[0.025]`,
  `overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]`
);
/**
 * 6. Ingredient column controlled width + better alignment.
 */
replaceRequired(
  "table grid columns",
  `grid-cols-[52px_minmax(320px,2fr)_120px_145px_110px_140px_70px]`,
  `grid-cols-[52px_minmax(360px,520px)_112px_132px_100px_122px_64px]`
);
/**
 * 7. Compact row height.
 */
replaceRequired(
  "row compact spacing",
  `items-start gap-3 px-4 py-3 transition hover:bg-white/[0.035]`,
  `items-start gap-3 px-4 py-2.5 transition hover:bg-white/[0.035]`
);
/**
 * 8. Make table and main area slightly tighter.
 */
replaceRequired(
  "main padding compact",
  `<main className="min-h-0 flex-1 overflow-auto p-5">`,
  `<main className="min-h-0 flex-1 overflow-auto p-4">`
);
/**
 * 9. Add dropdown z-index safety by making table area relative.
 */
replaceRequired(
  "table relative z index",
  `<div className="overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]">`,
  `<div className="relative overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]">`
);
/**
 * Safety check.
 */
const modalStart = text.indexOf("function RecipeMappingEditorModal(");
const modalEnd = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (modalStart === -1 || modalEnd === -1 || modalEnd <= modalStart) {
  throw new Error("RecipeMappingEditorModal boundary is broken.");
}
const modal = text.slice(modalStart, modalEnd);
if (modal.includes(`createEmptyRecipeDraftRow(last?.unit || "kg")`)) {
  throw new Error("Still copying previous unit.");
}
if (modal.includes(`unit: item?.unit || row.unit || "kg"`)) {
  throw new Error("Still using previous unit fallback.");
}
if (!modal.includes("grid-cols-[52px_minmax(360px,520px)_112px_132px_100px_122px_64px]")) {
  throw new Error("Grid layout was not updated.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe modal alignment, dropdown clipping, width, and unit defaults fixed.");
console.log("Backup:");
console.log(backupPath);
