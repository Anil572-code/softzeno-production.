from pathlib import Path
import re
api_path = Path(r".\app\frontend\src\services\api.ts")
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
api = api_path.read_text(encoding="utf-8", errors="replace")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add centralized menuApi to services/api.ts
# ------------------------------------------------------------
if "export const menuApi =" not in api:
    api = api.rstrip() + r'''
export const menuApi = {
  departments: () => apiRequest<unknown>("/menu/departments"),
  categories: () => apiRequest<unknown>("/menu/categories"),
  items: () => apiRequest<unknown>("/menu/items"),
  trashedItems: () => apiRequest<unknown>("/menu/items/trash"),
  recipes: () => apiRequest<unknown>("/inventory/recipes"),
  createDepartment: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateDepartment: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/departments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  createCategory: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateCategory: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  createItem: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/items", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateItem: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteItem: (id: string) =>
    apiRequest(`/menu/items/${id}`, {
      method: "DELETE",
    }),
  restoreItem: <T = unknown>(id: string) =>
    apiRequest<T>(`/menu/items/${id}/restore`, {
      method: "PATCH",
    }),
};
'''
    api_path.write_text(api + "\n", encoding="utf-8")
# ------------------------------------------------------------
# 2. Change menu page import
# ------------------------------------------------------------
menu = menu.replace(
    'import { apiRequest } from "../../services/api";',
    'import { menuApi } from "../../services/api";',
    1,
)
# ------------------------------------------------------------
# 3. Replace read endpoint calls
# ------------------------------------------------------------
menu = menu.replace(
    'toArray<BackendDepartment>(await apiRequest<unknown>("/menu/departments"))',
    'toArray<BackendDepartment>(await menuApi.departments())',
)
menu = menu.replace(
    'toArray<BackendCategory>(await apiRequest<unknown>("/menu/categories"))',
    'toArray<BackendCategory>(await menuApi.categories())',
)
menu = menu.replace(
    'apiRequest<unknown>("/menu/items")',
    'menuApi.items()',
)
menu = menu.replace(
    'apiRequest<unknown>("/menu/items/trash")',
    'menuApi.trashedItems()',
)
menu = menu.replace(
    'toArray<MenuRecipeIngredient>(await apiRequest<unknown>("/inventory/recipes"))',
    'toArray<MenuRecipeIngredient>(await menuApi.recipes())',
)
# ------------------------------------------------------------
# 4. Replace create/update/delete/restore endpoint blocks safely
# ------------------------------------------------------------
menu = re.sub(
    r'''const created = await apiRequest<BackendDepartment>\("/menu/departments", \{\s*method: "POST",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const created = await menuApi.createDepartment<BackendDepartment>(\1);''',
    menu,
    count=1,
)
menu = re.sub(
    r'''const updated = await apiRequest<BackendDepartment>\("/menu/departments/" \+ id, \{\s*method: "PATCH",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const updated = await menuApi.updateDepartment<BackendDepartment>(id, \1);''',
    menu,
    count=1,
)
menu = re.sub(
    r'''const created = await apiRequest<BackendCategory>\("/menu/categories", \{\s*method: "POST",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const created = await menuApi.createCategory<BackendCategory>(\1);''',
    menu,
    count=1,
)
menu = re.sub(
    r'''const updated = await apiRequest<BackendCategory>\(`\/menu\/categories\/\$\{id\}`, \{\s*method: "PATCH",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const updated = await menuApi.updateCategory<BackendCategory>(id, \1);''',
    menu,
    count=1,
)
menu = re.sub(
    r'''const created = await apiRequest<BackendMenuItem>\("/menu/items", \{\s*method: "POST",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const created = await menuApi.createItem<BackendMenuItem>(\1);''',
    menu,
    count=1,
)
menu = re.sub(
    r'''const updated = await apiRequest<BackendMenuItem>\(`\/menu\/items\/\$\{id\}`, \{\s*method: "PATCH",\s*body: JSON\.stringify\((\{[\s\S]*?\})\),\s*\}\);''',
    r'''const updated = await menuApi.updateItem<BackendMenuItem>(id, \1);''',
    menu,
    count=1,
)
menu = menu.replace(
    'await apiRequest(`/menu/items/${id}`, { method: "DELETE" });',
    'await menuApi.deleteItem(id);',
    1,
)
menu = re.sub(
    r'''const restored = await apiRequest<BackendMenuItem>\("/menu/items/" \+ id \+ "/restore", \{\s*method: "PATCH",\s*\}\);''',
    r'''const restored = await menuApi.restoreItem<BackendMenuItem>(id);''',
    menu,
    count=1,
)
# ------------------------------------------------------------
# 5. Guard: no apiRequest should remain in menu page
# ------------------------------------------------------------
if "apiRequest" in menu:
    raise SystemExit("apiRequest still exists in menu/page.tsx. Patch stopped so we can inspect remaining direct calls.")
menu_path.write_text(menu, encoding="utf-8")
print("Menu API calls centralized through services/api.ts menuApi.")
