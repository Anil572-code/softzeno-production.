"use client";
import {
  CheckCircle2,
  ChevronDown,
  ReceiptText,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { BodyPortal } from "./body-portal";
import { settlementClass, statusClass } from "./payment-ui-styles";
import type {
  PaymentStatus,
  SelectOption,
  SettlementStatus,
} from "./payment-types";
export function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <label className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 dark:text-white/30">
      {children}
    </label>
  );
}
export function SelectMenu<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);
  const selected = options.find((option) => option.value === value);
  return (
    <div ref={ref} className={`relative ${open ? "z-[300]" : "z-[20]"}`}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-left text-sm font-semibold text-slate-700 outline-none transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/65 dark:hover:border-white/15 dark:hover:bg-white/[0.07]"
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 dark:text-white/30 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open ? (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-[400] max-h-72 min-w-[180px] overflow-y-auto rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xl shadow-slate-300/30 dark:border-white/10 dark:bg-[#0d1117] dark:shadow-black/50">
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold transition ${
                  isSelected
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-white/60 dark:hover:bg-white/[0.05] dark:hover:text-white"
                }`}
              >
                <span>{option.label}</span>
                {isSelected ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
export function Btn({
  children,
  onClick,
  variant = "primary",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "danger" | "orange" | "purple" | "green";
  disabled?: boolean;
}) {
  const styles: Record<string, string> = {
    primary:
      "bg-slate-900 text-white shadow-sm shadow-slate-900/20 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-white/90",
    secondary:
      "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/65 dark:hover:border-white/15 dark:hover:bg-white/[0.08]",
    danger:
      "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15",
    orange:
      "border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15",
    purple:
      "border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/15",
    green:
      "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/15",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]}`}
    >
      {children}
    </button>
  );
}
export function IconBtn({
  icon,
  title,
  onClick,
  danger,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-lg border transition duration-150 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-35 ${
        danger
          ? "border-transparent bg-transparent text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:text-white/30 dark:hover:border-red-400/20 dark:hover:bg-red-500/10 dark:hover:text-red-300"
          : "border-transparent bg-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-700 dark:text-white/30 dark:hover:border-white/10 dark:hover:bg-white/[0.06] dark:hover:text-white/70"
      }`}
    >
      {icon}
    </button>
  );
}
export type EyebrowTone = "blue" | "emerald" | "purple" | "orange" | "red" | "cyan";
const eyebrowToneClass: Record<EyebrowTone, string> = {
  blue: "text-sky-600 dark:text-sky-400",
  emerald: "text-emerald-600 dark:text-emerald-400",
  purple: "text-violet-600 dark:text-violet-400",
  orange: "text-amber-600 dark:text-amber-400",
  red: "text-red-600 dark:text-red-400",
  cyan: "text-teal-600 dark:text-teal-400",
};
export function Card({
  children,
  eyebrow,
  eyebrowTone,
  title,
  subtitle,
  headerRight,
  className,
}: {
  children: ReactNode;
  eyebrow: string;
  eyebrowTone: EyebrowTone;
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm shadow-slate-200/25 dark:border-white/[0.07] dark:bg-[#0d1117] dark:shadow-none ${
        className ?? ""
      }`}
    >
      <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p
            className={`text-[9px] font-black uppercase tracking-[0.2em] ${eyebrowToneClass[eyebrowTone]}`}
          >
            {eyebrow}
          </p>
          <h2 className="mt-1 text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-1 text-[11px] font-medium leading-5 text-slate-400 dark:text-white/30">
              {subtitle}
            </p>
          ) : null}
        </div>
        {headerRight ? <div className="shrink-0">{headerRight}</div> : null}
      </div>
      {children}
    </div>
  );
}
export function StatTile({
  label,
  value,
  danger,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 ${
        danger
          ? "border-amber-200/70 bg-amber-50/60 dark:border-amber-400/15 dark:bg-amber-500/10"
          : "border-slate-100 bg-slate-50/60 dark:border-white/[0.05] dark:bg-white/[0.02]"
      }`}
    >
      <p
        className={`text-[10px] font-bold uppercase tracking-[0.14em] ${
          danger
            ? "text-amber-600 dark:text-amber-400"
            : "text-slate-400 dark:text-white/28"
        }`}
      >
        {label}
      </p>
      <p
        className={`mt-1.5 truncate text-lg font-black tracking-tight ${
          danger
            ? "text-amber-700 dark:text-amber-300"
            : "text-slate-900 dark:text-white"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
export function StatusBadge({
  status,
  className,
}: {
  status: PaymentStatus | SettlementStatus;
  className?: string;
}) {
  const style =
    status === "Pending" ||
    status === "Processing" ||
    status === "Partially Settled" ||
    status === "Not Required" ||
    status === "Settled" ||
    status === "Failed" ||
    status === "Disputed"
      ? settlementClass(status as SettlementStatus)
      : statusClass(status as PaymentStatus);
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style} ${
        className ?? ""
      }`}
    >
      {status}
    </span>
  );
}
export function Modal({
  children,
  title,
  eyebrow,
  onClose,
  tone,
  wide,
}: {
  children: ReactNode;
  title: string;
  eyebrow: string;
  onClose: () => void;
  tone: "blue" | "red" | "purple";
  wide?: boolean;
}) {
  const toneClass = {
    blue: "text-sky-600 dark:text-sky-400",
    red: "text-red-600 dark:text-red-400",
    purple: "text-violet-600 dark:text-violet-400",
  }[tone];
  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
        />
        <div
          className={`relative w-full ${
            wide ? "max-w-xl" : "max-w-md"
          } rounded-2xl border border-slate-200/70 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#080c14]`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p
                className={`text-[9px] font-black uppercase tracking-[0.2em] ${toneClass}`}
              >
                {eyebrow}
              </p>
              <h2 className="mt-1.5 text-xl font-black tracking-tight text-slate-900 dark:text-white">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-500 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.05] dark:text-white/50 dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </BodyPortal>
  );
}
export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-8 text-center dark:border-white/[0.06] dark:bg-white/[0.01]">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-300 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-white/20">
        <ReceiptText className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-bold text-slate-600 dark:text-white/45">
        {title}
      </p>
      <p className="mt-1 text-xs font-medium text-slate-400 dark:text-white/25">
        {message}
      </p>
    </div>
  );
}
