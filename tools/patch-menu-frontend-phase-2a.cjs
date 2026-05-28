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
const backup = `${file}.bak-menu-frontend-phase-2a-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
function replaceBetween(startMarker, endMarker, replacement) {
  const start = text.indexOf(startMarker);
  if (start === -1) {
    throw new Error("Could not find start marker: " + startMarker);
  }
  const end = text.indexOf(endMarker, start);
  if (end === -1) {
    throw new Error("Could not find end marker after " + startMarker + ": " + endMarker);
  }
  text = text.slice(0, start) + replacement + text.slice(end);
}
// Real backend department create/update.
replaceBetween(
  "  async createMenuSection(payload: CreateMenuSectionPayload) {",
  "  async updateMenuSection(id: string, payload: UpdateMenuSectionPayload) {",
`  async createMenuSection(payload: CreateMenuSectionPayload) {
    const created = await apiRequest<BackendDepartment>("/menu/departments", {
      method: "POST",
      body: JSON.stringify({
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder || 0,
        isActive: payload.isActive !== false,
      }),
    });
    const section = normalizeSection(created);
    cachedSections = [...cachedSections.filter((item) => item.id !== section.id), section];
    return section;
  },
`
);
replaceBetween(
  "  async updateMenuSection(id: string, payload: UpdateMenuSectionPayload) {",
  "  async createMenuCategory(payload: CreateMenuCategoryPayload) {",
`  async updateMenuSection(id: string, payload: UpdateMenuSectionPayload) {
    const updated = await apiRequest<BackendDepartment>("/menu/departments/" + id, {
      method: "PATCH",
      body: JSON.stringify({
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
      }),
    });
    const section = normalizeSection(updated);
    cachedSections = cachedSections.map((item) => (item.id === section.id ? section : item));
    return section;
  },
`
);
// Categories are global for now. Department routing belongs to menu item.
const oldVisibleCategories = `  const visibleCategoriesForFilter = useMemo(
    () =>
      activeCategories.filter(
        (c) => selectedSectionId === "All" || c.sectionId === selectedSectionId
      ),
    [activeCategories, selectedSectionId]
  );`;
const newVisibleCategories = `  const visibleCategoriesForFilter = useMemo(
    () => activeCategories,
    [activeCategories]
  );`;
if (text.includes(oldVisibleCategories)) {
  text = text.replace(oldVisibleCategories, newVisibleCategories);
}
// Remove visible fake type filter from the filter bar.
text = text.replace(
  /\n\s+<FilterSelect\s+label="Type"[\s\S]*?onChange=\{setSelectedTypeId\}\s+\/>/,
  ""
);
// Remove visible fake Type field from item editor.
text = text.replace(
  /\n\s+<FilterSelect\s+label="Type"[\s\S]*?onChange=\{\(v\) => setForm\(\(c\) => \(\{ \.\.\.c, typeId: v \}\)\)\}\s+\/>/,
  ""
);
// Remove menu stock fields from editor UI.
text = text.replace(
  /\n\s+<EditorNumField label="Stock qty"[\s\S]*?stock: v \}\)\} \/>/,
  ""
);
text = text.replace(
  /\n\s+<EditorNumField label="Low stock limit"[\s\S]*?lowStockLimit: v \}\)\} \/>/,
  ""
);
// Remove stock from menu item backend payloads.
text = text.replace(/\n\s+stock: payload\.stock,/g, "");
text = text.replace(/\n\s+lowStockLimit: payload\.lowStockLimit,/g, "");
// Remove stock validation from Menu item form.
text = text.replace(
  /\n\s+const stock = itemForm\.stock === "" \? 0 : toNumber\(itemForm\.stock\);/,
  ""
);
text = text.replace(
  /\n\s+const lowStockLimit = itemForm\.lowStockLimit === "" \? 0 : toNumber\(itemForm\.lowStockLimit\);/,
  ""
);
text = text.replace(/\n\s+if \(stock < 0\) return "Stock cannot be negative\.";?/g, "");
text = text.replace(/\n\s+if \(lowStockLimit < 0\) return "Low stock limit cannot be negative\.";?/g, "");
text = text.replace(/\n\s+if \(!itemForm\.typeId\) return "Type is required\.";?/g, "");
// Remove stock from save payload.
text = text.replace(
  /\n\s+stock: itemForm\.stock === "" \? null : toNumber\(itemForm\.stock\),/,
  ""
);
text = text.replace(
  /\n\s+lowStockLimit: itemForm\.lowStockLimit === "" \? null : toNumber\(itemForm\.lowStockLimit\),/,
  ""
);
// Keep categories global in item editor.
text = text.replace(
  "  const visibleCategories = categories.filter((c) => c.sectionId === form.sectionId);",
  "  const visibleCategories = categories.filter((c) => c.isActive);"
);
text = text.replace(
  "    const firstCategory = activeCategories.find((c) => c.sectionId === firstSection?.id);",
  "    const firstCategory = activeCategories[0];"
);
// Safer department change: changing department should not wipe category.
const oldHandleSectionChange = `  function handleSectionChange(sectionId: string) {
    const section = sections.find((s) => s.id === sectionId);
    const nextCat = categories.find((c) => c.sectionId === sectionId);
    const nextType = types.find((t) => t.categoryId === nextCat?.id);
    setForm((cur) => ({
      ...cur, sectionId, categoryId: nextCat?.id ?? "", typeId: nextType?.id ?? "",
      kotDestination: section?.kotDestination ?? "",
    }));
  }`;
const newHandleSectionChange = `  function handleSectionChange(sectionId: string) {
    const section = sections.find((s) => s.id === sectionId);
    const fallbackCategory = categories.find((c) => c.isActive) || categories[0];
    setForm((cur) => ({
      ...cur,
      sectionId,
      categoryId: cur.categoryId || fallbackCategory?.id || "",
      kotDestination: section?.kotDestination ?? "",
    }));
  }`;
if (text.includes(oldHandleSectionChange)) {
  text = text.replace(oldHandleSectionChange, newHandleSectionChange);
}
// User-facing language cleanup.
text = text.replaceAll("Sections, Categories & Types", "Departments & Categories");
text = text.replaceAll("Manage menu items, pricing, stock, KOT routing, and POS visibility.", "Manage menu items, pricing, department routing, and POS visibility.");
text = text.replaceAll("Search menu items, sections, categories...", "Search menu items, departments, categories...");
text = text.replaceAll('label="Section"', 'label="Department"');
text = text.replaceAll("All Sections", "All Departments");
text = text.replaceAll("Pricing & Stock", "Pricing & Routing");
text = text.replaceAll('if (!itemForm.sectionId) return "Section is required.";', 'if (!itemForm.sectionId) return "Department is required.";');
text = text.replaceAll('setError("Section is required.");', 'setError("Department is required.");');
text = text.replaceAll('showNotice(`Section "${updated.name}" updated.`);', 'showNotice(`Department "${updated.name}" updated.`);');
text = text.replaceAll('showNotice(`Section "${created.name}" created.`);', 'showNotice(`Department "${created.name}" created.`);');
text = text.replaceAll("KOT destination", "Ticket route");
text = text.replaceAll("KOT: ${s.kotDestination}", "Route: ${s.kotDestination}");
// Hide fake Types setup tab from UI, but keep internal Standard type compatibility.
text = text.replace(
  '(["Sections", "Categories", "Types"] as SetupTab[])',
  '(["Sections", "Categories"] as SetupTab[])'
);
text = text.replace(
  "{t}",
  '{t === "Sections" ? "Departments" : t}'
);
text = text.replace(
  "Add {tabKind}",
  'Add {tabKind === "Section" ? "Department" : tabKind}'
);
// Make category setup text less fake.
text = text.replaceAll(
  'subtitle={`${c.sectionName || "Main"} - Sort ${c.sortOrder}`}',
  'subtitle={`Global category - Sort ${c.sortOrder}`}'
);
// Mark patched.
if (!text.includes("Backend-powered department setup")) {
  text = text.replace(
    "Menu Setup",
    "Menu Setup"
  );
}
fs.writeFileSync(file, text, "utf8");
console.log("Menu frontend Phase 2A patched safely.");
console.log("Backup created:");
console.log(backup);
