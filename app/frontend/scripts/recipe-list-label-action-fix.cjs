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
  `page.tsx.recipe-list-label-action-fix.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
/**
 * Rename confusing table label:
 * Rows -> Ingredients
 */
text = text.replaceAll("<div>Rows</div>", "<div>Ingredients</div>");
/**
 * Make row count clearer by showing "2 items" instead of just "2".
 */
text = text.replace(
  `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.ingredients.length}
 </p>`,
  `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.ingredients.length} item{row.ingredients.length === 1 ? "" : "s"}
 </p>`
);
/**
 * If the Action column only has a vague Edit button, rename it.
 */
text = text.replaceAll(">Edit</button>", ">Edit Mapping</button>");
/**
 * If Action column is empty because older patch removed the button, add it after linked stock count.
 */
const emptyActionPattern = `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.linkedStockCount}
 </p>
 <div className="flex justify-end">
 </div>`;
const actionReplacement = `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.linkedStockCount}
 </p>
 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onEditMapping(row.menuItemId)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Edit Mapping
 </button>
 </div>`;
if (text.includes(emptyActionPattern)) {
  text = text.replace(emptyActionPattern, actionReplacement);
}
/**
 * Safety checks.
 */
if (text.includes("<div>Rows</div>")) {
  throw new Error("Rows label still exists.");
}
if (!text.includes("Edit Mapping")) {
  throw new Error("Edit Mapping button was not found/added.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Renamed Rows to Ingredients and ensured Edit Mapping action is visible.");
console.log("Backup:");
console.log(backupPath);
