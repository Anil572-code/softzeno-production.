import {
  Banknote,
  CreditCard,
  Landmark,
  QrCode,
  SplitSquareHorizontal,
} from "lucide-react";
import type { ReactNode } from "react";
import type {
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  SettlementStatus,
} from "./payment-types";
export function methodClass(method: PaymentMethod) {
  const map: Record<PaymentMethod, string> = {
    Cash: "border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-300",
    QR: "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300",
    Card: "border-teal-200/80 bg-teal-50 text-teal-700 dark:border-teal-400/20 dark:bg-teal-500/10 dark:text-teal-300",
    Credit:
      "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300",
    Mixed:
      "border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-300",
  };
  return map[method] ?? map.Mixed;
}
export function statusClass(status: PaymentStatus) {
  if (status === "Completed" || status === "Settled") {
    return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  }
  if (status === "Pending" || status === "Partially Settled") {
    return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300";
  }
  if (status === "Refunded") {
    return "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300";
  }
  return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300";
}
export function settlementClass(status: SettlementStatus) {
  if (status === "Settled") {
    return "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  }
  if (status === "Not Required") {
    return "border-slate-200/60 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40";
  }
  if (
    status === "Pending" ||
    status === "Processing" ||
    status === "Partially Settled"
  ) {
    return "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-300";
  }
  if (status === "Disputed") {
    return "border-violet-200/80 bg-violet-50 text-violet-700 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-300";
  }
  return "border-red-200/80 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300";
}
export function directionClass(direction: PaymentDirection) {
  if (direction === "Cash In") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-300";
  }
  if (direction === "Cash Out") {
    return "border-red-200 bg-red-50 text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-300";
  }
  return "border-slate-200/60 bg-slate-50 text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/40";
}
export function MethodIcon({ method }: { method: PaymentMethod }) {
  const icons: Record<PaymentMethod, ReactNode> = {
    Cash: <Banknote className="h-4 w-4" />,
    QR: <QrCode className="h-4 w-4" />,
    Card: <CreditCard className="h-4 w-4" />,
    Credit: <Landmark className="h-4 w-4" />,
    Mixed: <SplitSquareHorizontal className="h-4 w-4" />,
  };
  return <>{icons[method]}</>;
}
