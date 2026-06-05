from pathlib import Path
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add dirty-check helper after buildItemForm
# ------------------------------------------------------------
if "function getComparableItemForm" not in text:
    marker = '''function buildItemForm(item?: SoftzenoMenuItem): ItemForm {
  if (!item) return emptyItemForm;
  return {
    id: item.id,
    name: item.name,
    sectionId: item.sectionId,
    categoryId: item.categoryId,
    typeId: item.typeId,
    price: String(item.price),
    costPrice: String(item.costPrice),
    stock: item.stock === null ? "" : String(item.stock),
    lowStockLimit: item.lowStockLimit === null ? "" : String(item.lowStockLimit),
    status: item.status,
    showInPOS: item.showInPOS,
    vatIncluded: item.vatIncluded,
    kotDestination: item.kotDestination,
    description: item.description,
    imageUrl: item.imageUrl ?? "",
    sortOrder: String(item.sortOrder),
  };
}
'''
    insert = marker + '''
function getComparableItemForm(form: ItemForm) {
  return {
    id: form.id || "",
    name: form.name.trim(),
    sectionId: form.sectionId,
    categoryId: form.categoryId,
    typeId: form.typeId,
    price: String(toNumber(form.price)),
    costPrice: String(toNumber(form.costPrice)),
    stock: form.stock.trim(),
    lowStockLimit: form.lowStockLimit.trim(),
    status: form.status,
    showInPOS: form.showInPOS,
    vatIncluded: form.vatIncluded,
    kotDestination: form.kotDestination.trim(),
    description: form.description.trim(),
    imageUrl: form.imageUrl.trim(),
    sortOrder: String(toNumber(form.sortOrder)),
  };
}
function hasItemFormChanged(current: ItemForm, initial: ItemForm) {
  return (
    JSON.stringify(getComparableItemForm(current)) !==
    JSON.stringify(getComparableItemForm(initial))
  );
}
function canSubmitItemForm(form: ItemForm) {
  return form.name.trim().length > 0 && toNumber(form.price) > 0;
}
'''
    if marker not in text:
        raise SystemExit("Could not find buildItemForm block.")
    text = text.replace(marker, insert, 1)
# ------------------------------------------------------------
# 2. Add initial snapshot + close confirm state
# ------------------------------------------------------------
if "const [itemInitialForm, setItemInitialForm]" not in text:
    text = text.replace(
        '''  const [selectedItem, setSelectedItem] = useState<SoftzenoMenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItemForm);
''',
        '''  const [selectedItem, setSelectedItem] = useState<SoftzenoMenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItemForm);
  const [itemInitialForm, setItemInitialForm] = useState<ItemForm>(emptyItemForm);
  const [isItemCloseConfirmOpen, setIsItemCloseConfirmOpen] = useState(false);
''',
        1,
    )
# ------------------------------------------------------------
# 3. Update open add/edit to store snapshot
# ------------------------------------------------------------
text = text.replace(
    '''    setSelectedItem(null);
    setItemForm({
      ...emptyItemForm,
      sectionId: firstSection?.id ?? "",
      categoryId: firstCategory?.id ?? "",
      typeId: firstType?.id ?? "",
      kotDestination: firstSection?.kotDestination ?? "",
    });
    setIsItemEditorOpen(true);''',
    '''    const nextForm = {
      ...emptyItemForm,
      sectionId: firstSection?.id ?? "",
      categoryId: firstCategory?.id ?? "",
      typeId: firstType?.id ?? "",
      kotDestination: firstSection?.kotDestination ?? "",
    };
    setSelectedItem(null);
    setItemForm(nextForm);
    setItemInitialForm(nextForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(true);''',
    1,
)
text = text.replace(
    '''    setSelectedItem(item);
    setItemForm(buildItemForm(item));
    setIsItemEditorOpen(true);''',
    '''    const nextForm = buildItemForm(item);
    setSelectedItem(item);
    setItemForm(nextForm);
    setItemInitialForm(nextForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(true);''',
    1,
)
# ------------------------------------------------------------
# 4. Replace closeItemEditor with guarded close functions
# ------------------------------------------------------------
old_close = '''  function closeItemEditor() {
    if (isSaving) return;
    setSelectedItem(null);
    setItemForm(emptyItemForm);
    setIsItemEditorOpen(false);
  }
'''
new_close = '''  const itemFormChanged = hasItemFormChanged(itemForm, itemInitialForm);
  const itemSaveDisabled = isSaving || !canSubmitItemForm(itemForm);
  function forceCloseItemEditor() {
    setSelectedItem(null);
    setItemForm(emptyItemForm);
    setItemInitialForm(emptyItemForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(false);
  }
  function requestCloseItemEditor() {
    if (isSaving) return;
    if (itemFormChanged) {
      setIsItemCloseConfirmOpen(true);
      return;
    }
    forceCloseItemEditor();
  }
  function discardItemEditorChanges() {
    if (isSaving) return;
    forceCloseItemEditor();
  }
'''
if old_close not in text:
    raise SystemExit("Could not find closeItemEditor function.")
text = text.replace(old_close, new_close, 1)
# ------------------------------------------------------------
# 5. Add Escape key handling for item modal + reminder popup
# ------------------------------------------------------------
if "function handleItemEditorEscape" not in text:
    marker = '''  function validateItemForm() {'''
    insert = '''  useEffect(() => {
    if (!isItemEditorOpen) return;
    function handleItemEditorEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (isItemCloseConfirmOpen) {
        setIsItemCloseConfirmOpen(false);
        return;
      }
      requestCloseItemEditor();
    }
    document.addEventListener("keydown", handleItemEditorEscape);
    return () => document.removeEventListener("keydown", handleItemEditorEscape);
  }, [isItemEditorOpen, isItemCloseConfirmOpen, itemFormChanged, isSaving]);
'''
    if marker not in text:
        raise SystemExit("Could not find validateItemForm marker.")
    text = text.replace(marker, insert + marker, 1)
# ------------------------------------------------------------
# 6. Add reusable save function and update submit handler
# ------------------------------------------------------------
old_handle_save = '''  async function handleSaveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateItemForm();
    if (validationError) { setError(validationError); return; }
    setIsSaving(true); setError("");
    const payload: CreateMenuItemPayload | UpdateMenuItemPayload = {
      sectionId: itemForm.sectionId, categoryId: itemForm.categoryId, typeId: itemForm.typeId,
      name: itemForm.name.trim(), price: toNumber(itemForm.price),
      vatIncluded: itemForm.vatIncluded,
      kotDestination: itemForm.kotDestination.trim(), status: itemForm.status,
      showInPOS: itemForm.showInPOS,
      description: itemForm.description.trim(),
      imageUrl: itemForm.imageUrl.trim() || undefined,
      sortOrder: toNumber(itemForm.sortOrder),
    };
    try {
      if (selectedItem) {
        const updated = await softzenoApi.updateMenuItem(selectedItem.id, payload as UpdateMenuItemPayload);
        setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        showNotice(`"${updated.name}" updated.`);
      } else {
        const created = await softzenoApi.createMenuItem(payload as CreateMenuItemPayload);
        setItems((current) => [created, ...current]);
        showNotice(`"${created.name}" added to catalog.`);
      }
      closeItemEditor();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save item.");
    } finally {
      setIsSaving(false);
    }
  }
'''
new_handle_save = '''  async function saveCurrentItemForm() {
    const validationError = validateItemForm();
    if (validationError) {
      setError(validationError);
      return false;
    }
    setIsSaving(true);
    setError("");
    const payload: CreateMenuItemPayload | UpdateMenuItemPayload = {
      sectionId: itemForm.sectionId,
      categoryId: itemForm.categoryId,
      typeId: itemForm.typeId,
      name: itemForm.name.trim(),
      price: toNumber(itemForm.price),
      vatIncluded: itemForm.vatIncluded,
      kotDestination: itemForm.kotDestination.trim(),
      status: itemForm.status,
      showInPOS: itemForm.showInPOS,
      description: itemForm.description.trim(),
      imageUrl: itemForm.imageUrl.trim() || undefined,
      sortOrder: toNumber(itemForm.sortOrder),
    };
    try {
      if (selectedItem) {
        const updated = await softzenoApi.updateMenuItem(
          selectedItem.id,
          payload as UpdateMenuItemPayload,
        );
        setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        showNotice(`"${cleanDisplayText(updated.name)}" updated.`);
      } else {
        const created = await softzenoApi.createMenuItem(payload as CreateMenuItemPayload);
        setItems((current) => [created, ...current]);
        showNotice(`"${cleanDisplayText(created.name)}" added to catalog.`);
      }
      forceCloseItemEditor();
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save item.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }
  async function handleSaveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (itemSaveDisabled) return;
    await saveCurrentItemForm();
  }
  async function saveAndCloseItemEditor() {
    if (itemSaveDisabled) return;
    await saveCurrentItemForm();
  }
'''
if old_handle_save not in text:
    raise SystemExit("Could not find handleSaveItem block.")
text = text.replace(old_handle_save, new_handle_save, 1)
# ------------------------------------------------------------
# 7. Pass new props into ItemEditorModal
# ------------------------------------------------------------
text = text.replace(
    '''          isSaving={isSaving}
          onSubmit={handleSaveItem}
          onClose={closeItemEditor}
        />''',
    '''          isSaving={isSaving}
          saveDisabled={itemSaveDisabled}
          isCloseConfirmOpen={isItemCloseConfirmOpen}
          onSubmit={handleSaveItem}
          onClose={requestCloseItemEditor}
          onCancelCloseConfirm={() => setIsItemCloseConfirmOpen(false)}
          onDiscardChanges={discardItemEditorChanges}
          onSaveAndClose={() => void saveAndCloseItemEditor()}
        />''',
    1,
)
# ------------------------------------------------------------
# 8. Update ItemEditorModal signature/types
# ------------------------------------------------------------
text = text.replace(
    '''function ItemEditorModal({
  form, setForm, selectedItem, sections, categories, types, isSaving, onSubmit, onClose,
}: {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  selectedItem: SoftzenoMenuItem | null;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  isSaving: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {''',
    '''function ItemEditorModal({
  form,
  setForm,
  selectedItem,
  sections,
  categories,
  types,
  isSaving,
  saveDisabled,
  isCloseConfirmOpen,
  onSubmit,
  onClose,
  onCancelCloseConfirm,
  onDiscardChanges,
  onSaveAndClose,
}: {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  selectedItem: SoftzenoMenuItem | null;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  isSaving: boolean;
  saveDisabled: boolean;
  isCloseConfirmOpen: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onCancelCloseConfirm: () => void;
  onDiscardChanges: () => void;
  onSaveAndClose: () => void;
}) {''',
    1,
)
# ------------------------------------------------------------
# 9. Give form ID for future-safe submit targeting
# ------------------------------------------------------------
text = text.replace(
    '''      <form
        onSubmit={onSubmit}
        className="flex max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl shadow-black/20"
      >''',
    '''      <form
        id="menu-item-editor-form"
        onSubmit={onSubmit}
        className="flex max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl shadow-black/20"
      >''',
    1,
)
# ------------------------------------------------------------
# 10. Disable footer save button when name/price missing
# ------------------------------------------------------------
text = text.replace(
    '''          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white py-3 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-slate-100 disabled:opacity-50 transition-colors"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {selectedItem ? "Save Changes" : "Add to Catalog"}
          </button>''',
    '''          <button
            type="submit"
            disabled={saveDisabled}
            className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:disabled:bg-white/10 dark:disabled:text-white/30"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {selectedItem ? "Save Changes" : "Add to Catalog"}
          </button>''',
    1,
)
# ------------------------------------------------------------
# 11. Render unsaved changes confirmation popup inside ItemEditorModal
# ------------------------------------------------------------
if "isCloseConfirmOpen &&" not in text:
    text = text.replace(
        '''      </form>
    </ModalShell>
  );
}''',
        '''      </form>
      {isCloseConfirmOpen && (
        <UnsavedChangesPrompt
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          onSave={onSaveAndClose}
          onDiscard={onDiscardChanges}
          onCancel={onCancelCloseConfirm}
        />
      )}
    </ModalShell>
  );
}''',
        1,
    )
# ------------------------------------------------------------
# 12. Add UnsavedChangesPrompt component after ItemEditorModal
# ------------------------------------------------------------
if "function UnsavedChangesPrompt" not in text:
    marker = '''function MenuTrashModal({
'''
    component = '''function UnsavedChangesPrompt({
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
}) {
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel closing"
        onClick={onCancel}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-black/25 dark:border-white/[0.08] dark:bg-[#0b1020]">
        <p className="text-[11px] font-black uppercase tracking-[0.28em] text-amber-500 dark:text-amber-300">
          Unsaved Changes
        </p>
        <h3 className="mt-2 text-lg font-bold text-slate-950 dark:text-white">
          Save changes before closing?
        </h3>
        <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
          You have unsaved changes in this item form. Save them, discard them, or cancel and continue editing.
        </p>
        <div className="mt-5 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={saveDisabled}
            onClick={onSave}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:disabled:bg-white/10 dark:disabled:text-white/30"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/15"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]"
          >
            Cancel
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500">
          Press Esc to cancel and return to the form.
        </p>
      </div>
    </div>
  );
}
'''
    if marker not in text:
        raise SystemExit("Could not find MenuTrashModal marker.")
    text = text.replace(marker, component + marker, 1)
# ------------------------------------------------------------
# 13. Safety checks
# ------------------------------------------------------------
required = [
    "const [itemInitialForm, setItemInitialForm]",
    "const [isItemCloseConfirmOpen, setIsItemCloseConfirmOpen]",
    "function requestCloseItemEditor",
    "function UnsavedChangesPrompt",
    "disabled={saveDisabled}",
    "onSaveAndClose",
]
missing = [item for item in required if item not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Item add/edit modal now has disabled save, unsaved-change reminder, and Esc handling.")
