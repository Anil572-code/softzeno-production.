export type PayOrderPartDto = {
  method?: "Cash" | "QR" | "Card" | "Credit";
  amount?: number | string;
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  // Production credit support
  ledgerAccountId?: string;
  accountId?: string;
  note?: string;
};
export type PayOrderDto = {
  parts?: PayOrderPartDto[];
  note?: string;
};
