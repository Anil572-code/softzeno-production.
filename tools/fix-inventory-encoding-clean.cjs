const fs = require("fs");
const filePath = ".\\app\\frontend\\src\\app\\inventory\\page.tsx";
let text = fs.readFileSync(filePath, "utf8");
const ch = String.fromCharCode;
const bullet = ch(8226);
const corruptedPairs = [
  [ch(0x00e2) + ch(0x20ac) + ch(0x00a2), " " + bullet + " "],
  [ch(0x00c3) + ch(0x201a) + ch(0x00c2) + ch(0x00b7), " " + bullet + " "],
  [ch(0x00c3) + ch(0x201a) + ch(0x00b7), " " + bullet + " "],
  [ch(0x00c2) + ch(0x00b7), " " + bullet + " "],
  [ch(0x00b7), " " + bullet + " "],
  [ch(0x00e2) + ch(0x20ac) + ch(0x201c), " - "],
  [ch(0x00e2) + ch(0x20ac) + ch(0x201d), " - "],
  [ch(0x2013), " - "],
  [ch(0x2014), " - "],
  [ch(0x00c3) + ch(0x201a) + ch(0x00c2), ""],
  [ch(0x00c3) + ch(0x201a), ""],
  [ch(0x00c2), ""],
];
for (const [bad, good] of corruptedPairs) {
  text = text.split(bad).join(good);
}
const start = text.indexOf("function cleanDisplayText(value: unknown) {");
const end = text.indexOf("function formatDate", start);
if (start === -1 || end === -1) {
  throw new Error("Could not find cleanDisplayText block.");
}
const cleaner = `function cleanDisplayText(value: unknown) {
 let output = String(value ?? "");
 if (!output.trim()) return "";
 const separator = String.fromCharCode(8226);
 function score(input: string) {
  return (input.match(/[\\u00c3\\u00c2\\u00e2\\u0192\\u201a\\u20ac\\u2122\\u0153\\u009d\\ufffd]/g) || []).length;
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
  const decoded = decodeLatin1Utf8(output);
  if (!decoded || decoded === output || score(decoded) >= score(output)) break;
  output = decoded;
 }
 output = output
  .replace(/\\u00e2\\u20ac\\u00a2/g, " " + separator + " ")
  .replace(/\\u00c2\\u00b7/g, " " + separator + " ")
  .replace(/[\\u00b7\\u2022]/g, " " + separator + " ")
  .replace(/\\u00e2\\u20ac[\\u201c\\u201d]/g, " - ")
  .replace(/[\\u2013\\u2014]/g, " - ")
  .replace(/[\\u00c3\\u00c2\\u00e2\\u0192\\u201a\\u20ac\\u2122\\u0153\\u009d\\ufffd]+/g, "")
  .replace(/\\s*\\u2022\\s*/g, " " + separator + " ")
  .replace(/\\s+-\\s+/g, " - ")
  .replace(/\\s+/g, " ")
  .trim();
 return output;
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
}
`;
text = text.slice(0, start) + cleaner + text.slice(end);
text = text
  .replace(/label: item\.name,/g, "label: cleanDisplayText(item.name),")
  .replace(/label: option\.label,/g, "label: cleanDisplayText(option.label),")
  .replace(/\{item\.name\}/g, "{cleanDisplayText(item.name)}")
  .replace(/\{item\.description \|\| "No description"\}/g, "{cleanDisplayText(item.description || \"No description\")}")
  .replace(/\{item\.supplier\?\.name \|\| "-"\}/g, "{cleanDisplayText(item.supplier?.name || \"-\")}")
  .replace(/\{supplier\.name\}/g, "{cleanDisplayText(supplier.name)}")
  .replace(/\{category\.name\}/g, "{cleanDisplayText(category.name)}")
  .replace(/\{itemType\.name\}/g, "{cleanDisplayText(itemType.name)}")
  .replace(/\{location\.name\}/g, "{cleanDisplayText(location.name)}")
  .replace(/\{reason\.name\}/g, "{cleanDisplayText(reason.name)}")
  .replace(/\{unit\.name\}/g, "{cleanDisplayText(unit.name)}")
  .replace(/\{record\.name\}/g, "{cleanDisplayText(record.name)}")
  .replace(/\{record\.description \|\| "-"\}/g, "{cleanDisplayText(record.description || \"-\")}")
  .replace(/\{record\.meta\}/g, "{cleanDisplayText(record.meta)}")
  .replace(/\{selectedInventoryItem\.unit\}/g, "{cleanDisplayText(selectedInventoryItem.unit)}");
fs.writeFileSync(filePath, text, "utf8");
console.log("Inventory encoding cleanup applied.");
