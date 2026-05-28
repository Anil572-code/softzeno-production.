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
  `page.tsx.recipe-save-exit-confirmation.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const start = text.indexOf("function RecipeMappingEditorModal(");
const end = text.indexOf("function getInventoryViewMeta(view: InventoryView)");
if (start === -1) throw new Error("Cannot find RecipeMappingEditorModal.");
if (end === -1) throw new Error("Cannot find getInventoryViewMeta.");
if (end <= start) throw new Error("Invalid RecipeMappingEditorModal boundary.");
let modal = text.slice(start, end);
if (modal.includes("recipeSaveConfirmOpen") || modal.includes("recipeExitConfirmOpen")) {
  throw new Error("Confirmation logic already exists. Stop to avoid duplicate patch.");
}
/**
 * 1. Add dirty tracking + save/exit confirmation state.
 */
const marker = `const marginPercent = sellingPrice > 0 ? (margin / sellingPrice) * 100 : 0;
 if (typeof document === "undefined") return null;`;
const insert = `const marginPercent = sellingPrice > 0 ? (margin / sellingPrice) * 100 : 0;
 const [recipeSaveConfirmOpen, setRecipeSaveConfirmOpen] = useState(false);
 const [recipeExitConfirmOpen, setRecipeExitConfirmOpen] = useState(false);
 const recipeCurrentSnapshot = useMemo(
 () =>
 JSON.stringify({
 menuItemId: form.menuItemId,
 rows: rows.map((row) => ({
 id: row.id || "",
 inventoryItemId: row.inventoryItemId,
 quantity: row.quantity,
 unit: row.unit,
 wastePercent: row.wastePercent,
 })),
 }),
 [form.menuItemId, rows],
 );
 const recipeInitialSnapshotRef = useRef<string | null>(null);
 useEffect(() => {
 if (recipeInitialSnapshotRef.current === null) {
 recipeInitialSnapshotRef.current = recipeCurrentSnapshot;
 }
 }, [recipeCurrentSnapshot]);
 const recipeHasUnsavedChanges =
 recipeInitialSnapshotRef.current !== null &&
 recipeInitialSnapshotRef.current !== recipeCurrentSnapshot;
 const handleRecipeRequestClose = useCallback(() => {
 if (recipeHasUnsavedChanges) {
 setRecipeExitConfirmOpen(true);
 return;
 }
 onClose();
 }, [onClose, recipeHasUnsavedChanges]);
 const handleRecipeConfirmSave = useCallback(() => {
 setRecipeSaveConfirmOpen(false);
 void onSave();
 }, [onSave]);
 const handleRecipeSaveAndClose = useCallback(() => {
 setRecipeExitConfirmOpen(false);
 void onSave();
 }, [onSave]);
 const handleRecipeDiscardAndClose = useCallback(() => {
 setRecipeExitConfirmOpen(false);
 onClose();
 }, [onClose]);
 useEffect(() => {
 function handleRecipeEscape(event: KeyboardEvent) {
 if (event.key !== "Escape") return;
 event.preventDefault();
 event.stopPropagation();
 if (recipeSaveConfirmOpen) {
 setRecipeSaveConfirmOpen(false);
 return;
 }
 if (recipeExitConfirmOpen) {
 setRecipeExitConfirmOpen(false);
 return;
 }
 handleRecipeRequestClose();
 }
 window.addEventListener("keydown", handleRecipeEscape, true);
 return () => {
 window.removeEventListener("keydown", handleRecipeEscape, true);
 };
 }, [handleRecipeRequestClose, recipeExitConfirmOpen, recipeSaveConfirmOpen]);
 if (typeof document === "undefined") return null;`;
if (!modal.includes(marker)) {
  throw new Error("Could not find marginPercent marker inside RecipeMappingEditorModal.");
}
modal = modal.replace(marker, insert);
/**
 * 2. Close buttons should use unsaved-change-aware close.
 */
modal = modal.replaceAll("onClick={onClose}", "onClick={handleRecipeRequestClose}");
/**
 * 3. Save button should open confirmation, not save directly.
 */
modal = modal.replace(
  "onClick={onSave}",
  "onClick={() => setRecipeSaveConfirmOpen(true)}"
);
/**
 * 4. Add confirmation popups before the portal closes.
 */
const portalEnd = `</main>
 </div>
 </div>,
 document.body,
 );`;
const confirmationUi = `</main>
 </div>
 {recipeSaveConfirmOpen ? (
 <div className="fixed inset-0 z-[2147483647] grid place-items-center bg-black/55 p-4 backdrop-blur-sm">
 <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#12131b] p-5 shadow-[0_24px_90px_rgba(0,0,0,0.7)]">
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-violet-300">
 Confirm Recipe Mapping
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 {isEditMode ? "Update this recipe mapping?" : "Save this recipe mapping?"}
 </h3>
 <p className="mt-2 text-sm font-semibold leading-6 text-slate-400">
 This will save the selected menu item and all mapped raw ingredients used for POS stock deduction.
 </p>
 <div className="mt-5 flex justify-end gap-2">
 <button
 type="button"
 onClick={() => setRecipeSaveConfirmOpen(false)}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={handleRecipeConfirmSave}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-5 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : isEditMode ? "Yes, Update" : "Yes, Save"}
 </button>
 </div>
 </div>
 </div>
 ) : null}
 {recipeExitConfirmOpen ? (
 <div className="fixed inset-0 z-[2147483647] grid place-items-center bg-black/55 p-4 backdrop-blur-sm">
 <div className="w-full max-w-lg rounded-2xl border border-white/[0.08] bg-[#12131b] p-5 shadow-[0_24px_90px_rgba(0,0,0,0.7)]">
 <p className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-300">
 Unsaved Recipe Changes
 </p>
 <h3 className="mt-2 text-lg font-black text-white">
 You have unfinished recipe mapping changes
 </h3>
 <p className="mt-2 text-sm font-semibold leading-6 text-slate-400">
 Save your changes, discard them, or cancel to continue editing.
 </p>
 <div className="mt-5 grid gap-2 sm:grid-cols-3">
 <button
 type="button"
 onClick={() => setRecipeExitConfirmOpen(false)}
 className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"
 >
 Cancel
 </button>
 <button
 type="button"
 onClick={handleRecipeDiscardAndClose}
 className="h-10 rounded-xl border border-rose-400/20 bg-rose-500/10 px-4 text-sm font-black text-rose-200 transition hover:bg-rose-500/15"
 >
 Discard
 </button>
 <button
 type="button"
 disabled={!canSave || saving}
 onClick={handleRecipeSaveAndClose}
 className="h-10 rounded-xl border border-violet-400/25 bg-violet-500/20 px-4 text-sm font-black text-violet-100 transition hover:bg-violet-500/28 disabled:cursor-not-allowed disabled:opacity-40"
 >
 {saving ? "Saving..." : "Save"}
 </button>
 </div>
 </div>
 </div>
 ) : null}
 </div>,
 document.body,
 );`;
if (!modal.includes(portalEnd)) {
  throw new Error("Could not find RecipeMappingEditorModal portal closing block.");
}
modal = modal.replace(portalEnd, confirmationUi);
/**
 * 5. Safety checks.
 */
if (!modal.includes("recipeHasUnsavedChanges")) {
  throw new Error("Unsaved change detection was not added.");
}
if (!modal.includes("recipeSaveConfirmOpen")) {
  throw new Error("Save confirmation was not added.");
}
if (!modal.includes("recipeExitConfirmOpen")) {
  throw new Error("Exit confirmation was not added.");
}
if (modal.includes("onClick={onSave}")) {
  throw new Error("Direct save click still exists.");
}
text = text.slice(0, start) + modal + text.slice(end);
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Added save confirmation and Esc/unsaved-change handling to recipe mapping modal.");
console.log("Backup:");
console.log(backupPath);
