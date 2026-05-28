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
  `page.tsx.fix-recipe-content-broken-tail.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const start = text.indexOf("function RecipeMappingContent(");
if (start === -1) {
  throw new Error("Cannot find function RecipeMappingContent.");
}
const cleanRecipeMappingContent = `function RecipeMappingContent({
 menuItems,
 recipes,
 section,
 search,
 activeKpiFilter,
 onCreate,
 onEditMapping,
 onDelete,
}: {
 menuItems: RecipeMenuItem[];
 recipes: InventoryRecipeIngredient[];
 items: InventoryItem[];
 section: InventorySection | "All";
 search: string;
 activeKpiFilter: InventoryKpiFilter;
 onCreate: () => void;
 onEditMapping: (menuItemId: string) => void;
 onDelete: (id: string) => void;
}) {
 const keyword = search.trim().toLowerCase();
 const mappedMenuIds = useMemo(
 () => new Set(recipes.map((recipe) => recipe.menuItemId)),
 [recipes],
 );
 const unmappedMenuItems = useMemo(() => {
 return menuItems.filter((menuItem) => {
 if (mappedMenuIds.has(menuItem.id)) return false;
 if (!keyword) return true;
 return (
 menuItem.name.toLowerCase().includes(keyword) ||
 menuItem.category?.name?.toLowerCase().includes(keyword) ||
 menuItem.department?.name?.toLowerCase().includes(keyword)
 );
 });
 }, [keyword, mappedMenuIds, menuItems]);
 const visibleRecipes = useMemo(() => {
 if (activeKpiFilter === "UNMAPPED_MENUS") return [];
 return recipes.filter((recipe) => {
 if (section !== "All" && recipe.inventoryItem?.section !== section) return false;
 return recipeMatchesSearch(recipe, keyword);
 });
 }, [activeKpiFilter, keyword, recipes, section]);
 const groupedRecipes = useMemo(() => {
 return visibleRecipes.reduce<Record<string, InventoryRecipeIngredient[]>>((acc, recipe) => {
 const key = recipe.menuItemId;
 acc[key] = [...(acc[key] || []), recipe];
 return acc;
 }, {});
 }, [visibleRecipes]);
 const mappedRows = Object.entries(groupedRecipes)
 .map(([menuItemId, ingredients]) => {
 const menuItem = ingredients[0]?.menuItem;
 const totalCost = ingredients.reduce((sum, ingredient) => {
 const quantity = toNumber(ingredient.quantity);
 const waste = toNumber(ingredient.wastePercent);
 const costPrice = toNumber(ingredient.inventoryItem?.costPrice);
 return sum + quantity * (1 + waste / 100) * costPrice;
 }, 0);
 const price = toNumber(menuItem?.price);
 const margin = price - totalCost;
 const marginPercent = price > 0 ? (margin / price) * 100 : 0;
 const linkedStockCount = new Set(ingredients.map((ingredient) => ingredient.inventoryItemId)).size;
 return {
 menuItemId,
 menuItem,
 ingredients,
 totalCost,
 price,
 margin,
 marginPercent,
 linkedStockCount,
 };
 })
 .sort((a, b) => (a.menuItem?.name || "").localeCompare(b.menuItem?.name || ""));
 if (activeKpiFilter === "UNMAPPED_MENUS") {
 if (unmappedMenuItems.length === 0) {
 return (
 <EmptyState
 title="No unmapped menu items"
 description="All visible menu items already have recipe mappings."
 icon={ChefHat}
 />
 );
 }
 return (
 <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="grid grid-cols-[minmax(280px,1.5fr)_160px_160px_130px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item</div>
 <div>Category</div>
 <div>Department</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {unmappedMenuItems.map((menuItem) => (
 <div
 key={menuItem.id}
 className="grid grid-cols-[minmax(280px,1.5fr)_160px_160px_130px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
 >
 <div className="min-w-0">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {menuItem.name}
 </p>
 <p className="mt-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
 Selling {formatMoney(menuItem.price)}
 </p>
 </div>
 <p className="truncate text-sm font-bold text-slate-600 dark:text-slate-300">
 {menuItem.category?.name || "Menu"}
 </p>
 <p className="truncate text-sm font-bold text-slate-600 dark:text-slate-300">
 {menuItem.department?.name || "Department"}
 </p>
 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onEditMapping(menuItem.id)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Map Recipe
 </button>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
 }
 if (mappedRows.length === 0) {
 return (
 <EmptyState
 title="No recipe mapping found"
 description="Click Add Mapping to connect menu items with inventory ingredients."
 icon={ChefHat}
 />
 );
 }
 return (
 <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-200/60 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none">
 <div className="grid grid-cols-[minmax(300px,1.5fr)_100px_110px_110px_125px_120px_130px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item</div>
 <div>Rows</div>
 <div>Selling</div>
 <div>Raw Cost</div>
 <div>Margin</div>
 <div>Linked Stock</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {mappedRows.map((row) => (
 <div
 key={row.menuItemId}
 className="grid grid-cols-[minmax(300px,1.5fr)_100px_110px_110px_125px_120px_130px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
 >
 <div className="min-w-0">
 <div className="flex items-center gap-2">
 <p className="truncate text-sm font-black text-slate-950 dark:text-white">
 {row.menuItem?.name || row.menuItemId}
 </p>
 <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
 Active
 </span>
 </div>
 <p className="mt-0.5 truncate text-xs font-bold text-slate-500 dark:text-slate-400">
 {row.menuItem?.category?.name || "Menu"} · {row.menuItem?.department?.name || "Department"}
 </p>
 <div className="mt-2 flex flex-wrap gap-1.5">
 {row.ingredients.slice(0, 4).map((ingredient) => (
 <span
 key={ingredient.id}
 className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-300"
 >
 {ingredient.inventoryItem?.name || "Item"} · {formatQty(ingredient.quantity)} {ingredient.unit}
 </span>
 ))}
 {row.ingredients.length > 4 ? (
 <span className="rounded-lg border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-black text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-200">
 +{row.ingredients.length - 4} more
 </span>
 ) : null}
 </div>
 </div>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.ingredients.length}
 </p>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.price ? formatMoney(row.price) : "-"}
 </p>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {formatMoney(row.totalCost)}
 </p>
 <div>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.price ? formatMoney(row.margin) : "-"}
 </p>
 <p className="mt-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 {row.price ? row.marginPercent.toFixed(1) + "%" : "-"}
 </p>
 </div>
 <p className="text-sm font-black text-slate-950 dark:text-white">
 {row.linkedStockCount}
 </p>
 <div className="flex justify-end">
 <button
 type="button"
 onClick={() => onEditMapping(row.menuItemId)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Edit
 </button>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
}
function Info({ label, value }: { label: string; value: string }) {
 return (
 <div className="rounded-xl border border-white/[0.08] bg-transparent p-3">
 <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
 {label}
 </p>
 <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
 {value}
 </p>
 </div>
 );
}
`;
text = text.slice(0, start) + cleanRecipeMappingContent;
const functionCount = (text.match(/function RecipeMappingContent\(/g) || []).length;
const brokenTailExists = /}\s*:\s*\{\s*\n\s*menuItems:\s*RecipeMenuItem\[\];[\s\S]*activeKpiFilter/.test(
 text.slice(text.indexOf("function RecipeMappingContent(") + 1000)
);
if (functionCount !== 1) {
 throw new Error("Expected exactly 1 RecipeMappingContent, found " + functionCount);
}
if (brokenTailExists) {
 throw new Error("Broken RecipeMappingContent duplicate tail still exists.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Fixed broken RecipeMappingContent duplicate tail and kept compact list view.");
console.log("Backup:");
console.log(backupPath);
