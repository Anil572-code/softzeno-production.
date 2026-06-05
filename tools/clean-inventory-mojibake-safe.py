from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Clean existing source mojibake using unicode codepoints only
# ------------------------------------------------------------
bad_replacements = {
    "\u00e2\u20ac\u00a2": " • ",
    "\u00c3\u201a\u00c2\u00b7": " • ",
    "\u00c3\u201a\u00b7": " • ",
    "\u00c2\u00b7": " • ",
    "\u00b7": " • ",
    "\u00e2\u20ac\u201c": " - ",
    "\u00e2\u20ac\u201d": " - ",
    "\u00e2\u20ac\u02dc": "'",
    "\u00e2\u20ac\u2122": "'",
    "\u00e2\u20ac\u0153": '"',
    "\u00e2\u20ac\u009d": '"',
    "\u00c3\u201a\u00c2": "",
    "\u00c3\u201a": "",
    "\u00c2": "",
}
for bad, good in bad_replacements.items():
    text = text.replace(bad, good)
# ------------------------------------------------------------
# 2. Replace cleanDisplayText + cleanApiTextDeep with robust version
# ------------------------------------------------------------
cleaner_pattern = re.compile(
    r"function cleanDisplayText\(value: unknown\) \{[\s\S]*?\n\}\nfunction cleanApiTextDeep<T>\(value: T\): T \{[\s\S]*?\n\}",
    re.MULTILINE,
)
cleaner = r'''function cleanDisplayText(value: unknown) {
 let text = String(value ?? "");
 if (!text.trim()) return "";
 const bullet = String.fromCharCode(8226);
 function mojibakeScore(input: string) {
  return (input.match(/[\u00c3\u00c2\u00e2\u20ac\u00a0\u00a2\u0192\ufffd]/g) || []).length;
 }
 function decodeLatin1Utf8(input: string) {
  try {
   const bytes = Uint8Array.from(
    Array.from(input, (char) => char.charCodeAt(0) & 255),
   );
   return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
   return input;
  }
 }
 for (let index = 0; index < 5; index += 1) {
  const decoded = decodeLatin1Utf8(text);
  if (!decoded || decoded === text || mojibakeScore(decoded) >= mojibakeScore(text)) {
   break;
  }
  text = decoded;
 }
 text = text
  .replace(/[\u00e2][\u20ac][\u00a2]/g, " " + bullet + " ")
  .replace(/[\u00c2][\u00b7]/g, " " + bullet + " ")
  .replace(/[\u00b7\u2022]/g, " " + bullet + " ")
  .replace(/[\u00e2][\u20ac][\u201c\u201d]/g, " - ")
  .replace(/[\u2013\u2014]/g, " - ")
  .replace(/[\u00c3\u00c2\u0192\u201a\ufffd]+/g, "")
  .replace(/\s*\u2022\s*/g, " " + bullet + " ")
  .replace(/\s+-\s+/g, " - ")
  .replace(/\s+/g, " ")
  .trim();
 return text;
}
function cleanApiTextDeep<T>(value: T): T {
 if (typeof value === "string") {
  return cleanDisplayText(value) as T;
 }
 if (Array.isArray(value)) {
  return value.map((item) => cleanApiTextDeep(item)) as T;
 }
 if (value && typeof value === "object") {
  return Object.fromEntries(
   Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    cleanApiTextDeep(entry),
   ]),
  ) as T;
 }
 return value;
}'''
if not cleaner_pattern.search(text):
    raise SystemExit("Could not find cleanDisplayText + cleanApiTextDeep block.")
text = cleaner_pattern.sub(cleaner, text, count=1)
# ------------------------------------------------------------
# 3. Add reusable bullet helper if missing
# ------------------------------------------------------------
if "const TEXT_SEPARATOR = String.fromCharCode(8226);" not in text:
    marker = "function getStockMetaLine(item: InventoryItem) {"
    text = text.replace(marker, "const TEXT_SEPARATOR = String.fromCharCode(8226);\n" + marker, 1)
# ------------------------------------------------------------
# 4. Fix hardcoded separator strings in source logic
# ------------------------------------------------------------
text = text.replace('" • Reserved "', '" " + TEXT_SEPARATOR + " Reserved "')
text = text.replace('" • Rs. "', '" " + TEXT_SEPARATOR + " Rs. "')
text = text.replace('" • Available "', '" " + TEXT_SEPARATOR + " Available "')
text = text.replace('" • Cost "', '" " + TEXT_SEPARATOR + " Cost "')
text = text.replace('" • Reserved "', '" " + TEXT_SEPARATOR + " Reserved "')
text = text.replace('{" • "}', '{TEXT_SEPARATOR}')
# Fix if source contains escaped bullet from previous patches
text = text.replace('" \\\\u2022 Rs. "', '" " + TEXT_SEPARATOR + " Rs. "')
text = text.replace('" \\\\u2022 Available "', '" " + TEXT_SEPARATOR + " Available "')
text = text.replace('" \\\\u2022 Reserved "', '" " + TEXT_SEPARATOR + " Reserved "')
text = text.replace('" \\\\u2022 Cost "', '" " + TEXT_SEPARATOR + " Cost "')
text = text.replace('{"\\\\u2022"}', '{TEXT_SEPARATOR}')
# ------------------------------------------------------------
# 5. Force recipe option labels/meta through cleanDisplayText
# ------------------------------------------------------------
text = text.replace(
    "label: item.name,",
    "label: cleanDisplayText(item.name),"
)
text = re.sub(
    r'meta:\s*\(item\.category\?\.name \|\| "Menu"\)\s*\+\s*".*?Rs\. "\s*\+\s*toNumber\(item\.price\),',
    'meta: cleanDisplayText(item.category?.name || "Menu") + " " + TEXT_SEPARATOR + " Rs. " + toNumber(item.price),',
    text,
    count=1,
    flags=re.DOTALL,
)
text = re.sub(
    r'meta:\s*item\.section\s*\+\s*".*?Available "\s*\+',
    'meta:\\n cleanDisplayText(item.section) +\\n " " + TEXT_SEPARATOR + " Available " +',
    text,
    count=1,
    flags=re.DOTALL,
)
text = re.sub(
    r'\?\s*".*?Reserved "\s*\+',
    '? " " + TEXT_SEPARATOR + " Reserved " +',
    text,
    count=1,
    flags=re.DOTALL,
)
text = re.sub(
    r'\+\s*".*?Cost "\s*\+',
    '+ " " + TEXT_SEPARATOR + " Cost " +',
    text,
    count=1,
    flags=re.DOTALL,
)
# ------------------------------------------------------------
# 6. Clean visible recipe row/chip values at render points
# ------------------------------------------------------------
render_replacements = {
    "{recipe.menuItem?.name": "{cleanDisplayText(recipe.menuItem?.name",
    "{row.menuItem?.name": "{cleanDisplayText(row.menuItem?.name",
    "{recipe.inventoryItem?.name": "{cleanDisplayText(recipe.inventoryItem?.name",
    "{ingredient.inventoryItem?.name": "{cleanDisplayText(ingredient.inventoryItem?.name",
}
for old, new in render_replacements.items():
    text = text.replace(old, new)
# Repair common missing closing parens from above simple wrapping
text = text.replace('|| "Menu item"}', '|| "Menu item")}')
text = text.replace('|| "Item"}', '|| "Item")}')
text = text.replace('|| "Menu"}', '|| "Menu")}')
text = text.replace('|| "Department"}', '|| "Department")}')
# Specific strings visible in RecipeMappingContent
text = text.replace(
    "{menuItem.category?.name || \"Menu\"}",
    "{cleanDisplayText(menuItem.category?.name || \"Menu\")}"
)
text = text.replace(
    "{menuItem.department?.name || \"Department\"}",
    "{cleanDisplayText(menuItem.department?.name || \"Department\")}"
)
text = text.replace(
    "{ingredient.inventoryItem?.name || \"Item\"}",
    "{cleanDisplayText(ingredient.inventoryItem?.name || \"Item\")}"
)
# ------------------------------------------------------------
# 7. Final safe source cleanup
# ------------------------------------------------------------
text = text.replace("\u00e2\u20ac\u00a2", " • ")
text = text.replace("\u00c3\u201a\u00c2\u00b7", " • ")
text = text.replace("\u00c3\u201a", "")
text = text.replace("\u00c2", "")
text = re.sub(r"[\u00c3\ufffd]+", "", text)
text = re.sub(r"[ \t]{2,}", " ", text)
path.write_text(text, encoding="utf-8")
print("Clean mojibake patch applied without bad PowerShell characters.")
