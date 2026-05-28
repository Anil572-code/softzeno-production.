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
  `page.tsx.recipe-list-view.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
function replaceFunctionBlock(functionName, replacement) {
  const start = text.indexOf(`function ${functionName}(`);
  if (start === -1) {
    throw new Error(`Cannot find function ${functionName}`);
  }
  const openBrace = text.indexOf("{", start);
  if (openBrace === -1) {
    throw new Error(`Cannot find opening brace for ${functionName}`);
  }
  let depth = 0;
  let end = openBrace;
  for (; end < text.length; end++) {
    const char = text[end];
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (depth === 0) {
      end++;
      break;
    }
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
replaceFunctionBlock(
  "RecipeMappingContent",
  `function RecipeMappingContent({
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
 const data = recipes.filter((recipe) => {
 if (section !== "All" && recipe.inventoryItem?.section !== section) return false;
 return recipeMatchesSearch(recipe, keyword);
 });
 if (activeKpiFilter === "UNMAPPED_MENUS") return [];
 return data;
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
 <div className="grid grid-cols-[minmax(280px,1.4fr)_180px_180px_130px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item</div>
 <div>Category</div>
 <div>Department</div>
 <div className="text-right">Action</div>
 </div>
 <div className="divide-y divide-slate-200 dark:divide-white/[0.07]">
 {unmappedMenuItems.map((menuItem) => (
 <div
 key={menuItem.id}
 className="grid grid-cols-[minmax(280px,1.4fr)_180px_180px_130px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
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
 <div className="grid grid-cols-[minmax(260px,1.2fr)_110px_110px_110px_110px_120px_160px] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-slate-400">
 <div>Menu Item</div>
 <div>Ingredients</div>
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
 className="grid grid-cols-[minmax(260px,1.2fr)_110px_110px_110px_110px_120px_160px] items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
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
 <div className="flex items-center justify-end gap-2">
 <button
 type="button"
 onClick={() => onEditMapping(row.menuItemId)}
 className="inline-flex h-9 items-center justify-center rounded-xl border border-violet-300 bg-violet-600 px-3 text-xs font-black text-white transition hover:bg-violet-700 dark:border-violet-400/20 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/22"
 >
 Edit
 </button>
 <div className="group relative">
 <button
 type="button"
 className="inline-flex h-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-black text-rose-600 transition hover:bg-rose-100 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/15"
 >
 Delete
 </button>
 <div className="pointer-events-none absolute right-0 top-[calc(100%+8px)] z-50 hidden w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-950/10 group-hover:block group-hover:pointer-events-auto dark:border-white/[0.08] dark:bg-[#12131b] dark:shadow-black/40">
 <p className="px-2 py-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
 Delete individual ingredient rows:
 </p>
 <div className="mt-1 max-h-44 overflow-y-auto">
 {row.ingredients.map((ingredient) => (
 <button
 key={ingredient.id}
 type="button"
 onClick={() => onDelete(ingredient.id)}
 className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-xs font-bold text-slate-700 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-rose-500/10 dark:hover:text-rose-200"
 >
 <span className="truncate">
 {ingredient.inventoryItem?.name || "Item"}
 </span>
 <Trash2 className="h-3.5 w-3.5 shrink-0" />
 </button>
 ))}
 </div>
 </div>
 </div>
 </div>
 </div>
 ))}
 </div>
 </div>
 );
}`
);
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe mapping cards replaced with compact list/table view.");
console.log("Backup:");
console.log(backupPath);
