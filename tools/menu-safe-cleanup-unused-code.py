from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Clean unused lucide imports
# ------------------------------------------------------------
for unused in [
    "  PackageX,\n",
    "PackageX,\n",
    "  Coins,\n",
    "Coins,\n",
    "  TrendingUp,\n",
    "TrendingUp,\n",
]:
    text = text.replace(unused, "")
# Fix minor import indentation from previous patches.
text = text.replace("Package,\nCheckCircle2,", "Package,\n  CheckCircle2,")
text = text.replace("EyeOff,\n  Eye,", "EyeOff,\n  Eye,")
# ------------------------------------------------------------
# 2. Remove unused stock helper functions
# ------------------------------------------------------------
text = re.sub(
    r'''function isLowStock\(item: SoftzenoMenuItem\) \{[\s\S]*?\n\}
function isOutOfStock\(item: SoftzenoMenuItem\) \{[\s\S]*?\n\}
function getStockTone\(item: SoftzenoMenuItem\) \{[\s\S]*?\n\}
''',
    "",
    text,
    count=1,
)
# ------------------------------------------------------------
# 3. Remove unused kpiColors object
# ------------------------------------------------------------
text = re.sub(
    r'''const kpiColors = \{[\s\S]*?\n\};\n\nfunction KpiCard''',
    "function KpiCard",
    text,
    count=1,
)
# ------------------------------------------------------------
# 4. Light formatting cleanup for KPI section only
# ------------------------------------------------------------
text = text.replace(
'''        <KpiCard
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
/>''',
'''        <KpiCard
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
)
# ------------------------------------------------------------
# 5. Check for suspicious mojibake leftovers
# ------------------------------------------------------------
leftovers = []
for line_no, line in enumerate(text.splitlines(), 1):
    if any(ch in line for ch in ["Ã", "Â", "â", "�"]):
        leftovers.append(f"{line_no}: {line.strip()}")
path.write_text(text, encoding="utf-8")
if leftovers:
    print("Warning: suspicious characters remain:")
    print("\n".join(leftovers[:40]))
else:
    print("Menu safe cleanup completed. No mojibake leftovers found.")
