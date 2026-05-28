const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "inventory",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find inventory page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
let changed = false;
const hasReadonlyCurrentStock =
  text.includes("Current Stock") &&
  text.includes("Use Stock Actions to change quantity with audit history.") &&
  text.includes("{itemEditingId ? (") &&
  text.includes("readOnly");
if (!hasReadonlyCurrentStock) {
  const oldOpeningStockField = /<Field\s+label="Opening Stock"\s+type="number"\s+value=\{itemForm\.currentStock\}\s+onChange=\{\(currentStock\) =>\s*setItemForm\(\(current\) => \(\{ \.\.\.current, currentStock \}\)\)\s*\}\s*\/>/m;
  if (!oldOpeningStockField.test(text)) {
    throw new Error(
      "Could not find the old Opening Stock field block. Your file structure is different; paste the current item modal section."
    );
  }
  const replacement = `{itemEditingId ? (
 <label className="block">
 <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 Current Stock
 </span>
 <input
 type="number"
 value={itemForm.currentStock}
 readOnly
 className="mt-2 h-10 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100/80 px-3 text-sm font-bold text-slate-500 shadow-inner shadow-slate-200/40 outline-none dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-400 dark:shadow-none"
 />
 <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-500">
 Use Stock Actions to change quantity with audit history.
 </p>
 </label>
) : (
 <Field
 label="Opening Stock"
 type="number"
 value={itemForm.currentStock}
 onChange={(currentStock) =>
 setItemForm((current) => ({ ...current, currentStock }))
 }
 />
)}`;
  text = text.replace(oldOpeningStockField, replacement);
  changed = true;
}
const unsafePayload = "currentStock: Number(itemForm.currentStock || 0),";
const safePayload = "...(itemEditingId ? {} : { currentStock: Number(itemForm.currentStock || 0) }),";
if (!text.includes(safePayload) && text.includes(unsafePayload)) {
  text = text.replace(unsafePayload, safePayload);
  changed = true;
}
if (changed) {
  fs.writeFileSync(file, text, "utf8");
  console.log("Inventory edit modal patched safely.");
} else {
  console.log("No patch needed. Inventory edit modal already matches the required behavior.");
}
console.log("Backup created:");
console.log(backup);
