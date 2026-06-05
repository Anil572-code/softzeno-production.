from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add pending delete state
# ------------------------------------------------------------
if "pendingDeleteItem" not in text:
    text = text.replace(
'''  const [itemInitialForm, setItemInitialForm] = useState<ItemForm>(emptyItemForm);
  const [isItemCloseConfirmOpen, setIsItemCloseConfirmOpen] = useState(false);''',
'''  const [itemInitialForm, setItemInitialForm] = useState<ItemForm>(emptyItemForm);
  const [isItemCloseConfirmOpen, setIsItemCloseConfirmOpen] = useState(false);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<SoftzenoMenuItem | null>(null);''',
        1,
    )
# ------------------------------------------------------------
# 2. Replace browser confirm delete flow
# ------------------------------------------------------------
old = '''  async function handleDeleteItem(item: SoftzenoMenuItem) {
    const confirmed = window.confirm(
      `Move "${cleanDisplayText(item.name)}" to trash? It will become unavailable and hidden from POS.`
    );
    if (!confirmed) return;
    setError("");
    try {
      await softzenoApi.deleteMenuItem(item.id);
      await loadMenuData(false);
      showNotice(`"${cleanDisplayText(item.name)}" moved to trash.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item.");
    }
  }'''
new = '''  function handleDeleteItem(item: SoftzenoMenuItem) {
    setPendingDeleteItem(item);
  }
  async function confirmDeleteItem() {
    if (!pendingDeleteItem || isSaving) return;
    const item = pendingDeleteItem;
    setError("");
    setIsSaving(true);
    try {
      await softzenoApi.deleteMenuItem(item.id);
      setPendingDeleteItem(null);
      await loadMenuData(false);
      showNotice(`"${cleanDisplayText(item.name)}" moved to trash.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item.");
    } finally {
      setIsSaving(false);
    }
  }'''
if old not in text:
    # More flexible fallback in case spacing changed.
    pattern = r'''  async function handleDeleteItem\(item: SoftzenoMenuItem\) \{[\s\S]*?\n  \}\n\n  async function handleRestoreItem'''
    replacement = new + "\n\n  async function handleRestoreItem"
    text, count = re.subn(pattern, replacement, text, count=1)
    if count != 1:
        raise SystemExit("Could not replace handleDeleteItem. Send current menu/page.tsx.")
else:
    text = text.replace(old, new, 1)
# ------------------------------------------------------------
# 3. Render premium confirmation modal
# ------------------------------------------------------------
if "<DeleteMenuItemConfirmModal" not in text:
    text = text.replace(
'''      {isTrashOpen && (
        <MenuTrashModal''',
'''      {pendingDeleteItem && (
        <DeleteMenuItemConfirmModal
          item={pendingDeleteItem}
          isSaving={isSaving}
          onCancel={() => {
            if (!isSaving) setPendingDeleteItem(null);
          }}
          onConfirm={() => void confirmDeleteItem()}
        />
      )}
      {isTrashOpen && (
        <MenuTrashModal''',
        1,
    )
# ------------------------------------------------------------
# 4. Add Esc handler for delete confirm modal
# ------------------------------------------------------------
if "function handleDeleteConfirmEscape" not in text:
    text = text.replace(
'''  useEffect(() => {
    if (!isItemEditorOpen) return;''',
'''  useEffect(() => {
    if (!pendingDeleteItem) return;
    function handleDeleteConfirmEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (!isSaving) {
        setPendingDeleteItem(null);
      }
    }
    document.addEventListener("keydown", handleDeleteConfirmEscape);
    return () => document.removeEventListener("keydown", handleDeleteConfirmEscape);
  }, [pendingDeleteItem, isSaving]);
  useEffect(() => {
    if (!isItemEditorOpen) return;''',
        1,
    )
# ------------------------------------------------------------
# 5. Add premium modal component before MenuTrashModal
# ------------------------------------------------------------
if "function DeleteMenuItemConfirmModal" not in text:
    marker = "function MenuTrashModal({"
    component = '''function DeleteMenuItemConfirmModal({
  item,
  isSaving,
  onCancel,
  onConfirm,
}: {
  item: SoftzenoMenuItem;
  isSaving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel delete"
        onClick={onCancel}
        disabled={isSaving}
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[3px] disabled:cursor-not-allowed"
      />
      <section className="relative w-full max-w-md overflow-hidden rounded-3xl border border-rose-200 bg-white shadow-2xl shadow-black/25 dark:border-rose-500/20 dark:bg-[#0b1020]">
        <div className="border-b border-slate-100 bg-gradient-to-br from-rose-50 to-white px-5 py-5 dark:border-white/[0.08] dark:from-rose-500/10 dark:to-white/[0.02]">
          <div className="flex items-start gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-rose-200 bg-rose-100 text-rose-600 dark:border-rose-400/25 dark:bg-rose-500/12 dark:text-rose-300">
              <Trash2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-rose-500 dark:text-rose-300">
                Move to Trash
              </p>
              <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
                Hide this item from POS?
              </h3>
              <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                This will make the item unavailable and hidden from POS. You can restore it later from Menu Trash.
              </p>
            </div>
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="flex items-center gap-3">
              <ItemThumb item={item} />
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                  {cleanDisplayText(item.name)}
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {formatMoney(item.price)}
                </p>
              </div>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={onCancel}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={onConfirm}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500 px-4 py-2.5 text-sm font-black text-white transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-rose-500/90 dark:hover:bg-rose-500"
            >
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              Move to Trash
            </button>
          </div>
          <p className="mt-3 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500">
            Press Esc to cancel.
          </p>
        </div>
      </section>
    </div>
  );
}
'''
    if marker not in text:
        raise SystemExit("Could not find MenuTrashModal marker.")
    text = text.replace(marker, component + marker, 1)
# ------------------------------------------------------------
# 6. Safety checks
# ------------------------------------------------------------
required = [
    "pendingDeleteItem",
    "confirmDeleteItem",
    "DeleteMenuItemConfirmModal",
    "handleDeleteConfirmEscape",
    "Move to Trash",
]
missing = [item for item in required if item not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
if "window.confirm(" in text:
    raise SystemExit("Browser window.confirm still exists. Manual cleanup needed.")
path.write_text(text, encoding="utf-8")
print("Premium delete confirmation modal applied.")
