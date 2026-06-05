from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# 1. Setup tab should only be real backend setup sections.
text = text.replace(
    'type SetupTab = "Sections" | "Categories" | "Types";',
    'type SetupTab = "Sections" | "Categories";',
)
# 2. Remove fake types state and replace with derived internal compatibility only.
text = text.replace(
    '  const [types, setTypes] = useState<SoftzenoMenuType[]>([]);\n',
    '',
    1,
)
# 3. Remove selectedTypeId state.
text = text.replace(
    '  const [selectedTypeId, setSelectedTypeId] = useState("All");\n',
    '',
    1,
)
# 4. Load menu data without fake typeResponse.
old_load = '''      const [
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
new_load = '''      const [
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
      setRecipes(recipeResponse);'''
if old_load not in text:
    raise SystemExit("Could not find loadMenuData fake type block.")
text = text.replace(old_load, new_load, 1)
# 5. Replace activeTypes state/useMemo block with derived internal types.
old_active_types = '''  const activeTypes = useMemo(
    () =>
      types
        .filter((t) => t.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [types]
  );'''
new_active_types = '''  const activeTypes = useMemo(
    () => buildTypes(activeCategories),
    [activeCategories]
  );'''
if old_active_types not in text:
    raise SystemExit("Could not find activeTypes useMemo block.")
text = text.replace(old_active_types, new_active_types, 1)
# 6. Remove visibleTypesForFilter block.
text = re.sub(
    r'''  const visibleTypesForFilter = useMemo\(\s*\(\) =>\s*activeTypes\s*\.filter\(\(t\) => selectedSectionId === "All" \|\| t\.sectionId === selectedSectionId\)\s*\.filter\(\(t\) => selectedCategoryId === "All" \|\| t\.categoryId === selectedCategoryId\),\s*\[activeTypes, selectedCategoryId, selectedSectionId\]\s*\);\n\n''',
    '',
    text,
    count=1,
)
# 7. Remove type matching from filteredItems.
text = text.replace(
    '      const matchesType = selectedTypeId === "All" || item.typeId === selectedTypeId;\n',
    '',
    1,
)
text = text.replace(
    '''      return (
        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability
      );''',
    '''      return (
        matchesSearch && matchesSection && matchesCategory &&
        matchesVisibility && matchesAvailability
      );''',
    1,
)
text = text.replace(
    '''    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedTypeId, selectedVisibility,''',
    '''    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedVisibility,''',
    1,
)
# 8. Remove selectedTypeId from active filters/reset.
text = text.replace(
    '''    selectedTypeId !== "All" || selectedVisibility !== "All" ||''',
    '''    selectedVisibility !== "All" ||''',
    1,
)
text = text.replace(
    '''    setSelectedTypeId("All"); setSelectedVisibility("All");''',
    '''    setSelectedVisibility("All");''',
    1,
)
# 9. Remove reset selectedTypeId inside filter onchange blocks.
text = text.replace(
    '''                setSelectedTypeId("All");\n''',
    '',
)
text = text.replace(
    '''              onChange={(v) => { setSelectedCategoryId(v); setSelectedTypeId("All"); }}''',
    '''              onChange={(v) => setSelectedCategoryId(v)}''',
    1,
)
# 10. Simplify SetupEditor union by removing Type branch.
text = re.sub(
    r'''\n  \| \{\s*mode: "create" \| "edit";\s*kind: "Type";\s*id\?: string;\s*sectionId: string;\s*categoryId: string;\s*name: string;\s*sortOrder: string;\s*isActive: boolean;\s*\};''',
    ';',
    text,
    count=1,
)
# 11. Remove fake Type branch from openSetupEditor.
text = re.sub(
    r'''    const firstSection = activeSections\[0\];\s*const firstCategory = activeCategories\.find\(\(c\) => c\.sectionId === firstSection\?\.id\);\s*setSetupEditor\(\{ mode: "create", kind, sectionId: firstSection\?\.id \?\? "", categoryId: firstCategory\?\.id \?\? "", name: "", sortOrder: String\(types\.length \+ 1\), isActive: true \}\);\s*''',
    '',
    text,
    count=1,
)
# 12. Remove fake Type branch from openEditSetupEditor.
text = re.sub(
    r'''    const type = record as SoftzenoMenuType;\s*setSetupEditor\(\{ mode: "edit", kind, id: type\.id, sectionId: type\.sectionId, categoryId: type\.categoryId, name: type\.name, sortOrder: String\(type\.sortOrder\), isActive: type\.isActive \}\);\s*''',
    '',
    text,
    count=1,
)
# 13. Remove fake Type save branch.
text = re.sub(
    r'''      if \(setupEditor\.kind === "Type"\) \{[\s\S]*?      \}\n      setSetupEditor\(null\);''',
    '''      setSetupEditor(null);''',
    text,
    count=1,
)
# 14. Tighten function signatures that accepted Type setup.
text = text.replace(
    '  function openSetupEditor(kind: "Section" | "Category" | "Type") {',
    '  function openSetupEditor(kind: "Section" | "Category") {',
    1,
)
text = text.replace(
    '''    kind: "Section" | "Category" | "Type"
  ) {''',
    '''    kind: "Section" | "Category"
  ) {''',
    1,
)
text = text.replace(
    '''  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;''',
    '''  onOpenCreate: (kind: "Section" | "Category") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory, kind: "Section" | "Category") => void;''',
    1,
)
# 15. MenuSetupModal should not receive or use types.
text = text.replace(
    '''          types={types}
''',
    '',
    1,
)
text = text.replace(
    '''  tab, setTab, sections, categories, types, setupEditor, setSetupEditor,
''',
    '''  tab, setTab, sections, categories, setupEditor, setSetupEditor,
''',
    1,
)
text = text.replace(
    '''  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[]; types: SoftzenoMenuType[];''',
    '''  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[];''',
    1,
)
# 16. Remove editorCategories/type helpers in setup modal.
text = re.sub(
    r'''  const editorCategories =\s*setupEditor\?\.kind === "Type"\s*\? categories\.filter\(\(c\) => c\.sectionId === setupEditor\.sectionId && c\.isActive\)\s*: \[\];\s*\n\n''',
    '',
    text,
    count=1,
)
text = text.replace(
    '''  const tabKind = tab === "Sections" ? "Section" : tab === "Categories" ? "Category" : "Type";''',
    '''  const tabKind = tab === "Sections" ? "Section" : "Category";''',
    1,
)
# 17. Remove Type icon/rendering branches in setup modal.
text = text.replace(
    '''              {t === "Types" && <Settings2 className="h-4 w-4" />}
''',
    '',
)
text = re.sub(
    r'''              \{tab === "Types" &&[\s\S]*?\)\)\}''',
    '',
    text,
    count=1,
)
text = re.sub(
    r'''\n                \{setupEditor\.kind === "Type" && \([\s\S]*?\n                \)\}''',
    '',
    text,
    count=1,
)
# 18. Make setup tab list only real tabs.
text = text.replace(
    '''          {(["Sections", "Categories"] as SetupTab[]).map((t) => (''',
    '''          {(["Sections", "Categories"] as SetupTab[]).map((t) => (''',
    1,
)
# 19. Rename visible tab text from Sections to Departments.
text = text.replace(
    '''              {t}
            </button>''',
    '''              {t === "Sections" ? "Departments" : t}
            </button>''',
    1,
)
# 20. Guard against leftover Type setup usage.
leftovers = [
    'setTypes(',
    'selectedTypeId',
    'visibleTypesForFilter',
    'tab === "Types"',
    'setupEditor.kind === "Type"',
    'kind: "Type"',
    'menuTypes({ includeInactive: true })',
]
bad = [item for item in leftovers if item in text]
if bad:
    raise SystemExit("Fake Type leftovers still found: " + ", ".join(bad))
path.write_text(text, encoding="utf-8")
print("Removed fake Types UI/workflow. Internal Standard typeId remains only for compatibility.")
