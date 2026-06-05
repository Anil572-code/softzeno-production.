from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
before = text
# Remove duplicate old BatchesTable prop tail:
# }: {
#  batches: InventoryStockBatch[];
# }) {
#  ...
# }
# before the real/new AlertsContent function.
text, batches_removed = re.subn(
    r'\n\}\s*:\s*\{\s*batches:\s*InventoryStockBatch\[\];\s*\}\)\s*\{[\s\S]*?(?=\nfunction AlertsContent\()',
    '\n',
    text,
    count=1,
)
# Remove duplicate old AlertsContent prop tail:
# }: {
#  lowStockItems: InventoryItem[];
#  outOfStockItems: InventoryItem[];
#  expiryAlerts: InventoryStockBatch[];
# }) {
#  ...
# }
# before RecipeMappingContent.
text, alerts_removed = re.subn(
    r'\n\}\s*:\s*\{\s*lowStockItems:\s*InventoryItem\[\];\s*outOfStockItems:\s*InventoryItem\[\];\s*expiryAlerts:\s*InventoryStockBatch\[\];\s*\}\)\s*\{[\s\S]*?(?=\nfunction RecipeMappingContent\()',
    '\n',
    text,
    count=1,
)
if batches_removed == 0:
    print("WARNING: duplicate BatchesTable tail not found.")
else:
    print("Removed duplicate BatchesTable tail.")
if alerts_removed == 0:
    print("WARNING: duplicate AlertsContent tail not found.")
else:
    print("Removed duplicate AlertsContent tail.")
if text == before:
    raise SystemExit("No cleanup was applied. Send lines around 6410-6675.")
path.write_text(text, encoding="utf-8")
print("Duplicate function tails cleaned.")
