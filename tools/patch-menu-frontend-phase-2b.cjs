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
const backup = `${file}.bak-menu-frontend-phase-2b-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(file, backup);
// Keep stock fields internally for backward compatibility, but remove user-facing stock logic.
// Availability filters: Menu only handles Available / Unavailable.
text = text.replace(
`const availabilityFilters: AvailabilityFilter[] = [
  "All",
  "Available",
  "Unavailable",
  "Low Stock",
  "Out of Stock",
];`,
`const availabilityFilters: AvailabilityFilter[] = [
  "All",
  "Available",
  "Unavailable",
];`
);
// Sort options: remove fake Type and stock sorting from visible dropdown.
text = text.replace(
`const sortOptions: SortKey[] = [
  "Name A-Z",
  "Name Z-A",
  "Section",
  "Category",
  "Type",
  "Stock Low-High",
  "Stock High-Low",
  "Selling Low-High",
  "Selling High-Low",
  "Profit Low-High",
  "Profit High-Low",
];`,
`const sortOptions: SortKey[] = [
  "Name A-Z",
  "Name Z-A",
  "Section",
  "Category",
  "Selling Low-High",
  "Selling High-Low",
  "Profit Low-High",
  "Profit High-Low",
];`
);
// Filtering: remove Low Stock and Out of Stock from active filter logic.
text = text.replace(
`      const matchesAvailability =
        selectedAvailability === "All" ||
        item.status === selectedAvailability ||
        (selectedAvailability === "Low Stock" && isLowStock(item)) ||
        (selectedAvailability === "Out of Stock" && isOutOfStock(item));`,
`      const matchesAvailability =
        selectedAvailability === "All" ||
        item.status === selectedAvailability;`
);
// Sorting: remove type and stock behavior.
text = text.replace(
`      if (sortKey === "Type") return a.typeName.localeCompare(b.typeName);
      if (sortKey === "Stock Low-High") return (a.stock ?? 0) - (b.stock ?? 0);
      if (sortKey === "Stock High-Low") return (b.stock ?? 0) - (a.stock ?? 0);`,
``
);
// Stats: replace stock stats with menu/catalog stats.
text = text.replace(
`  const stats = useMemo(() => {
    const availableItems = activeMenuItems.filter((i) => i.status === "Available").length;
    const shownItems = activeMenuItems.filter((i) => i.showInPOS).length;
    const hiddenItems = activeMenuItems.filter((i) => !i.showInPOS).length;
    const lowStockItems = activeMenuItems.filter(isLowStock).length;
    const outOfStockItems = activeMenuItems.filter(isOutOfStock).length;
    const stockCostValue = activeMenuItems.reduce(
      (sum, item) => sum + (item.stock ?? 0) * item.costPrice, 0
    );
    const potentialProfit = activeMenuItems.reduce(
      (sum, item) => sum + (item.stock ?? 0) * getProfit(item), 0
    );
    return {
      totalItems: activeMenuItems.length, availableItems, shownItems, hiddenItems,
      lowStockItems, outOfStockItems, stockCostValue, potentialProfit,
    };
  }, [activeMenuItems]);`,
`  const stats = useMemo(() => {
    const availableItems = activeMenuItems.filter((i) => i.status === "Available").length;
    const shownItems = activeMenuItems.filter((i) => i.showInPOS).length;
    const hiddenItems = activeMenuItems.filter((i) => !i.showInPOS).length;
    const activeDepartments = activeSections.length;
    const activeCategoriesCount = activeCategories.length;
    const averagePrice =
      activeMenuItems.length > 0
        ? activeMenuItems.reduce((sum, item) => sum + item.price, 0) / activeMenuItems.length
        : 0;
    const averageMargin =
      activeMenuItems.length > 0
        ? Math.round(
            activeMenuItems.reduce((sum, item) => sum + getMargin(item), 0) /
              activeMenuItems.length
          )
        : 0;
    return {
      totalItems: activeMenuItems.length,
      availableItems,
      shownItems,
      hiddenItems,
      activeDepartments,
      activeCategoriesCount,
      averagePrice,
      averageMargin,
    };
  }, [activeCategories.length, activeMenuItems, activeSections.length]);`
);
// Metrics: replace Low Stock KPI with Shown in POS.
text = text.replace(
`<KpiCard
  label="Low Stock"
  value={stats.lowStockItems}
  sub="need attention"
  color="amber"
  icon={<AlertTriangle className="h-5 w-5" />}
  active={activeMetric === "lowStock"}
  onClick={() => applyMetric("lowStock")}
/>`,
`<KpiCard
  label="Shown in POS"
  value={stats.shownItems}
  sub="visible to billing"
  color="amber"
  icon={<Eye className="h-5 w-5" />}
  active={activeMetric === "shown"}
  onClick={() => applyMetric("shown")}
/>`
);
// Financial strip: replace stock financials with catalog summary.
text = text.replace(
`        {[
          { label: "Shown in POS", value: \`\${stats.shownItems} items\` },
          { label: "Out of Stock", value: \`\${stats.outOfStockItems} items\` },
          { label: "Stock Cost", value: formatMoney(stats.stockCostValue) },
          { label: "Potential Profit", value: formatMoney(stats.potentialProfit) },
        ].map(({ label, value }) => (`,
`        {[
          { label: "Departments", value: \`\${stats.activeDepartments} active\` },
          { label: "Categories", value: \`\${stats.activeCategoriesCount} active\` },
          { label: "Average Price", value: formatMoney(stats.averagePrice) },
          { label: "Average Margin", value: \`\${stats.averageMargin}%\` },
        ].map(({ label, value }) => (`
);
// applyMetric: remove low-stock and add shown.
text = text.replace(
`    if (metric === "low-stock") { setSelectedAvailability("Low Stock"); setSelectedVisibility("All"); }
    if (metric === "hidden") { setSelectedVisibility("Hidden from POS"); setSelectedAvailability("All"); }`,
`    if (metric === "shown") { setSelectedVisibility("Shown in POS"); setSelectedAvailability("All"); }
    if (metric === "hidden") { setSelectedVisibility("Hidden from POS"); setSelectedAvailability("All"); }`
);
// Table header: remove visible Stock column if present.
text = text.replace(
  /<th className="px-5 py-3 text-left">Stock<\/th>\s*/g,
  ""
);
// Table body: remove stock cell block.
text = text.replace(
/\s*{\s*\/\* Stock \*\/\s*}\s*<td className="px-5 py-4">\s*<p className=\{`text-lg font-bold tabular-nums \$\{getStockTone\(item\)\}`\}>\s*\{item\.stock \?\? 0\}\s*<\/p>\s*<p className="mt-0\.5 text-\[11px\] text-slate-400 dark:text-slate-500">\s*limit \{item\.lowStockLimit \?\? 0\}\s*<\/p>\s*<\/td>/g,
""
);
// Replace stock-oriented wording if any remains visible.
text = text.replaceAll("Low Stock", "Unavailable");
text = text.replaceAll("Out of Stock", "Unavailable");
text = text.replaceAll("Stock Cost", "Catalog Cost");
text = text.replaceAll("Potential Profit", "Average Margin");
// Make activeMetric compatible if old value remained.
text = text.replaceAll('activeMetric === "lowStock"', 'activeMetric === "shown"');
text = text.replaceAll('applyMetric("lowStock")', 'applyMetric("shown")');
// Make table grid columns safer if stock column count existed.
text = text.replaceAll(
  "grid-cols-[1.15fr_0.85fr_0.85fr_0.9fr_0.9fr_0.75fr_0.75fr_90px]",
  "grid-cols-[1.2fr_0.9fr_0.9fr_0.9fr_0.75fr_0.75fr_90px]"
);
fs.writeFileSync(file, text, "utf8");
console.log("Menu frontend Phase 2B patched safely.");
console.log("Backup created:");
console.log(backup);
