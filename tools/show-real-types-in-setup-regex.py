from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
if 'tab === "Types" &&' in text and 'No menu types created yet' in text:
    print("Types setup list already exists. No change needed.")
    path.write_text(text, encoding="utf-8")
    raise SystemExit(0)
category_block_pattern = r'''(\s*\{tab === "Categories" &&\s*
\s*categories\.map\(\(c\) => \(\s*
\s*<SetupCard[\s\S]*?onEdit=\{\(\) => onOpenEdit\(c, "Category"\)\}[\s\S]*?\s*</SetupCard>\s*
\s*\)\)\})'''
match = re.search(category_block_pattern, text)
if not match:
    raise SystemExit("Could not find Categories setup list block. Send current menu/page.tsx.")
types_block = r'''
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
              {tab === "Types" && types.length === 0 && (
                <div className="col-span-full rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <Settings2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
                    No menu types created yet
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                    Create types like Soft Drinks, Beer, Snacks, Momo or Main Course.
                  </p>
                </div>
              )}'''
text = text[:match.end()] + types_block + text[match.end():]
path.write_text(text, encoding="utf-8")
print("Types setup list inserted.")
