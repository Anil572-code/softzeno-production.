const fs = require("fs");
const path = require("path");
const filePath = path.join(process.cwd(), "src", "app", "inventory", "page.tsx");
if (!fs.existsSync(filePath)) {
  throw new Error("Cannot find src/app/inventory/page.tsx. Run this from app/frontend.");
}
let text = fs.readFileSync(filePath, "utf8");
const original = text;
const backupDir = path.join(process.cwd(), "backup-inventory");
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(
  backupDir,
  `page.tsx.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`
);
fs.writeFileSync(backupPath, original, "utf8");
function mustReplace(label, search, replacement) {
  const before = text;
  if (search instanceof RegExp) {
    text = text.replace(search, replacement);
  } else {
    text = text.replace(search, replacement);
  }
  if (before === text) {
    throw new Error(`Patch failed at: ${label}`);
  }
  console.log(`OK: ${label}`);
}
function replaceIfFound(label, search, replacement) {
  const before = text;
  if (search instanceof RegExp) {
    text = text.replace(search, replacement);
  } else {
    text = text.replace(search, replacement);
  }
  if (before === text) {
    console.log(`SKIP: ${label}`);
  } else {
    console.log(`OK: ${label}`);
  }
}
/**
 * 1) Add clean stock action reason constants.
 */
replaceIfFound(
  "add stock default reason sentinel",
  `const STOCK_ACTION_OTHER_REASON_VALUE = "__OTHER_STOCK_ACTION_REASON__";`,
  `const STOCK_ACTION_OTHER_REASON_VALUE = "__OTHER_STOCK_ACTION_REASON__";
const STOCK_ACTION_DEFAULT_REASON_VALUE = "__DEFAULT_STOCK_ACTION_REASON__";`
);
if (!text.includes("const STOCK_ACTION_DEFAULT_REASON_LABELS")) {
  mustReplace(
    "insert stock action reason helper functions",
    /const stockActions: Array<\{\s*value: StockActionType;\s*label: string;\s*\}> = \[[\s\S]*?\];/,
    (match) => `${match}
const STOCK_ACTION_DEFAULT_REASON_LABELS: Record<StockActionType, string> = {
  OPENING_STOCK: "Opening Stock",
  PURCHASE: "Purchase",
  CONSUMPTION: "Consumption",
  WASTAGE: "Wastage",
  ADJUSTMENT: "Adjustment",
  RETURN_TO_SUPPLIER: "Return to Supplier",
};
function getStockActionDefaultReasonLabel(actionType: StockActionType) {
  return STOCK_ACTION_DEFAULT_REASON_LABELS[actionType] || "Purchase";
}
function getStockActionReasonOptions(actionType: StockActionType) {
  return [
    {
      value: STOCK_ACTION_DEFAULT_REASON_VALUE,
      label: getStockActionDefaultReasonLabel(actionType),
    },
    {
      value: STOCK_ACTION_OTHER_REASON_VALUE,
      label: "Other",
    },
  ];
}
function getStockActionSubmitNote(
  actionType: StockActionType,
  reasonId: string,
  note: string,
) {
  const cleanNote = note.trim();
  if (reasonId === STOCK_ACTION_OTHER_REASON_VALUE) {
    return cleanNote || undefined;
  }
  return getStockActionDefaultReasonLabel(actionType);
}`
  );
}
/**
 * 2) Make stock form default reason safe.
 */
mustReplace(
  "initial stock form reason",
  `reasonId: "",\n batchNo: "",\n expiryDate: "",`,
  `reasonId: STOCK_ACTION_DEFAULT_REASON_VALUE,\n batchNo: "",\n expiryDate: "",`
);
replaceIfFound(
  "stock form dirty reason check",
  `stockForm.reasonId !== "" ||`,
  `(stockForm.reasonId !== "" && stockForm.reasonId !== STOCK_ACTION_DEFAULT_REASON_VALUE) ||`
);
mustReplace(
  "stock action save validation requires custom reason when Other",
  `(!stockForm.unitCost || Number(stockForm.unitCost) >= 0);`,
  `(!stockForm.unitCost || Number(stockForm.unitCost) >= 0) &&
  (stockForm.reasonId !== STOCK_ACTION_OTHER_REASON_VALUE ||
    stockForm.note.trim().length >= 2);`
);
/**
 * 3) Replace backend-driven reason options with strict action + Other options.
 */
mustReplace(
  "replace stockActionReasonOptions logic",
  /const stockActionReasonOptions = useMemo\(\(\) => \{[\s\S]*?\}, \[reasons, stockForm\.actionType\]\);\s*const stockActionUsesOtherReason =\s*stockForm\.reasonId === STOCK_ACTION_OTHER_REASON_VALUE;\s*useEffect\(\(\) => \{[\s\S]*?\}, \[reasons, stockForm\.actionType\]\);/,
  `const stockActionReasonOptions = useMemo(
    () => getStockActionReasonOptions(stockForm.actionType),
    [stockForm.actionType],
  );
  const stockActionUsesOtherReason =
    stockForm.reasonId === STOCK_ACTION_OTHER_REASON_VALUE;
  useEffect(() => {
    setStockForm((current) => {
      if (
        current.reasonId === STOCK_ACTION_DEFAULT_REASON_VALUE ||
        current.reasonId === STOCK_ACTION_OTHER_REASON_VALUE
      ) {
        return current;
      }
      return {
        ...current,
        reasonId: STOCK_ACTION_DEFAULT_REASON_VALUE,
        note: "",
      };
    });
  }, [stockForm.actionType]);`
);
/**
 * 4) Submit audit reason through note, no fake/old reasonId.
 */
mustReplace(
  "stock action submit reason and note",
  /reasonId:\s*stockForm\.reasonId &&\s*stockForm\.reasonId !== STOCK_ACTION_OTHER_REASON_VALUE\s*\?\s*stockForm\.reasonId\s*:\s*undefined,\s*batchNo:/,
  `reasonId: undefined,
  note: getStockActionSubmitNote(
  stockForm.actionType,
  stockForm.reasonId,
  stockForm.note,
  ),
  batchNo:`
);
replaceIfFound(
  "remove old stock action note submit line",
  `note: stockForm.note || undefined,\n`,
  ``
);
mustReplace(
  "reset stock form reason after save",
  `reasonId: "",\n  batchNo: "",\n  expiryDate: "",`,
  `reasonId: STOCK_ACTION_DEFAULT_REASON_VALUE,\n  batchNo: "",\n  expiryDate: "",`
);
/**
 * 5) Action change should reset to correct default, not empty/no reason.
 */
mustReplace(
  "action change resets default reason",
  `actionType: actionType as StockActionType,
                  reasonId: "",
                  note: "",
                }))`,
  `actionType: actionType as StockActionType,
                  reasonId: STOCK_ACTION_DEFAULT_REASON_VALUE,
                  note: "",
                }))`
);
/**
 * 6) Let PremiumCompactSelect hide the empty placeholder option when needed.
 */
mustReplace(
  "PremiumCompactSelect add includeEmptyOption prop",
  `function PremiumCompactSelect({
 label,
 value,
 placeholder,
 options,
 onChange,
}: {
 label: string;
 value: string;
 placeholder: string;
 options: Array<{ value: string; label: string }>;
 onChange: (value: string) => void;
}) {`,
  `function PremiumCompactSelect({
 label,
 value,
 placeholder,
 options,
 onChange,
 includeEmptyOption = true,
}: {
 label: string;
 value: string;
 placeholder: string;
 options: Array<{ value: string; label: string }>;
 onChange: (value: string) => void;
 includeEmptyOption?: boolean;
}) {`
);
mustReplace(
  "PremiumCompactSelect make empty option optional",
  /<button\s+type="button"\s+onClick=\{\(\) => \{\s+onChange\(""\);\s+setOpen\(false\);\s+\}\}\s+className=\{\[\s+"flex h-9 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-black transition",\s+!value\s+\? "bg-violet-600 text-white"\s+: "text-slate-500 hover:bg-slate-100 dark:text-white\/45 dark:hover:bg-white\/\[0\.06\]",\s+\]\.join\(" "\)\}\s+>\s+<span>\{placeholder\}<\/span>\s+\{!value \? <Check className="h-4 w-4" \/> : null\}\s+<\/button>/,
  `{includeEmptyOption ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className={[
                  "flex h-9 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-black transition",
                  !value
                    ? "bg-violet-600 text-white"
                    : "text-slate-500 hover:bg-slate-100 dark:text-white/45 dark:hover:bg-white/[0.06]",
                ].join(" ")}
              >
                <span>{placeholder}</span>
                {!value ? <Check className="h-4 w-4" /> : null}
              </button>
              ) : null}`
);
/**
 * 7) Replace Record Stock Action reason SelectField with compact premium dropdown.
 */
mustReplace(
  "replace stock action reason dropdown",
  /<SelectField\s+label="Reason"\s+value=\{stockForm\.reasonId\}\s+onChange=\{\(reasonId\) =>\s*setStockForm\(\(current\) => \(\{\s*\.\.\.current,\s*reasonId,\s*note:\s*reasonId === STOCK_ACTION_OTHER_REASON_VALUE\s*\?\s*current\.note\s*:\s*"",\s*\}\)\)\s*\}\s*>\s*\{stockActionReasonOptions\.map\(\(reason\) => \(\s*<option key=\{reason\.id\} value=\{reason\.id\}>\s*\{reason\.name\}\s*<\/option>\s*\)\)\}\s*<option value=\{STOCK_ACTION_OTHER_REASON_VALUE\}>Other<\/option>\s*<\/SelectField>\s*<Field\s+label="Note"\s+value=\{stockForm\.note\}\s+onChange=\{\(note\) =>\s*setStockForm\(\(current\) => \(\{ \.\.\.current, note \}\)\)\s*\}\s+placeholder=\{stockActionUsesOtherReason \? "Write custom reason\.\.\." : "Optional action note"\}\s+\/>/,
  `<PremiumCompactSelect
              label="Reason"
              value={stockForm.reasonId}
              placeholder="Select reason"
              includeEmptyOption={false}
              options={stockActionReasonOptions}
              onChange={(reasonId) =>
                setStockForm((current) => ({
                  ...current,
                  reasonId,
                  note:
                    reasonId === STOCK_ACTION_OTHER_REASON_VALUE
                      ? current.note
                      : "",
                }))
              }
            />
            {stockActionUsesOtherReason ? (
              <Field
                label="Other Reason"
                value={stockForm.note}
                onChange={(note) =>
                  setStockForm((current) => ({ ...current, note }))
                }
                placeholder="Write custom audit reason..."
              />
            ) : null}`
);
/**
 * 8) Fix unsaved changes modal light/dark styling.
 */
replaceIfFound(
  "unsaved overlay light mode",
  `className="absolute inset-0 z-[300] grid place-items-center rounded-[28px] bg-black/70 p-4 backdrop-blur-md"`,
  `className="absolute inset-0 z-[300] grid place-items-center rounded-[28px] bg-slate-950/35 p-4 backdrop-blur-md dark:bg-black/70"`
);
replaceIfFound(
  "unsaved card light mode",
  `className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-[#111118] p-5 shadow-2xl"`,
  `className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-5 shadow-[0_24px_80px_rgba(15,23,42,0.22)] dark:border-white/[0.08] dark:bg-[#111118] dark:shadow-2xl"`
);
replaceIfFound(
  "unsaved title color",
  `className="mt-2 text-lg font-black text-white"`,
  `className="mt-2 text-lg font-black text-slate-950 dark:text-white"`
);
replaceIfFound(
  "unsaved body color",
  `className="mt-2 text-sm font-semibold leading-6 text-slate-400"`,
  `className="mt-2 text-sm font-semibold leading-6 text-slate-600 dark:text-slate-400"`
);
replaceIfFound(
  "unsaved save button light mode",
  `className="h-10 rounded-xl border border-violet-400/20 bg-violet-500/15 text-sm font-black text-white transition hover:bg-violet-500/22 disabled:cursor-not-allowed disabled:opacity-40"`,
  `className="h-10 rounded-xl border border-violet-300 bg-violet-600 text-sm font-black text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/20 dark:bg-violet-500/15 dark:hover:bg-violet-500/22"`
);
replaceIfFound(
  "unsaved discard button light mode",
  `className="h-10 rounded-xl border border-rose-400/20 bg-rose-500/10 text-sm font-black text-rose-200 transition hover:bg-rose-500/15"`,
  `className="h-10 rounded-xl border border-rose-200 bg-rose-50 text-sm font-black text-rose-600 transition hover:bg-rose-100 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"`
);
replaceIfFound(
  "unsaved cancel button light mode",
  `className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.04] text-sm font-black text-slate-300 transition hover:bg-white/[0.07]"`,
  `className="h-10 rounded-xl border border-slate-200 bg-slate-50 text-sm font-black text-slate-600 transition hover:bg-slate-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.07]"`
);
/**
 * 9) Safety checks.
 */
if (text.includes("SelectField\n              label=\"Reason\"")) {
  throw new Error("Reason dropdown still uses SelectField. Patch stopped.");
}
if (text.includes("reasonId: \"\",\n                  note: \"\"")) {
  throw new Error("Action change still resets reasonId to empty. Patch stopped.");
}
fs.writeFileSync(filePath, text, "utf8");
console.log("");
console.log("DONE: Inventory reason dropdown + unsaved popup patched.");
console.log("Backup created:");
console.log(backupPath);
