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
  `page.tsx.recipe-ui-alignment-fix.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceAll(label, from, to) {
  const before = text;
  text = text.split(from).join(to);
  if (before === text) {
    console.log("SKIP:", label);
  } else {
    console.log("OK:", label);
  }
}
function replaceRegex(label, regex, to) {
  const before = text;
  text = text.replace(regex, to);
  if (before === text) {
    console.log("SKIP:", label);
  } else {
    console.log("OK:", label);
  }
}
/**
 * 1. New row should not copy previous row unit.
 * Default every new ingredient row to kg.
 */
replaceAll(
  "new recipe row default unit should be kg",
  `return [...current, createEmptyRecipeDraftRow(last?.unit || "kg")];`,
  `return [...current, createEmptyRecipeDraftRow("kg")];`
);
/**
 * 2. If ingredient is cleared, unit should return to kg.
 * If ingredient is selected, force unit to selected inventory item's unit.
 */
replaceAll(
  "force unit from selected inventory item",
  `unit: item?.unit || row.unit || "kg",`,
  `unit: item?.unit || "kg",`
);
/**
 * 3. Header layout: make menu select and cost cards balanced.
 */
replaceAll(
  "header grid compact",
  `xl:grid-cols-[minmax(360px,520px)_1fr_auto]`,
  `xl:grid-cols-[minmax(320px,430px)_minmax(420px,1fr)_auto]`
);
/**
 * 4. Cost summary cards smaller.
 */
replaceAll(
  "cost cards shorter",
  `h-[58px] rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2`,
  `h-[48px] rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-1.5`
);
replaceAll(
  "cost card value compact",
  `mt-1 text-sm font-black text-white`,
  `mt-0.5 text-sm font-black text-white`
);
/**
 * 5. Recipe table should not clip dropdowns.
 */
replaceAll(
  "table container allow dropdown overflow",
  `overflow-hidden rounded-[22px] border border-white/[0.08] bg-white/[0.025]`,
  `overflow-visible rounded-[22px] border border-white/[0.08] bg-white/[0.025]`
);
/**
 * 6. Ingredient list grid: reduce ingredient width and align columns.
 */
replaceAll(
  "table header grid columns",
  `grid-cols-[52px_2fr_128px_150px_118px_145px_72px]`,
  `grid-cols-[52px_minmax(360px,520px)_112px_132px_100px_122px_64px]`
);
replaceAll(
  "table row grid columns",
  `grid-cols-[52px_2fr_128px_150px_118px_145px_72px]`,
  `grid-cols-[52px_minmax(360px,520px)_112px_132px_100px_122px_64px]`
);
/**
 * 7. Reduce row vertical height.
 */
replaceAll(
  "row vertical spacing compact",
  `items-start gap-3 px-4 py-3`,
  `items-start gap-3 px-4 py-2.5`
);
/**
 * 8. Inputs align with SelectField field height.
 */
replaceAll(
  "input top alignment",
  `className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"`,
  `className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-sm font-black text-white outline-none transition placeholder:text-white/28 focus:border-violet-400/50 focus:bg-white/[0.075] focus:ring-2 focus:ring-violet-500/10"`
);
/**
 * 9. Line cost box compact.
 */
replaceAll(
  "line cost compact",
  `className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-1.5"`,
  `className="mt-7 h-10 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-1.5"`
);
/**
 * 10. Make modal body padding more compact.
 */
replaceAll(
  "main padding compact",
  `<main className="min-h-0 flex-1 overflow-auto p-5">`,
  `<main className="min-h-0 flex-1 overflow-auto p-4">`
);
/**
 * 11. Safety checks.
 */
const modalStart = text.indexOf("function RecipeMappingEditorModal(");
const modalEnd = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (modalStart === -1 || modalEnd === -1 || modalEnd <= modalStart) {
  throw new Error("RecipeMappingEditorModal boundary is broken.");
}
const modalSection = text.slice(modalStart, modalEnd);
if (!modalSection.includes("grid-cols-[52px_minmax(360px,520px)_112px_132px_100px_122px_64px]")) {
  throw new Error("Grid column polish was not applied.");
}
if (modalSection.includes(`createEmptyRecipeDraftRow(last?.unit || "kg")`)) {
  throw new Error("New row still copies previous unit.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe mapping alignment, dropdown width, and default unit fixed.");
console.log("Backup:");
console.log(backupPath);
