const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "menu",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find menu page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-menu-phase-2b-cleanup-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// 1) Add Eye import safely. Current file has EyeOff, not Edit3/ChefHat.
if (!text.match(/\bEye\s*,/)) {
  if (text.includes("EyeOff,")) {
    text = text.replace("EyeOff,", "EyeOff,\n  Eye,");
  } else if (text.includes("CheckCircle2,")) {
    text = text.replace("CheckCircle2,", "CheckCircle2,\n  Eye,");
  } else {
    throw new Error("Could not find a safe import location for Eye icon.");
  }
}
// 2) Clean duplicated AvailabilityFilter type.
text = text.replace(
  /type AvailabilityFilter =[\s\S]*?;\s*type SetupTab/,
  `type AvailabilityFilter =
  | "All"
  | "Available"
  | "Unavailable";
type SetupTab`
);
// 3) Desktop table: remove Stock header and fix colspan.
text = text.replace(
  `{["Item", "Grouping", "Stock", "Pricing", "Status", "POS", ""].map((h) => (`,
  `{["Item", "Grouping", "Pricing", "Status", "POS", ""].map((h) => (`
);
text = text.replaceAll("colSpan={7}", "colSpan={6}");
// 4) Hide fake Standard type from desktop grouping.
text = text.replace(
  /\s*<p className="mt-0\.5 text-\[11px\] text-slate-400 dark:text-slate-500">\s*\{item\.typeName\}\s*<\/p>/g,
  ""
);
// 5) Remove stock fields from item editor.
text = text.replace(
  /\s*<EditorNumField label="Stock qty" value=\{form\.stock\} placeholder="50" onChange=\{\(v\) => setForm\(\(c\) => \(\{ \.\.\.c, stock: v \}\)\)\} \/>/g,
  ""
);
text = text.replace(
  /\s*<EditorNumField label="Low stock limit" value=\{form\.lowStockLimit\} placeholder="10" onChange=\{\(v\) => setForm\(\(c\) => \(\{ \.\.\.c, lowStockLimit: v \}\)\)\} \/>/g,
  ""
);
// 6) Mobile card: remove fake type text.
text = text.replace(
  `{item.sectionName} - {item.categoryName} - {item.typeName}`,
  `{item.sectionName} - {item.categoryName}`
);
// 7) Mobile card: replace Stock tile with Margin tile.
text = text.replace(
  `{ label: "Stock", val: String(item.stock ?? 0), tone: getStockTone(item) },`,
  `{ label: "Margin", val: getMargin(item) + "%" },`
);
// 8) Remove mojibake bullet if present.
text = text.replaceAll("â€¢", "•");
fs.writeFileSync(file, text, "utf8");
console.log("Fixed Eye import and removed remaining visible stock/type UI remnants.");
console.log("Backup created:");
console.log(backup);
