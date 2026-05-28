const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx");
}
let text = fs.readFileSync(filePath, "utf8");
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.remove-duplicate-cost-label.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const oldBlock = `<div className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 py-1.5">
 <p className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-500">Cost</p>
 <p className="text-sm font-black text-white">{formatMoney(lineCost)}</p>
 </div>`;
const newBlock = `<div className="flex h-10 items-center rounded-xl border border-white/[0.08] bg-white/[0.035] px-3">
 <p className="text-sm font-black text-white">{formatMoney(lineCost)}</p>
 </div>`;
if (!text.includes(oldBlock)) {
  throw new Error("Could not find duplicate Cost label block. Send current page.tsx if this fails.");
}
text = text.replace(oldBlock, newBlock);
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Removed duplicate Cost label from recipe ingredient row.");
console.log("Backup:");
console.log(backupPath);
