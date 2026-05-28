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
  `page.tsx.fix-recipe-edit.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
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
function replaceIfFound(label, search, replacement) {
  const before = text;
  text = text.replace(search, replacement);
  if (before === text) {
    console.log(`SKIP: ${label}`);
  } else {
    console.log(`OK: ${label}`);
  }
}
/**
 * 1. Add editing state.
 */
if (!text.includes("const [recipeEditingId, setRecipeEditingId]")) {
  mustReplace(
    "add recipe editing state",
    `const [recipeModal, setRecipeModal] = useState(false);`,
    `const [recipeModal, setRecipeModal] = useState(false);
 const [recipeEditingId, setRecipeEditingId] = useState<string | null>(null);`
  );
}
/**
 * 2. Make createRecipeMapping support edit mode using PATCH.
 */
mustReplace(
  "replace recipe save API call with create/update logic",
  `await apiRequest<InventoryRecipeIngredient>("/inventory/recipes", {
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
 menuItemId: recipeForm.menuItemId,
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeModal(false);
 setNotice("Recipe mapping saved successfully.");`,
  `const recipePayload = {
 quantity: Number(recipeForm.quantity),
 unit: recipeForm.unit,
 wastePercent: Number(recipeForm.wastePercent || 0),
 };
 if (recipeEditingId) {
 await apiRequest<InventoryRecipeIngredient>(\`/inventory/recipes/\${recipeEditingId}\`, {
 method: "PATCH",
 body: JSON.stringify(recipePayload),
 });
 } else {
 await apiRequest<InventoryRecipeIngredient>("/inventory/recipes", {
 method: "POST",
 body: JSON.stringify({
 menuItemId: recipeForm.menuItemId,
 inventoryItemId: recipeForm.inventoryItemId,
 ...recipePayload,
 }),
 });
 }
 setRecipeEditingId(null);
 setRecipeForm({
 menuItemId: "",
 inventoryItemId: "",
 quantity: "",
 unit: "kg",
 wastePercent: "0",
 });
 setRecipeModal(false);
 setNotice(recipeEditingId ? "Recipe mapping updated successfully." : "Recipe mapping saved successfully.");`
);
/**
 * 3. Add edit starter function.
 */
if (!text.includes("function startEditRecipeMapping")) {
  mustReplace(
    "add startEditRecipeMapping function",
    `async function deleteRecipeMapping(id: string) {`,
    `function startEditRecipeMapping(recipe: InventoryRecipeIngredient) {
 setRecipeEditingId(recipe.id);
 setRecipeForm({
 menuItemId: recipe.menuItemId,
 inventoryItemId: recipe.inventoryItemId,
 quantity: String(recipe.quantity ?? ""),
 unit: recipe.unit || recipe.inventoryItem?.unit || "kg",
 wastePercent: String(recipe.wastePercent ?? "0"),
 });
 setRecipeModal(true);
}
async function deleteRecipeMapping(id: string) {`
  );
}
/**
 * 4. Pass edit handler into RecipeMappingContent.
 */
if (!text.includes("onEdit={(recipe) => startEditRecipeMapping(recipe)}")) {
  mustReplace(
    "pass onEdit into RecipeMappingContent",
    `onCreate={() => void createRecipeMapping()}
 onDelete={(id) => void deleteRecipeMapping(id)}
 />`,
    `onCreate={() => void createRecipeMapping()}
 onEdit={(recipe) => startEditRecipeMapping(recipe)}
 onDelete={(id) => void deleteRecipeMapping(id)}
 />`
  );
}
/**
 * 5. Add onEdit prop to RecipeMappingContent.
 */
mustReplace(
  "add onEdit to RecipeMappingContent destructuring",
  `activeKpiFilter,
 onDelete,
}: {`,
  `activeKpiFilter,
 onDelete,
 onEdit,
}: {`
);
if (!text.includes("onEdit: (recipe: InventoryRecipeIngredient) => void;")) {
  mustReplace(
    "add onEdit prop type",
    `onCreate: () => void;
 onDelete: (id: string) => void;`,
    `onCreate: () => void;
 onEdit: (recipe: InventoryRecipeIngredient) => void;
 onDelete: (id: string) => void;`
  );
}
/**
 * 6. Replace broken fake function call.
 */
mustReplace(
  "replace undefined onEditMapping call",
  `onClick={() => menuItem?.id && onEditMapping(menuItem.id)}
 disabled={!menuItem?.id}`,
  `onClick={() => ingredients[0] && onEdit(ingredients[0])}
 disabled={!ingredients[0]}`
);
/**
 * 7. Modal title/subtitle should show edit mode.
 */
replaceIfFound(
  "recipe modal dynamic title",
  `title="Add Recipe Mapping"`,
  `title={recipeEditingId ? "Edit Recipe Mapping" : "Add Recipe Mapping"}`
);
replaceIfFound(
  "recipe modal dynamic subtitle",
  `subtitle="Map one POS menu item with one raw inventory ingredient used per sale."`,
  `subtitle={recipeEditingId ? "Update quantity, unit or waste percent for this mapped ingredient." : "Map one POS menu item with one raw inventory ingredient used per sale."}`
);
/**
 * 8. Clear edit state on modal close/cancel.
 */
replaceIfFound(
  "recipe modal close clears edit state",
  `onClose={() => setRecipeModal(false)}`,
  `onClose={() => {
 setRecipeModal(false);
 setRecipeEditingId(null);
 }}`
);
replaceIfFound(
  "recipe modal cancel clears edit state",
  `onCancel={() => setRecipeModal(false)}
 onSave={() => void createRecipeMapping()}`,
  `onCancel={() => {
 setRecipeModal(false);
 setRecipeEditingId(null);
 }}
 onSave={() => void createRecipeMapping()}`
);
/**
 * 9. Save button label changes in edit mode.
 */
replaceIfFound(
  "recipe modal save label dynamic",
  `saveLabel="Save Mapping"`,
  `saveLabel={recipeEditingId ? "Update Mapping" : "Save Mapping"}`
);
/**
 * 10. Safety check.
 */
if (text.includes("onEditMapping")) {
  throw new Error("onEditMapping still exists. Patch stopped.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe edit button fixed properly.");
console.log("Backup:");
console.log(backupPath);
