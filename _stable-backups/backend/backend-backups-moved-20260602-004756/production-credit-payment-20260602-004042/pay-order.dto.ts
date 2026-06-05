export type PayOrderPartDto = {
  method?: "Cash" | "QR" | "Card" | "Credit";
  amount?: number | string;
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
};
export type PayOrderDto = {
  parts?: PayOrderPartDto[];
  note?: string;
  accountId?: string;
  accountName?: string;
};
