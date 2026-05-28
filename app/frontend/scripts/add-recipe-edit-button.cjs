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
  `page.tsx.add-recipe-edit-button.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
function mustReplace(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) {
    throw new Error(`Patch failed: ${label}`);
  }
  console.log(`OK: ${label}`);
}
/**
 * Add visible Edit Mapping button beside Active badge on grouped recipe card.
 * This targets the current card header shown in your screenshot.
 */
mustReplace(
  "add edit mapping button in recipe card",
  `<span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>`,
  `<div className="flex shrink-0 items-center gap-2">
 <button
 type="button"
 onClick={() => menuItem?.id && onEditMapping(menuItem.id)}
 disabled={!menuItem?.id}
 className="inline-flex h-8 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-[11px] font-black text-white shadow-sm shadow-violet-300/30 transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/22"
 >
 Edit
 </button>
 <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>
 </div>`
);
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Added Edit button to recipe mapping card.");
console.log("Backup:");
console.log(backupPath);
