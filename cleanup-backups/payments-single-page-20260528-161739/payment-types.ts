export type PaymentView =
  | "Payments"
  | "Cash Drawer"
  | "Settlement"
  | "Audit"
  | "Reports";
export type PaymentMethod = "Cash" | "QR" | "Card" | "Credit" | "Mixed";
export type PaymentSource =
  | "POS Invoice"
  | "Ledger Collection"
  | "Supplier Payment"
  | "Staff Settlement"
  | "Manual";
export type PaymentStatus =
  | "Pending"
  | "Completed"
  | "Voided"
  | "Refunded"
  | "Partially Settled"
  | "Settled"
  | "Failed";
export type SettlementStatus =
  | "Not Required"
  | "Pending"
  | "Processing"
  | "Partially Settled"
  | "Settled"
  | "Failed"
  | "Disputed";
export type PaymentProvider =
  | "eSewa"
  | "Khalti"
  | "Fonepay"
  | "IME Pay"
  | "Bank QR"
  | "Card POS"
  | "Other";
export type PaymentDirection = "Cash In" | "Cash Out" | "No Cash Impact";
export type CashMovementModalType = "Cash In" | "Cash Out";
export type CashDateFilter = "Today" | "This Week" | "This Month" | "All" | "Custom";
export type SelectOption<T extends string> = {
  label: string;
  value: T;
};
export type PaymentPart = {
  id: string;
  method: Exclude<PaymentMethod, "Credit" | "Mixed">;
  amount: number;
  referenceNumber?: string;
  provider?: PaymentProvider;
  bankName?: string;
};
export type PaymentRecord = {
  id: string;
  receiptNumber: string;
  source: PaymentSource;
  sourceReference: string;
  accountId?: string;
  accountName?: string;
  method: PaymentMethod;
  amount: number;
  receivedAmount?: number;
  changeReturn?: number;
  referenceNumber?: string;
  provider?: PaymentProvider;
  bankName?: string;
  terminalId?: string;
  status: PaymentStatus;
  settlementStatus: SettlementStatus;
  receivedBy: string;
  receivedAt: string;
  cashSessionId?: string;
  parts?: PaymentPart[];
  settlementBatchId?: string;
  settlementReference?: string;
  settledAt?: string;
  settledBy?: string;
  settlementNote?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  refundReason?: string;
  refundedBy?: string;
  refundedAt?: string;
  refundedAmount?: number;
  note?: string;
};
export type BackendPendingAction =
  | "refund"
  | "void"
  | "settlement"
  | "cash-drawer"
  | "audit"
  | "settings";
export type BackendPendingModalState = {
  title: string;
  message: string;
  action: BackendPendingAction;
};
