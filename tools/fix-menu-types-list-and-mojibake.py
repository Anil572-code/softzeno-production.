from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
bullet = chr(0x2022)
# ------------------------------------------------------------
# 1. Fix cleanDisplayText function completely
# ------------------------------------------------------------
cleaner = f'''function cleanDisplayText(value: unknown) {{
  let text = String(value ?? "");
  if (!text.trim()) return "";
  const replacements: Array<[string, string]> = [
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a2), " {bullet} "],
    [String.fromCharCode(0x00c2, 0x00b7), " {bullet} "],
    [String.fromCharCode(0x00b7), " {bullet} "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201c), " - "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201d), " - "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x02dc), "'"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x2122), "'"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x0153), '"'],
    [String.fromCharCode(0x00e2, 0x20ac, 0x009d), '"'],
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a6), "..."],
    [String.fromCharCode(0xfffd), ""],
  ];
  for (const [bad, replacement] of replacements) {{
    text = text.split(bad).join(replacement);
  }}
  return text
    .replace(/\\s*{bullet}\\s*/g, " {bullet} ")
    .replace(/\\s+-\\s+/g, " - ")
    .replace(/\\s+/g, " ")
    .trim();
}}'''
text = re.sub(
    r'''function cleanDisplayText\(value: unknown\) \{[\s\S]*?\n\}''',
    cleaner,
    text,
    count=1,
)
# ------------------------------------------------------------
# 2. Replace visible mojibake separators directly
# ------------------------------------------------------------
bad_sequences = [
    "".join(chr(c) for c in [0x00e2, 0x20ac, 0x00a2]),
    "â€¢",
    "Ã¢â‚¬Â¢",
    "Ã‚Â·",
    "Â·",
]
for bad in bad_sequences:
    text = text.replace(bad, bullet)
# ------------------------------------------------------------
# 3. Insert Types list inside MenuSetupModal left list
# ------------------------------------------------------------
if 'No menu types created yet' not in text:
    anchor = '''              {tab === "Categories" &&
                categories.map((c) => (
                  <SetupCard
                    key={c.id} title={c.name}
                    subtitle={`Global category - Sort ${c.sortOrder}`}
                    active={c.isActive} icon={<Boxes className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(c, "Category")}
                  />
                ))}
            </div>'''
    replacement = '''              {tab === "Categories" &&
                categories.map((c) => (
                  <SetupCard
                    key={c.id}
                    title={cleanDisplayText(c.name)}
                    subtitle={`Global category - Sort ${c.sortOrder}`}
                    active={c.isActive}
                    icon={<Boxes className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(c, "Category")}
                  />
                ))}
              {tab === "Types" &&
                types.map((type) => (
                  <SetupCard
                    key={type.id}
                    title={cleanDisplayText(type.name)}
                    subtitle={`${cleanDisplayText(type.categoryName || "Category")} • Sort ${type.sortOrder}`}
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
              )}
            </div>'''
    if anchor not in text:
        # Fallback: insert just before the left list closing div after Categories block.
        pattern = r'''(\s*\{tab === "Categories" &&\s*categories\.map\(\(c\) => \([\s\S]*?onEdit=\{\(\) => onOpenEdit\(c, "Category"\)\}\s*/>\s*\)\)\}\s*)\n\s*</div>'''
        match = re.search(pattern, text)
        if not match:
            raise SystemExit("Could not find setup Categories block. Send current menu/page.tsx.")
        types_block = '''\n\n              {tab === "Types" &&
                types.map((type) => (
                  <SetupCard
                    key={type.id}
                    title={cleanDisplayText(type.name)}
                    subtitle={`${cleanDisplayText(type.categoryName || "Category")} • Sort ${type.sortOrder}`}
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
        text = text[:match.end(1)] + types_block + text[match.end(1):]
    else:
        text = text.replace(anchor, replacement, 1)
# ------------------------------------------------------------
# 4. Clean known display strings
# ------------------------------------------------------------
text = text.replace(
    '{cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}',
    '{cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}',
)
text = text.replace(
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}',
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}',
)
text = text.replace(
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {formatMoney(item.price)}',
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {formatMoney(item.price)}',
)
# Remove unused broken kpiColors object if present? Keep for now to avoid unnecessary edits.
# ------------------------------------------------------------
# 5. Detect remaining suspicious source characters
# ------------------------------------------------------------
suspicious_chars = ["Ã", "Â", "â", "�"]
leftovers = []
for index, line in enumerate(text.splitlines(), 1):
    if any(ch in line for ch in suspicious_chars):
        leftovers.append((index, line.strip()))
path.write_text(text, encoding="utf-8")
if leftovers:
    print("Warning: suspicious characters remain:")
    for line_no, line in leftovers[:40]:
        print(f"{line_no}: {line}")
else:
    print("Menu types setup list fixed and mojibake cleaned.")
