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
  `page.tsx.force-clean-recipe-edit.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
function removeFunctionBlock(source, functionName) {
  const start = source.indexOf(`function ${functionName}(`);
  if (start === -1) return source;
  const openBrace = source.indexOf("{", start);
  if (openBrace === -1) return source;
  let depth = 0;
  let end = openBrace;
  for (; end < source.length; end++) {
    const char = source[end];
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  return source.slice(0, start) + source.slice(end);
}
function replaceFunctionBlock(source, signature, replacement) {
  const start = source.indexOf(signature);
  if (start === -1) {
    throw new Error(`Cannot find function signature: ${signature}`);
  }
  const openBrace = source.indexOf("{", start);
  if (openBrace === -1) {
    throw new Error(`Cannot find opening brace for: ${signature}`);
  }
  let depth = 0;
  let end = openBrace;
  for (; end < source.length; end++) {
    const char = source[end];
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  return source.slice(0, start) + replacement + source.slice(end);
}
function logReplace(label, before, after) {
  if (before === after) {
    console.log(`SKIP: ${label}`);
  } else {
    console.log(`OK: ${label}`);
  }
}
/**
 * 1. Remove previous wrong single-row edit state.
 */
let before = text;
text = text.replace(/\s*const\s+\[recipeEditingId,\s*setRecipeEditingId\]\s*=\s*useState<string\s*\|\s*null>\(null\);\s*/g, "\n");
logReplace("remove recipeEditingId state", before, text);
/**
 * 2. Remove previous wrong single-row edit function.
 */
before = text;
text = removeFunctionBlock(text, "startEditRecipeMapping");
logReplace("remove startEditRecipeMapping function", before, text);
/**
 * 3. Remove all setRecipeEditingId calls.
 */
before = text;
text = text.replace(/\s*setRecipeEditingId\([^)]*\);\s*/g, "\n");
logReplace("remove setRecipeEditingId calls", before, text);
/**
 * 4. Remove old onEdit prop pass.
 */
before = text;
text = text.replace(/\s*onEdit=\{\(recipe\)\s*=>\s*startEditRecipeMapping\(recipe\)\}\s*/g, "\n");
logReplace("remove old onEdit prop pass", before, text);
/**
 * 5. Remove old onEdit prop from RecipeMappingContent if it exists.
 */
before = text;
text = text.replace(/\s*onEdit,\s*/g, "\n");
text = text.replace(/\s*onEdit:\s*\(recipe:\s*InventoryRecipeIngredient\)\s*=>\s*void;\s*/g, "\n");
logReplace("remove onEdit prop type/destructure", before, text);
/**
 * 6. Remove broken edit button handlers from failed patch.
 */
before = text;
text = text.replace(
  /<button\s+type="button"\s+onClick=\{\(\)\s*=>\s*menuItem\?\.id\s*&&\s*onEditMapping\(menuItem\.id\)\}[\s\S]*?<\/button>\s*/g,
  ""
);
text = text.replace(
  /<button\s+type="button"\s+onClick=\{\(\)\s*=>\s*ingredients\[0\]\s*&&\s*onEdit\(ingredients\[0\]\)\}[\s\S]*?<\/button>\s*/g,
  ""
);
logReplace("remove broken edit buttons", before, text);
/**
 * 7. Replace createRecipeMapping with safe create-only version.
 * This removes recipeEditingId update logic completely.
 */
text = replaceFunctionBlock(
  text,
  "async function createRecipeMapping()",
  `async function createRecipeMapping() {
 if (!canSaveRecipeMapping || saving) return;
 setSaving(true);
 clearMessages();
 try {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes", {
 method: "POST",
 body: JSON.stringify({
 menuItemId: recipeForm.menuItemId,
 inventoryItemId: recipeForm.inventoryItemId,
 quantity: Number(recipeForm.quantity),
 unit: recipeForm.unit,
 wastePercent: Number(recipeForm.wastePercent || 0),
 }),
 });
 setRecipeForm({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeModal(false);
 setNotice("Recipe mapping saved successfully.");
 await loadInventory();
 } catch (recipeError) {
 setError(getErrorMessage(recipeError));
 } finally {
 setSaving(false);
 }
}`
);
/**
 * 8. Restore modal text to non-broken state.
 */
before = text;
text = text.replace(
  /title=\{recipeEditingId\s*\?\s*"Edit Recipe Mapping"\s*:\s*"Add Recipe Mapping"\}/g,
  'title="Add Recipe Mapping"'
);
text = text.replace(
  /subtitle=\{recipeEditingId\s*\?\s*"Update quantity, unit or waste percent for this mapped ingredient\."\s*:\s*"Map one POS menu item with one raw inventory ingredient used per sale\."\}/g,
  'subtitle="Map one POS menu item with all raw inventory ingredients used per sale."'
);
text = text.replace(
  /saveLabel=\{recipeEditingId\s*\?\s*"Update Mapping"\s*:\s*"Save Mapping"\}/g,
  'saveLabel="Save Mapping"'
);
text = text.replace(
  /Map one POS menu item with one raw inventory ingredient used per sale\./g,
  "Map one POS menu item with all raw inventory ingredients used per sale."
);
logReplace("restore modal title/subtitle/save label", before, text);
/**
 * 9. Safety checks.
 */
const forbidden = [
  "recipeEditingId",
  "setRecipeEditingId",
  "startEditRecipeMapping",
  "onEdit={(recipe) => startEditRecipeMapping(recipe)}",
  "one raw inventory ingredient",
];
const found = forbidden.filter((item) => text.includes(item));
if (found.length > 0) {
  console.error("Still found forbidden old recipe edit code:");
  console.error(found.join("\n"));
  console.error("Backup:");
  console.error(backupPath);
  process.exit(1);
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Failed single-row recipe edit patch removed.");
console.log("Backup:");
console.log(backupPath);
