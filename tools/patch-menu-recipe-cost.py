from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add recipe/inventory minimal types after BackendMenuItem
# ------------------------------------------------------------
if "type MenuInventoryItem = {" not in text:
    marker = '''type SoftzenoMenuSection = {'''
    insert = r'''
type MenuInventoryItem = {
  id: string;
  name: string;
  costPrice?: number | string | null;
  unit?: string | null;
};
type MenuRecipeIngredient = {
  id: string;
  menuItemId: string;
  inventoryItemId: string;
  quantity: number | string;
  unit: string;
  wastePercent?: number | string | null;
  inventoryItem?: MenuInventoryItem | null;
};
'''
    if marker not in text:
        raise SystemExit("Could not find SoftzenoMenuSection marker.")
    text = text.replace(marker, insert + marker, 1)
# ------------------------------------------------------------
# 2. Add recipe API method
# ------------------------------------------------------------
if "async menuRecipes(" not in text:
    marker = '''  async menuTrashedItems(_params?: unknown) {'''
    insert = r'''  async menuRecipes(_params?: unknown) {
    return toArray<MenuRecipeIngredient>(await apiRequest<unknown>("/inventory/recipes"));
  },
'''
    if marker not in text:
        raise SystemExit("Could not find menuTrashedItems marker.")
    text = text.replace(marker, insert + marker, 1)
# ------------------------------------------------------------
# 3. Add recipe-cost helpers
# ------------------------------------------------------------
old_profit = '''function getProfit(item: SoftzenoMenuItem) {
  return item.price - item.costPrice;
}
function getMargin(item: SoftzenoMenuItem) {
  if (item.price <= 0) return 0;
  return Math.round((getProfit(item) / item.price) * 100);
}'''
new_profit = '''function getRecipeCost(menuItemId: string, recipes: MenuRecipeIngredient[]) {
  return recipes
    .filter((recipe) => recipe.menuItemId === menuItemId)
    .reduce((sum, recipe) => {
      const quantity = toApiNumber(recipe.quantity, 0);
      const wastePercent = toApiNumber(recipe.wastePercent, 0);
      const unitCost = toApiNumber(recipe.inventoryItem?.costPrice, 0);
      return sum + quantity * (1 + wastePercent / 100) * unitCost;
    }, 0);
}
function hasRecipeMapping(menuItemId: string, recipes: MenuRecipeIngredient[]) {
  return recipes.some((recipe) => recipe.menuItemId === menuItemId);
}
function getEffectiveMenuItemCost(item: SoftzenoMenuItem, recipes: MenuRecipeIngredient[]) {
  const recipeCost = getRecipeCost(item.id, recipes);
  return recipeCost > 0 ? recipeCost : 0;
}
function getProfit(item: SoftzenoMenuItem) {
  return item.price - item.costPrice;
}
function getMargin(item: SoftzenoMenuItem) {
  if (item.price <= 0) return 0;
  return Math.round((getProfit(item) / item.price) * 100);
}'''
if old_profit not in text:
    raise SystemExit("Could not find getProfit/getMargin block.")
text = text.replace(old_profit, new_profit, 1)
# ------------------------------------------------------------
# 4. Add recipes state
# ------------------------------------------------------------
old_state = '''  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);
  const [trashedItems, setTrashedItems] = useState<SoftzenoMenuItem[]>([]);'''
new_state = '''  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);
  const [trashedItems, setTrashedItems] = useState<SoftzenoMenuItem[]>([]);
  const [recipes, setRecipes] = useState<MenuRecipeIngredient[]>([]);'''
if old_state not in text:
    raise SystemExit("Could not find items/trashedItems state block.")
text = text.replace(old_state, new_state, 1)
# ------------------------------------------------------------
# 5. Load recipes with menu data
# ------------------------------------------------------------
old_load = '''      const [sectionResponse, categoryResponse, typeResponse, itemResponse, trashResponse] =
        await Promise.all([
          softzenoApi.menuSections({ includeInactive: true }),
          softzenoApi.menuCategories({ includeInactive: true }),
          softzenoApi.menuTypes({ includeInactive: true }),
          softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
          softzenoApi.menuTrashedItems({ includeDeleted: true }),
        ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setTypes(typeResponse);
      setItems(itemResponse);
      setTrashedItems(trashResponse);'''
new_load = '''      const [
        sectionResponse,
        categoryResponse,
        typeResponse,
        itemResponse,
        trashResponse,
        recipeResponse,
      ] = await Promise.all([
        softzenoApi.menuSections({ includeInactive: true }),
        softzenoApi.menuCategories({ includeInactive: true }),
        softzenoApi.menuTypes({ includeInactive: true }),
        softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
        softzenoApi.menuTrashedItems({ includeDeleted: true }),
        softzenoApi.menuRecipes(),
      ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setTypes(typeResponse);
      setItems(itemResponse);
      setTrashedItems(trashResponse);
      setRecipes(recipeResponse);'''
if old_load not in text:
    raise SystemExit("Could not find loadMenuData Promise block.")
text = text.replace(old_load, new_load, 1)
# ------------------------------------------------------------
# 6. Make active menu items use recipe cost
# ------------------------------------------------------------
old_active = '''  const activeMenuItems = useMemo(() => items.filter((i) => !i.isTrashed), [items]);'''
new_active = '''  const activeMenuItems = useMemo(
    () =>
      items
        .filter((item) => !item.isTrashed)
        .map((item) => ({
          ...item,
          costPrice: getEffectiveMenuItemCost(item, recipes),
        })),
    [items, recipes]
  );'''
if old_active not in text:
    raise SystemExit("Could not find activeMenuItems useMemo.")
text = text.replace(old_active, new_active, 1)
# ------------------------------------------------------------
# 7. Remove manual costPrice from save payload
# ------------------------------------------------------------
text = text.replace(
    '''      name: itemForm.name.trim(), price: toNumber(itemForm.price),
      costPrice: toNumber(itemForm.costPrice), vatIncluded: itemForm.vatIncluded,''',
    '''      name: itemForm.name.trim(), price: toNumber(itemForm.price),
      vatIncluded: itemForm.vatIncluded,''',
    1,
)
# ------------------------------------------------------------
# 8. Stop sending costPrice to backend create/update
# ------------------------------------------------------------
text = text.replace('        costPrice: payload.costPrice,\n', '')
# ------------------------------------------------------------
# 9. Change table cost label to recipe cost + mapping status
# ------------------------------------------------------------
old_pricing = '''                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        cost {formatMoney(item.costPrice)}
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        +{formatMoney(getProfit(item))} - {getMargin(item)}%
                      </p>'''
new_pricing = '''                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        recipe cost {formatMoney(item.costPrice)}
                      </p>
                      <p className={`mt-0.5 text-[11px] font-semibold ${
                        hasRecipeMapping(item.id, recipes)
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}>
                        {hasRecipeMapping(item.id, recipes)
                          ? `+${formatMoney(getProfit(item))} - ${getMargin(item)}%`
                          : "Recipe not mapped"}
                      </p>'''
if old_pricing not in text:
    raise SystemExit("Could not find desktop pricing block.")
text = text.replace(old_pricing, new_pricing, 1)
# ------------------------------------------------------------
# 10. Replace modal manual cost field with read-only recipe cost box
# ------------------------------------------------------------
old_modal_price = '''                  <EditorNumField label="Selling price" value={form.price} placeholder="180" allowDecimal onChange={(v) => setForm((c) => ({ ...c, price: v }))} />
                  <EditorNumField label="Cost price" value={form.costPrice} placeholder="110" allowDecimal onChange={(v) => setForm((c) => ({ ...c, costPrice: v }))} />
                  <EditorNumField label="Sort order" value={form.sortOrder} placeholder="0" onChange={(v) => setForm((c) => ({ ...c, sortOrder: v }))} />
                  <EditorField label="Ticket route" value={form.kotDestination} placeholder="Kitchen" onChange={(v) => setForm((c) => ({ ...c, kotDestination: v }))} />'''
new_modal_price = '''                  <EditorNumField label="Selling price" value={form.price} placeholder="180" allowDecimal onChange={(v) => setForm((c) => ({ ...c, price: v }))} />
                  <ReadOnlyCostBox
                    label="Recipe cost"
                    value={formatMoney(toNumber(form.costPrice))}
                    note="Auto-calculated from Recipe Mapping"
                  />
                  <EditorNumField label="Sort order" value={form.sortOrder} placeholder="0" onChange={(v) => setForm((c) => ({ ...c, sortOrder: v }))} />
                  <EditorField label="Ticket route" value={form.kotDestination} placeholder="Kitchen" onChange={(v) => setForm((c) => ({ ...c, kotDestination: v }))} />'''
if old_modal_price not in text:
    raise SystemExit("Could not find modal pricing field block.")
text = text.replace(old_modal_price, new_modal_price, 1)
# ------------------------------------------------------------
# 11. Update mobile card price labels
# ------------------------------------------------------------
text = text.replace(
    '''          { label: "Profit", val: formatMoney(getProfit(item)) },''',
    '''          { label: "Recipe Cost", val: formatMoney(item.costPrice) },
          { label: "Profit", val: hasRecipeMapping(item.id, recipes) ? formatMoney(getProfit(item)) : "Unmapped" },''',
    1,
)
text = text.replace(
    '''                onDelete={() => void handleDeleteItem(item)}
              />
            ))''',
    '''                onDelete={() => void handleDeleteItem(item)}
                hasRecipe={hasRecipeMapping(item.id, recipes)}
              />
            ))''',
    1,
)
# ------------------------------------------------------------
# 12. Add hasRecipe prop to MobileCard signature safely
# ------------------------------------------------------------
text = text.replace(
    '''function MobileCard({
  item, onEdit, onTogglePOS, onToggleStatus, onDelete,
}: {
  item: SoftzenoMenuItem;
  onEdit: () => void;
  onTogglePOS: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {''',
    '''function MobileCard({
  item, onEdit, onTogglePOS, onToggleStatus, onDelete, hasRecipe = true,
}: {
  item: SoftzenoMenuItem;
  onEdit: () => void;
  onTogglePOS: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
  hasRecipe?: boolean;
}) {''',
    1,
)
# ------------------------------------------------------------
# 13. Add ReadOnlyCostBox component before EditorField
# ------------------------------------------------------------
if "function ReadOnlyCostBox(" not in text:
    marker = '''function EditorField({'''
    component = r'''
function ReadOnlyCostBox({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
        {label}
      </span>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 dark:border-emerald-500/20 dark:bg-emerald-500/[0.08]">
        <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
          {value}
        </p>
        <p className="mt-0.5 text-[11px] font-semibold text-emerald-600/70 dark:text-emerald-200/55">
          {note}
        </p>
      </div>
    </div>
  );
}
'''
    if marker not in text:
        raise SystemExit("Could not find EditorField marker.")
    text = text.replace(marker, component + marker, 1)
path.write_text(text, encoding="utf-8")
print("Menu recipe-cost cleanup patch applied.")
