export type CashMovementDirectionInput =
  | "Cash In"
  | "Cash Out"
  | "CashIn"
  | "CashOut"
  | "CASH_IN"
  | "CASH_OUT";
export type CreateCashMovementDto = {
  direction?: CashMovementDirectionInput;
  amount?: number | string;
  reason?: string;
  counterpartyName?: string;
  referenceNumber?: string;
  note?: string;
};
