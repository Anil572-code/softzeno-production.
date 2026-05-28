"use client";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
} from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";
type ModalTone = "default" | "success" | "warning" | "danger" | "info" | "violet";
const toneText: Record<ModalTone, string> = {
  default: "text-slate-600 dark:text-slate-300",
  success: "text-emerald-600 dark:text-emerald-300",
  warning: "text-amber-600 dark:text-amber-300",
  danger: "text-red-600 dark:text-red-300",
  info: "text-sky-600 dark:text-sky-300",
  violet: "text-violet-600 dark:text-violet-300",
};
const toneButton: Record<ModalTone, string> = {
  default:
    "border-slate-300/70 bg-slate-900 text-white hover:bg-slate-800 dark:border-white/10 dark:bg-white dark:text-slate-950 dark:hover:bg-white/90",
  success:
    "border-emerald-300/60 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/20",
  warning:
    "border-amber-300/60 bg-amber-500 text-slate-950 hover:bg-amber-400 dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-200 dark:hover:bg-amber-500/18",
  danger:
    "border-red-300/60 bg-red-600 text-white hover:bg-red-700 dark:border-red-400/25 dark:bg-red-500/12 dark:text-red-200 dark:hover:bg-red-500/18",
  info:
    "border-sky-300/60 bg-sky-600 text-white hover:bg-sky-700 dark:border-sky-400/25 dark:bg-sky-500/12 dark:text-sky-200 dark:hover:bg-sky-500/18",
  violet:
    "border-violet-300/60 bg-violet-600 text-white hover:bg-violet-700 dark:border-violet-400/25 dark:bg-violet-500/12 dark:text-violet-200 dark:hover:bg-violet-500/18",
};
export function ProfessionalPortal({
  children,
  zIndex = 140,
}: {
  children: ReactNode;
  zIndex?: number;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div style={{ zIndex }} className="fixed inset-0">
      {children}
    </div>,
    document.body,
  );
}
export function ProfessionalModal({
  open = true,
  eyebrow,
  title,
  description,
  tone = "default",
  size = "md",
  children,
  footer,
  onClose,
  closeOnBackdrop = true,
  closeOnEscape = true,
  hideCloseButton = false,
  strongBackdrop = false,
  zIndex = 140,
}: {
  open?: boolean;
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  tone?: ModalTone;
  size?: "sm" | "md" | "lg" | "xl";
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  hideCloseButton?: boolean;
  strongBackdrop?: boolean;
  zIndex?: number;
}) {
  const maxWidth =
    size === "sm"
      ? "max-w-md"
      : size === "lg"
        ? "max-w-2xl"
        : size === "xl"
          ? "max-w-4xl"
          : "max-w-lg";
  useEffect(() => {
    if (!open || !closeOnEscape) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      onClose();
    }
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [open, closeOnEscape, onClose]);
  if (!open) return null;
  return (
    <ProfessionalPortal zIndex={zIndex}>
      <div className="flex h-full w-full items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close modal backdrop"
          onClick={closeOnBackdrop ? onClose : undefined}
          className={`absolute inset-0 ${
            strongBackdrop
              ? "bg-slate-950/84 backdrop-blur-md"
              : "bg-slate-950/68 backdrop-blur-[3px]"
          }`}
        />
        <section
          role="dialog"
          aria-modal="true"
          onKeyDown={(event: ReactKeyboardEvent<HTMLElement>) => {
            if (event.key === "Escape") {
              event.stopPropagation();
            }
          }}
          className={`relative flex max-h-[88vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xl shadow-slate-950/15 dark:border-white/[0.08] dark:bg-[#090d14] dark:shadow-black/60`}
        >
          <header className="shrink-0 border-b border-slate-100 px-5 py-4 dark:border-white/[0.07]">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                {eyebrow ? (
                  <p
                    className={`text-[10px] font-black uppercase tracking-[0.22em] ${toneText[tone]}`}
                  >
                    {eyebrow}
                  </p>
                ) : null}
                <h2 className="mt-1.5 text-xl font-black tracking-tight text-slate-950 dark:text-white">
                  {title}
                </h2>
                {description ? (
                  <div className="mt-1.5 text-sm font-medium leading-6 text-slate-500 dark:text-white/40">
                    {description}
                  </div>
                ) : null}
              </div>
              {!hideCloseButton ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:text-white/45 dark:hover:bg-white/[0.07] dark:hover:text-white/75"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </header>
          {children ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {children}
            </div>
          ) : null}
          {footer ? (
            <footer className="shrink-0 border-t border-slate-100 bg-slate-50/70 px-5 py-4 dark:border-white/[0.07] dark:bg-white/[0.02]">
              {footer}
            </footer>
          ) : null}
        </section>
      </div>
    </ProfessionalPortal>
  );
}
export function ModalInfoGrid({
  rows,
}: {
  rows: Array<{
    label: string;
    value: ReactNode;
  }>;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-white/[0.06] dark:bg-white/[0.03]">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-start justify-between gap-4 border-b border-slate-200/60 py-2.5 last:border-b-0 dark:border-white/[0.06]"
        >
          <span className="text-xs font-bold text-slate-500 dark:text-white/35">
            {row.label}
          </span>
          <span className="max-w-[65%] text-right text-sm font-black text-slate-900 dark:text-white/80">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}
export function ModalWarning({
  title = "Action boundary",
  children,
  tone = "warning",
}: {
  title?: string;
  children: ReactNode;
  tone?: "warning" | "danger";
}) {
  const isDanger = tone === "danger";
  return (
    <div
      className={`flex gap-3 rounded-xl border p-3.5 ${
        isDanger
          ? "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/[0.06] dark:text-red-300"
          : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/[0.06] dark:text-amber-300"
      }`}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="text-sm font-black">{title}</p>
        <div className="mt-1 text-xs font-bold leading-5 opacity-85">
          {children}
        </div>
      </div>
    </div>
  );
}
export function ModalFooterActions({
  cancelLabel = "Cancel",
  confirmLabel = "Confirm",
  tone = "default",
  disabled = false,
  loading = false,
  onCancel,
  onConfirm,
  confirmIcon,
}: {
  cancelLabel?: string;
  confirmLabel?: string;
  tone?: ModalTone;
  disabled?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  confirmIcon?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button
        type="button"
        disabled={loading}
        onClick={onCancel}
        className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white px-4 text-xs font-black text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/60 dark:hover:bg-white/[0.07]"
      >
        {cancelLabel}
      </button>
      <button
        type="button"
        disabled={disabled || loading}
        onClick={onConfirm}
        className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-4 text-xs font-black transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${toneButton[tone]}`}
      >
        {confirmIcon}
        {loading ? "Please wait..." : confirmLabel}
      </button>
    </div>
  );
}

