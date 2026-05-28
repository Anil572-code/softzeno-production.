export type SettlePaymentsDto = {
  paymentIds?: string[];
  settlementReference?: string;
  bankName?: string;
  settlementNote?: string;
};
