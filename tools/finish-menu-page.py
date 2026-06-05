from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add Recipe filter type + options
# ------------------------------------------------------------
if 'type RecipeFilter = "All" | "Mapped" | "Missing";' not in text:
    text = text.replace(
        '''type AvailabilityFilter =
  | "All"
  | "Available"
  | "Unavailable";''',
        '''type AvailabilityFilter =
  | "All"
  | "Available"
  | "Unavailable";
type RecipeFilter = "All" | "Mapped" | "Missing";''',
        1,
    )
if "const recipeFilters: RecipeFilter[]" not in text:
    text = text.replace(
        '''const availabilityFilters: AvailabilityFilter[] = [
  "All",
  "Available",
  "Unavailable",
];''',
        '''const availabilityFilters: AvailabilityFilter[] = [
  "All",
  "Available",
  "Unavailable",
];
const recipeFilters: RecipeFilter[] = [
  "All",
  "Mapped",
  "Missing",
];''',
        1,
    )
# ------------------------------------------------------------
# 2. Add setup helper functions
# ------------------------------------------------------------
if "function getComparableSetupEditor" not in text:
    marker = '''function canSubmitItemForm(form: ItemForm) {
  return form.name.trim().length > 0 && toNumber(form.price) > 0;
}
'''
    insert = marker + '''
function getComparableSetupEditor(editor: SetupEditor | null) {
  if (!editor) return null;
  if (editor.kind === "Section") {
    return {
      mode: editor.mode,
      kind: editor.kind,
      id: editor.id || "",
      name: editor.name.trim(),
      kotDestination: editor.kotDestination.trim(),
      sortOrder: String(toNumber(editor.sortOrder)),
      isActive: editor.isActive,
    };
  }
  if (editor.kind === "Category") {
    return {
      mode: editor.mode,
      kind: editor.kind,
      id: editor.id || "",
      sectionId: editor.sectionId,
      name: editor.name.trim(),
      sortOrder: String(toNumber(editor.sortOrder)),
      isActive: editor.isActive,
    };
  }
  return {
    mode: editor.mode,
    kind: editor.kind,
    id: editor.id || "",
    sectionId: editor.sectionId,
    categoryId: editor.categoryId,
    name: editor.name.trim(),
    sortOrder: String(toNumber(editor.sortOrder)),
    isActive: editor.isActive,
  };
}
function hasSetupEditorChanged(current: SetupEditor | null, initial: SetupEditor | null) {
  return JSON.stringify(getComparableSetupEditor(current)) !== JSON.stringify(getComparableSetupEditor(initial));
}
function getSetupValidationError(editor: SetupEditor | null) {
  if (!editor) return "No setup record selected.";
  if (!editor.name.trim()) return `${editor.kind} name is required.`;
  if (editor.kind === "Category" && !editor.sectionId) {
    return "Department is required.";
  }
  if (editor.kind === "Type" && !editor.categoryId) {
    return "Category is required.";
  }
  return "";
}
function canSubmitSetupEditor(editor: SetupEditor | null) {
  return !getSetupValidationError(editor);
}
'''
    if marker not in text:
        raise SystemExit("Could not find canSubmitItemForm block.")
    text = text.replace(marker, insert, 1)
# ------------------------------------------------------------
# 3. Add state for recipe filter and setup unsaved guard
# ------------------------------------------------------------
if 'const [selectedRecipeFilter, setSelectedRecipeFilter]' not in text:
    text = text.replace(
        '''  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityFilter>("All");
  const [searchTerm, setSearchTerm] = useState("");''',
        '''  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityFilter>("All");
  const [selectedRecipeFilter, setSelectedRecipeFilter] = useState<RecipeFilter>("All");
  const [searchTerm, setSearchTerm] = useState("");''',
        1,
    )
if 'const [setupInitialEditor, setSetupInitialEditor]' not in text:
    text = text.replace(
        '''  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);''',
        '''  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);
  const [setupInitialEditor, setSetupInitialEditor] = useState<SetupEditor | null>(null);
  const [isSetupCloseConfirmOpen, setIsSetupCloseConfirmOpen] = useState(false);''',
        1,
    )
# ------------------------------------------------------------
# 4. Add recipe missing filter logic
# ------------------------------------------------------------
if "const matchesRecipe =" not in text:
    text = text.replace(
        '''      const matchesAvailability =
        selectedAvailability === "All" ||
        item.status === selectedAvailability;
      return (
        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability
      );''',
        '''      const matchesAvailability =
        selectedAvailability === "All" ||
        item.status === selectedAvailability;
      const itemHasRecipe = hasRecipeMapping(item.id, recipes);
      const matchesRecipe =
        selectedRecipeFilter === "All" ||
        (selectedRecipeFilter === "Mapped" && itemHasRecipe) ||
        (selectedRecipeFilter === "Missing" && !itemHasRecipe);
      return (
        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability && matchesRecipe
      );''',
        1,
    )
text = text.replace(
    '''    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedTypeId, selectedVisibility,''',
    '''    activeMenuItems, recipes, searchTerm, selectedAvailability, selectedCategoryId,
    selectedRecipeFilter, selectedSectionId, selectedTypeId, selectedVisibility,''',
    1,
)
# ------------------------------------------------------------
# 5. Add recipeMissing stat
# ------------------------------------------------------------
if "const recipeMissingItems =" not in text:
    text = text.replace(
        '''    const hiddenItems = activeMenuItems.filter((i) => !i.showInPOS).length;
    const activeDepartments = activeSections.length;''',
        '''    const hiddenItems = activeMenuItems.filter((i) => !i.showInPOS).length;
    const recipeMissingItems = activeMenuItems.filter((item) => !hasRecipeMapping(item.id, recipes)).length;
    const activeDepartments = activeSections.length;''',
        1,
    )
if "recipeMissingItems," not in text:
    text = text.replace(
        '''      hiddenItems,
      activeDepartments,''',
        '''      hiddenItems,
      recipeMissingItems,
      activeDepartments,''',
        1,
    )
text = text.replace(
    '''  }, [activeCategories.length, activeMenuItems, activeSections.length, activeTypes.length]);''',
    '''  }, [activeCategories.length, activeMenuItems, activeSections.length, activeTypes.length, recipes]);''',
    1,
)
# ------------------------------------------------------------
# 6. Active filters/reset/apply metric include recipe
# ------------------------------------------------------------
text = text.replace(
    '''    selectedTypeId !== "All" || selectedVisibility !== "All" ||
    selectedAvailability !== "All" || searchTerm.trim() !== "";''',
    '''    selectedTypeId !== "All" || selectedVisibility !== "All" ||
    selectedAvailability !== "All" || selectedRecipeFilter !== "All" || searchTerm.trim() !== "";''',
    1,
)
text = text.replace(
    '''    setSelectedTypeId("All"); setSelectedVisibility("All");
    setSelectedAvailability("All"); setSearchTerm(""); setActiveMetric("total");''',
    '''    setSelectedTypeId("All"); setSelectedVisibility("All");
    setSelectedAvailability("All"); setSelectedRecipeFilter("All"); setSearchTerm(""); setActiveMetric("total");''',
    1,
)
text = text.replace(
    '''    if (metric === "total") { setSelectedAvailability("All"); setSelectedVisibility("All"); }
    if (metric === "available") { setSelectedAvailability("Available"); setSelectedVisibility("All"); }
    if (metric === "shown") { setSelectedVisibility("Shown in POS"); setSelectedAvailability("All"); }
    if (metric === "hidden") { setSelectedVisibility("Hidden from POS"); setSelectedAvailability("All"); }''',
    '''    if (metric === "total") {
      setSelectedAvailability("All");
      setSelectedVisibility("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "available") {
      setSelectedAvailability("Available");
      setSelectedVisibility("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "shown") {
      setSelectedVisibility("Shown in POS");
      setSelectedAvailability("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "hidden") {
      setSelectedVisibility("Hidden from POS");
      setSelectedAvailability("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "recipeMissing") {
      setSelectedRecipeFilter("Missing");
      setSelectedAvailability("All");
      setSelectedVisibility("All");
    }''',
    1,
)
# ------------------------------------------------------------
# 7. Setup editor open/edit functions with snapshots
# ------------------------------------------------------------
new_setup_functions = '''  function openSetupEditor(kind: "Section" | "Category" | "Type") {
    let nextEditor: SetupEditor;
    if (kind === "Section") {
      nextEditor = {
        mode: "create",
        kind,
        name: "",
        kotDestination: "",
        sortOrder: String(sections.length + 1),
        isActive: true,
      };
    } else if (kind === "Category") {
      const firstSection = activeSections[0];
      nextEditor = {
        mode: "create",
        kind,
        sectionId: firstSection?.id ?? "",
        name: "",
        sortOrder: String(categories.length + 1),
        isActive: true,
      };
    } else {
      const firstSection = activeSections[0];
      const firstCategory =
        activeCategories.find((category) => category.sectionId === firstSection?.id) ||
        activeCategories[0];
      nextEditor = {
        mode: "create",
        kind,
        sectionId: firstSection?.id ?? "",
        categoryId: firstCategory?.id ?? "",
        name: "",
        sortOrder: String(types.length + 1),
        isActive: true,
      };
    }
    setSetupEditor(nextEditor);
    setSetupInitialEditor(nextEditor);
    setIsSetupCloseConfirmOpen(false);
  }
  function openEditSetupEditor(
    record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType,
    kind: "Section" | "Category" | "Type",
  ) {
    let nextEditor: SetupEditor;
    if (kind === "Section") {
      const section = record as SoftzenoMenuSection;
      nextEditor = {
        mode: "edit",
        kind,
        id: section.id,
        name: section.name,
        kotDestination: section.kotDestination,
        sortOrder: String(section.sortOrder),
        isActive: section.isActive,
      };
    } else if (kind === "Category") {
      const category = record as SoftzenoMenuCategory;
      nextEditor = {
        mode: "edit",
        kind,
        id: category.id,
        sectionId: category.sectionId,
        name: category.name,
        sortOrder: String(category.sortOrder),
        isActive: category.isActive,
      };
    } else {
      const type = record as SoftzenoMenuType;
      nextEditor = {
        mode: "edit",
        kind,
        id: type.id,
        sectionId: type.sectionId,
        categoryId: type.categoryId,
        name: type.name,
        sortOrder: String(type.sortOrder),
        isActive: type.isActive,
      };
    }
    setSetupEditor(nextEditor);
    setSetupInitialEditor(nextEditor);
    setIsSetupCloseConfirmOpen(false);
  }
'''
pattern = r'''  function openSetupEditor\(kind: "Section" \| "Category" \| "Type"\) \{[\s\S]*?\n  \}\n\n  async function handleSaveSetup'''
text, count = re.subn(pattern, new_setup_functions + "  async function handleSaveSetup", text, count=1)
if count != 1:
    raise SystemExit("Could not replace setup open/edit functions.")
# ------------------------------------------------------------
# 8. Add setup changed/save disabled + close functions
# ------------------------------------------------------------
if "const setupEditorChanged =" not in text:
    text = text.replace(
        '''  const itemFormChanged = hasItemFormChanged(itemForm, itemInitialForm);
  const itemSaveDisabled = isSaving || !canSubmitItemForm(itemForm);''',
        '''  const itemFormChanged = hasItemFormChanged(itemForm, itemInitialForm);
  const itemSaveDisabled = isSaving || !canSubmitItemForm(itemForm);
  const setupEditorChanged = hasSetupEditorChanged(setupEditor, setupInitialEditor);
  const setupSaveDisabled = isSaving || !canSubmitSetupEditor(setupEditor);''',
        1,
    )
if "function forceCloseSetupModal" not in text:
    text = text.replace(
        '''  function discardItemEditorChanges() {
    if (isSaving) return;
    forceCloseItemEditor();
  }''',
        '''  function discardItemEditorChanges() {
    if (isSaving) return;
    forceCloseItemEditor();
  }
  function forceCloseSetupModal() {
    setSetupEditor(null);
    setSetupInitialEditor(null);
    setIsSetupCloseConfirmOpen(false);
    setIsSetupOpen(false);
  }
  function requestCloseSetupModal() {
    if (isSaving) return;
    if (setupEditor && setupEditorChanged) {
      setIsSetupCloseConfirmOpen(true);
      return;
    }
    forceCloseSetupModal();
  }
  function discardSetupEditorChanges() {
    if (isSaving) return;
    forceCloseSetupModal();
  }''',
        1,
    )
# ------------------------------------------------------------
# 9. Add setup/trash Esc handlers
# ------------------------------------------------------------
if "function handleSetupEscape" not in text:
    text = text.replace(
        '''  }, [isItemEditorOpen, isItemCloseConfirmOpen, itemFormChanged, isSaving]);
  function validateItemForm() {''',
        '''  }, [isItemEditorOpen, isItemCloseConfirmOpen, itemFormChanged, isSaving]);
  useEffect(() => {
    if (!isSetupOpen) return;
    function handleSetupEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (isSetupCloseConfirmOpen) {
        setIsSetupCloseConfirmOpen(false);
        return;
      }
      requestCloseSetupModal();
    }
    document.addEventListener("keydown", handleSetupEscape);
    return () => document.removeEventListener("keydown", handleSetupEscape);
  }, [isSetupOpen, isSetupCloseConfirmOpen, setupEditorChanged, isSaving]);
  useEffect(() => {
    if (!isTrashOpen) return;
    function handleTrashEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (!isSaving) {
        setIsTrashOpen(false);
      }
    }
    document.addEventListener("keydown", handleTrashEscape);
    return () => document.removeEventListener("keydown", handleTrashEscape);
  }, [isTrashOpen, isSaving]);
  function validateItemForm() {''',
        1,
    )
# ------------------------------------------------------------
# 10. Improve setup save validation / close after save
# ------------------------------------------------------------
text = text.replace(
    '''    if (!setupEditor) return;
    if (!setupEditor.name.trim()) { setError(`${setupEditor.kind} name is required.`); return; }
    setIsSaving(true); setError("");''',
    '''    if (!setupEditor || setupSaveDisabled) return;
    const setupValidationError = getSetupValidationError(setupEditor);
    if (setupValidationError) {
      setError(setupValidationError);
      return;
    }
    setIsSaving(true); setError("");''',
    1,
)
text = text.replace(
    '''      setSetupEditor(null);
      await loadMenuData(false);''',
    '''      setSetupEditor(null);
      setSetupInitialEditor(null);
      setIsSetupCloseConfirmOpen(false);
      await loadMenuData(false);''',
    1,
)
# ------------------------------------------------------------
# 11. Replace KPI block with clean finished block
# ------------------------------------------------------------
old_kpi = '''      <section className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <KpiCard
  label="Total Items"
  value={stats.totalItems}
  sub="in catalog"
  color="blue"
  icon={<Package className="h-5 w-5" />}
  active={activeMetric === "total"}
  onClick={() => applyMetric("total")}
/>
<KpiCard
  label="Available"
  value={stats.availableItems}
  sub="ready to sell"
  color="emerald"
  icon={<CheckCircle2 className="h-5 w-5" />}
  active={activeMetric === "available"}
  onClick={() => applyMetric("available")}
/>
<KpiCard
  label="Shown in POS"
  value={stats.shownItems}
  sub="visible to billing"
  color="amber"
  icon={<Eye className="h-5 w-5" />}
  active={activeMetric === "shown"}
  onClick={() => applyMetric("shown")}
/>
<KpiCard
  label="Hidden from POS"
  value={stats.hiddenItems}
  sub="not visible"
  color="rose"
  icon={<EyeOff className="h-5 w-5" />}
  active={activeMetric === "hidden"}
  onClick={() => applyMetric("hidden")}
/>
      </section>'''
new_kpi = '''      <section className="grid grid-cols-2 gap-2.5 xl:grid-cols-5">
        <KpiCard
          label="Total Items"
          value={stats.totalItems}
          sub="in catalog"
          color="blue"
          icon={<Package className="h-5 w-5" />}
          active={activeMetric === "total"}
          onClick={() => applyMetric("total")}
        />
        <KpiCard
          label="Available"
          value={stats.availableItems}
          sub="ready to sell"
          color="emerald"
          icon={<CheckCircle2 className="h-5 w-5" />}
          active={activeMetric === "available"}
          onClick={() => applyMetric("available")}
        />
        <KpiCard
          label="Shown in POS"
          value={stats.shownItems}
          sub="visible to billing"
          color="amber"
          icon={<Eye className="h-5 w-5" />}
          active={activeMetric === "shown"}
          onClick={() => applyMetric("shown")}
        />
        <KpiCard
          label="Hidden from POS"
          value={stats.hiddenItems}
          sub="not visible"
          color="rose"
          icon={<EyeOff className="h-5 w-5" />}
          active={activeMetric === "hidden"}
          onClick={() => applyMetric("hidden")}
        />
        <KpiCard
          label="Recipe Missing"
          value={stats.recipeMissingItems}
          sub="needs mapping"
          color="stone"
          icon={<AlertTriangle className="h-5 w-5" />}
          active={activeMetric === "recipeMissing"}
          onClick={() => applyMetric("recipeMissing")}
        />
      </section>'''
if old_kpi not in text:
    raise SystemExit("Could not find KPI block.")
text = text.replace(old_kpi, new_kpi, 1)
# ------------------------------------------------------------
# 12. Add recipe filter dropdown
# ------------------------------------------------------------
text = text.replace(
    '''<div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-3 xl:grid-cols-6">''',
    '''<div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-3 xl:grid-cols-7">''',
    1,
)
if 'label="Recipe"' not in text:
    text = text.replace(
        '''            <FilterSelect
              label="POS"
              value={selectedVisibility}
              options={visibilityFilters.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSelectedVisibility(v as VisibilityFilter)}
            />
            <FilterSelect
              label="Sort by"''',
        '''            <FilterSelect
              label="POS"
              value={selectedVisibility}
              options={visibilityFilters.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSelectedVisibility(v as VisibilityFilter)}
            />
            <FilterSelect
              label="Recipe"
              value={selectedRecipeFilter}
              options={recipeFilters.map((v) => ({
                value: v,
                label: v === "All" ? "All Recipes" : v === "Mapped" ? "Recipe Mapped" : "Recipe Missing",
              }))}
              onChange={(v) => setSelectedRecipeFilter(v as RecipeFilter)}
            />
            <FilterSelect
              label="Sort by"''',
        1,
    )
# ------------------------------------------------------------
# 13. Pass setup modal new props
# ------------------------------------------------------------
text = text.replace(
    '''          isSaving={isSaving}
          onOpenCreate={openSetupEditor}
          onOpenEdit={openEditSetupEditor}
          onSubmit={handleSaveSetup}
          onClose={() => {
            if (!isSaving) { setSetupEditor(null); setIsSetupOpen(false); }
          }}''',
    '''          isSaving={isSaving}
          saveDisabled={setupSaveDisabled}
          isCloseConfirmOpen={isSetupCloseConfirmOpen}
          onOpenCreate={openSetupEditor}
          onOpenEdit={openEditSetupEditor}
          onSubmit={handleSaveSetup}
          onClose={requestCloseSetupModal}
          onCancelCloseConfirm={() => setIsSetupCloseConfirmOpen(false)}
          onDiscardChanges={discardSetupEditorChanges}
          onSaveAndClose={(event) => void handleSaveSetup(event)}''',
    1,
)
# ------------------------------------------------------------
# 14. Update MenuSetupModal signature
# ------------------------------------------------------------
text = text.replace(
    '''function MenuSetupModal({
  tab, setTab, sections, categories, types, setupEditor, setSetupEditor,
  isSaving, onOpenCreate, onOpenEdit, onSubmit, onClose,
}: {
  tab: SetupTab; setTab: (t: SetupTab) => void;
  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[]; types: SoftzenoMenuType[];
  setupEditor: SetupEditor | null; setSetupEditor: Dispatch<SetStateAction<SetupEditor | null>>;
  isSaving: boolean;
  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {''',
    '''function MenuSetupModal({
  tab,
  setTab,
  sections,
  categories,
  types,
  setupEditor,
  setSetupEditor,
  isSaving,
  saveDisabled,
  isCloseConfirmOpen,
  onOpenCreate,
  onOpenEdit,
  onSubmit,
  onClose,
  onCancelCloseConfirm,
  onDiscardChanges,
  onSaveAndClose,
}: {
  tab: SetupTab;
  setTab: (t: SetupTab) => void;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  setupEditor: SetupEditor | null;
  setSetupEditor: Dispatch<SetStateAction<SetupEditor | null>>;
  isSaving: boolean;
  saveDisabled: boolean;
  isCloseConfirmOpen: boolean;
  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onCancelCloseConfirm: () => void;
  onDiscardChanges: () => void;
  onSaveAndClose: (event: FormEvent<HTMLFormElement>) => void;
}) {''',
    1,
)
# ------------------------------------------------------------
# 15. Update Setup cancel/save buttons and prompt
# ------------------------------------------------------------
text = text.replace(
    '''                    onClick={() => setSetupEditor(null)}
                    disabled={isSaving}''',
    '''                    onClick={onClose}
                    disabled={isSaving}''',
    1,
)
text = text.replace(
    '''                    disabled={isSaving}
                    className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white py-3 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-slate-100 disabled:opacity-50 transition-colors"''',
    '''                    disabled={saveDisabled}
                    className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:disabled:bg-white/10 dark:disabled:text-white/30"''',
    1,
)
# Insert setup unsaved prompt inside MenuSetupModal only.
start = text.find("function MenuSetupModal")
end = text.find("\nfunction SetupCard", start)
if start == -1 or end == -1:
    raise SystemExit("Could not locate MenuSetupModal segment.")
segment = text[start:end]
if "contextLabel=\"this setup record\"" not in segment:
    marker = '''      </div>
    </ModalShell>
  );
}'''
    replacement = '''      </div>
      {isCloseConfirmOpen && (
        <UnsavedChangesPrompt
          contextLabel="this setup record"
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          onSave={() => {
            const form = document.querySelector("form[data-menu-setup-form='true']");
            if (form instanceof HTMLFormElement) {
              form.requestSubmit();
            }
          }}
          onDiscard={onDiscardChanges}
          onCancel={onCancelCloseConfirm}
        />
      )}
    </ModalShell>
  );
}'''
    if marker not in segment:
        raise SystemExit("Could not find MenuSetupModal ending marker.")
    segment = segment.replace(marker, replacement, 1)
    text = text[:start] + segment + text[end:]
# Mark setup form so prompt can submit it.
text = text.replace(
    '''          <form
            onSubmit={onSubmit}
            className="min-h-0 overflow-y-auto border-t dark:border-slate-800 p-5 lg:border-l lg:border-t-0 border-slate-100"''',
    '''          <form
            data-menu-setup-form="true"
            onSubmit={onSubmit}
            className="min-h-0 overflow-y-auto border-t dark:border-slate-800 p-5 lg:border-l lg:border-t-0 border-slate-100"''',
    1,
)
# ------------------------------------------------------------
# 16. Make UnsavedChangesPrompt text reusable
# ------------------------------------------------------------
text = text.replace(
    '''function UnsavedChangesPrompt({
  isSaving,
  saveDisabled,
  onSave,
  onDiscard,
  onCancel,
}: {
  isSaving: boolean;
  saveDisabled: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {''',
    '''function UnsavedChangesPrompt({
  contextLabel = "this form",
  isSaving,
  saveDisabled,
  onSave,
  onDiscard,
  onCancel,
}: {
  contextLabel?: string;
  isSaving: boolean;
  saveDisabled: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {''',
    1,
)
text = text.replace(
    '''          You have unsaved changes in this item form. Save them, discard them, or cancel and continue editing.''',
    '''          You have unsaved changes in {contextLabel}. Save them, discard them, or cancel and continue editing.''',
    1,
)
# ------------------------------------------------------------
# 17. Safety checks
# ------------------------------------------------------------
required = [
    'type RecipeFilter = "All" | "Mapped" | "Missing";',
    "selectedRecipeFilter",
    "recipeMissingItems",
    "setupInitialEditor",
    "isSetupCloseConfirmOpen",
    "requestCloseSetupModal",
    "handleSetupEscape",
    "handleTrashEscape",
    'contextLabel="this setup record"',
    'label="Recipe"',
    'Recipe Missing',
]
missing = [item for item in required if item not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Menu page finished: setup guard, trash Esc, recipe KPI/filter, and cleanup applied.")
