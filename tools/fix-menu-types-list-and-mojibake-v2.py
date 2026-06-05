from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
bullet = chr(0x2022)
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
# IMPORTANT: use lambda so Python does not parse backslashes in replacement.
text = re.sub(
    r'''function cleanDisplayText\(value: unknown\) \{[\s\S]*?\n\}''',
    lambda _: cleaner,
    text,
    count=1,
)
# Replace visible mojibake separators.
bad_sequences = [
    "".join(chr(c) for c in [0x00e2, 0x20ac, 0x00a2]),
    "â€¢",
    "Ã¢â‚¬Â¢",
    "Ã‚Â·",
    "Â·",
]
for bad in bad_sequences:
    text = text.replace(bad, bullet)
# Insert Types list inside MenuSetupModal left list.
if 'No menu types created yet' not in text:
    pattern = r'''(\s*\{tab === "Categories" &&\s*categories\.map\(\(c\) => \([\s\S]*?onEdit=\{\(\) => onOpenEdit\(c, "Category"\)\}\s*/>\s*\)\)\}\s*)\n\s*</div>'''
    match = re.search(pattern, text)
    if not match:
        raise SystemExit("Could not find setup Categories block. Send current menu/page.tsx.")
    types_block = f'''
              {{tab === "Types" &&
                types.map((type) => (
                  <SetupCard
                    key={{type.id}}
                    title={{cleanDisplayText(type.name)}}
                    subtitle={{`${{cleanDisplayText(type.categoryName || "Category")}} {bullet} Sort ${{type.sortOrder}}`}}
                    active={{type.isActive}}
                    icon={{<Settings2 className="h-4 w-4" />}}
                    onEdit={{() => onOpenEdit(type, "Type")}}
                  />
                ))}}
              {{tab === "Types" && types.length === 0 && (
                <div className="col-span-full rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <Settings2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
                    No menu types created yet
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                    Create types like Soft Drinks, Beer, Snacks, Momo or Main Course.
                  </p>
                </div>
              )}}'''
    text = text[:match.end(1)] + types_block + text[match.end(1):]
# Final cleanup for any remaining broken visible separator.
for bad in bad_sequences:
    text = text.replace(bad, bullet)
path.write_text(text, encoding="utf-8")
suspicious = []
for line_no, line in enumerate(text.splitlines(), 1):
    if any(ch in line for ch in ["Ã", "Â", "â", "�"]):
        suspicious.append(f"{line_no}: {line.strip()}")
if suspicious:
    print("Warning: suspicious characters remain:")
    print("\n".join(suspicious[:40]))
else:
    print("Menu types setup list fixed and mojibake cleaned.")
