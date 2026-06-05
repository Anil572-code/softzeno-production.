from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# 1. Import shared dropdown.
if 'SearchableDropdown' not in text:
    text = text.replace(
        'import { menuApi } from "../../services/api";',
        'import { SearchableDropdown } from "../../components/ui";\nimport { menuApi } from "../../services/api";',
        1,
    )
# 2. Remove old dropdown-specific imports.
text = text.replace("  ChevronDown,\n", "")
text = text.replace("  useRef,\n", "")
# Fix import formatting issue if present.
text = text.replace("CheckCircle2,\nEyeOff,", "CheckCircle2,\n  EyeOff,")
# 3. Replace local FilterSelect function with shared wrapper.
pattern = r'''function FilterSelect\(\{[\s\S]*?\n\}
function PillToggle'''
replacement = '''function FilterSelect({
  label, value, options, onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <SearchableDropdown
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: cleanDisplayText(option.label),
        }))}
        onChange={onChange}
        placeholder={`Select ${label}`}
        searchPlaceholder={`Search ${label.toLowerCase()}...`}
        emptyText={`No ${label.toLowerCase()} found`}
      />
    </div>
  );
}
function PillToggle'''
text, count = re.subn(pattern, replacement, text, count=1)
if count != 1:
    raise SystemExit("Could not replace local FilterSelect function.")
# 4. Fix KPI formatting safely.
old_kpi = '''        <KpiCard
  label="Total Items"
  value={stats.totalItems}
  sub="in catalog"
  color="blue"
  icon={<Package className="h-5 w-5" />}
  active={activeMetric === "total"}
  onClick={() => applyMetric("total")}
/>
<KpiCard
  label="Available"
  value={stats.availableItems}
  sub="ready to sell"
  color="emerald"
  icon={<CheckCircle2 className="h-5 w-5" />}
  active={activeMetric === "available"}
  onClick={() => applyMetric("available")}
/>
<KpiCard
  label="Shown in POS"
  value={stats.shownItems}
  sub="visible to billing"
  color="amber"
  icon={<Eye className="h-5 w-5" />}
  active={activeMetric === "shown"}
  onClick={() => applyMetric("shown")}
/>
<KpiCard
  label="Hidden from POS"
  value={stats.hiddenItems}
  sub="not visible"
  color="rose"
  icon={<EyeOff className="h-5 w-5" />}
  active={activeMetric === "hidden"}
  onClick={() => applyMetric("hidden")}
/>'''
new_kpi = '''        <KpiCard
          label="Total Items"
          value={stats.totalItems}
          sub="in catalog"
          color="blue"
          icon={<Package className="h-5 w-5" />}
          active={activeMetric === "total"}
          onClick={() => applyMetric("total")}
        />
        <KpiCard
          label="Available"
          value={stats.availableItems}
          sub="ready to sell"
          color="emerald"
          icon={<CheckCircle2 className="h-5 w-5" />}
          active={activeMetric === "available"}
          onClick={() => applyMetric("available")}
        />
        <KpiCard
          label="Shown in POS"
          value={stats.shownItems}
          sub="visible to billing"
          color="amber"
          icon={<Eye className="h-5 w-5" />}
          active={activeMetric === "shown"}
          onClick={() => applyMetric("shown")}
        />
        <KpiCard
          label="Hidden from POS"
          value={stats.hiddenItems}
          sub="not visible"
          color="rose"
          icon={<EyeOff className="h-5 w-5" />}
          active={activeMetric === "hidden"}
          onClick={() => applyMetric("hidden")}
        />'''
text = text.replace(old_kpi, new_kpi)
# 5. Guard old dropdown code is gone.
bad = []
for marker in [
    "const [open, setOpen]",
    "useRef<HTMLDivElement>",
    "document.addEventListener(\"mousedown\"",
    "<ChevronDown",
]:
    if marker in text:
        bad.append(marker)
if bad:
    raise SystemExit("Old dropdown leftovers still found: " + ", ".join(bad))
path.write_text(text, encoding="utf-8")
print("Menu page now uses shared SearchableDropdown.")
