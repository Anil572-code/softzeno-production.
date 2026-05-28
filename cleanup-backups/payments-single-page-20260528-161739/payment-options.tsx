import {
  Banknote,
  FileSpreadsheet,
  ReceiptText,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import type { ReactNode } from "react";
import type {
  PaymentMethod,
  PaymentSource,
  PaymentStatus,
  PaymentView,
  SelectOption,
  SettlementStatus,
} from "./payment-types";
export const paymentMethodOptions: SelectOption<"All" | PaymentMethod>[] = [
  { label: "All methods", value: "All" },
  { label: "Cash", value: "Cash" },
  { label: "QR", value: "QR" },
  { label: "Card", value: "Card" },
  { label: "Credit", value: "Credit" },
  { label: "Mixed", value: "Mixed" },
];
export const paymentStatusOptions: SelectOption<"All" | PaymentStatus>[] = [
  { label: "All status", value: "All" },
  { label: "Pending", value: "Pending" },
  { label: "Completed", value: "Completed" },
  { label: "Partially Settled", value: "Partially Settled" },
  { label: "Settled", value: "Settled" },
  { label: "Refunded", value: "Refunded" },
  { label: "Voided", value: "Voided" },
  { label: "Failed", value: "Failed" },
];
export const settlementStatusOptions: SelectOption<"All" | SettlementStatus>[] = [
  { label: "All settlement", value: "All" },
  { label: "Not Required", value: "Not Required" },
  { label: "Pending", value: "Pending" },
  { label: "Processing", value: "Processing" },
  { label: "Partially Settled", value: "Partially Settled" },
  { label: "Settled", value: "Settled" },
  { label: "Failed", value: "Failed" },
  { label: "Disputed", value: "Disputed" },
];
export const sourceOptions: SelectOption<"All" | PaymentSource>[] = [
  { label: "All sources", value: "All" },
  { label: "POS Invoice", value: "POS Invoice" },
  { label: "Ledger Collection", value: "Ledger Collection" },
  { label: "Supplier Payment", value: "Supplier Payment" },
  { label: "Staff Settlement", value: "Staff Settlement" },
  { label: "Manual", value: "Manual" },
];
export const viewItems: { key: PaymentView; label: string; icon: ReactNode }[] = [
  {
    key: "Payments",
    label: "Payments",
    icon: <ReceiptText className="h-4 w-4" />,
  },
  {
    key: "Cash Drawer",
    label: "Cash Drawer",
    icon: <Banknote className="h-4 w-4" />,
  },
  {
    key: "Settlement",
    label: "Settlement",
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    key: "Audit",
    label: "Audit",
    icon: <FileSpreadsheet className="h-4 w-4" />,
  },
  {
    key: "Reports",
    label: "Reports",
    icon: <WalletCards className="h-4 w-4" />,
  },
];
export const viewToneStyles: Record<
  PaymentView,
  {
    active: string;
    icon: string;
  }
> = {
  Payments: {
    active:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/16 dark:bg-emerald-500/[0.07] dark:text-emerald-300",
    icon: "text-emerald-600 dark:text-emerald-300",
  },
  "Cash Drawer": {
    active:
      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/16 dark:bg-sky-500/[0.07] dark:text-sky-300",
    icon: "text-sky-600 dark:text-sky-300",
  },
  Settlement: {
    active:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/16 dark:bg-amber-500/[0.07] dark:text-amber-300",
    icon: "text-amber-600 dark:text-amber-300",
  },
  Audit: {
    active:
      "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-400/16 dark:bg-violet-500/[0.07] dark:text-violet-300",
    icon: "text-violet-600 dark:text-violet-300",
  },
  Reports: {
    active:
      "border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-400/16 dark:bg-cyan-500/[0.07] dark:text-cyan-300",
    icon: "text-cyan-600 dark:text-cyan-300",
  },
};
