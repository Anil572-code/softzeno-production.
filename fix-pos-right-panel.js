const fs = require("fs");

const path = "src/app/pos/page.tsx";
let text = fs.readFileSync(path, "utf8");

fs.copyFileSync(path, `${path}.bak-right-panel-fill-height`);

// Fix broken encoding leftovers.
const replacements = [
  ["Ãƒâ€šÂ·", "·"],
  ["Ãƒâ€š", ""],
  ["Â·", "·"],
  ["Â", ""],
  ["â€”", "—"],
  ["â€“", "–"],
  ["â€˜", "'"],
  ["â€™", "'"],
  ["â€œ", '"'],
  ["â€", '"'],
];

for (const [from, to] of replacements) {
  text = text.split(from).join(to);
}

// Right panel should occupy full available height.
text = text.replace(
  'className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)]"',
  'className="xl:sticky xl:top-4 xl:h-[calc(100vh-2rem)]"'
);

text = text.replace(
  'className="flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white/95 shadow-sm backdrop-blur dark:border-white/[0.07] dark:bg-[rgba(8,12,20,0.96)]"',
  'className="flex h-full min-h-0 flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white/95 shadow-sm backdrop-blur dark:border-white/[0.07] dark:bg-[rgba(8,12,20,0.96)]"'
);

// Remove right-panel inner scrolling.
text = text.replace(
  'className="flex-1 overflow-y-auto p-5"',
  'className="flex min-h-0 flex-1 flex-col overflow-hidden p-5"'
);

text = text.replace(
  'className="flex-1 overflow-y-auto p-4"',
  'className="flex min-h-0 flex-1 flex-col overflow-hidden p-4"'
);

// Make the free table availability card fill body area.
text = text.replace(
  'className="grid min-h-[360px] place-items-center rounded-[24px] border border-emerald-500/18 bg-emerald-500/[0.08] p-8 text-center dark:border-emerald-400/20 dark:bg-emerald-500/10"',
  'className="grid min-h-0 flex-1 place-items-center rounded-[24px] border border-emerald-500/18 bg-emerald-500/[0.08] p-8 text-center dark:border-emerald-400/20 dark:bg-emerald-500/10"'
);

// Make no-table empty state fill body area too.
text = text.replace(
  'className="grid min-h-[360px] place-items-center rounded-[22px] border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center dark:border-white/[0.08] dark:bg-black/20"',
  'className="grid min-h-0 flex-1 place-items-center rounded-[22px] border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center dark:border-white/[0.08] dark:bg-black/20"'
);

// Make occupied/reserved cards fill better when no cart is open.
text = text.replace(
  'className="rounded-[24px] border border-red-500/18 bg-red-500/[0.07] p-5 dark:border-red-400/20 dark:bg-red-500/10"',
  'className="flex min-h-0 flex-1 flex-col justify-center rounded-[24px] border border-red-500/18 bg-red-500/[0.07] p-5 dark:border-red-400/20 dark:bg-red-500/10"'
);

text = text.replace(
  'className="rounded-[24px] border border-amber-500/20 bg-amber-500/[0.08] p-5 dark:border-amber-400/20 dark:bg-amber-500/10"',
  'className="flex min-h-0 flex-1 flex-col justify-center rounded-[24px] border border-amber-500/20 bg-amber-500/[0.08] p-5 dark:border-amber-400/20 dark:bg-amber-500/10"'
);

// Make footer always stay bottom and compact.
text = text.replace(
  'className="border-t border-slate-200 p-4 dark:border-white/[0.08]"',
  'className="shrink-0 border-t border-slate-200 p-4 dark:border-white/[0.08]"'
);

text = text.replace(
  'className="border-t border-slate-200 p-3.5 dark:border-white/[0.08]"',
  'className="shrink-0 border-t border-slate-200 p-4 dark:border-white/[0.08]"'
);

// Right panel should not show duplicate big whitespace below footer.
// Keep page-side scrolling only.
text = text.replace(
  'xl:grid-cols-[minmax(0,1fr)_390px]',
  'xl:grid-cols-[minmax(0,1fr)_390px]'
);

fs.writeFileSync(path, text, "utf8");

console.log("POS right panel height/scroll patch applied.");