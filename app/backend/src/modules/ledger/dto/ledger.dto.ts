export type LedgerAccountTypeValue =
  | "Customer"
  | "Supplier"
  | "Staff"
  | "Owner"
  | "Other";
export type LedgerAccountStatusValue = "Active" | "Blocked" | "Archived";
export type LedgerEntryDirectionValue = "Debit" | "Credit";
export type LedgerPaymentMethodValue = "Cash" | "QR" | "Card";
export type CreateLedgerAccountDto = {
  type?: LedgerAccountTypeValue;
  code?: string;
  name?: string;
  phone?: string;
  email?: string;
  panOrVat?: string;
  address?: string;
  contactPerson?: string;
  creditLimit?: number | string;
  openingBalance?: number | string;
  notes?: string;
  nextFollowUpDate?: string;
  lastContactedAt?: string;
};
export type UpdateLedgerAccountDto = Partial<CreateLedgerAccountDto> & {
  status?: LedgerAccountStatusValue;
  blockedReason?: string;
  archivedReason?: string;
};
export type LedgerFollowUpDto = {
  nextFollowUpDate?: string;
  lastContactedAt?: string;
  contactedAt?: string;
  incrementReminder?: boolean;
  note?: string;
};
export type ManualLedgerAdjustmentDto = {
  accountId?: string;
  direction?: LedgerEntryDirectionValue;
  amount?: number | string;
  description?: string;
  note?: string;
  dueDate?: string;
};
export type CollectLedgerPaymentDto = {
  accountId?: string;
  amount?: number | string;
  method?: LedgerPaymentMethodValue;
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  note?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
};
export type SupplierPaymentDto = {
  accountId?: string;
  amount?: number | string;
  method?: LedgerPaymentMethodValue;
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  note?: string;
};
export type VoidLedgerEntryDto = {
  reason?: string;
};
export type LedgerLogsQueryDto = {
  accountId?: string;
  type?: LedgerAccountTypeValue | "All";
  kind?: string;
  status?: "All" | "Active" | "Voided";
  search?: string;
  take?: string;
};
