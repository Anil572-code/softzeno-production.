from pathlib import Path
import re
path = Path(r".\app\frontend\src\app\menu\page.tsx")
text = path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. KPI inactive cards: remove white outlines, use premium colored outlines.
# ------------------------------------------------------------
text = text.replace(
    '"border-white/[0.07] bg-[#080b12] hover:border-sky-400/22 hover:bg-[#0a1018]"',
    '"border-sky-400/16 bg-[#080b12] hover:border-sky-400/30 hover:bg-sky-500/[0.035]"',
)
text = text.replace(
    '"border-white/[0.07] bg-[#080b12] hover:border-emerald-400/22 hover:bg-[#0a1015]"',
    '"border-emerald-400/16 bg-[#080b12] hover:border-emerald-400/30 hover:bg-emerald-500/[0.035]"',
)
text = text.replace(
    '"border-white/[0.07] bg-[#080b12] hover:border-amber-400/22 hover:bg-[#100e08]"',
    '"border-amber-400/16 bg-[#080b12] hover:border-amber-400/30 hover:bg-amber-500/[0.035]"',
)
text = text.replace(
    '"border-white/[0.07] bg-[#080b12] hover:border-rose-400/22 hover:bg-[#10090d]"',
    '"border-rose-400/16 bg-[#080b12] hover:border-rose-400/30 hover:bg-rose-500/[0.035]"',
)
text = text.replace(
    '"border-white/[0.07] bg-[#080b12] hover:border-slate-400/18 hover:bg-[#0b0d13]"',
    '"border-slate-400/14 bg-[#080b12] hover:border-slate-300/22 hover:bg-white/[0.03]"',
)
# Extra cleanup if old white inactive classes still exist inside KpiCard.
kpi_start = text.find("function KpiCard(")
kpi_end = text.find("\nfunction FilterSelect", kpi_start)
if kpi_start == -1 or kpi_end == -1:
    raise SystemExit("Could not find KpiCard boundary.")
kpi_block = text[kpi_start:kpi_end]
kpi_block = kpi_block.replace("border-white/[0.07] bg-[#080b12]", "border-slate-400/14 bg-[#080b12]")
kpi_block = kpi_block.replace("hover:border-white/", "hover:border-slate-300/")
text = text[:kpi_start] + kpi_block + text[kpi_end:]
# ------------------------------------------------------------
# 2. Restore button: remove glow that appears outside button.
# ------------------------------------------------------------
text = text.replace(
    "hover:shadow-[0_12px_30px_rgba(16,185,129,0.18)]",
    "hover:shadow-none",
)
text = text.replace(
    "hover:shadow-[0_14px_35px_rgba(16,185,129,0.22)]",
    "hover:shadow-none",
)
# Make restore button clean, contained, and premium.
text = text.replace(
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-200 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white hover:shadow-none active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"',
    'className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-200 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"',
)
# ------------------------------------------------------------
# 3. Top-right Deleted info: convert from two-row block to single-row chip.
# ------------------------------------------------------------
old_deleted = '''            <div className="rounded-xl border border-slate-700/55 bg-slate-900/70 px-3 py-2 text-right">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">
                Deleted
              </p>
              <p className="text-base font-black leading-none text-white">
                {items.length}
              </p>
            </div>'''
new_deleted = '''            <div className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-700/55 bg-slate-900/70 px-3">
              <span className="text-[9px] font-black uppercase tracking-[0.18em] text-white/35">
                Deleted
              </span>
              <span className="text-sm font-black text-white">
                {items.length}
              </span>
            </div>'''
if old_deleted not in text:
    # fallback for slightly changed spacing
    pattern = r'''            <div className="rounded-xl border border-slate-700/55 bg-slate-900/70 px-3 py-2 text-right">\s*
              <p className="text-\[9px\] font-black uppercase tracking-\[0\.18em\] text-white/35">\s*
                Deleted\s*
              </p>\s*
              <p className="text-base font-black leading-none text-white">\s*
                \{items\.length\}\s*
              </p>\s*
            </div>'''
    text, count = re.subn(pattern, new_deleted, text, count=1)
    if count != 1:
        raise SystemExit("Could not replace Deleted info chip.")
else:
    text = text.replace(old_deleted, new_deleted, 1)
# ------------------------------------------------------------
# Safety checks
# ------------------------------------------------------------
trash_start = text.find("function MenuTrashModal(")
trash_end = text.find("\nfunction MenuSetupModal", trash_start)
if trash_start == -1 or trash_end == -1:
    raise SystemExit("Could not find MenuTrashModal boundary.")
trash_block = text[trash_start:trash_end]
checks = [
    "inline-flex h-10 items-center gap-2 rounded-xl",
    "Deleted",
    "hover:shadow-none",
    "overflow-hidden rounded-xl bg-emerald-500/12",
]
missing = [c for c in checks if c not in trash_block and c not in text]
if missing:
    raise SystemExit("Patch incomplete. Missing: " + ", ".join(missing))
path.write_text(text, encoding="utf-8")
print("Final small polish applied: KPI inactive outlines, restore glow, deleted single-row chip.")
