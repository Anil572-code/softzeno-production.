from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\inventory\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# Remove leftover old BatchesTable tail that starts after the new BatchesTable.
text, batches_removed = re.subn(
    r'\n:\s*\{\s*batches:\s*InventoryStockBatch\[\];\s*\}\)\s*\{[\s\S]*?(?=\nfunction AlertsContent\()',
    '\n',
    text,
    count=1,
)
# Remove leftover old AlertsContent tail + old AlertBox component.
text, alerts_removed = re.subn(
    r'\n:\s*\{\s*lowStockItems:\s*InventoryItem\[\];\s*outOfStockItems:\s*InventoryItem\[\];\s*expiryAlerts:\s*InventoryStockBatch\[\];\s*\}\)\s*\{[\s\S]*?(?=\nfunction RecipeMappingContent\()',
    '\n',
    text,
    count=1,
)
if batches_removed == 0:
    print("Warning: old BatchesTable tail was not found.")
else:
    print("Removed old BatchesTable tail.")
if alerts_removed == 0:
    print("Warning: old AlertsContent tail was not found.")
else:
    print("Removed old AlertsContent tail and old AlertBox.")
path.write_text(text, encoding="utf-8")
print("Inventory broken duplicate tails cleaned.")
