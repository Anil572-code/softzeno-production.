export type SettlePaymentsDto = {
  paymentIds?: string[];
  settlementReference?: string;
  bankAccountId?: string;
  bankName?: string;
  settlementMethod?: string;
  settlementNote?: string;
};
