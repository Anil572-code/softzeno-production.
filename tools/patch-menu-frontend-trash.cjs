const fs = require("fs");
const path = require("path");
const file = path.join(
  process.cwd(),
  "app",
  "frontend",
  "src",
  "app",
  "menu",
  "page.tsx"
);
if (!fs.existsSync(file)) {
  throw new Error("Cannot find menu page.tsx at: " + file);
}
let text = fs.readFileSync(file, "utf8");
const backup = `${file}.bak-menu-trash-frontend-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// 1) Add API methods.
if (!text.includes("async menuTrashedItems")) {
  const marker = `  async menuItems(_params?: unknown) {
    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      apiRequest<unknown>("/menu/items"),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => normalizeItem(item, sections, categories));
  },`;
  const replacement = `${marker}
  async menuTrashedItems(_params?: unknown) {
    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      apiRequest<unknown>("/menu/items/trash"),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => ({
      ...normalizeItem(item, sections, categories),
      isTrashed: true,
      status: "Unavailable" as SoftzenoMenuItemStatus,
      showInPOS: false,
    }));
  },`;
  if (!text.includes(marker)) {
    throw new Error("Could not find softzenoApi.menuItems block.");
  }
  text = text.replace(marker, replacement);
}
if (!text.includes("async restoreMenuItem")) {
  const marker = `  async deleteMenuItem(id: string) {
    await apiRequest(\`/menu/items/\${id}\`, { method: "DELETE" });
  },`;
  const replacement = `${marker}
  async restoreMenuItem(id: string) {
    const restored = await apiRequest<BackendMenuItem>("/menu/items/" + id + "/restore", {
      method: "PATCH",
    });
    return normalizeItem(restored, cachedSections, cachedCategories);
  },`;
  if (!text.includes(marker)) {
    throw new Error("Could not find softzenoApi.deleteMenuItem block.");
  }
  text = text.replace(marker, replacement);
}
// 2) State.
if (!text.includes("const [trashedItems, setTrashedItems]")) {
  text = text.replace(
    "  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);",
    `  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);
  const [trashedItems, setTrashedItems] = useState<SoftzenoMenuItem[]>([]);`
  );
}
if (!text.includes("const [isTrashOpen, setIsTrashOpen]")) {
  text = text.replace(
    `  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);`,
    `  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);`
  );
}
// 3) Load trash with menu data.
const oldLoad = `      const [sectionResponse, categoryResponse, typeResponse, itemResponse] =
        await Promise.all([
          softzenoApi.menuSections({ includeInactive: true }),
          softzenoApi.menuCategories({ includeInactive: true }),
          softzenoApi.menuTypes({ includeInactive: true }),
          softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
        ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setTypes(typeResponse);
      setItems(itemResponse);`;
const newLoad = `      const [sectionResponse, categoryResponse, typeResponse, itemResponse, trashResponse] =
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
      setTrashedItems(trashResponse);`;
if (text.includes(oldLoad)) {
  text = text.replace(oldLoad, newLoad);
}
// 4) Refresh after delete.
const oldDelete = `      await softzenoApi.deleteMenuItem(item.id);
      setItems((current) => current.filter((c) => c.id !== item.id));
      showNotice(\`"\${item.name}" moved to trash.\`);`;
const newDelete = `      await softzenoApi.deleteMenuItem(item.id);
      await loadMenuData(false);
      showNotice(\`"\${item.name}" moved to trash.\`);`;
if (text.includes(oldDelete)) {
  text = text.replace(oldDelete, newDelete);
}
// 5) Add restore handler.
if (!text.includes("async function handleRestoreItem")) {
  const marker = `  function openSetupEditor(kind: "Section" | "Category" | "Type") {`;
  const restoreFunction = `  async function handleRestoreItem(item: SoftzenoMenuItem) {
    setError("");
    setIsSaving(true);
    try {
      await softzenoApi.restoreMenuItem(item.id);
      await loadMenuData(false);
      showNotice(\`"\${item.name}" restored to menu catalog.\`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to restore menu item.");
    } finally {
      setIsSaving(false);
    }
  }
`;
  if (!text.includes(marker)) {
    throw new Error("Could not find openSetupEditor marker.");
  }
  text = text.replace(marker, restoreFunction + marker);
}
// 6) Add Trash button after Setup button.
if (!text.includes("setIsTrashOpen(true)")) {
  const marker = `          <button
            type="button"
            onClick={() => setIsSetupOpen(true)}
            className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Settings2 className="h-4 w-4" />
            Setup
          </button>`;
  const replacement = `${marker}
          <button
            type="button"
            onClick={() => setIsTrashOpen(true)}
            className="relative flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Trash2 className="h-4 w-4" />
            Trash
            {trashedItems.length > 0 && (
              <span className="ml-1 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white">
                {trashedItems.length}
              </span>
            )}
          </button>`;
  if (!text.includes(marker)) {
    throw new Error("Could not find Setup button block.");
  }
  text = text.replace(marker, replacement);
}
// 7) Render Trash modal.
if (!text.includes("<MenuTrashModal")) {
  const marker = `      {isSetupOpen && (`;
  const modal = `      {isTrashOpen && (
        <MenuTrashModal
          items={trashedItems}
          isSaving={isSaving}
          onRestore={(item) => void handleRestoreItem(item)}
          onClose={() => {
            if (!isSaving) setIsTrashOpen(false);
          }}
        />
      )}
`;
  if (!text.includes(marker)) {
    throw new Error("Could not find setup modal render marker.");
  }
  text = text.replace(marker, modal + marker);
}
// 8) Add MenuTrashModal component before MenuSetupModal.
if (!text.includes("function MenuTrashModal")) {
  const marker = `function MenuSetupModal({`;
  const component = `function MenuTrashModal({
  items,
  isSaving,
  onRestore,
  onClose,
}: {
  items: SoftzenoMenuItem[];
  isSaving: boolean;
  onRestore: (item: SoftzenoMenuItem) => void;
  onClose: () => void;
}) {
  return (
    <ModalShell onClose={onClose} maxW="max-w-4xl">
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-black/20 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-5 dark:border-slate-800">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-rose-500 dark:text-rose-400">
              Menu Trash
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Deleted items stay hidden from POS until restored.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-800/40">
              <Trash2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
                Trash is empty
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                Deleted menu items will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/70 p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ItemThumb item={item} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {item.sectionName} • {item.categoryName} • {formatMoney(item.price)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-rose-500 dark:text-rose-400">
                        Hidden from POS and unavailable
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => onRestore(item)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
`;
  if (!text.includes(marker)) {
    throw new Error("Could not find MenuSetupModal marker.");
  }
  text = text.replace(marker, component + marker);
}
fs.writeFileSync(file, text, "utf8");
console.log("Menu frontend trash and restore patched safely.");
console.log("Backup created:");
console.log(backup);
