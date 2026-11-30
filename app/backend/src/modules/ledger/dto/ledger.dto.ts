export type LedgerAccountTypeValue =
  | "Customer"
  | "Supplier"
  | "Staff"
  | "Owner"
  | "Other";
export type LedgerAccountStatusValue = "Active" | "Inactive" | "Blocked" | "Archived";
export type LedgerEntryDirectionValue = "Debit" | "Credit";
export type LedgerReceivedTenderMethodValue =
  | "Cash"
  | "Card"
  | "DigitalPayment"
  | "BankTransfer"
  | "Cheque";
export type LedgerSupplierPaymentMethodValue = "Cash" | "BankTransfer" | "Cheque";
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
  method?: LedgerReceivedTenderMethodValue;
  referenceNumber?: string;
  provider?: string;
  acceptanceProfileId?: string;
  bankName?: string;
  channel?:
    | "Wallet"
    | "ManualBankTransfer"
    | "Cheque"
    | "OtherElectronic";
  terminalReference?: string;
  bankAccountId?: string;
  chequeDate?: string;
  chequeBranchName?: string;
  note?: string;
  discountMode?: "NONE" | "AMOUNT" | "PERCENT";
  discountValue?: number | string;
  discountReason?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
};

export type CustomerAdvanceReceiptDto = {
  accountId?: string;
  amount?: number | string;
  method?: LedgerReceivedTenderMethodValue;
  referenceNumber?: string;
  provider?: string;
  acceptanceProfileId?: string;
  bankName?: string;
  channel?:
    | "Wallet"
    | "ManualBankTransfer"
    | "Cheque"
    | "OtherElectronic";
  terminalReference?: string;
  bankAccountId?: string;
  chequeDate?: string;
  chequeBranchName?: string;
  note?: string;
};

export type CustomerAdvanceAllocationDto = {
  accountId?: string;
  sourceEntryId?: string;
  amount?: number | string;
  note?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
};

export type ReverseCustomerAdvanceAllocationDto = {
  allocationAuditEventId?: string;
  reason?: string;
};

export type ReceivableWriteOffRequestDto = {
  accountId?: string;
  amount?: number | string;
  reason?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
};

export type ReceivableWriteOffDecisionDto = {
  reason?: string;
};

export type ReceivableWriteOffReversalDto = {
  reason?: string;
};
export type SupplierAdvanceReceiptDto = {
  accountId?: string;
  amount?: number | string;
  method?: LedgerSupplierPaymentMethodValue;
  referenceNumber?: string;
  bankAccountId?: string;
  chequeDate?: string;
  note?: string;
};

export type SupplierAdvanceAllocationDto = {
  accountId?: string;
  sourceEntryId?: string;
  amount?: number | string;
  note?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
};

export type ReverseSupplierAdvanceAllocationDto = {
  allocationAuditEventId?: string;
  reason?: string;
};

export type SupplierPaymentDto = {
  accountId?: string;
  amount?: number | string;
  method?: LedgerSupplierPaymentMethodValue;
  referenceNumber?: string;
  bankAccountId?: string;
  chequeDate?: string;
  note?: string;
  allocations?: Array<{
    targetEntryId?: string;
    amount?: number | string;
    note?: string;
  }>;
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
