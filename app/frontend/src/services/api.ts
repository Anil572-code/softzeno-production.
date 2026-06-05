import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  forceLogout,
  isTokenExpired,
} from "./auth-session";
import type { ApiErrorResponse, AuthUser, LoginResponse } from "../types";
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:5000";
export class ApiError extends Error {
  status: number;
  details?: ApiErrorResponse;
  constructor(message: string, status: number, details?: ApiErrorResponse) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}
export const authStorage = {
  tokenKey: AUTH_TOKEN_KEY,
userKey: AUTH_USER_KEY,
  getToken() {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(this.tokenKey);
  },
  setToken(token: string) {
    localStorage.setItem(this.tokenKey, token);
  },
  removeToken() {
    localStorage.removeItem(this.tokenKey);
  },
  getUser(): AuthUser | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(this.userKey);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      localStorage.removeItem(this.userKey);
      return null;
    }
  },
  setUser(user: AuthUser) {
    localStorage.setItem(this.userKey, JSON.stringify(user));
  },
  removeUser() {
    localStorage.removeItem(this.userKey);
  },
  clear() {
    this.removeToken();
    this.removeUser();
  },
};
function normalizeErrorMessage(payload: ApiErrorResponse | null) {
  if (!payload?.message) return "Something went wrong";
  if (Array.isArray(payload.message)) {
    return payload.message.join(", ");
  }
  return payload.message;
}
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = authStorage.getToken();
  if (token && isTokenExpired(token)) {
  forceLogout();
  throw new ApiError("Session expired. Please login again.", 401);
}
  const headers: Record<string, string> = {
  "Content-Type": "application/json",
};

if (options.headers) {
  const optionHeaders = new Headers(options.headers);

  optionHeaders.forEach((value, key) => {
    headers[key] = value;
  });
}

if (token) {
  headers.Authorization = `Bearer ${token}`;
}
  
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (response.status === 401) {
  forceLogout();
  throw new ApiError("Session expired. Please login again.", 401);
}
  if (!response.ok) {
    let payload: ApiErrorResponse | null = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(
      normalizeErrorMessage(payload),
      response.status,
      payload || undefined,
    );
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}
export type InventorySection = "Kitchen" | "Bar" | "Store" | "General";

export type StockActionType =
  | "OPENING_STOCK"
  | "PURCHASE"
  | "CONSUMPTION"
  | "WASTAGE"
  | "ADJUSTMENT"
  | "RETURN_TO_SUPPLIER";

export type InventorySummary = {
  totalItems: number;
  activeItems: number;
  lowStockItems: number;
  outOfStockItems: number;
  stockValue: number;
  reservedStock: number;
  availableStock: number;
};

export type InventoryManagedSetting = {
  id: string;
  businessId: string;
  name: string;
  description?: string | null;
  section?: InventorySection | null;
  actionType?: StockActionType | string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type InventorySupplier = {
  id: string;
  businessId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  note?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type InventoryItem = {
  id: string;
  businessId: string;
  categoryId?: string | null;
  itemTypeId?: string | null;
  locationId?: string | null;
  supplierId?: string | null;
  name: string;
  description?: string | null;
  section: InventorySection;
  unit: string;
  currentStock: number | string;
  reservedStock?: number | string;
  availableStock?: number | string;
  lowStockLimit: number | string;
  costPrice: number | string;
  expiryTracking: boolean;
  batchTracking: boolean;
  imageUrl?: string | null;
  sortOrder: number;
  isActive: boolean;
  isTrashed: boolean;
  createdAt: string;
  updatedAt: string;
  category?: InventoryManagedSetting | null;
  itemType?: InventoryManagedSetting | null;
  location?: InventoryManagedSetting | null;
  supplier?: InventorySupplier | null;
};

export type InventoryStockBatch = {
  id: string;
  businessId: string;
  itemId: string;
  supplierId?: string | null;
  locationId?: string | null;
  batchNo?: string | null;
  quantityIn: number | string;
  quantityRemaining: number | string;
  unitCost: number | string;
  totalCost: number | string;
  expiryDate?: string | null;
  note?: string | null;
  createdAt: string;
  updatedAt: string;
  item?: InventoryItem;
  supplier?: InventorySupplier | null;
  location?: InventoryManagedSetting | null;
};

export type InventoryStockMovement = {
  id: string;
  businessId: string;
  itemId: string;
  batchId?: string | null;
  actionType: StockActionType | string;
  quantity: number | string;
  unitCost: number | string;
  totalCost: number | string;
  stockBefore: number | string;
  stockAfter: number | string;
  reasonId?: string | null;
  note?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  performedByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
  item?: InventoryItem;
  batch?: InventoryStockBatch | null;
  reason?: InventoryManagedSetting | null;
};

export type CreateInventorySupplierInput = {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  note?: string;
  isActive?: boolean;
};

export type CreateInventoryItemInput = {
  name: string;
  description?: string;
  section?: InventorySection;
  categoryId?: string;
  itemTypeId?: string;
  locationId?: string;
  supplierId?: string;
  unit?: string;
  currentStock?: number;
  lowStockLimit?: number;
  costPrice?: number;
  expiryTracking?: boolean;
  batchTracking?: boolean;
  imageUrl?: string;
  sortOrder?: number;
};

export type StockActionInput = {
  itemId: string;
  actionType: StockActionType;
  quantity?: number;
  finalStock?: number;
  reasonId?: string;
  batchNo?: string;
  expiryDate?: string;
  unitCost?: number;
  note?: string;
  referenceType?: string;
  referenceId?: string;
};
export type BackendLedgerAccountType =
  | "Customer"
  | "Supplier"
  | "Staff"
  | "Owner"
  | "Other";
export type BackendLedgerAccountStatus = "Active" | "Blocked" | "Archived";
export type BackendLedgerPaymentMethod = "Cash" | "QR" | "Card";
export type BackendLedgerEntryDirection = "Debit" | "Credit";
export type BackendLedgerAccount = {
  id: string;
  businessId?: string;
  type: BackendLedgerAccountType;
  status: BackendLedgerAccountStatus;
  code: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  panOrVat?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  creditLimit: string | number;
  openingBalance: string | number;
  currentBalance: string | number;
  notes?: string | null;
  nextFollowUpDate?: string | null;
  lastContactedAt?: string | null;
  reminderCount?: number;
  blockedReason?: string | null;
  archivedAt?: string | null;
  archivedReason?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  creditUsagePercent?: number;
  availableCredit?: string | number | null;
  isOverCreditLimit?: boolean;
  riskLevel?: string;
};
export type BackendLedgerEntry = {
  id: string;
  businessId?: string;
  accountId: string;
  direction: BackendLedgerEntryDirection;
  kind: string;
  sourceType: string;
  sourceId?: string | null;
  sourceReference?: string | null;
  debitAmount: string | number;
  creditAmount: string | number;
  balanceAfter: string | number;
  dueDate?: string | null;
  paymentMethod?: BackendLedgerPaymentMethod | null;
  handledByName?: string | null;
  paymentReceiptId?: string | null;
  taxInvoiceId?: string | null;
  orderId?: string | null;
  description: string;
  note?: string | null;
  isVoided?: boolean;
  voidReason?: string | null;
  voidedAt?: string | null;
  voidedById?: string | null;
  voidedByName?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  createdAt: string;
};
export type BackendLedgerLog = BackendLedgerEntry & {
  type?: string;
  account?: BackendLedgerAccount;
};
export type BackendLedgerAccountsResponse = {
  summary?: {
    outstanding?: string | number;
    blockedOutstanding?: string | number;
    overdueFollowUps?: number;
    accountCount?: number;
  };
  accounts: BackendLedgerAccount[];
};
export type BackendLedgerStatementResponse = {
  account: BackendLedgerAccount;
  entries: BackendLedgerEntry[];
  allocationStatus?: string;
};
export type BackendLedgerLogsResponse = {
  logs: BackendLedgerLog[];
};
export type CreateLedgerAccountInput = {
  type?: BackendLedgerAccountType;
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
export type UpdateLedgerAccountInput = Partial<CreateLedgerAccountInput> & {
  status?: BackendLedgerAccountStatus;
  blockedReason?: string;
  archivedReason?: string;
};
export type LedgerFollowUpInput = {
  nextFollowUpDate?: string;
  lastContactedAt?: string;
  contactedAt?: string;
  incrementReminder?: boolean;
  note?: string;
  allocations?: Array<{
    entryId?: string;
    invoiceId?: string;
    amount?: number | string;
  }>;
};
export type ManualLedgerAdjustmentInput = {
  accountId?: string;
  direction?: "Debit" | "Credit";
  amount?: number | string;
  description?: string;
  note?: string;
  dueDate?: string;
};
export type CollectLedgerPaymentInput = {
  accountId?: string;
  amount?: number | string;
  method?: BackendLedgerPaymentMethod;
  referenceNumber?: string;
  provider?: string;
  bankName?: string;
  note?: string;
  allocations?: Array<{
    entryId?: string;
    invoiceId?: string;
    amount?: number | string;
  }>;
};
export type SupplierLedgerPaymentInput = CollectLedgerPaymentInput;
export type IrdRangeMode = "today" | "thisWeek" | "thisMonth" | "30days" | "custom";
export type IrdReportQuery = {
  range?: IrdRangeMode;
  from?: string;
  to?: string;
  search?: string;
  status?: string;
  limit?: number;
  take?: number;
};
export type IrdOverviewResponse = {
  range: {
    mode?: string;
    from: string;
    to: string;
  };
  business?: Record<string, unknown> | null;
  fiscal?: Record<string, unknown>;
  totals: {
    invoiceCount: number;
    finalizedCount: number;
    voidedCount: number;
    taxableSales: number;
    nonTaxableSales: number;
    vatTotal: number;
    discountTotal: number;
    grandTotal: number;
  };
  cbms: {
    pending: number;
    success: number;
    failed: number;
    skipped: number;
    total: number;
  };
  latestInvoices?: Array<Record<string, unknown>>;
};
export type IrdTaxInvoiceReportResponse = {
  items: Array<Record<string, unknown>>;
};
export type IrdCbmsSyncReportResponse = {
  items: Array<Record<string, unknown>>;
};
export type IrdVoidReviewResponse = {
  items: Array<Record<string, unknown>>;
};
function buildIrdReportQuery(params?: IrdReportQuery & Record<string, unknown>) {
  const searchParams = new URLSearchParams();
  if (params?.range) searchParams.set("range", String(params.range));
  if (params?.from) searchParams.set("from", String(params.from));
  if (params?.to) searchParams.set("to", String(params.to));
  if (params?.search) searchParams.set("search", String(params.search));
  if (params?.status) searchParams.set("status", String(params.status));
  const limit = params?.limit ?? params?.take;
  if (limit) searchParams.set("limit", String(limit));
  const query = searchParams.toString();
  return query ? `?${query}` : "";
}export const api = {
  request<T = unknown>(path: string, options: RequestInit = {}) {
    return apiRequest<T>(path, options);
  },
  login(email: string, password: string) {
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  me() {
    return apiRequest<AuthUser>("/auth/me", {
      method: "GET",
    });
  },
  irdOverview(params?: IrdReportQuery) {
    return apiRequest<IrdOverviewResponse>(
      `/ird/overview${buildIrdReportQuery(params)}`,
      {
        method: "GET",
      },
    );
  },
  irdTaxInvoices(params?: IrdReportQuery) {
    return apiRequest<IrdTaxInvoiceReportResponse>(
      `/ird/tax-invoices${buildIrdReportQuery(params)}`,
      {
        method: "GET",
      },
    );
  },
  irdCbmsSyncLogs(params?: IrdReportQuery) {
    return apiRequest<IrdCbmsSyncReportResponse>(
      `/ird/cbms-queue${buildIrdReportQuery(params)}`,
      {
        method: "GET",
      },
    );
  },
  logout() {
    authStorage.clear();
  },
  billingPayments() {
    return apiRequest<unknown>("/billing/payments", {
      method: "GET",
    });
  },
  currentCashSession() {
    return apiRequest<unknown>("/billing/cash-sessions/current", {
      method: "GET",
    });
  },
  cashSessions() {
    return apiRequest<unknown>("/billing/cash-sessions", {
      method: "GET",
    });
  },
  openCashSession(payload: { openingCash: number }) {
    return apiRequest<unknown>("/billing/cash-sessions/open", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  closeCashSession(payload: { countedCash: number; closeNote?: string }) {
    return apiRequest<unknown>("/billing/cash-sessions/close", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  markPaymentsSettled(payload: {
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
  createCashMovement(payload: {
    direction: string;
    amount: number;
    reason: string;
    counterpartyName?: string;
    referenceNumber?: string;
    note?: string;
  }) {
    return apiRequest<unknown>("/billing/cash-sessions/movements", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  voidCashMovement(movementId: string, payload: { reason: string }) {
    return apiRequest<unknown>(
      `/billing/cash-sessions/movements/${encodeURIComponent(movementId)}/void`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
  voidPayment(paymentId: string, payload: { reason: string }) {
    return apiRequest<unknown>(
      `/billing/payments/${encodeURIComponent(paymentId)}/void`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
  refundPayment(
    paymentId: string,
    payload: {
      reason: string;
      amount?: number;
    },
  ) {
    return apiRequest<unknown>(
      `/billing/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
  paymentAuditLogs<TLogs = unknown>() {
    return apiRequest<TLogs>("/billing/payments/audit-logs", {
      method: "GET",
    });
  },  sourceBillReceipt<TReceipt = any>(sourceReference: string) {
    return apiRequest<TReceipt>(
      `/billing/invoices/source/${encodeURIComponent(sourceReference)}/receipt`,
      {
        method: "GET",
      },
    );
  },
    inventoryEnsureDefaults() {
    return apiRequest<{
      message: string;
      categories: InventoryManagedSetting[];
      itemTypes: InventoryManagedSetting[];
      locations: InventoryManagedSetting[];
      stockActionReasons: InventoryManagedSetting[];
    }>("/inventory/setup/ensure-defaults", {
      method: "POST",
    });
  },

  inventorySummary() {
    return apiRequest<InventorySummary>("/inventory/summary", {
      method: "GET",
    });
  },

  inventoryCategories() {
    return apiRequest<InventoryManagedSetting[]>("/inventory/categories", {
      method: "GET",
    });
  },

  inventoryItemTypes() {
    return apiRequest<InventoryManagedSetting[]>("/inventory/item-types", {
      method: "GET",
    });
  },

  inventoryLocations() {
    return apiRequest<InventoryManagedSetting[]>("/inventory/locations", {
      method: "GET",
    });
  },

  inventoryStockActionReasons() {
    return apiRequest<InventoryManagedSetting[]>(
      "/inventory/stock-action-reasons",
      {
        method: "GET",
      },
    );
  },

  inventorySuppliers() {
    return apiRequest<InventorySupplier[]>("/inventory/suppliers", {
      method: "GET",
    });
  },

  createInventorySupplier(input: CreateInventorySupplierInput) {
    return apiRequest<InventorySupplier>("/inventory/suppliers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  inventoryItems(params?: {
    section?: InventorySection | "All";
    includeTrashed?: boolean;
  }) {
    const searchParams = new URLSearchParams();

    if (params?.section && params.section !== "All") {
      searchParams.set("section", params.section);
    }

    if (params?.includeTrashed) {
      searchParams.set("includeTrashed", "true");
    }

    const query = searchParams.toString();

    return apiRequest<InventoryItem[]>(
      `/inventory/items${query ? `?${query}` : ""}`,
      {
        method: "GET",
      },
    );
  },

  createInventoryItem(input: CreateInventoryItemInput) {
    return apiRequest<InventoryItem>("/inventory/items", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateInventoryItem(id: string, input: Partial<CreateInventoryItemInput>) {
    return apiRequest<InventoryItem>(`/inventory/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  trashInventoryItem(id: string) {
    return apiRequest<InventoryItem>(`/inventory/items/${id}`, {
      method: "DELETE",
    });
  },

  restoreInventoryItem(id: string) {
    return apiRequest<InventoryItem>(`/inventory/items/${id}/restore`, {
      method: "PATCH",
    });
  },

  inventoryLowStockItems() {
    return apiRequest<InventoryItem[]>("/inventory/items/low-stock", {
      method: "GET",
    });
  },

  inventoryOutOfStockItems() {
    return apiRequest<InventoryItem[]>("/inventory/items/out-of-stock", {
      method: "GET",
    });
  },

  inventoryBatches(itemId?: string) {
    const query = itemId ? `?itemId=${encodeURIComponent(itemId)}` : "";

    return apiRequest<InventoryStockBatch[]>(`/inventory/batches${query}`, {
      method: "GET",
    });
  },

  inventoryMovements(itemId?: string) {
    const query = itemId ? `?itemId=${encodeURIComponent(itemId)}` : "";

    return apiRequest<InventoryStockMovement[]>(
      `/inventory/movements${query}`,
      {
        method: "GET",
      },
    );
  },

  inventoryExpiryAlerts(days = 30) {
    return apiRequest<InventoryStockBatch[]>(
      `/inventory/expiry-alerts?days=${days}`,
      {
        method: "GET",
      },
    );
  },

  createInventoryStockAction(input: StockActionInput) {
    return apiRequest<{
      item: InventoryItem;
      batch: InventoryStockBatch | null;
      movement: InventoryStockMovement;
    }>("/inventory/stock-actions", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },  ledgerAccounts(params?: {
    type?: BackendLedgerAccountType | "All";
    status?: BackendLedgerAccountStatus | "All";
    search?: string;
  }) {
    const searchParams = new URLSearchParams();
    if (params?.type && params.type !== "All") {
      searchParams.set("type", params.type);
    }
    if (params?.status && params.status !== "All") {
      searchParams.set("status", params.status);
    }
    if (params?.search) {
      searchParams.set("search", params.search);
    }
    const query = searchParams.toString();
    return apiRequest<BackendLedgerAccountsResponse>(
      `/ledger/accounts${query ? `?${query}` : ""}`,
      {
        method: "GET",
      },
    );
  },
  ledgerStatement(accountId: string) {
    return apiRequest<BackendLedgerStatementResponse>(
      `/ledger/accounts/${accountId}/statement`,
      {
        method: "GET",
      },
    );
  },
  ledgerLogs(params?: {
    accountId?: string;
    type?: BackendLedgerAccountType | "All";
    kind?: string;
    status?: "All" | "Active" | "Voided";
    search?: string;
    take?: string | number;
  }) {
    const searchParams = new URLSearchParams();
    if (params?.accountId) searchParams.set("accountId", params.accountId);
    if (params?.type && params.type !== "All") searchParams.set("type", params.type);
    if (params?.kind && params.kind !== "All") searchParams.set("kind", params.kind);
    if (params?.status && params.status !== "All") searchParams.set("status", params.status);
    if (params?.search) searchParams.set("search", params.search);
    if (params?.take) searchParams.set("take", String(params.take));
    const query = searchParams.toString();
    return apiRequest<BackendLedgerLogsResponse>(
      `/ledger/logs${query ? `?${query}` : ""}`,
      {
        method: "GET",
      },
    );
  },
  createLedgerAccount(input: CreateLedgerAccountInput) {
    return apiRequest<BackendLedgerAccount>("/ledger/accounts", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  updateLedgerAccount(id: string, input: UpdateLedgerAccountInput) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },
  updateLedgerFollowUp(id: string, input: LedgerFollowUpInput) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/follow-up`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },
  blockLedgerAccount(id: string, reason: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/block`, {
      method: "PATCH",
      body: JSON.stringify({ reason }),
    });
  },
  unblockLedgerAccount(id: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/unblock`, {
      method: "PATCH",
    });
  },
  archiveLedgerAccount(id: string, reason?: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/archive`, {
      method: "PATCH",
      body: JSON.stringify({ reason }),
    });
  },
  restoreLedgerAccount(id: string) {
    return apiRequest<BackendLedgerAccount>(`/ledger/accounts/${id}/restore`, {
      method: "PATCH",
    });
  },
  manualLedgerAdjustment(input: ManualLedgerAdjustmentInput) {
    return apiRequest<{
      account: BackendLedgerAccount;
      entry: BackendLedgerEntry;
    }>("/ledger/manual-adjustment", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  collectLedgerPayment(input: CollectLedgerPaymentInput) {
    return apiRequest<{
      allocationStatus?: string;
      account: BackendLedgerAccount;
      entry: BackendLedgerEntry;
      payment: unknown;
    }>("/ledger/collect-payment", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  supplierLedgerPayment(input: SupplierLedgerPaymentInput) {
    return apiRequest<{
      voucherNumber: string;
      account: BackendLedgerAccount;
      entry: BackendLedgerEntry;
    }>("/ledger/supplier-payment", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  voidLedgerEntry(id: string, reason: string) {
    return apiRequest<{
      message: string;
      voidedEntryId: string;
      reversalEntry: BackendLedgerEntry;
      account: BackendLedgerAccount;
    }>(`/ledger/entries/${id}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  },

  /* =========================================================
     POS / Tables / Orders
  ========================================================= */
  posFloorAreas<T = unknown>() {
    return apiRequest<T>("/floor-areas", {
      method: "GET",
    });
  },
  posTables<T = unknown>() {
    return apiRequest<T>("/tables", {
      method: "GET",
    });
  },
  posTodayReservations<T = unknown>() {
    return apiRequest<T>("/tables/reservations/today", {
      method: "GET",
    });
  },
  createTableReservation<T = unknown>(
    tableId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/tables/${encodeURIComponent(tableId)}/reservations`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateTableReservation<T = unknown>(
    reservationId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/tables/reservations/${encodeURIComponent(reservationId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  cancelTableReservation<T = unknown>(reservationId: string) {
    return apiRequest<T>(`/tables/reservations/${encodeURIComponent(reservationId)}/cancel`, {
      method: "PATCH",
    });
  },
  posMenuItems<T = unknown>() {
    return apiRequest<T>("/menu/pos-items", {
      method: "GET",
    });
  },
  openOrders<T = unknown>() {
    return apiRequest<T>("/orders/open", {
      method: "GET",
    });
  },
  getOrder<T = unknown>(orderId: string) {
    return apiRequest<T>(`/orders/${encodeURIComponent(orderId)}`, {
      method: "GET",
    });
  },
  createOrder<T = unknown>(payload: Record<string, unknown>) {
    return apiRequest<T>("/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  addOrderItem<T = unknown>(
    orderId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/orders/${encodeURIComponent(orderId)}/items`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateOrderItem<T = unknown>(
    orderId: string,
    itemId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(
      `/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
  removePendingOrderItem<T = unknown>(orderId: string, itemId: string) {
    return apiRequest<T>(
      `/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`,
      {
        method: "DELETE",
      },
    );
  },
  addCustomOrderItem<T = unknown>(
    orderId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/orders/${encodeURIComponent(orderId)}/custom-items`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  sendOrderToProduction<T = unknown>(orderId: string) {
    return apiRequest<T>(`/orders/${encodeURIComponent(orderId)}/send-to-production`, {
      method: "POST",
    });
  },
  voidPlacedOrderItemsBulk<T = unknown>(
    orderId: string,
    payload: {
      items: Array<{ orderItemId: string; quantity: number }>;
      reason: string;
      note?: string;
    },
  ) {
    return apiRequest<T>(`/orders/${encodeURIComponent(orderId)}/items/void-bulk`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  getOrderControlSettings<T = unknown>() {
    return apiRequest<T>("/orders/control-settings", {
      method: "GET",
    });
  },
  updateOrderControlSettings<T = unknown>(payload: Record<string, unknown>) {
    return apiRequest<T>("/orders/control-settings", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  updateTableStatus<T = unknown>(
    tableId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/tables/${encodeURIComponent(tableId)}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  updateTable<T = unknown>(
    tableId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/tables/${encodeURIComponent(tableId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  invoiceRegisterDetail<T = unknown>(invoiceId: string) {
    return apiRequest<T>(
      `/reports/tax-invoices/${encodeURIComponent(invoiceId)}`,
      {
        method: "GET",
      },
    );
  },
  taxInvoiceDetail<T = unknown>(invoiceId: string) {
    return apiRequest<T>(
      `/reports/tax-invoices/${encodeURIComponent(invoiceId)}`,
      {
        method: "GET",
      },
    );
  },
  /* =========================================================
     POS Billing
  ========================================================= */
  billingPreview<T = unknown>(orderId: string) {
    return apiRequest<T>(`/billing/orders/${encodeURIComponent(orderId)}/preview`, {
method: "GET",
    });
  },
  printRegularBill<T = unknown>(orderId: string) {
    return apiRequest<T>(
      `/billing/orders/${encodeURIComponent(orderId)}/print-regular-bill`,
      {
        method: "POST",
      },
    );
  },
  payOrder<T = unknown>(
    orderId: string,
    payload: Record<string, unknown>,
  ) {
    return apiRequest<T>(`/billing/orders/${encodeURIComponent(orderId)}/pay`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  finalizeBill<T = unknown>(orderId: string, payload?: Record<string, unknown>) {
    return apiRequest<T>(
      `/billing/orders/${encodeURIComponent(orderId)}/finalize-bill`,
      {
        method: "POST",
        body: payload ? JSON.stringify(payload) : undefined,
      },
    );
  },
  settleBill<T = unknown>(orderId: string, payload: Record<string, unknown>) {
    return apiRequest<T>(
      `/billing/orders/${encodeURIComponent(orderId)}/settle`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },
  createFinalTaxInvoice<T = unknown>(payload: Record<string, unknown>) {
    return apiRequest<T>("/billing/final-tax-invoice", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  invoiceByOrder<T = unknown>(orderId: string) {
    return apiRequest<T>(
      `/billing/invoices/by-order/${encodeURIComponent(orderId)}`,
      {
        method: "GET",
      },
    );
  },
  invoiceDetail<T = unknown>(invoiceId: string) {
    return apiRequest<T>(
      `/billing/invoices/${encodeURIComponent(invoiceId)}`,
      {
        method: "GET",
      },
    );
  },
  printFinalInvoice<T = unknown>(invoiceId: string) {
    return apiRequest<T>(
      `/billing/invoices/${encodeURIComponent(invoiceId)}/print`,
      {
        method: "POST",
      },
    );
  },

  printProvisionalBill<T = unknown>(orderId: string) {
    return apiRequest<T>(`/billing/orders/${orderId}/print-provisional-bill`, {
      method: "POST",
    });
  },
  /* =========================================================
     Menu API
  ========================================================= */
  menuDepartments<T = unknown>() {
    return apiRequest<T>("/menu/departments", {
      method: "GET",
    });
  },
  menuEnsureDepartments<T = unknown>() {
    return apiRequest<T>("/menu/departments/ensure-defaults", {
      method: "POST",
    });
  },
  menuCategories<T = unknown>() {
    return apiRequest<T>("/menu/categories", {
      method: "GET",
    });
  },
  menuTypes<T = unknown>() {
    return apiRequest<T>("/menu/types", {
      method: "GET",
    });
  },
  menuItems<T = unknown>() {
    return apiRequest<T>("/menu/items", {
      method: "GET",
    });
  },
  menuTrashedItems<T = unknown>() {
    return apiRequest<T>("/menu/items/trash", {
      method: "GET",
    });
  },
  menuRecipes<T = unknown>() {
    return apiRequest<T>("/inventory/recipes", {
      method: "GET",
    });
  },
  createMenuDepartment<T = unknown>(payload: unknown) {
    return apiRequest<T>("/menu/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateMenuDepartment<T = unknown>(id: string, payload: unknown) {
    return apiRequest<T>(`/menu/departments/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  createMenuCategory<T = unknown>(payload: unknown) {
    return apiRequest<T>("/menu/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateMenuCategory<T = unknown>(id: string, payload: unknown) {
    return apiRequest<T>(`/menu/categories/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  createMenuType<T = unknown>(payload: unknown) {
    return apiRequest<T>("/menu/types", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateMenuType<T = unknown>(id: string, payload: unknown) {
    return apiRequest<T>(`/menu/types/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  createMenuItem<T = unknown>(payload: unknown) {
    return apiRequest<T>("/menu/items", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateMenuItem<T = unknown>(id: string, payload: unknown) {
    return apiRequest<T>(`/menu/items/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  deleteMenuItem<T = unknown>(id: string) {
    return apiRequest<T>(`/menu/items/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  restoreMenuItem<T = unknown>(id: string) {
    return apiRequest<T>(`/menu/items/${encodeURIComponent(id)}/restore`, {
      method: "PATCH",
    });
  },
};

