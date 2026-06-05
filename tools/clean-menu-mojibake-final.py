from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
def s(*codes):
    return "".join(chr(code) for code in codes)
# Clean broken visible text in the source file without typing mojibake directly.
source_replacements = {
    s(0x00E2, 0x20AC, 0x00A2): "•",
    s(0x00C2, 0x00B7): "•",
    s(0x00B7): "•",
    s(0x00E2, 0x20AC, 0x201C): "-",
    s(0x00E2, 0x20AC, 0x201D): "-",
    s(0x00E2, 0x20AC, 0x02DC): "'",
    s(0x00E2, 0x20AC, 0x2122): "'",
    s(0x00E2, 0x20AC, 0x0153): '"',
    s(0x00E2, 0x20AC, 0x009D): '"',
    s(0x00E2, 0x20AC, 0x00A6): "...",
    s(0xFFFD): "",
}
for bad, good in source_replacements.items():
    text = text.replace(bad, good)
# Add cleanDisplayText after toApiNumber if missing.
if "function cleanDisplayText(" not in text:
    marker = '''function normalizeSection(department: BackendDepartment): SoftzenoMenuSection {'''
    cleaner = r'''
function cleanDisplayText(value: unknown) {
  let text = String(value ?? "");
  if (!text.trim()) return "";
  const replacements: Array<[string, string]> = [
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a2), " • "],
    [String.fromCharCode(0x00c2, 0x00b7), " • "],
    [String.fromCharCode(0x00b7), " • "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201c), " - "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201d), " - "],
    [String.fromCharCode(0x00e2, 0x20ac, 0x02dc), "'"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x2122), "'"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x0153), '"'],
    [String.fromCharCode(0x00e2, 0x20ac, 0x009d), '"'],
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a6), "..."],
    [String.fromCharCode(0xfffd), ""],
  ];
  for (const [bad, replacement] of replacements) {
    text = text.split(bad).join(replacement);
  }
  return text
    .replace(/\s*•\s*/g, " • ")
    .replace(/\s+-\s+/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}
'''
    if marker not in text:
        raise SystemExit("Could not find normalizeSection marker.")
    text = text.replace(marker, cleaner + marker, 1)
# Clean backend/display text at normalization level.
replacements = {
    'name: String(department.name || "Department"),': 'name: cleanDisplayText(department.name || "Department"),',
    'kotDestination: String(department.ticketType || department.name || "KOT"),': 'kotDestination: cleanDisplayText(department.ticketType || department.name || "KOT"),',
    'name: String(category.name || "Category"),': 'name: cleanDisplayText(category.name || "Category"),',
    'categoryName: category?.name || type.category?.name || "Category",': 'categoryName: cleanDisplayText(category?.name || type.category?.name || "Category"),',
    'name: String(type.name || "Type"),': 'name: cleanDisplayText(type.name || "Type"),',
    'name: String(item.name || "Menu Item"),': 'name: cleanDisplayText(item.name || "Menu Item"),',
    'sectionName: department?.name || item.department?.name || "Kitchen",': 'sectionName: cleanDisplayText(department?.name || item.department?.name || "Kitchen"),',
    'categoryName: category?.name || item.category?.name || "General",': 'categoryName: cleanDisplayText(category?.name || item.category?.name || "General"),',
    'typeName: type?.name || item.type?.name || "Unassigned",': 'typeName: cleanDisplayText(type?.name || item.type?.name || "Unassigned"),',
    'description: String(item.description || ""),': 'description: cleanDisplayText(item.description || ""),',
}
for old, new in replacements.items():
    text = text.replace(old, new)
# Make visible separators clean and consistent.
text = text.replace(
    '{item.categoryName} • {item.typeName}',
    '{cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}'
)
text = text.replace(
    '{item.sectionName} • {item.categoryName} • {formatMoney(item.price)}',
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {formatMoney(item.price)}'
)
text = text.replace(
    '{item.sectionName} - {item.categoryName} - {item.typeName}',
    '{cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}'
)
text = text.replace(
    '{item.sectionName}',
    '{cleanDisplayText(item.sectionName)}'
)
text = text.replace(
    '{item.categoryName}',
    '{cleanDisplayText(item.categoryName)}'
)
text = text.replace(
    '{item.typeName}',
    '{cleanDisplayText(item.typeName)}'
)
text = text.replace(
    '{item.name}',
    '{cleanDisplayText(item.name)}'
)
# Do not over-wrap editable input values; restore form field bindings if touched.
text = text.replace('value={cleanDisplayText(form.name)}', 'value={form.name}')
text = text.replace('alt={cleanDisplayText(item.name)}', 'alt={cleanDisplayText(item.name)}')
# Final source cleanup again.
for bad, good in source_replacements.items():
    text = text.replace(bad, good)
# Report suspicious leftovers.
suspicious = [s(0x00C3), s(0x00C2), s(0x00E2), s(0xFFFD)]
leftovers = []
for line_no, line in enumerate(text.splitlines(), 1):
    if any(char in line for char in suspicious):
        leftovers.append((line_no, line.strip()))
path.write_text(text, encoding="utf-8")
if leftovers:
    print("Warning: suspicious characters still found:")
    for line_no, line in leftovers[:30]:
        print(f"{line_no}: {line}")
else:
    print("Menu mojibake cleanup completed. No suspicious characters found.")
