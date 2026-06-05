from pathlib import Path
import re
api_path = Path(r".\app\frontend\src\services\api.ts")
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
api = api_path.read_text(encoding="utf-8", errors="replace")
text = menu_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Ensure menuApi has real type endpoints
# ------------------------------------------------------------
if "types: () =>" not in api:
    api = api.replace(
        'categories: () => apiRequest<unknown>("/menu/categories"),',
        '''categories: () => apiRequest<unknown>("/menu/categories"),
  types: () => apiRequest<unknown>("/menu/types"),''',
        1,
    )
if "createType:" not in api:
    api = api.replace(
        '''  createCategory: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateCategory: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),''',
        '''  createCategory: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateCategory: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  createType: <T = unknown>(payload: unknown) =>
    apiRequest<T>("/menu/types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateType: <T = unknown>(id: string, payload: unknown) =>
    apiRequest<T>(`/menu/types/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),''',
        1,
    )
api_path.write_text(api, encoding="utf-8")
# ------------------------------------------------------------
# 2. Add backend type shape
# ------------------------------------------------------------
if "type BackendMenuType = {" not in text:
    marker = "type BackendMenuItem = {"
    insert = '''type BackendMenuType = {
  id: string;
  categoryId?: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  category?: BackendCategory | null;
};
'''
    if marker not in text:
        raise SystemExit("Could not find BackendMenuItem marker.")
    text = text.replace(marker, insert + marker, 1)
# Add type fields to BackendMenuItem if missing
if "typeId?: string | null;" not in text:
    text = text.replace(
        "  departmentId?: string;\n",
        "  departmentId?: string;\n  typeId?: string | null;\n",
        1,
    )
if "type?: BackendMenuType | null;" not in text:
    text = text.replace(
        "  department?: BackendDepartment | null;\n",
        "  department?: BackendDepartment | null;\n  type?: BackendMenuType | null;\n",
        1,
    )
# ------------------------------------------------------------
# 3. Replace fake buildTypes with real normalizeType
# ------------------------------------------------------------
text = re.sub(
    r'''function buildTypes\(categories: SoftzenoMenuCategory\[\]\): SoftzenoMenuType\[\] \{[\s\S]*?\n\}''',
    '''function normalizeType(
  type: BackendMenuType,
  categories: SoftzenoMenuCategory[],
): SoftzenoMenuType {
  const categoryId = String(type.categoryId || type.category?.id || categories[0]?.id || "");
  const category = categories.find((entry) => entry.id === categoryId);
  return {
    id: String(type.id),
    sectionId: category?.sectionId || "",
    sectionName: category?.sectionName || "Main",
    categoryId,
    categoryName: category?.name || type.category?.name || "Category",
    name: String(type.name || "Type"),
    sortOrder: toApiNumber(type.sortOrder, 0),
    isActive: type.isActive !== false,
  };
}''',
    text,
    count=1,
)
# ------------------------------------------------------------
# 4. Update normalizeItem to use backend type
# ------------------------------------------------------------
text = text.replace(
    '''function normalizeItem(
  item: BackendMenuItem,
  departments: SoftzenoMenuSection[],
  categories: SoftzenoMenuCategory[],
): SoftzenoMenuItem {''',
    '''function normalizeItem(
  item: BackendMenuItem,
  departments: SoftzenoMenuSection[],
  categories: SoftzenoMenuCategory[],
  types: SoftzenoMenuType[] = [],
): SoftzenoMenuItem {''',
    1,
)
old_item_core = '''  const department = departments.find((entry) => entry.id === departmentId);
  const category = categories.find((entry) => entry.id === categoryId);
  return {
    id: String(item.id),
    sectionId: departmentId,
    categoryId,
    typeId: `${categoryId}__standard`,
    name: String(item.name || "Menu Item"),
    sectionName: department?.name || item.department?.name || "Kitchen",
    categoryName: category?.name || item.category?.name || "General",
    typeName: "Standard",'''
new_item_core = '''  const department = departments.find((entry) => entry.id === departmentId);
  const category = categories.find((entry) => entry.id === categoryId);
  const typeId = String(item.typeId || item.type?.id || "");
  const type = types.find((entry) => entry.id === typeId);
  return {
    id: String(item.id),
    sectionId: departmentId,
    categoryId,
    typeId,
    name: String(item.name || "Menu Item"),
    sectionName: department?.name || item.department?.name || "Kitchen",
    categoryName: category?.name || item.category?.name || "General",
    typeName: type?.name || item.type?.name || "Unassigned",'''
if old_item_core not in text:
    raise SystemExit("Could not find normalizeItem fake type block.")
text = text.replace(old_item_core, new_item_core, 1)
# ------------------------------------------------------------
# 5. Real softzenoApi.menuTypes/create/update and pass types to normalizeItem
# ------------------------------------------------------------
text = re.sub(
    r'''  async menuTypes\(_params\?: unknown\) \{[\s\S]*?  \},\n  async menuItems''',
    '''  async menuTypes(_params?: unknown) {
    if (cachedCategories.length === 0) {
      cachedCategories = await this.menuCategories();
    }
    return toArray<BackendMenuType>(await menuApi.types()).map((type) =>
      normalizeType(type, cachedCategories),
    );
  },
  async menuItems''',
    text,
    count=1,
)
text = text.replace(
    '''    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      menuApi.items(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => normalizeItem(item, sections, categories));''',
    '''    const [sections, categories, types, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      this.menuTypes(),
      menuApi.items(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) =>
      normalizeItem(item, sections, categories, types),
    );''',
    1,
)
text = text.replace(
    '''    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      menuApi.trashedItems(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => ({
      ...normalizeItem(item, sections, categories),''',
    '''    const [sections, categories, types, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      this.menuTypes(),
      menuApi.trashedItems(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => ({
      ...normalizeItem(item, sections, categories, types),''',
    1,
)
text = re.sub(
    r'''  async createMenuType\(payload: CreateMenuTypePayload\) \{[\s\S]*?  \},\n  async updateMenuType''',
    '''  async createMenuType(payload: CreateMenuTypePayload) {
    const created = await menuApi.createType<BackendMenuType>({
      categoryId: payload.categoryId,
      name: payload.name,
      sortOrder: payload.sortOrder || 0,
      isActive: payload.isActive !== false,
    });
    return normalizeType(created, cachedCategories);
  },
  async updateMenuType''',
    text,
    count=1,
)
text = re.sub(
    r'''  async updateMenuType\(id: string, payload: UpdateMenuTypePayload\) \{[\s\S]*?  \},\n  async createMenuItem''',
    '''  async updateMenuType(id: string, payload: UpdateMenuTypePayload) {
    const updated = await menuApi.updateType<BackendMenuType>(id, {
      categoryId: payload.categoryId,
      name: payload.name,
      sortOrder: payload.sortOrder,
      isActive: payload.isActive,
    });
    return normalizeType(updated, cachedCategories);
  },
  async createMenuItem''',
    text,
    count=1,
)
# Include typeId in create/update item payloads
text = text.replace(
    '''        departmentId,
        name: payload.name,''',
    '''        departmentId,
        typeId: payload.typeId || undefined,
        name: payload.name,''',
    1,
)
text = text.replace(
    '''        departmentId: payload.sectionId,
        name: payload.name,''',
    '''        departmentId: payload.sectionId,
        typeId: payload.typeId || undefined,
        name: payload.name,''',
    1,
)
# normalize returned created/updated with latest active types where available
text = text.replace(
    '''    return normalizeItem(created, cachedSections, cachedCategories);''',
    '''    const types = await this.menuTypes();
    return normalizeItem(created, cachedSections, cachedCategories, types);''',
    1,
)
text = text.replace(
    '''    return normalizeItem(updated, cachedSections, cachedCategories);''',
    '''    const types = await this.menuTypes();
    return normalizeItem(updated, cachedSections, cachedCategories, types);''',
    1,
)
text = text.replace(
    '''    return normalizeItem(restored, cachedSections, cachedCategories);''',
    '''    const types = await this.menuTypes();
    return normalizeItem(restored, cachedSections, cachedCategories, types);''',
    1,
)
# ------------------------------------------------------------
# 6. Restore Types state/load/filter/setup
# ------------------------------------------------------------
if "const [types, setTypes]" not in text:
    text = text.replace(
        "  const [categories, setCategories] = useState<SoftzenoMenuCategory[]>([]);\n",
        "  const [categories, setCategories] = useState<SoftzenoMenuCategory[]>([]);\n  const [types, setTypes] = useState<SoftzenoMenuType[]>([]);\n",
        1,
    )
if 'const [selectedTypeId, setSelectedTypeId]' not in text:
    text = text.replace(
        '  const [selectedCategoryId, setSelectedCategoryId] = useState("All");\n',
        '  const [selectedCategoryId, setSelectedCategoryId] = useState("All");\n  const [selectedTypeId, setSelectedTypeId] = useState("All");\n',
        1,
    )
text = text.replace(
    '''      const [
        sectionResponse,
        categoryResponse,
        itemResponse,
        trashResponse,
        recipeResponse,
      ] = await Promise.all([
        softzenoApi.menuSections({ includeInactive: true }),
        softzenoApi.menuCategories({ includeInactive: true }),
        softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
        softzenoApi.menuTrashedItems({ includeDeleted: true }),
        softzenoApi.menuRecipes(),
      ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setItems(itemResponse);
      setTrashedItems(trashResponse);
      setRecipes(recipeResponse);''',
    '''      const [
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
      setRecipes(recipeResponse);''',
    1,
)
text = re.sub(
    r'''  const activeTypes = useMemo\(\s*\(\) => buildTypes\(activeCategories\),\s*\[activeCategories\]\s*\);''',
    '''  const activeTypes = useMemo(
    () =>
      types
        .filter((type) => type.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [types]
  );''',
    text,
    count=1,
)
if "visibleTypesForFilter" not in text:
    text = text.replace(
        '''  const visibleCategoriesForFilter = useMemo(
    () => activeCategories,
    [activeCategories]
  );
  const filteredItems = useMemo(() => {''',
        '''  const visibleCategoriesForFilter = useMemo(
    () => activeCategories,
    [activeCategories]
  );
  const visibleTypesForFilter = useMemo(
    () =>
      activeTypes
        .filter((type) => selectedCategoryId === "All" || type.categoryId === selectedCategoryId),
    [activeTypes, selectedCategoryId]
  );
  const filteredItems = useMemo(() => {''',
        1,
    )
if "const matchesType = selectedTypeId" not in text:
    text = text.replace(
        '''      const matchesCategory =
        selectedCategoryId === "All" || item.categoryId === selectedCategoryId;
      const matchesVisibility =''',
        '''      const matchesCategory =
        selectedCategoryId === "All" || item.categoryId === selectedCategoryId;
      const matchesType = selectedTypeId === "All" || item.typeId === selectedTypeId;
      const matchesVisibility =''',
        1,
    )
text = text.replace(
    '''        matchesSearch && matchesSection && matchesCategory &&
        matchesVisibility && matchesAvailability''',
    '''        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability''',
    1,
)
text = text.replace(
    '''    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedVisibility,''',
    '''    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedTypeId, selectedVisibility,''',
    1,
)
text = text.replace(
    '''    selectedVisibility !== "All" ||
    selectedAvailability !== "All" || searchTerm.trim() !== "";''',
    '''    selectedTypeId !== "All" || selectedVisibility !== "All" ||
    selectedAvailability !== "All" || searchTerm.trim() !== "";''',
    1,
)
text = text.replace(
    '''    setSelectedSectionId("All"); setSelectedCategoryId("All");
    setSelectedVisibility("All");''',
    '''    setSelectedSectionId("All"); setSelectedCategoryId("All");
    setSelectedTypeId("All"); setSelectedVisibility("All");''',
    1,
)
text = text.replace(
    '''                setSelectedCategoryId("All");
              }}''',
    '''                setSelectedCategoryId("All");
                setSelectedTypeId("All");
              }}''',
    1,
)
text = text.replace(
    '''              onChange={(v) => setSelectedCategoryId(v)}
            />''',
    '''              onChange={(v) => {
                setSelectedCategoryId(v);
                setSelectedTypeId("All");
              }}
            />
            <FilterSelect
              label="Type"
              value={selectedTypeId}
              options={[
                { value: "All", label: "All Types" },
                ...visibleTypesForFilter.map((type) => ({ value: type.id, label: type.name })),
              ]}
              onChange={(v) => setSelectedTypeId(v)}
            />''',
    1,
)
# Financial strip add active types count
text = text.replace(
    '''    const activeCategoriesCount = activeCategories.length;''',
    '''    const activeCategoriesCount = activeCategories.length;
    const activeTypesCount = activeTypes.length;''',
    1,
)
text = text.replace(
    '''      activeCategoriesCount,
      averagePrice,''',
    '''      activeCategoriesCount,
      activeTypesCount,
      averagePrice,''',
    1,
)
text = text.replace(
    '''  }, [activeCategories.length, activeMenuItems, activeSections.length]);''',
    '''  }, [activeCategories.length, activeMenuItems, activeSections.length, activeTypes.length]);''',
    1,
)
text = text.replace(
    '''          { label: "Categories", value: `${stats.activeCategoriesCount} active` },
          { label: "Average Price", value: formatMoney(stats.averagePrice) },''',
    '''          { label: "Categories", value: `${stats.activeCategoriesCount} active` },
          { label: "Types", value: `${stats.activeTypesCount} active` },
          { label: "Average Price", value: formatMoney(stats.averagePrice) },''',
    1,
)
text = text.replace(
    '''      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">''',
    '''      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">''',
    1,
)
# ------------------------------------------------------------
# 7. Restore SetupEditor Type branch and setup handlers
# ------------------------------------------------------------
text = text.replace(
    '''type SetupTab = "Sections" | "Categories";''',
    '''type SetupTab = "Sections" | "Categories" | "Types";''',
    1,
)
if 'kind: "Type";' not in text:
    text = text.replace(
        '''    };''',
        '''    }
  | {
      mode: "create" | "edit";
      kind: "Type";
      id?: string;
      sectionId: string;
      categoryId: string;
      name: string;
      sortOrder: string;
      isActive: boolean;
    };''',
        1,
    )
text = text.replace(
    '''  function openSetupEditor(kind: "Section" | "Category") {''',
    '''  function openSetupEditor(kind: "Section" | "Category" | "Type") {''',
    1,
)
text = text.replace(
    '''    if (kind === "Category") {
      const firstSection = activeSections[0];
      setSetupEditor({ mode: "create", kind, sectionId: firstSection?.id ?? "", name: "", sortOrder: String(categories.length + 1), isActive: true });
      return;
    }
}''',
    '''    if (kind === "Category") {
      const firstSection = activeSections[0];
      setSetupEditor({ mode: "create", kind, sectionId: firstSection?.id ?? "", name: "", sortOrder: String(categories.length + 1), isActive: true });
      return;
    }
    const firstSection = activeSections[0];
    const firstCategory = activeCategories.find((category) => category.sectionId === firstSection?.id) || activeCategories[0];
    setSetupEditor({
      mode: "create",
      kind,
      sectionId: firstSection?.id ?? "",
      categoryId: firstCategory?.id ?? "",
      name: "",
      sortOrder: String(types.length + 1),
      isActive: true,
    });
  }''',
    1,
)
text = text.replace(
    '''    kind: "Section" | "Category"
  ) {''',
    '''    kind: "Section" | "Category" | "Type"
  ) {''',
    1,
)
text = text.replace(
    '''    if (kind === "Category") {
      const category = record as SoftzenoMenuCategory;
      setSetupEditor({ mode: "edit", kind, id: category.id, sectionId: category.sectionId, name: category.name, sortOrder: String(category.sortOrder), isActive: category.isActive });
      return;
    }
}''',
    '''    if (kind === "Category") {
      const category = record as SoftzenoMenuCategory;
      setSetupEditor({ mode: "edit", kind, id: category.id, sectionId: category.sectionId, name: category.name, sortOrder: String(category.sortOrder), isActive: category.isActive });
      return;
    }
    const type = record as SoftzenoMenuType;
    setSetupEditor({
      mode: "edit",
      kind,
      id: type.id,
      sectionId: type.sectionId,
      categoryId: type.categoryId,
      name: type.name,
      sortOrder: String(type.sortOrder),
      isActive: type.isActive,
    });
  }''',
    1,
)
if 'if (setupEditor.kind === "Type")' not in text:
    text = text.replace(
        '''      setSetupEditor(null);
      await loadMenuData(false);''',
        '''      if (setupEditor.kind === "Type") {
        if (!setupEditor.categoryId) { setError("Category is required."); setIsSaving(false); return; }
        const payload: CreateMenuTypePayload | UpdateMenuTypePayload = {
          sectionId: setupEditor.sectionId,
          categoryId: setupEditor.categoryId,
          name: setupEditor.name.trim(),
          sortOrder: toNumber(setupEditor.sortOrder),
          isActive: setupEditor.isActive,
        };
        if (setupEditor.mode === "edit" && setupEditor.id) {
          const updated = await softzenoApi.updateMenuType(setupEditor.id, payload);
          setTypes((current) => current.map((type) => (type.id === updated.id ? updated : type)));
          showNotice(`Type "${updated.name}" updated.`);
        } else {
          const created = await softzenoApi.createMenuType(payload as CreateMenuTypePayload);
          setTypes((current) => [...current, created]);
          showNotice(`Type "${created.name}" created.`);
        }
      }
      setSetupEditor(null);
      await loadMenuData(false);''',
        1,
    )
# pass types to setup modal
text = text.replace(
    '''          categories={categories}
          setupEditor={setupEditor}''',
    '''          categories={categories}
          types={types}
          setupEditor={setupEditor}''',
    1,
)
# ------------------------------------------------------------
# 8. Item editor restore type field and payload
# ------------------------------------------------------------
text = text.replace(
    '''      typeId: firstType?.id ?? "",''',
    '''      typeId: firstType?.id ?? "",''',
    1,
)
if "if (!itemForm.typeId)" not in text:
    text = text.replace(
        '''    if (!itemForm.categoryId) return "Category is required.";''',
        '''    if (!itemForm.categoryId) return "Category is required.";
    if (!itemForm.typeId) return "Type is required.";''',
        1,
    )
# Add Type dropdown after Category dropdown in ItemEditorModal if not present
if 'label="Type"' not in text[text.find("function ItemEditorModal"):text.find("Pricing & Routing")]:
    text = text.replace(
        '''                  <FilterSelect
                    label="Category"
                    value={form.categoryId}
                    options={visibleCategories.map((c) => ({ value: c.id, label: c.name }))}
                    onChange={handleCategoryChange}
                  />
                  <FilterSelect
                    label="Status"''',
        '''                  <FilterSelect
                    label="Category"
                    value={form.categoryId}
                    options={visibleCategories.map((c) => ({ value: c.id, label: c.name }))}
                    onChange={handleCategoryChange}
                  />
                  <FilterSelect
                    label="Type"
                    value={form.typeId}
                    options={visibleTypes.map((type) => ({ value: type.id, label: type.name }))}
                    onChange={(v) => setForm((current) => ({ ...current, typeId: v }))}
                  />
                  <FilterSelect
                    label="Status"''',
        1,
    )
# Show type name in grouping
text = text.replace(
    '''                        {item.categoryName}
                      </p>''',
    '''                        {item.categoryName} • {item.typeName}
                      </p>''',
    1,
)
text = text.replace(
    '''            {item.sectionName} - {item.categoryName}''',
    '''            {item.sectionName} - {item.categoryName} - {item.typeName}''',
    1,
)
# ------------------------------------------------------------
# 9. MenuSetupModal restore types UI
# ------------------------------------------------------------
text = text.replace(
    '''function MenuSetupModal({
  tab, setTab, sections, categories, setupEditor, setSetupEditor,''',
    '''function MenuSetupModal({
  tab, setTab, sections, categories, types, setupEditor, setSetupEditor,''',
    1,
)
text = text.replace(
    '''  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[];
  setupEditor: SetupEditor | null;''',
    '''  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[]; types: SoftzenoMenuType[];
  setupEditor: SetupEditor | null;''',
    1,
)
text = text.replace(
    '''  onOpenCreate: (kind: "Section" | "Category") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory, kind: "Section" | "Category") => void;''',
    '''  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;''',
    1,
)
if "editorCategories" not in text[text.find("function MenuSetupModal"):text.find("return (", text.find("function MenuSetupModal"))]:
    text = text.replace(
        '''  const activeSections = sections.filter((s) => s.isActive);
  const tabKind = tab === "Sections" ? "Section" : "Category";''',
        '''  const activeSections = sections.filter((s) => s.isActive);
  const editorCategories =
    setupEditor?.kind === "Type"
      ? categories.filter((category) => category.isActive)
      : [];
  const tabKind = tab === "Sections" ? "Section" : tab === "Categories" ? "Category" : "Type";''',
        1,
    )
text = text.replace(
    '''            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Departments & Categories
            </h2>''',
    '''            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Departments, Categories & Types
            </h2>''',
    1,
)
text = text.replace(
    '''          {(["Sections", "Categories"] as SetupTab[]).map((t) => (''',
    '''          {(["Sections", "Categories", "Types"] as SetupTab[]).map((t) => (''',
    1,
)
text = text.replace(
    '''              {t === "Categories" && <Boxes className="h-4 w-4" />}
              {t === "Sections" ? "Departments" : t}''',
    '''              {t === "Categories" && <Boxes className="h-4 w-4" />}
              {t === "Types" && <Settings2 className="h-4 w-4" />}
              {t === "Sections" ? "Departments" : t}''',
    1,
)
text = text.replace(
    '''                Add {tabKind === "Section" ? "Department" : tabKind}''',
    '''                Add {tabKind === "Section" ? "Department" : tabKind}''',
    1,
)
if 'tab === "Types"' not in text[text.find("function MenuSetupModal"):text.find("Right: editor")]:
    text = text.replace(
        '''              {tab === "Categories" &&
                categories.map((c) => (
                  <SetupCard
                    key={c.id} title={c.name}
                    subtitle={`Global category - Sort ${c.sortOrder}`}
                    active={c.isActive} icon={<Boxes className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(c, "Category")}
                  />
                ))}
            </div>''',
        '''              {tab === "Categories" &&
                categories.map((c) => (
                  <SetupCard
                    key={c.id} title={c.name}
                    subtitle={`Global category - Sort ${c.sortOrder}`}
                    active={c.isActive} icon={<Boxes className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(c, "Category")}
                  />
                ))}
              {tab === "Types" &&
                types.map((type) => (
                  <SetupCard
                    key={type.id}
                    title={type.name}
                    subtitle={`${type.categoryName || "Category"} - Sort ${type.sortOrder}`}
                    active={type.isActive}
                    icon={<Settings2 className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(type, "Type")}
                  />
                ))}
            </div>''',
        1,
    )
if 'setupEditor.kind === "Type"' not in text[text.find("function MenuSetupModal"):text.find("ToggleCard", text.find("function MenuSetupModal"))]:
    text = text.replace(
        '''                {setupEditor.kind === "Category" && (
                  <>
                    <FilterSelect
                      label="Department"
                      value={setupEditor.sectionId}
                      options={activeSections.map((s) => ({ value: s.id, label: s.name }))}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sectionId: v } : c)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sortOrder: v } : c)}
                    />
                  </>
                )}''',
        '''                {setupEditor.kind === "Category" && (
                  <>
                    <FilterSelect
                      label="Department"
                      value={setupEditor.sectionId}
                      options={activeSections.map((s) => ({ value: s.id, label: s.name }))}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sectionId: v } : c)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sortOrder: v } : c)}
                    />
                  </>
                )}
                {setupEditor.kind === "Type" && (
                  <>
                    <FilterSelect
                      label="Department"
                      value={setupEditor.sectionId}
                      options={activeSections.map((section) => ({ value: section.id, label: section.name }))}
                      onChange={(v) => {
                        const nextCategory = categories.find((category) => category.isActive);
                        setSetupEditor((current) =>
                          current?.kind === "Type"
                            ? { ...current, sectionId: v, categoryId: nextCategory?.id ?? "" }
                            : current,
                        );
                      }}
                    />
                    <FilterSelect
                      label="Category"
                      value={setupEditor.categoryId}
                      options={editorCategories.map((category) => ({ value: category.id, label: category.name }))}
                      onChange={(v) => setSetupEditor((current) => current?.kind === "Type" ? { ...current, categoryId: v } : current)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((current) => current?.kind === "Type" ? { ...current, sortOrder: v } : current)}
                    />
                  </>
                )}''',
        1,
    )
# ------------------------------------------------------------
# 10. Final guards
# ------------------------------------------------------------
bad = []
for marker in ["buildTypes(", 'name: "Standard"', 'typeName: "Standard"']:
    if marker in text:
        bad.append(marker)
if bad:
    raise SystemExit("Fake type leftovers still found: " + ", ".join(bad))
menu_path.write_text(text, encoding="utf-8")
print("Frontend Menu restored to real backend Types.")
