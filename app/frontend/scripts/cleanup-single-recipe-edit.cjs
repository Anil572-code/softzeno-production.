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
  `page.tsx.cleanup-single-recipe-edit.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
function replaceAllSafe(label, regex, replacement) {
  const before = text;
  text = text.replace(regex, replacement);
  if (before === text) {
    console.log(`SKIP: ${label}`);
  } else {
    console.log(`OK: ${label}`);
  }
}
/**
 * Remove previous wrong single-row edit function.
 */
replaceAllSafe(
  "remove startEditRecipeMapping function",
  /function startEditRecipeMapping\(recipe: InventoryRecipeIngredient\) \{[\s\S]*?\n\}\s*\nasync function deleteRecipeMapping/,
  "async function deleteRecipeMapping"
);
/**
 * Remove wrong edit state.
 */
replaceAllSafe(
  "remove recipeEditingId state",
  /\s*const \[recipeEditingId, setRecipeEditingId\] = useState<string \| null>\(null\);\s*/g,
  "\n"
);
/**
 * Remove recipeEditingId reset lines.
 */
replaceAllSafe(
  "remove setRecipeEditingId calls",
  /\s*setRecipeEditingId\(null\);\s*/g,
  "\n"
);
/**
 * Replace wrong prop pass from previous patch.
 */
replaceAllSafe(
  "remove old onEdit prop pass",
  /\s*onEdit=\{\(recipe\) => startEditRecipeMapping\(recipe\)\}\s*/g,
  "\n"
);
/**
 * Convert single edit modal title back to neutral until next patch.
 */
replaceAllSafe(
  "restore recipe modal title",
  /title=\{recipeEditingId \? "Edit Recipe Mapping" : "Add Recipe Mapping"\}/g,
  'title="Add Recipe Mapping"'
);
replaceAllSafe(
  "restore recipe modal subtitle",
  /subtitle=\{recipeEditingId \? "Update quantity, unit or waste percent for this mapped ingredient\." : "Map one POS menu item with one raw inventory ingredient used per sale\."\}/g,
  'subtitle="Map one POS menu item with all raw inventory ingredients used per sale."'
);
replaceAllSafe(
  "restore recipe modal save label",
  /saveLabel=\{recipeEditingId \? "Update Mapping" : "Save Mapping"\}/g,
  'saveLabel="Save Mapping"'
);
/**
 * Clean any remaining undefined onEditMapping from failed button patch.
 */
replaceAllSafe(
  "replace broken onEditMapping button with safe no-op edit button removal",
  /<button\s+type="button"\s+onClick=\{\(\) => menuItem\?\.id && onEditMapping\(menuItem\.id\)\}[\s\S]*?<\/button>\s*/g,
  ""
);
replaceAllSafe(
  "replace broken ingredients onEdit button with safe removal",
  /<button\s+type="button"\s+onClick=\{\(\) => ingredients\[0\][\s\S]*?<\/button>\s*/g,
  ""
);
if (/startEditRecipeMapping|recipeEditingId|onEditMapping is not defined/.test(text)) {
  throw new Error("Cleanup incomplete. Upload current page.tsx after this output.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Cleaned failed single-row recipe edit patch.");
console.log("Backup:");
console.log(backupPath);
