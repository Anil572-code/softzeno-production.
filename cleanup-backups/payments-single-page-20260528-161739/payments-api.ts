import { apiRequest } from "../../services/api";
export type BackendPaymentPart = {
  id: string;
  method: string;
  amount: number | string;
  referenceNumber?: string | null;
  provider?: string | null;
  bankName?: string | null;
};
export type BackendPaymentReceipt = {
  id: string;
  receiptNumber: string;
  source: string;
  sourceReference: string;
  accountId?: string | null;
  accountName?: string | null;
  method: string;
  amount: number | string;
  receivedAmount?: number | string | null;
  changeReturn?: number | string | null;
  referenceNumber?: string | null;
  provider?: string | null;
  bankName?: string | null;
  terminalId?: string;
  status: string;
  settlementStatus: string;
  receivedByName: string;
  receivedAt: string;
  cashSessionId?: string | null;
  parts?: BackendPaymentPart[];
  settlementBatchId?: string | null;
  settlementReference?: string | null;
  settledAt?: string | null;
  settledByName?: string | null;
  settlementNote?: string | null;
  voidReason?: string | null;
  voidedById?: string | null;
  voidedAt?: string | null;
  refundReason?: string | null;
  refundedById?: string | null;
  refundedAt?: string | null;
  refundedAmount?: number | string | null;
};
export type BackendCashSession = {
  id: string;
  sessionNumber: string;
  status: "OPEN" | "CLOSED" | string;
  terminalId?: string | null;
  openingCash: number | string;
  expectedCash: number | string;
  countedCash?: number | string | null;
  cashIn?: number | string | null;
  cashOut?: number | string | null;
  difference?: number | string | null;
  openedAt: string;
  closedAt?: string | null;
  openedByName?: string | null;
};
function toApiArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data as T[];
    if (Array.isArray(record.items)) return record.items as T[];
    if (Array.isArray(record.results)) return record.results as T[];
    if (Array.isArray(record.payments)) return record.payments as T[];
    if (Array.isArray(record.sessions)) return record.sessions as T[];
  }
  return [];
}
export const softzenoApi = {
  async billingPayments() {
    const response = await apiRequest<unknown>("/billing/payments");
    return {
      payments: toApiArray<BackendPaymentReceipt>(response),
    };
  },
  async currentCashSession() {
    const response = await apiRequest<unknown>("/billing/cash-sessions/current");
    if (response && typeof response === "object" && !Array.isArray(response)) {
      const record = response as {
        session?: unknown;
        currentSession?: unknown;
        cashSession?: unknown;
        payments?: unknown;
        data?: unknown;
        items?: unknown;
      };
      return {
        session: (record.session ||
          record.currentSession ||
          record.cashSession ||
          null) as BackendCashSession | null,
        payments: toApiArray<BackendPaymentReceipt>(
          record.payments || record.data || record.items || [],
        ),
      };
    }
    return {
      session: (response || null) as BackendCashSession | null,
      payments: [],
    };
  },
  async cashSessions() {
    const response = await apiRequest<unknown>("/billing/cash-sessions");
    return {
      sessions: toApiArray<BackendCashSession>(response),
    };
  },
  async openCashSession(payload: { openingCash: number }) {
    return apiRequest<BackendCashSession>("/billing/cash-sessions/open", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  async closeCashSession(payload: {
    countedCash: number;
    closeNote?: string;
  }) {
    return apiRequest<BackendCashSession>("/billing/cash-sessions/close", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  async markPaymentsSettled(payload: {
    paymentIds: string[];
    settlementReference: string;
    bankName?: string;
    settlementNote?: string;
  }) {
    return apiRequest<unknown>("/billing/payments/settle", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
};
