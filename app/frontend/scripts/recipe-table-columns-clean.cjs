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
  `page.tsx.recipe-table-columns-clean.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, text, "utf8");
const oldGrid = "grid-cols-[minmax(300px,1.5fr)_100px_110px_110px_125px_120px_130px]";
const newGrid = "grid-cols-[minmax(340px,1.6fr)_150px_120px_120px_140px_160px]";
if (!text.includes(oldGrid)) {
  throw new Error("Could not find old recipe table grid. Send current RecipeMappingContent if this fails.");
}
text = text.split(oldGrid).join(newGrid);
text = text.replaceAll("<div>Rows</div>", "<div>Ingredients</div>");
text = text.replace(
  `<div>Linked Stock</div>
 <div className="text-right">Action</div>`,
  `<div className="text-right">Action</div>`
);
text = text.replace(
  `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.ingredients.length}
 </p>`,
  `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.ingredients.length} item{row.ingredients.length === 1 ? "" : "s"}
 </p>`
);
text = text.replace(
  `<p className="text-sm font-black text-slate-950 dark:text-white">
 {row.linkedStockCount}
 </p>
 `,
  ``
);
text = text.replaceAll(">Edit</button>", ">Edit Mapping</button>");
const contentStart = text.indexOf("function RecipeMappingContent(");
const contentEnd = text.indexOf("function Info(", contentStart);
const content = contentEnd === -1 ? text.slice(contentStart) : text.slice(contentStart, contentEnd);
if (content.includes("<div>Rows</div>")) {
  throw new Error("Rows column still exists.");
}
if (content.includes("<div>Linked Stock</div>")) {
  throw new Error("Linked Stock column still exists.");
}
if (content.includes("{row.linkedStockCount}")) {
  throw new Error("Linked stock value still exists.");
}
if (!content.includes("Edit Mapping")) {
  throw new Error("Edit Mapping button missing.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Recipe table now uses one Ingredients column and one Edit Mapping action.");
console.log("Backup:");
console.log(backupPath);
