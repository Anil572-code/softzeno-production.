"use client";

import {
  AlertTriangle,
  Armchair,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Users,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BillingPortal as BillingPortalComponent } from "./components/billing-portal";
import { OrderPortal } from "./components/order-portal";
import { api } from "../../services/api";

type TableStatus = "Free" | "Occupied" | "Billed" | "Reserved";
type TableFilter = "All" | TableStatus;
type KotStatus = "Not Sent" | "Sent to Kitchen";
type PaymentMode = "Cash" | "QR" | "Card";
type BillingPortalMode = "finalize" | "settle";

type BackendFloorArea = {
  id?: string;
  name?: string;
  floorName?: string;
  title?: string;
  tables?: BackendTable[];
};

type BackendTable = {
  id?: string;
  name?: string;
  tableName?: string;
  label?: string;
  area?: string;
  areaName?: string;
  floorAreaId?: string;
  floorArea?: BackendFloorArea;
  seats?: number;
  capacity?: number;
  minCovers?: number;
  status?: string;
  activeOrder?: string | null;
  activeOrderId?: string | null;
  guests?: number | null;
  amount?: number | null;
  totalAmount?: number | null;
  currentAmount?: number | null;
  lastOrderAtISO?: string | null;
  lastOrderAt?: string | null;
  updatedAt?: string | null;
};

type TableReservation = {
  id: string;
  tableId: string;
  customerName: string;
  customerPhone?: string;
  guests: number;
  reservedAt: string;
  note?: string;
  status: string;
};
type RestaurantTable = {
  id: string;
  name: string;
  area: string;
  seats: number;
  status: TableStatus;
  activeOrder?: string;
  guests?: number;
  amount?: number;
  lastOrderAtISO?: string;
  reservation?: TableReservation;
};

type MenuItem = {
  id: string;
  name: string;
  category: string;
  price: number;
  tag?: string;
  isAvailable?: boolean;
  showInPOS?: boolean;
  isDeleted?: boolean;
  vatIncluded?: boolean;
};

type OrderItem = MenuItem & {
  menuItemId?: string;
  quantity: number;
  ticketType?: "KOT" | "BOT" | "BILLING_ONLY" | string;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
  status?: string;
  isVoided?: boolean;
  voidReason?: string;
};

type PaymentEntry = {
  id: string;
  mode: PaymentMode;
  amount: number;
  receivedAmount?: number;
  changeReturn?: number;
  referenceNumber?: string;
};
type PosCreditLedgerAccount = {
  id: string;
  type?: string;
  status?: string;
  code?: string;
  name: string;
  phone?: string | null;
  creditLimit?: string | number | null;
  currentBalance?: string | number | null;
  availableCredit?: string | number | null;
  isOverCreditLimit?: boolean;
  riskLevel?: string;
};
type PosCreditSelection = {
  accountId: string;
  amount: number;
  accountName: string;
} | null;
type FinalInvoiceSuccessState = {
  invoiceId: string;
  invoiceCode: string;
  receiptNumber: string;
  orderNumber: string;
  tableName: string;
  grandTotal: number;
  paidAmount: number;
  creditAmount: number;
  changeReturn: number;
  paymentMethod: string;
  originalPrintNumber: number;
  originalPrintLabel: string;
} | null;

type ActiveOrder = {
  backendOrderId?: string;
  orderNumber: string;
  table: RestaurantTable;
  kotStatus: KotStatus;
  unplacedItems: OrderItem[];
  placedItems: OrderItem[];
  paymentEntries: PaymentEntry[];
  discountPercent: number;
};
type BackendOrderItem = {
  id?: string;
  menuItemId?: string | null;
  customName?: string | null;
  customCategoryName?: string | null;
  customDepartmentName?: string | null;
  customTicketType?: "KOT" | "BOT" | "BILLING_ONLY" | string | null;
  customReason?: string | null;
  quantity?: number;
  unitPrice?: number | string;
  totalPrice?: number | string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  menuItem?: {
    id?: string;
    name?: string;
    price?: number | string;
    vatIncluded?: boolean;
    category?: { name?: string };
    categoryName?: string;
    department?: { name?: string; ticketType?: "KOT" | "BOT" | string };
  } | null;
};
type BackendOrder = {
  id?: string;
  orderNumber?: string | number;
  status?: string;
  tableId?: string;
  table?: BackendTable;
  items?: BackendOrderItem[];
  createdAt?: string;
  updatedAt?: string;
  productionTickets?: Array<{
    ticketNumber?: number;
    ticketType?: "KOT" | "BOT" | string;
    createdAt?: string;
    items?: Array<{
      orderItemId?: string;
      orderItem?: BackendOrderItem;
    }>;
  }>;
};
type TableOrderUnplaced = {
  orderNumber: string;
  kotStatus: KotStatus;
  placedItems: OrderItem[];
  unplacedItems: OrderItem[];
  paymentEntries: PaymentEntry[];
  discountPercent: number;
};
type TableOrderUnplacedMap = Record<string, TableOrderUnplaced>;

type AdminLog = {
  id: string;
  title: string;
  message: string;
  time: string;
};

type ApiState = {
  loading: boolean;
  error: string;
};

function toArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.data)) return record.data as T[];
    if (Array.isArray(record.items)) return record.items as T[];
    if (Array.isArray(record.results)) return record.results as T[];
  }
  return [];
}

function normalizeStatus(value?: string | null): TableStatus {
  const clean = String(value || "Free").toLowerCase();
  if (clean.includes("bill")) return "Billed";
  if (clean.includes("occup") || clean.includes("busy")) return "Occupied";
  if (clean.includes("reserv") || clean.includes("book")) return "Reserved";
  return "Free";
}


function getTableStatusFromOrderLifecycle(status?: string | null): TableStatus | null {
  const clean = String(status || "").toUpperCase();
  if (clean.includes("BILLED")) return "Billed";
  if (clean.includes("SENT") || clean.includes("KITCHEN")) return "Occupied";
  if (clean.includes("OPEN")) return null;
  return null;
}
function normalizeBackendTable(table: BackendTable, areaMap: Map<string, string>): RestaurantTable {
  const areaFromMap = table.floorAreaId ? areaMap.get(table.floorAreaId) : undefined;
  const areaName =
    table.area ||
    table.areaName ||
    table.floorArea?.name ||
    table.floorArea?.floorName ||
    table.floorArea?.title ||
    areaFromMap ||
    "Main Area";

  const amount = Number(table.amount ?? table.totalAmount ?? table.currentAmount ?? 0) || undefined;
  const activeOrder = String(table.activeOrder || table.activeOrderId || "") || undefined;

  return {
    id: String(table.id || table.name || crypto.randomUUID()),
    name: String(table.name || table.tableName || table.label || "Table"),
    area: areaName,
    seats: Number(table.seats ?? table.capacity ?? table.minCovers ?? 0) || 0,
    status: normalizeStatus(table.status),
    activeOrder,
    guests: Number(table.guests || 0) || undefined,
    amount,
    lastOrderAtISO: String(table.lastOrderAtISO || table.lastOrderAt || table.updatedAt || "") || undefined,
  };
}

function normalizeMenuItem(item: Record<string, unknown>): MenuItem {
  const categoryObject = item.category && typeof item.category === "object" ? (item.category as Record<string, unknown>) : null;
  const price = Number(item.price ?? item.sellingPrice ?? item.rate ?? item.menuPrice ?? 0);

  return {
    id: String(item.id || item.menuItemId || crypto.randomUUID()),
    name: String(item.name || item.itemName || item.title || "Menu Item"),
    category: String(categoryObject?.name || item.categoryName || item.category || "Menu"),
    price: Number.isFinite(price) ? price : 0,
    tag: String(item.tag || item.label || ""),
    isAvailable: item.isAvailable !== false,
    showInPOS: item.showInPOS !== false,
    isDeleted: item.isDeleted === true,
    vatIncluded: item.vatIncluded !== false,
  };
}

function numberFromBackend(value: unknown) {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) ? numberValue : 0;
}
function normalizeReservation(value: Record<string, unknown>): TableReservation {
  const table = value.table && typeof value.table === "object" ? (value.table as Record<string, unknown>) : null;
  return {
    id: String(value.id || crypto.randomUUID()),
    tableId: String(value.tableId || table?.id || ""),
    customerName: String(value.customerName || "Guest"),
    customerPhone: value.customerPhone ? String(value.customerPhone) : undefined,
    guests: Number(value.guests || 1) || 1,
    reservedAt: String(value.reservedAt || value.createdAt || new Date().toISOString()),
    note: value.note ? String(value.note) : undefined,
    status: String(value.status || "RESERVED"),
  };
}
function getBackendOrderNumber(order: BackendOrder) {
  return order.orderNumber !== undefined && order.orderNumber !== null
    ? `ORD-${String(order.orderNumber).padStart(4, "0")}`
    : createOrderNumber();
}
function getTicketMetaForOrderItem(order: BackendOrder, orderItemId?: string) {
  if (!orderItemId) {
    return {
      ticketNo: undefined as string | undefined,
      sentAtISO: undefined as string | undefined,
    };
  }
  const ticket = order.productionTickets?.find((productionTicket) =>
    productionTicket.items?.some(
      (ticketItem) =>
        ticketItem.orderItemId === orderItemId ||
        ticketItem.orderItem?.id === orderItemId
    )
  );
  if (!ticket) {
    return {
      ticketNo: undefined as string | undefined,
      sentAtISO: undefined as string | undefined,
    };
  }
  const ticketType = String(ticket.ticketType || "KOT").toUpperCase();
  const ticketNo = ticket.ticketNumber
    ? `${ticketType}-${ticket.ticketNumber}`
    : ticketType;
  return {
    ticketNo,
    sentAtISO: ticket.createdAt ? String(ticket.createdAt) : undefined,
  };
}
function normalizeBackendOrderItem(item: BackendOrderItem, order?: BackendOrder): OrderItem {
  const quantity = Number(item.quantity ?? 1) || 1;
  const unitPrice =
    numberFromBackend(item.unitPrice) ||
    numberFromBackend(item.menuItem?.price) ||
    (quantity > 0 ? numberFromBackend(item.totalPrice) / quantity : 0);
  const status = String(item.status || "").toUpperCase();
  const isSent =
    status.includes("SENT") ||
    status.includes("KITCHEN") ||
    status.includes("PRODUCTION");
  const isVoided =
    status.includes("CANCEL") ||
    status.includes("VOID") ||
    status.includes("RETURN");
  const ticketMeta =
    isSent || isVoided
      ? getTicketMetaForOrderItem(order || {}, item.id)
      : {
          ticketNo: undefined,
          sentAtISO: undefined,
        };
  const ticketType =
    item.menuItem?.department?.ticketType ||
    item.customTicketType ||
    (ticketMeta.ticketNo ? String(ticketMeta.ticketNo).split("-")[0] : undefined);
  const itemName = item.menuItem?.name || item.customName || "Custom Item";
  const categoryName =
    item.menuItem?.category?.name ||
    item.menuItem?.categoryName ||
    item.customCategoryName ||
    item.menuItem?.department?.name ||
    item.customDepartmentName ||
    "Custom";
  return {
    id: String(item.id || item.menuItemId || crypto.randomUUID()),
    menuItemId: item.menuItemId ? String(item.menuItemId) : undefined,
    name: String(itemName),
    category: String(categoryName),
    tag: item.customDepartmentName ? String(item.customDepartmentName) : undefined,
    ticketType,
    price: unitPrice,
    vatIncluded: item.menuItem?.vatIncluded !== false,
    quantity,
    status,
    isVoided,
    voidReason: isVoided ? "Cancelled / voided" : undefined,
    kotNo: ticketMeta.ticketNo,
    placedAt: ticketMeta.sentAtISO ? formatTimeFromISO(ticketMeta.sentAtISO) : undefined,
    placedAtISO: ticketMeta.sentAtISO,
  };
}
function normalizeBackendOrderToActiveOrder(order: BackendOrder, fallbackTable: RestaurantTable): ActiveOrder {
  const backendItems = Array.isArray(order.items) ? order.items : [];
  const isBackendItemVoided = (item: BackendOrderItem) => {
    const status = String(item.status || "").toUpperCase();
    return (
      status.includes("CANCEL") ||
      status.includes("VOID") ||
      status.includes("RETURN")
    );
  };
  const isBackendItemPending = (item: BackendOrderItem) =>
    String(item.status || "").toUpperCase().includes("PENDING");
  const unplacedItems = backendItems
    .filter((item) => isBackendItemPending(item) && !isBackendItemVoided(item))
    .map((item) => normalizeBackendOrderItem(item, order));
  const placedItems = backendItems
    .filter((item) => !isBackendItemPending(item) && !isBackendItemVoided(item))
    .map((item) => normalizeBackendOrderItem(item, order));
  const totalAmount = getItemsTotal([...unplacedItems, ...placedItems]);
  const orderNumber = getBackendOrderNumber(order);
  const latestISO = String(order.updatedAt || order.createdAt || "") || undefined;
  return {
    backendOrderId: String(order.id || ""),
    orderNumber,
    table: {
      ...fallbackTable,
      status:
        getTableStatusFromOrderLifecycle(order.status) ??
        (placedItems.length > 0 ? "Occupied" : fallbackTable.status),
      activeOrder: orderNumber,
      amount: placedItems.length > 0 ? totalAmount || fallbackTable.amount : undefined,
      lastOrderAtISO: placedItems.length > 0 ? latestISO || fallbackTable.lastOrderAtISO : fallbackTable.lastOrderAtISO,
    },
    kotStatus: placedItems.length > 0 || String(order.status || "").toUpperCase().includes("SENT") ? "Sent to Kitchen" : "Not Sent",
    unplacedItems,
    placedItems,
    paymentEntries: [],
    discountPercent: 0,
  };
}

function formatMoney(value: number) {
  return value.toLocaleString("en-NP", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function formatTimeFromISO(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime() {
  return new Date().toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTimeAgo(iso?: string) {
  if (!iso) return "No recent order";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "No recent order";
  const minutes = Math.max(Math.floor((Date.now() - time) / 60000), 0);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
function formatReservationTime(iso?: string) {
  if (!iso) return "Time not set";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Time not set";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function createOrderNumber() {
  return `SZ-${String(Date.now()).slice(-6)}`;
}

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getItemsTotal(items: OrderItem[]) {
  return roundMoney(
    items.reduce(
      (sum, item) => sum + (item.isVoided ? 0 : item.price * item.quantity),
      0
    )
  );
}

function cleanDecimalInput(value: string) {
  let cleanValue = value.replace(/[^\d.]/g, "");
  const parts = cleanValue.split(".");
  if (parts.length > 2) cleanValue = `${parts[0]}.${parts.slice(1).join("")}`;
  if (cleanValue.startsWith(".")) cleanValue = `0${cleanValue}`;
  return cleanValue;
}

function tableStatusConfig(status: TableStatus) {
  if (status === "Free") {
    return {
      label: "Free",
      badge: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20",
      card: "border-slate-200/80 bg-white shadow-sm shadow-slate-200/70 hover:border-emerald-200 hover:bg-emerald-50/35 dark:border-white/[0.055] dark:bg-white/[0.026] dark:shadow-none dark:hover:border-emerald-400/18 dark:hover:bg-emerald-500/[0.025]",
      button: "border border-emerald-500/20 bg-emerald-500 text-white shadow-sm shadow-emerald-200/70 hover:bg-emerald-600 dark:border-emerald-400/25 dark:bg-emerald-500/[0.22] dark:text-emerald-50 dark:shadow-none dark:hover:bg-emerald-500/[0.28]",
      accent: "text-emerald-600 dark:text-emerald-400",
      icon: "bg-emerald-50 text-emerald-500 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20",
      dot: "bg-emerald-400",
    };
  }
  if (status === "Billed") {
    return {
      label: "Billed",
      badge: "bg-blue-50 text-blue-600 ring-1 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/25",
      card: "border-blue-200/80 bg-blue-50/80 shadow-sm shadow-blue-100/70 hover:border-blue-300 hover:bg-blue-50 dark:border-blue-400/20 dark:bg-blue-500/[0.06] dark:shadow-none dark:hover:border-blue-300/35 dark:hover:bg-blue-500/[0.09]",
      button: "border border-blue-500/25 bg-blue-600 text-white shadow-sm shadow-blue-200/70 hover:bg-blue-700 dark:border-blue-400/30 dark:bg-blue-500/[0.30] dark:text-blue-50 dark:shadow-none dark:hover:bg-blue-500/[0.38]",
      accent: "text-blue-600 dark:text-blue-400",
      icon: "bg-blue-50 text-blue-500 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/25",
      dot: "bg-blue-400",
    };
  }
  if (status === "Reserved") {
    return {
      label: "Reserved",
      badge: "bg-amber-50 text-amber-600 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/25",
      card: "border-slate-200/80 bg-white shadow-sm shadow-slate-200/70 hover:border-amber-200 hover:bg-amber-50/35 dark:border-white/[0.055] dark:bg-white/[0.026] dark:shadow-none dark:hover:border-amber-400/18 dark:hover:bg-amber-500/[0.025]",
      button: "border border-amber-500/20 bg-amber-500 text-white shadow-sm shadow-amber-200/70 hover:bg-amber-600 dark:border-amber-400/25 dark:bg-amber-500/[0.24] dark:text-amber-50 dark:shadow-none dark:hover:bg-amber-500/[0.30]",
      accent: "text-amber-600 dark:text-amber-400",
      icon: "bg-amber-50 text-amber-500 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/25",
      dot: "bg-amber-400",
    };
  }
  return {
    label: "Occupied",
    badge: "bg-rose-50 text-rose-600 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/25",
    card: "border-slate-200/80 bg-white shadow-sm shadow-slate-200/70 hover:border-rose-200 hover:bg-rose-50/35 dark:border-white/[0.055] dark:bg-white/[0.026] dark:shadow-none dark:hover:border-rose-400/18 dark:hover:bg-rose-500/[0.022]",
    button: "border border-blue-500/20 bg-blue-500 text-white shadow-sm shadow-blue-200/70 hover:bg-blue-600 dark:border-blue-400/25 dark:bg-blue-500/[0.24] dark:text-blue-50 dark:shadow-none dark:hover:bg-blue-500/[0.30]",
    accent: "text-rose-600 dark:text-rose-400",
    icon: "bg-rose-50 text-rose-500 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/25",
    dot: "bg-rose-400",
  };
}

function kotStatusConfig(status: KotStatus) {
  if (status === "Sent to Kitchen") {
    return "bg-blue-500/10 text-blue-600 dark:text-blue-400 ring-1 ring-blue-500/20";
  }
  return "bg-orange-500/10 text-orange-600 dark:text-orange-400 ring-1 ring-orange-500/20";
}

export default function POSPage() {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [floorAreas, setFloorAreas] = useState<BackendFloorArea[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [apiState, setApiState] = useState<ApiState>({ loading: true, error: "" });
  const [menuError, setMenuError] = useState("");
  const [tableFilter, setTableFilter] = useState<TableFilter>("All");
  const [areaFilter, setAreaFilter] = useState("All Areas");
  const [searchText, setSearchText] = useState("");
  const [itemSearch, setItemSearch] = useState("");
  const [isItemDropdownOpen, setIsItemDropdownOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<ActiveOrder | null>(null);
  const [selectedTablePreview, setSelectedTablePreview] = useState<RestaurantTable | null>(null);
  const [isReservationModalOpen, setIsReservationModalOpen] = useState(false);
  const [reservationTable, setReservationTable] = useState<RestaurantTable | null>(null);
  const [reservationCustomerName, setReservationCustomerName] = useState("");
  const [reservationPhone, setReservationPhone] = useState("");
  const [reservationGuests, setReservationGuests] = useState("4");
  const [reservationHour, setReservationHour] = useState("07");
  const [reservationMinute, setReservationMinute] = useState("00");
  const [reservationPeriod, setReservationPeriod] = useState<"AM" | "PM">("PM");
  const [reservationNote, setReservationNote] = useState("");
  const [adminLogs, setAdminLogs] = useState<AdminLog[]>([]);
  const [isBillingOpen, setIsBillingOpen] = useState(false);
  const [billingPortalMode, setBillingPortalMode] = useState<BillingPortalMode>("finalize");
  const [isOrderDiscountOpen, setIsOrderDiscountOpen] = useState(false);
  const [isProvisionalBillOpen, setIsProvisionalBillOpen] = useState(false);
  const [isPrintingProvisionalBill, setIsPrintingProvisionalBill] = useState(false);
  const [provisionalBillPrintNumber, setProvisionalBillPrintNumber] = useState("");
  const [provisionalBillPrintError, setProvisionalBillPrintError] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("Cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [creditLedgerAccounts, setCreditLedgerAccounts] = useState<PosCreditLedgerAccount[]>([]);
  const [creditLedgerSearch, setCreditLedgerSearch] = useState("");
  const [selectedCreditLedger, setSelectedCreditLedger] = useState<PosCreditSelection>(null);
  const [finalInvoiceSuccess, setFinalInvoiceSuccess] = useState<FinalInvoiceSuccessState>(null);
  const [creditNote, setCreditNote] = useState("");
  const [isCreditLedgerLoading, setIsCreditLedgerLoading] = useState(false);
  const [creditLedgerError, setCreditLedgerError] = useState("");
  const [customItemName, setCustomItemName] = useState("");
  const [customItemPrice, setCustomItemPrice] = useState("");
  const [customItemQuantity, setCustomItemQuantity] = useState("1");
  const [customTicketType, setCustomTicketType] = useState<"KOT" | "BOT" | "BILLING_ONLY">("KOT");
  const [customDepartmentName, setCustomDepartmentName] = useState("Kitchen");
  const [customCategoryName, setCustomCategoryName] = useState("Custom");
  const [customReason, setCustomReason] = useState("Special request");
  const [customNote, setCustomNote] = useState("");
  const [isAddingCustomItem, setIsAddingCustomItem] = useState(false);
  const [isCustomItemOpen, setIsCustomItemOpen] = useState(false);
  const [isSendingKOT, setIsSendingKOT] = useState(false);
  const [isSendOrderConfirmOpen, setIsSendOrderConfirmOpen] = useState(false);
  const [isFinalizingPayment, setIsFinalizingPayment] = useState(false);
  const [voidSelections, setVoidSelections] = useState<Record<string, number>>({});
  const [voidNote, setVoidNote] = useState("");
  const [voidError, setVoidError] = useState("");
  const [isVoidPortalOpen, setIsVoidPortalOpen] = useState(false);
  const [isVoidingPlacedItem, setIsVoidingPlacedItem] = useState(false);
  const [quantityInputDrafts, setQuantityInputDrafts] = useState<Record<string, string>>({});
  const itemSearchRef = useRef<HTMLDivElement | null>(null);
  const isOpeningTableOrderRef = useRef(false);

  useEffect(() => {
    loadPOSData();
  }, []);
  useEffect(() => {
    if (!isBillingOpen) return;
    void loadCreditLedgerAccounts(creditLedgerSearch);
  }, [isBillingOpen]);

  useEffect(() => {
    if (!isBillingOpen) return;
    const creditLedgerSearchDebounce = window.setTimeout(() => {
      void loadCreditLedgerAccounts(creditLedgerSearch);
    }, 250);
    return () => window.clearTimeout(creditLedgerSearchDebounce);
  }, [creditLedgerSearch, isBillingOpen]);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (itemSearchRef.current && !itemSearchRef.current.contains(target)) setIsItemDropdownOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function loadPOSData() {
    setApiState({ loading: true, error: "" });
    setMenuError("");

    try {
      const [areasResponse, tablesResponse, reservationsResponse] = await Promise.all([
        api.posFloorAreas<unknown>().catch(() => []),
        api.posTables<unknown>(),
        api.posTodayReservations<unknown>().catch(() => []),
      ]);

      const areas = toArray<BackendFloorArea>(areasResponse);
      const areaMap = new Map(
        areas
          .filter((area) => area.id)
          .map((area) => [String(area.id), String(area.name || area.floorName || area.title || "Area")])
      );

      const rawTables = toArray<BackendTable>(tablesResponse);
      const tablesFromAreas = areas.flatMap((area) =>
        Array.isArray(area.tables)
          ? area.tables.map((table) => ({ ...table, floorArea: area, floorAreaId: table.floorAreaId || area.id }))
          : []
      );

      const rawReservations = toArray<Record<string, unknown>>(reservationsResponse).map(normalizeReservation);
      const reservationMap = new Map(rawReservations.map((reservation) => [reservation.tableId, reservation]));
      const tableSource = rawTables.length > 0 ? rawTables : tablesFromAreas;
      const normalizedTables = tableSource.map((table) => {
        const normalized = normalizeBackendTable(table, areaMap);
        const reservation = reservationMap.get(normalized.id);
        if (reservation && reservation.status === "RESERVED" && normalized.status !== "Occupied") {
          return {
            ...normalized,
            status: "Reserved" as TableStatus,
            reservation,
            guests: reservation.guests,
            lastOrderAtISO: reservation.reservedAt,
          };
        }
        return normalized;
      });

      setFloorAreas(areas);
      setTables(normalizedTables);
      setActiveOrder((current) => {
        if (!current) return current;
        const latestTable = normalizedTables.find((table) => table.id === current.table.id);
        return latestTable ? { ...current, table: latestTable } : null;
      });
      setApiState({ loading: false, error: "" });
    } catch (error) {
      setApiState({ loading: false, error: error instanceof Error ? error.message : "Failed to load POS data" });
    }

    try {
      const menuResponse = await api.posMenuItems<unknown>();
      const items = toArray<Record<string, unknown>>(menuResponse)
        .map(normalizeMenuItem)
        .filter((item) => item.name && item.price > 0 && item.isAvailable !== false && item.showInPOS !== false && item.isDeleted !== true);
      setMenuItems(items);
    } catch (error) {
      setMenuItems([]);
      setMenuError("Menu endpoint is not available yet. Use Custom Item for now.");
    }
  }

  const tableCounts = useMemo(() => {
    return {
      All: tables.length,
      Free: tables.filter((table) => table.status === "Free").length,
      Reserved: tables.filter((table) => table.status === "Reserved").length,
      Occupied: tables.filter((table) => table.status === "Occupied").length,
      Billed: tables.filter((table) => table.status === "Billed").length,
    };
  }, [tables]);

  const areaOptions = useMemo(() => {
    const fromAreas = floorAreas.map((area) => String(area.name || area.floorName || area.title || "Area"));
    const fromTables = tables.map((table) => table.area);
    return ["All Areas", ...Array.from(new Set([...fromAreas, ...fromTables].filter(Boolean)))];
  }, [floorAreas, tables]);

  const filteredTables = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return tables.filter((table) => {
      const matchesStatus = tableFilter === "All" || table.status === tableFilter;
      const matchesArea = areaFilter === "All Areas" || getAreaName(table.area) === areaFilter;
      const matchesSearch =
        !query ||
        table.name.toLowerCase().includes(query) ||
        getAreaName(table.area, "").toLowerCase().includes(query) ||
        String(table.seats).includes(query);
      return matchesStatus && matchesArea && matchesSearch;
    });
  }, [areaFilter, searchText, tableFilter, tables]);

  const dropdownItems = useMemo(() => {
    const query = itemSearch.trim().toLowerCase();
    if (!query) return menuItems.slice(0, 8);
    return menuItems
      .filter(
        (item) =>
          item.name.toLowerCase().includes(query) ||
          item.category.toLowerCase().includes(query) ||
          String(item.tag || "").toLowerCase().includes(query)
      )
      .slice(0, 12);
  }, [itemSearch, menuItems]);

  const unplacedItems = activeOrder?.unplacedItems ?? [];
  const placedItems = activeOrder?.placedItems ?? [];
  const billablePlacedItems = placedItems.filter((item) => !item.isVoided);
  const paymentEntries = activeOrder?.paymentEntries ?? [];
  const discountPercent = activeOrder?.discountPercent ?? 0;
  const vatRate = 0.13;
  const vatDivisor = 1 + vatRate;
  const taxableGrossTotal = roundMoney(
    billablePlacedItems.reduce((sum, item) => {
      const lineTotal = Number(item.price || 0) * Number(item.quantity || 0);
      const taxableLineTotal = item.vatIncluded === false ? lineTotal : lineTotal / vatDivisor;
      return sum + taxableLineTotal;
    }, 0),
  );
  const subtotal = taxableGrossTotal;
  const discountAmount = roundMoney((taxableGrossTotal * discountPercent) / 100);
  const taxableAmount = roundMoney(Math.max(taxableGrossTotal - discountAmount, 0));
  const vat = roundMoney(taxableAmount * vatRate);
  const grandTotal = roundMoney(taxableAmount + vat);
  const paidAmount = roundMoney(paymentEntries.reduce((sum, entry) => sum + entry.amount, 0));
  const creditAmount = roundMoney(selectedCreditLedger?.amount ?? 0);
  const remainingAmount = roundMoney(Math.max(grandTotal - paidAmount - creditAmount, 0));
  const changeReturn = roundMoney(paymentEntries.reduce((sum, entry) => sum + (entry.changeReturn || 0), 0));
  const canSendKOT = Boolean(activeOrder && unplacedItems.length > 0 && !isSendingKOT);
  const canOpenBilling = Boolean(activeOrder && billablePlacedItems.length > 0);

  function addAdminLog(title: string, message: string) {
    setAdminLogs((current) => [{ id: createId("LOG"), title, message, time: formatTime() }, ...current].slice(0, 8));
  }
  async function loadCreditLedgerAccounts(search = "") {
    setIsCreditLedgerLoading(true);
    setCreditLedgerError("");
    try {
      const response = await api.ledgerAccounts({
        type: "All",
        status: "All",
        search,
      });
      const accounts = Array.isArray((response as any)?.accounts)
        ? (response as any).accounts
        : [];
      setCreditLedgerAccounts(
        accounts
          .filter((account: any) => {
            const type = String(account.type || "").toLowerCase();
            return type === "customer" || type === "staff";
          })
          .map((account: any) => ({
            id: String(account.id),
            type: account.type,
            status: account.status,
            code: account.code,
            name: String(account.name || "Ledger Account"),
            phone: account.phone ?? null,
            creditLimit: account.creditLimit ?? null,
            currentBalance: account.currentBalance ?? null,
            availableCredit: account.availableCredit ?? null,
            isOverCreditLimit: account.isOverCreditLimit,
            riskLevel: account.riskLevel,
          }))
      );
    } catch (error) {
      setCreditLedgerError(
        error instanceof Error ? error.message : "Could not load ledger accounts."
      );
      setCreditLedgerAccounts([]);
    } finally {
      setIsCreditLedgerLoading(false);
    }
  }

  function updateActiveOrder(updater: (current: ActiveOrder) => ActiveOrder) {
    setActiveOrder((current) => (current ? updater(current) : current));
  }

  function openReserveTable(table: RestaurantTable) {
    setReservationTable(table);
    setReservationCustomerName(table.reservation?.customerName || "");
    setReservationPhone(table.reservation?.customerPhone || "");
    setReservationGuests(String(Math.max(1, Math.min(table.reservation?.guests || table.seats || 1, table.seats || 1))));
    const sourceDate = table.reservation?.reservedAt ? new Date(table.reservation.reservedAt) : new Date(Date.now() + 60 * 60 * 1000);
    const hour24 = sourceDate.getHours();
    const minute = sourceDate.getMinutes();
    const period = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 || 12;
    setReservationHour(String(hour12).padStart(2, "0"));
    setReservationMinute(String(minute).padStart(2, "0"));
    setReservationPeriod(period);
    setReservationNote(table.reservation?.note || "");
    setIsReservationModalOpen(true);
  }
  function closeReservationModal() {
    setIsReservationModalOpen(false);
    setReservationTable(null);
  }
  function getReservationDateTimeISO() {
    const now = new Date();
    let hour = Number(reservationHour) || 1;
    const minute = Number(reservationMinute) || 0;
    hour = Math.max(1, Math.min(hour, 12));
    let hour24 = hour % 12;
    if (reservationPeriod === "PM") hour24 += 12;
    const reservationDate = new Date(now);
    reservationDate.setHours(hour24, Math.max(0, Math.min(minute, 59)), 0, 0);
    if (reservationDate.getTime() < Date.now() - 60 * 1000) {
      reservationDate.setDate(reservationDate.getDate() + 1);
    }
    return reservationDate.toISOString();
  }
  async function saveReservation() {
    if (!reservationTable) return;
    const customerName = reservationCustomerName.trim();
    const phone = reservationPhone.replace(/\D/g, "").slice(0, 10);
    const guests = Number(reservationGuests || reservationTable.seats || 1);
    const maxGuests = Math.max(Number(reservationTable.seats || 0), 0);
    if (customerName.length < 2) {
      addAdminLog("Reservation blocked", "Customer name must be at least 2 characters.");
      return;
    }
    if (phone.length !== 10) {
      addAdminLog("Reservation blocked", "Phone number must be exactly 10 digits.");
      return;
    }
    if (!guests || guests < 1) {
      addAdminLog("Reservation blocked", "Guest count must be at least 1.");
      return;
    }
    if (guests > maxGuests) {
      addAdminLog(
        "Reservation blocked",
        `${reservationTable.name} has only ${maxGuests} seat(s), but guest count is ${guests}.`
      );
      return;
    }
    const payload = {
      customerName,
      customerPhone: phone,
      guests,
      reservedAt: getReservationDateTimeISO(),
      note: reservationNote.trim(),
    };
    try {
      const existingReservationId = reservationTable.reservation?.id;
      const reservation = existingReservationId
        ? await api.updateTableReservation<TableReservation>(existingReservationId, payload)
        : await api.createTableReservation<TableReservation>(reservationTable.id, payload);
      const normalizedReservation = normalizeReservation(reservation as unknown as Record<string, unknown>);
      setTables((current) =>
        current.map((table) =>
          table.id === reservationTable.id
            ? {
                ...table,
                status: "Reserved",
                reservation: normalizedReservation,
                guests: normalizedReservation.guests,
                lastOrderAtISO: normalizedReservation.reservedAt,
              }
            : table
        )
      );
      setSelectedTablePreview((current) =>
        current?.id === reservationTable.id
          ? {
              ...current,
              status: "Reserved",
              reservation: normalizedReservation,
              guests: normalizedReservation.guests,
              lastOrderAtISO: normalizedReservation.reservedAt,
            }
          : current
      );
      addAdminLog(
        existingReservationId ? "Reservation updated" : "Table reserved",
        `${reservationTable.name} reserved for ${customerName}.`
      );
      closeReservationModal();
    } catch (error) {
      addAdminLog("Reservation failed", error instanceof Error ? error.message : "Could not save reservation.");
    }
  }
  async function cancelReservation(table: RestaurantTable) {
    if (!table.reservation?.id) return;
    try {
      await api.cancelTableReservation(table.reservation.id);
      setTables((current) =>
        current.map((item) =>
          item.id === table.id
            ? {
                ...item,
                status: "Free",
                reservation: undefined,
                guests: undefined,
                lastOrderAtISO: undefined,
              }
            : item
        )
      );
      setSelectedTablePreview((current) =>
        current?.id === table.id
          ? {
              ...current,
              status: "Free",
              reservation: undefined,
              guests: undefined,
              lastOrderAtISO: undefined,
            }
          : current
      );
      addAdminLog("Reservation cancelled", `${table.name} reservation cancelled.`);
    } catch (error) {
      addAdminLog("Cancel failed", error instanceof Error ? error.message : "Could not cancel reservation.");
    }
  }
  async function selectTable(table: RestaurantTable) {
    if (isOpeningTableOrderRef.current) {
      addAdminLog(
        "Order open blocked",
        "Another table order is already opening. Please wait a moment."
      );
      return;
    }
    isOpeningTableOrderRef.current = true;
    const isOccupied = table.status === "Occupied" || table.status === "Billed";
    setSelectedTablePreview(table);
    setPaymentAmount("");
    setPaymentMode("Cash");
    setItemSearch("");
    setIsItemDropdownOpen(false);
    try {
      const openOrdersResponse = await api.openOrders<unknown>();
      const openOrders = toArray<BackendOrder>(openOrdersResponse);
      const existingOrder = openOrders.find((order) => {
        const tableId = String(order.tableId || order.table?.id || "");
        const orderNumber = getBackendOrderNumber(order);
        const backendOrderId = String(order.id || "");
        return (
          tableId === table.id ||
          orderNumber === table.activeOrder ||
          backendOrderId === table.activeOrder
        );
      });
      if (existingOrder) {
        const normalizedOrder = normalizeBackendOrderToActiveOrder(existingOrder, table);
        setActiveOrder(normalizedOrder);
        setTables((current) =>
          current.map((currentTable) =>
            currentTable.id === table.id
              ? {
                  ...currentTable,
                  status:
                    normalizedOrder.placedItems.length > 0
                      ? "Occupied"
                      : currentTable.status,
                  activeOrder: normalizedOrder.orderNumber,
                  amount:
                    normalizedOrder.placedItems.length > 0
                      ? getItemsTotal([
                          ...normalizedOrder.unplacedItems,
                          ...normalizedOrder.placedItems,
                        ])
                      : currentTable.amount,
                  lastOrderAtISO:
                    normalizedOrder.table.lastOrderAtISO || currentTable.lastOrderAtISO,
                }
              : currentTable
          )
        );
        addAdminLog(
          "Backend order loaded",
          `${table.name} - ${normalizedOrder.orderNumber} loaded instead of creating a duplicate order.`
        );
        return;
      }
      if (isOccupied) {
        addAdminLog(
          "Occupied table blocked",
          `${table.name} is marked occupied, but no active backend order was found. Refresh POS before creating a new order.`
        );
        await loadPOSData();
        return;
      }
      const createdOrder = await api.createOrder<BackendOrder>({ tableId: table.id });
      const normalizedOrder = normalizeBackendOrderToActiveOrder(createdOrder, {
        ...table,
        status: table.status === "Reserved" ? "Reserved" : "Free",
        activeOrder: undefined,
        amount: undefined,
      });
      setActiveOrder(normalizedOrder);
      setTables((current) =>
        current.map((currentTable) =>
          currentTable.id === table.id
            ? {
                ...currentTable,
                status: currentTable.status === "Reserved" ? "Reserved" : "Free",
                activeOrder: normalizedOrder.orderNumber,
                amount: undefined,
                lastOrderAtISO: currentTable.lastOrderAtISO,
              }
            : currentTable
        )
      );
      addAdminLog(
        "Backend draft opened",
        `${table.name} - ${normalizedOrder.orderNumber} opened as draft. Table will become occupied after KOT.`
      );
    } catch (error) {
      addAdminLog(
        "Order load failed",
        error instanceof Error ? error.message : "Could not load/create backend order."
      );
    } finally {
      isOpeningTableOrderRef.current = false;
    }
  }

  function discardAndCloseOrderView() {
    setActiveOrder(null);
    setPaymentAmount("");
    setPaymentMode("Cash");
    setSelectedCreditLedger(null);
    setCreditLedgerSearch("");
    setCreditNote("");
    setCreditNote("");
    setIsBillingOpen(false);
  }

  function closeOrderView() {
    discardAndCloseOrderView();
  }

  async function addItem(item: MenuItem) {
    if (!activeOrder?.backendOrderId) {
      addAdminLog("Item add blocked", "No backend order is active.");
      return;
    }
    if (item.category === "Custom" || item.id.startsWith("CUSTOM")) {
      addAdminLog(
        "Custom item blocked",
        "Custom items need a backend endpoint before they can be used in backend-only POS."
      );
      return;
    }
    const orderId = activeOrder.backendOrderId;
    const fallbackTable = activeOrder.table;
    try {
      const existingUnplacedItem = activeOrder.unplacedItems.find((orderItem) => {
        const sameMenuItem =
          orderItem.menuItemId && orderItem.menuItemId === item.id;
        const fallbackSameNameAndPrice =
          !orderItem.menuItemId &&
          orderItem.name.trim().toLowerCase() === item.name.trim().toLowerCase() &&
          Number(orderItem.price) === Number(item.price);
        return sameMenuItem || fallbackSameNameAndPrice;
      });
      if (existingUnplacedItem) {
        await api.updateOrderItem<BackendOrder>(orderId, existingUnplacedItem.id, { quantity: existingUnplacedItem.quantity + 1 });
      } else {
        await api.addOrderItem<BackendOrder | BackendOrderItem>(orderId, { menuItemId: item.id, quantity: 1 });
      }
      const refreshedOrder = await api.getOrder<BackendOrder>(orderId);
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        fallbackTable
      );
      setActiveOrder(normalizedOrder);
      setItemSearch("");
      setIsItemDropdownOpen(false);
      const nextAmount = getItemsTotal([
        ...normalizedOrder.unplacedItems,
        ...normalizedOrder.placedItems,
      ]);
      setTables((current) =>
        current.map((table) =>
          table.id === normalizedOrder.table.id
            ? {
                ...table,
                activeOrder: normalizedOrder.orderNumber,
                amount: nextAmount || table.amount,
                status:
                  normalizedOrder.placedItems.length > 0
                    ? "Occupied"
                    : table.status === "Reserved"
                      ? "Reserved"
                      : "Free",
              }
            : table
        )
      );
      addAdminLog(
        existingUnplacedItem ? "Quantity updated" : "Item added",
        existingUnplacedItem
          ? `${item.name} quantity increased to ${existingUnplacedItem.quantity + 1}.`
          : `${item.name} added to ${fallbackTable.name}.`
      );
    } catch (error) {
      addAdminLog(
        "Item add failed",
        error instanceof Error
          ? error.message
          : "Could not add item to backend order."
      );
    }
  }
  async function addCustomItem() {
    if (!activeOrder?.backendOrderId || isAddingCustomItem) {
      addAdminLog("Custom item blocked", "No backend order is active.");
      return;
    }
    const name = customItemName.trim();
    const price = Number(customItemPrice);
    const quantity = Math.floor(Number(customItemQuantity || 1));
    const categoryName = customCategoryName.trim() || "Custom";
    const reason = customReason.trim() || "Manual item";
    const note = customNote.trim();
    if (name.length < 2) {
      addAdminLog("Custom item blocked", "Item name must be at least 2 characters.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      addAdminLog("Custom item blocked", "Price must be greater than 0.");
      return;
    }
    if (!Number.isFinite(quantity) || quantity < 1) {
      addAdminLog("Custom item blocked", "Quantity must be at least 1.");
      return;
    }
    const departmentName =
      customTicketType === "BOT"
        ? "Bar"
        : customTicketType === "BILLING_ONLY"
          ? "Counter"
          : "Kitchen";
    setIsAddingCustomItem(true);
    try {
      const refreshedOrder = await api.addCustomOrderItem<BackendOrder>(activeOrder.backendOrderId, {
        name,
        price,
        quantity,
        ticketType: customTicketType,
        departmentName,
        categoryName,
        reason,
        note,
      });
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      setTables((current) =>
        current.map((table) =>
          table.id === normalizedOrder.table.id
            ? {
                ...table,
                activeOrder: normalizedOrder.orderNumber,
                amount: getItemsTotal([
                  ...normalizedOrder.unplacedItems.filter((item) => !item.isVoided),
                  ...normalizedOrder.placedItems.filter((item) => !item.isVoided),
                ]),
                status:
                  normalizedOrder.placedItems.length > 0
                    ? "Occupied"
                    : table.status === "Reserved"
                      ? "Reserved"
                      : "Free",
              }
            : table
        )
      );
      addAdminLog(
        "Custom item added",
        `${name} x${quantity} added as ${customTicketType === "BILLING_ONLY" ? "Billing Only" : customTicketType}.`
      );
      setCustomItemName("");
      setCustomItemPrice("");
      setCustomItemQuantity("1");
      setCustomTicketType("KOT");
      setCustomDepartmentName("Kitchen");
      setCustomCategoryName("Custom");
      setCustomReason("Special request");
      setCustomNote("");
      setIsCustomItemOpen(false);
    } catch (error) {
      addAdminLog(
        "Custom item failed",
        error instanceof Error ? error.message : "Could not add custom item."
      );
    } finally {
      setIsAddingCustomItem(false);
    }
  }

  async function changeUnplacedQuantity(id: string, direction: "up" | "down") {
    if (!activeOrder?.backendOrderId) return;
    const currentItem = activeOrder.unplacedItems.find((item) => item.id === id);
    if (!currentItem) return;
    const nextQuantity =
      direction === "up" ? currentItem.quantity + 1 : currentItem.quantity - 1;
    try {
      const refreshedOrder =
        nextQuantity <= 0
          ? await api.removePendingOrderItem<BackendOrder>(activeOrder.backendOrderId, id)
          : await api.updateOrderItem<BackendOrder>(activeOrder.backendOrderId, id, { quantity: nextQuantity });
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      addAdminLog(
        nextQuantity <= 0 ? "Item removed" : "Quantity updated",
        nextQuantity <= 0
          ? `${currentItem.name} removed from unplaced items.`
          : `${currentItem.name} quantity updated to ${nextQuantity}.`
      );
    } catch (error) {
      addAdminLog(
        "Item update failed",
        error instanceof Error ? error.message : "Could not update unplaced item."
      );
    }
  }

  async function removeUnplacedItem(id: string) {
    if (!activeOrder?.backendOrderId) return;
    const currentItem = activeOrder.unplacedItems.find((item) => item.id === id);
    if (!currentItem) return;
    try {
      const refreshedOrder = await api.removePendingOrderItem<BackendOrder>(activeOrder.backendOrderId, id);
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      addAdminLog(
        "Item removed",
        `${currentItem.name} removed from unplaced items.`
      );
    } catch (error) {
      addAdminLog(
        "Item remove failed",
        error instanceof Error ? error.message : "Could not remove unplaced item."
      );
    }
  }

  async function commitUnplacedQuantity(id: string, rawValue: string) {
    if (!activeOrder?.backendOrderId) return;
    const currentItem = activeOrder.unplacedItems.find((item) => item.id === id);
    if (!currentItem) return;
    const cleanedValue = rawValue.trim();
    setQuantityInputDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    if (cleanedValue === "") return;
    const nextQuantity = Math.floor(Number(cleanedValue));
    if (!Number.isFinite(nextQuantity)) return;
    if (nextQuantity === currentItem.quantity) return;
    try {
      const refreshedOrder =
        nextQuantity <= 0
          ? await api.removePendingOrderItem<BackendOrder>(activeOrder.backendOrderId, id)
          : await api.updateOrderItem<BackendOrder>(activeOrder.backendOrderId, id, { quantity: nextQuantity });
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      addAdminLog(
        nextQuantity <= 0 ? "Item removed" : "Quantity updated",
        nextQuantity <= 0
          ? `${currentItem.name} removed from unplaced items.`
          : `${currentItem.name} quantity updated to ${nextQuantity}.`
      );
    } catch (error) {
      addAdminLog(
        "Quantity update failed",
        error instanceof Error ? error.message : "Could not update quantity."
      );
    }
  }
  function openVoidPlacedItem(item: OrderItem) {
    if (item.isVoided) return;
    setVoidSelections({ [item.id]: Math.min(Math.max(item.quantity, 1), 1) });
    setVoidNote("");
    setVoidError("");
    setIsVoidPortalOpen(true);
  }
  function openVoidItemsPortal() {
    if (!activeOrder || activeOrder.placedItems.filter((item) => !item.isVoided).length === 0) return;
    setVoidSelections({});
    setVoidNote("");
    setVoidError("");
    setIsVoidPortalOpen(true);
  }
  function closeVoidPlacedItemModal() {
    if (isVoidingPlacedItem) return;
    setIsVoidPortalOpen(false);
    setVoidSelections({});
    setVoidNote("");
    setVoidError("");
  }
  async function confirmVoidPlacedItem() {
    if (!activeOrder?.backendOrderId || isVoidingPlacedItem) return;
    const cancellableItems = activeOrder.placedItems.filter((item) => !item.isVoided);
    const selectedItems = Object.entries(voidSelections)
      .map(([orderItemId, quantity]) => {
        const sourceItem = cancellableItems.find((item) => item.id === orderItemId);
        if (!sourceItem) return null;
        const safeQuantity = Math.min(
          Math.max(Math.floor(Number(quantity || 0)), 0),
          sourceItem.quantity
        );
        if (safeQuantity <= 0) return null;
        return {
          orderItemId,
          quantity: safeQuantity,
        };
      })
      .filter((item): item is { orderItemId: string; quantity: number } => Boolean(item));
    if (selectedItems.length === 0) {
      setVoidError("Select at least one placed item to void.");
      addAdminLog("Void blocked", "Select at least one placed item to void.");
      return;
    }
    const totalVoidQty = selectedItems.reduce((sum, item) => sum + item.quantity, 0);
    const cleanNote = voidNote.trim();
    setIsVoidingPlacedItem(true);
    setVoidError("");
    try {
      await api.voidPlacedOrderItemsBulk<BackendOrder>(
        activeOrder.backendOrderId,
        {
          items: selectedItems,
          reason: "Manual void",
          note: cleanNote,
        }
      );
      const freshOrder = await api.getOrder<BackendOrder>(activeOrder.backendOrderId);
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        freshOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      setTables((current) =>
        current.map((table) =>
          table.id === normalizedOrder.table.id
            ? {
                ...table,
                status: normalizedOrder.placedItems.some((item) => !item.isVoided)
                  ? "Occupied"
                  : table.status,
                activeOrder: normalizedOrder.orderNumber,
                amount: getItemsTotal([
                  ...normalizedOrder.unplacedItems.filter((item) => !item.isVoided),
                  ...normalizedOrder.placedItems.filter((item) => !item.isVoided),
                ]),
                lastOrderAtISO:
                  normalizedOrder.table.lastOrderAtISO || table.lastOrderAtISO,
              }
            : table
        )
      );
      addAdminLog(
        "Placed items voided",
        `${selectedItems.length} item line(s), ${totalVoidQty} qty voided from ${activeOrder.table.name}.`
      );
      setIsVoidPortalOpen(false);
      setVoidSelections({});
      setVoidNote("");
      setVoidError("");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not void selected placed items.";
      setVoidError(message);
      addAdminLog("Void failed", message);
    } finally {
      setIsVoidingPlacedItem(false);
    }
  }
  async function openBillingFromFreshBackend() {
    if (!activeOrder?.backendOrderId) {
      addAdminLog("Billing blocked", "No backend order is active.");
      return;
    }
    try {
      const refreshedOrder = await api.getOrder<BackendOrder>(activeOrder.backendOrderId);
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table,
      );
      setActiveOrder(normalizedOrder);
      const nextAmount = getItemsTotal([
        ...normalizedOrder.unplacedItems.filter((item) => !item.isVoided),
        ...normalizedOrder.placedItems.filter((item) => !item.isVoided),
      ]);
      setTables((current) =>
        current.map((table) =>
          table.id === normalizedOrder.table.id
            ? {
                ...table,
                status:
                  normalizedOrder.placedItems.length > 0
                    ? "Occupied"
                    : table.status === "Reserved"
                      ? "Reserved"
                      : "Free",
                activeOrder: normalizedOrder.orderNumber,
                amount: nextAmount || undefined,
                lastOrderAtISO:
                  normalizedOrder.table.lastOrderAtISO || table.lastOrderAtISO,
              }
            : table,
        ),
      );
      setSelectedCreditLedger(null);
      setCreditLedgerSearch("");
      setCreditNote("");
      setPaymentAmount("");
      const nextBillingMode: BillingPortalMode =
        normalizedOrder.table.status === "Billed" ? "settle" : "finalize";
      setBillingPortalMode(nextBillingMode);
      setIsBillingOpen(true);
      if (nextAmount !== grandTotal) {
        addAdminLog(
          "Billing total refreshed",
          "Billing total updated from Rs. " +
            formatMoney(grandTotal) +
            " to Rs. " +
            formatMoney(nextAmount) +
            " using backend order items.",
        );
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not refresh backend order before billing.";
      addAdminLog("Billing refresh failed", message);
      window.alert(message);
    }
  }
  async function refreshActiveOrder() {
    if (!activeOrder?.backendOrderId) return;
    try {
      const refreshedOrder = await api.getOrder<BackendOrder>(activeOrder.backendOrderId);
      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        activeOrder.table
      );
      setActiveOrder(normalizedOrder);
      addAdminLog("Order refreshed", `${normalizedOrder.table.name} order refreshed.`);
    } catch (error) {
      addAdminLog(
        "Refresh failed",
        error instanceof Error ? error.message : "Could not refresh order."
      );
    }
  }
  async function sendKOT() {
    if (isSendingKOT) return;
    if (!activeOrder || activeOrder.unplacedItems.length === 0) return;

    const orderBeforeSend = activeOrder;

    if (!orderBeforeSend.backendOrderId) {
      addAdminLog("KOT failed", "Backend order ID is missing. Refresh POS and try again.");
      return;
    }

    setIsSendOrderConfirmOpen(false);
    setIsSendingKOT(true);

    try {
      await api.sendOrderToProduction(orderBeforeSend.backendOrderId);

      const refreshedOrder = await api.getOrder<BackendOrder>(orderBeforeSend.backendOrderId);

      const normalizedOrder = normalizeBackendOrderToActiveOrder(
        refreshedOrder,
        orderBeforeSend.table
      );

      setActiveOrder(normalizedOrder);

      const nextAmount = getItemsTotal([
        ...normalizedOrder.unplacedItems,
        ...normalizedOrder.placedItems,
      ]);

      setTables((current) =>
        current.map((table) =>
          table.id === normalizedOrder.table.id
            ? {
                ...table,
                status: "Occupied",
                activeOrder: normalizedOrder.orderNumber,
                amount: nextAmount,
                lastOrderAtISO: new Date().toISOString(),
              }
            : table
        )
      );

      setSelectedTablePreview((current) =>
        current?.id === normalizedOrder.table.id
          ? {
              ...current,
              status: "Occupied",
              activeOrder: normalizedOrder.orderNumber,
              amount: nextAmount,
              lastOrderAtISO: new Date().toISOString(),
            }
          : current
      );

      addAdminLog(
        "KOT sent",
        `${normalizedOrder.table.name} - backend KOT created successfully.`
      );

      await loadPOSData();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not send order to production.";

      addAdminLog("KOT failed", message);
    } finally {
      setIsSendingKOT(false);
    }
  }
  async function updateTableStatusBestEffort(tableId: string, status: TableStatus) {
    const body = JSON.stringify({ status });
    const candidates = [
      { path: `/tables/${tableId}/status`, method: "PATCH" },
      { path: `/tables/${tableId}`, method: "PATCH" },
    ];

    for (const candidate of candidates) {
      try {
        await candidate.path.endsWith("/status")
          ? api.updateTableStatus(tableId, { status })
          : api.updateTable(tableId, { status });
        return;
      } catch {
        // Some backends do not expose table-status mutation yet. The frontend stays usable.
      }
    }
  }

  function addPaymentEntry(referenceNumber?: string) {
    if (!activeOrder) return;
    const amount = Number(paymentAmount);
    if (!amount || amount <= 0 || remainingAmount <= 0) return;
    if (paymentMode !== "Cash" && amount > remainingAmount) return;
    if ((paymentMode === "QR" || paymentMode === "Card") && !referenceNumber?.trim()) return;

    const usedAmount = paymentMode === "Cash" ? Math.min(amount, remainingAmount) : amount;
    const entry: PaymentEntry = {
      id: createId("PAY"),
      mode: paymentMode,
      amount: roundMoney(usedAmount),
      receivedAmount: paymentMode === "Cash" ? roundMoney(amount) : undefined,
      changeReturn: paymentMode === "Cash" ? roundMoney(Math.max(amount - remainingAmount, 0)) : 0,
      referenceNumber: paymentMode === "Cash" ? undefined : referenceNumber?.trim(),
    };

    updateActiveOrder((order) => ({ ...order, paymentEntries: [...order.paymentEntries, entry] }));
    setPaymentAmount("");
  }

  function removePaymentEntry(id: string) {
    updateActiveOrder((order) => ({ ...order, paymentEntries: order.paymentEntries.filter((entry) => entry.id !== id) }));
  }

  function printProvisionalBill() {
    if (!activeOrder?.backendOrderId) {
      addAdminLog("Print blocked", "No active backend order found.");
      return;
    }
    if (billablePlacedItems.length === 0) {
      addAdminLog("Print blocked", "Send items first before printing a provisional bill.");
      return;
    }
    setIsBillingOpen(false);
    setProvisionalBillPrintError("");
    setIsProvisionalBillOpen(true);
  }
  async function handlePrintProvisionalBill() {
    if (!activeOrder?.backendOrderId || isPrintingProvisionalBill) return;
    if (billablePlacedItems.length === 0) {
      setProvisionalBillPrintError("Send items first before printing a provisional bill.");
      addAdminLog("Print blocked", "Send items first before printing a provisional bill.");
      return;
    }
    const printWindow = window.open("", "_blank", "width=360,height=720");
    if (!printWindow) {
      const message = "Browser blocked the print window. Allow pop-ups for this POS site and try again.";
      setProvisionalBillPrintError(message);
      addAdminLog("Print blocked", message);
      return;
    }
    printWindow.document.write(
      '<!DOCTYPE html><html><head><title>Preparing Bill...</title>' +
        '<style>body{font-family:Arial,sans-serif;padding:24px;color:#111}p{font-size:13px;color:#555}</style>' +
        '</head><body><h3>Preparing provisional bill...</h3><p>Please wait.</p></body></html>'
    );
    printWindow.document.close();
    setIsPrintingProvisionalBill(true);
    setProvisionalBillPrintError("");
    try {
      const result = await api.printProvisionalBill<Record<string, unknown>>(
        activeOrder.backendOrderId
      );
      const printNumber =
        typeof result.printNumber === "number" || typeof result.printNumber === "string"
          ? String(result.printNumber)
          : typeof result.regularBillPrintCount === "number" || typeof result.regularBillPrintCount === "string"
            ? String(result.regularBillPrintCount)
            : typeof result.count === "number" || typeof result.count === "string"
              ? String(result.count)
              : "N/A";
      setProvisionalBillPrintNumber(printNumber);
      const itemRows = billablePlacedItems
        .map(
          (item, index) =>
            `<tr>
              <td class="sn">${index + 1}</td>
              <td>
                <strong>${item.name}</strong>
                <div class="muted">Rate Rs. ${formatMoney(item.price)}</div>
              </td>
              <td class="num">${item.quantity}</td>
              <td class="num">Rs. ${formatMoney(item.price * item.quantity)}</td>
            </tr>`
        )
        .join("");
      printWindow.document.open();
      printWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>Provisional Bill</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 0;
    }
    html,
    body {
      width: 80mm;
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      line-height: 1.28;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt {
      width: 72mm;
      margin: 0 auto;
      padding: 3mm 0 4mm;
    }
    .center {
      text-align: center;
    }
    .brand {
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    .sub {
      margin-top: 1px;
      font-size: 10px;
      color: #222;
    }
    .stamp {
      display: inline-block;
      margin-top: 5px;
      padding: 3px 6px;
      border: 1px solid #000;
      font-size: 9px;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .muted {
      color: #444;
      font-size: 9.5px;
    }
    .line {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin: 2px 0;
    }
    .row strong {
      text-align: right;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      border-bottom: 1px solid #000;
      padding: 3px 0;
      text-align: left;
      font-size: 9.5px;
      font-weight: 900;
    }
    td {
      border-bottom: 1px dotted #bbb;
      padding: 3px 0;
      vertical-align: top;
    }
    .sn {
      width: 5mm;
      color: #444;
    }
    .item-name {
      font-weight: 800;
      font-size: 11px;
    }
    .item-meta {
      margin-top: 1px;
      color: #444;
      font-size: 9px;
    }
    .num {
      text-align: right;
      white-space: nowrap;
    }
    .total {
      font-size: 14px;
      font-weight: 900;
    }
    .footer {
      text-align: center;
      margin-top: 8px;
      font-size: 9.5px;
    }
    @media screen {
      body {
        width: 80mm;
        margin: 0 auto;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="receipt">
  <div class="center">
    <div class="brand">Softzeno POS</div>
    <div class="muted">Restaurant Normal Bill</div>
    <div class="stamp">PROVISIONAL BILL</div>
    <div class="muted">Not a tax invoice</div>
  </div>
  <div class="line"></div>
  <div class="row"><span>Print No</span><strong>${printNumber}</strong></div>
  <div class="row"><span>Order No</span><strong>${activeOrder.orderNumber}</strong></div>
  <div class="row"><span>Table</span><strong>${activeOrder.table.name}</strong></div>
  <div class="row"><span>Date</span><strong>${formatDateTime()}</strong></div>
  <div class="line"></div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Item</th>
        <th class="num">Qty</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>
  <div class="line"></div>
  <div class="row"><span>Taxable Gross</span><strong>Rs. ${formatMoney(subtotal)}</strong></div>
  <div class="row"><span>Discount</span><strong>- Rs. ${formatMoney(discountAmount)}</strong></div>
  <div class="row"><span>Taxable Amount</span><strong>Rs. ${formatMoney(taxableAmount)}</strong></div>
  <div class="row"><span>VAT 13%</span><strong>Rs. ${formatMoney(vat)}</strong></div>
  <div class="line"></div>
  <div class="row total"><span>Total</span><span>Rs. ${formatMoney(grandTotal)}</span></div>
  <div class="line"></div>
  <div class="footer">
    This is a normal/provisional bill only.<br/>
    Final tax invoice will be issued after payment.
  </div>
  <script>
    window.onload = function () {
      window.focus();
      window.print();
    };
  <\/script>
</div>
</body>
</html>`);
      printWindow.document.close();
      addAdminLog(
        "Provisional bill printed",
        `${activeOrder.table.name} provisional bill printed. Print No: ${printNumber}.`
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not print provisional bill.";
      setProvisionalBillPrintError(message);
      printWindow.document.open();
      printWindow.document.write(
        '<!DOCTYPE html><html><head><title>Print Failed</title>' +
          '<style>body{font-family:Arial,sans-serif;padding:24px;color:#111}p{font-size:13px;color:#555}</style>' +
          '</head><body><h3>Could not print provisional bill.</h3><p>' +
          message.replace(/</g, "&lt;").replace(/>/g, "&gt;") +
          '</p></body></html>'
      );
      printWindow.document.close();
      addAdminLog("Provisional print failed", message);
    } finally {
      setIsPrintingProvisionalBill(false);
    }
  }
  async function generateFinalBill() {
    if (isFinalizingPayment) return;
    if (!activeOrder?.backendOrderId) {
      const message = "Backend order ID is missing. Refresh POS and try again.";
      addAdminLog("Billing blocked", message);
      window.alert(message);
      return;
    }
    if (billablePlacedItems.length === 0) {
      const message = "No placed billable items found. Send KOT/BOT before generating final tax invoice.";
      addAdminLog("Billing blocked", message);
      window.alert(message);
      return;
    }
    if (activeOrder.table.status === "Billed") {
      const message = "Final tax invoice is already generated. Use Settle Bill.";
      addAdminLog("Billing blocked", message);
      window.alert(message);
      return;
    }
    const billedTable = activeOrder.table;
    setIsFinalizingPayment(true);
    try {
      const result = await api.finalizeBill<{
        order?: BackendOrder;
        invoice?: {
          id?: string;
          invoiceCode?: string;
          invoiceNumber?: string | number;
          grandTotal?: string | number;
        };
        alreadyFinalized?: boolean;
      }>(activeOrder.backendOrderId, {
        discountPercent,
        discountAmount,
      });
      let invoice = result.invoice;
      if (!invoice?.id) {
        invoice = await api.invoiceByOrder<typeof invoice>(activeOrder.backendOrderId);
      }
      if (!invoice?.id) {
        throw new Error("Backend did not return a final tax invoice.");
      }
      const invoiceCode =
        invoice.invoiceCode ||
        (invoice.invoiceNumber ? String(invoice.invoiceNumber) : "Final Tax Invoice");
      const originalPrintResult = await api.printFinalInvoice<{
        printNumber?: string | number;
        printedAt?: string;
        invoice?: Record<string, unknown>;
      }>(invoice.id);
      const originalPrintNumberRaw = Number(originalPrintResult.printNumber ?? 1);
      const originalPrintNumber = Number.isFinite(originalPrintNumberRaw)
        ? originalPrintNumberRaw
        : 1;
      const originalPrintLabel =
        originalPrintNumber <= 1 ? "ORIGINAL" : `BILL COPY-${originalPrintNumber - 1}`;
      const invoiceGrandTotal =
        typeof invoice.grandTotal === "number"
          ? invoice.grandTotal
          : typeof invoice.grandTotal === "string"
            ? Number(invoice.grandTotal)
            : grandTotal;
      const printableGrandTotal = Number.isFinite(invoiceGrandTotal)
        ? invoiceGrandTotal
        : grandTotal;
      openOriginalTaxInvoicePrintWindow({
        invoiceCode,
        orderNumber: activeOrder.orderNumber,
        tableName: billedTable.name,
        receiptNumber: "Awaiting Settlement",
        printNumber: originalPrintNumber,
        printedAt: originalPrintResult.printedAt,
        paidAmount: 0,
        creditAmount: 0,
        changeReturn: 0,
        grandTotal: printableGrandTotal,
        taxableAmount,
        vatAmount: vat,
        items: billablePlacedItems,
      });
      setFinalInvoiceSuccess({
        invoiceId: invoice.id,
        invoiceCode,
        receiptNumber: "Awaiting Settlement",
        orderNumber: activeOrder.orderNumber,
        tableName: billedTable.name,
        grandTotal: printableGrandTotal,
        paidAmount: 0,
        creditAmount: 0,
        changeReturn: 0,
        paymentMethod: "Awaiting Settlement",
        originalPrintNumber,
        originalPrintLabel,
      });
      const billedOrder = result.order
        ? normalizeBackendOrderToActiveOrder(result.order, {
            ...billedTable,
            status: "Billed",
            amount: printableGrandTotal,
          })
        : {
            ...activeOrder,
            table: {
              ...activeOrder.table,
              status: "Billed" as TableStatus,
              amount: printableGrandTotal,
            },
          };
      setActiveOrder(billedOrder);
      setTables((current) =>
        current.map((table) =>
          table.id === billedTable.id
            ? {
                ...table,
                status: "Billed",
                activeOrder: activeOrder.orderNumber,
                amount: printableGrandTotal,
                lastOrderAtISO: new Date().toISOString(),
              }
            : table,
        ),
      );
      setBillingPortalMode("settle");
      setIsBillingOpen(false);
      addAdminLog(
        "Final tax invoice generated",
        billedTable.name +
          " - " +
          invoiceCode +
          " generated. Table marked Billed and awaiting settlement.",
      );
      await loadPOSData();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not generate final tax invoice.";
      console.error("POS final invoice generation failed:", error);
      addAdminLog("Final invoice failed", message);
      window.alert(message);
    } finally {
      setIsFinalizingPayment(false);
    }
  }
  async function completePayment() {
    if (isFinalizingPayment) return;
    if (!activeOrder) {
      const message = "No active order found for settlement.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    if (activeOrder.table.status !== "Billed") {
      const message = "Generate final tax invoice before settlement.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    if (remainingAmount > 0) {
      const message = "Payment is not fully covered yet.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    if (!activeOrder.backendOrderId) {
      const message = "Backend order ID is missing. Refresh POS and try again.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    if (activeOrder.paymentEntries.length === 0 && !selectedCreditLedger) {
      const message = "Add Cash/QR/Card payment or set remaining as Credit before settlement.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    const hasDigitalPaymentWithoutReference = activeOrder.paymentEntries.some(
      (entry) => (entry.mode === "QR" || entry.mode === "Card") && !entry.referenceNumber,
    );
    if (hasDigitalPaymentWithoutReference) {
      const message = "QR/Card payments require a transaction reference before settlement.";
      addAdminLog("Settlement blocked", message);
      window.alert(message);
      return;
    }
    if (selectedCreditLedger) {
      if (!selectedCreditLedger.accountId || selectedCreditLedger.amount <= 0) {
        const message = "Selected credit ledger account is invalid.";
        addAdminLog("Settlement blocked", message);
        window.alert(message);
        return;
      }
    }
    const paidTable = activeOrder.table;
    const paymentParts: Array<Record<string, unknown>> = activeOrder.paymentEntries.map((entry) => ({
      method: entry.mode,
      amount: entry.mode === "Cash" ? entry.receivedAmount ?? entry.amount : entry.amount,
      referenceNumber: entry.referenceNumber,
    }));
    if (selectedCreditLedger) {
      paymentParts.push({
        method: "Credit",
        amount: selectedCreditLedger.amount,
        ledgerAccountId: selectedCreditLedger.accountId,
        note: creditNote.trim() || undefined,
      });
    }
    setIsFinalizingPayment(true);
    try {
      const result = await api.settleBill<{
        payment?: {
          id?: string;
          receiptNumber?: string;
          changeReturn?: string | number | null;
          method?: string;
        };
        invoice?: {
          id?: string;
          invoiceCode?: string;
          invoiceNumber?: string | number;
          grandTotal?: string | number;
        };
        order?: BackendOrder;
      }>(activeOrder.backendOrderId, {
        parts: paymentParts,
        note: "POS settlement after final tax invoice",
      });
      addAdminLog(
        "Bill settled",
        paidTable.name +
          " settled with receipt " +
          (result.payment?.receiptNumber || "Payment Receipt") +
          ". Table released.",
      );
      setIsBillingOpen(false);
      setTables((current) =>
        current.map((table) =>
          table.id === paidTable.id
            ? {
                ...table,
                status: "Free",
                activeOrder: undefined,
                amount: undefined,
                guests: undefined,
                lastOrderAtISO: undefined,
              }
            : table,
        ),
      );
      discardAndCloseOrderView();
      await loadPOSData();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not settle bill.";
      console.error("POS settlement failed:", error);
      addAdminLog("Settlement failed", message);
      window.alert(message);
    } finally {
      setIsFinalizingPayment(false);
    }
  }

  function openOriginalTaxInvoicePrintWindow({
    invoiceCode,
    orderNumber,
    tableName,
    receiptNumber,
    printNumber,
    printedAt,
    paidAmount,
    creditAmount,
    changeReturn,
    grandTotal,
    taxableAmount,
    vatAmount,
    items,
  }: {
    invoiceCode: string;
    orderNumber: string;
    tableName: string;
    receiptNumber: string;
    printNumber: number;
    printedAt?: string;
    paidAmount: number;
    creditAmount: number;
    changeReturn: number;
    grandTotal: number;
    taxableAmount: number;
    vatAmount: number;
    items: OrderItem[];
  }) {
    const printLabel = printNumber <= 1 ? "ORIGINAL" : `BILL COPY-${printNumber - 1}`;
    const printWindow = window.open("", "_blank", "width=420,height=760");
    if (!printWindow) {
      addAdminLog(
        "Original invoice print blocked",
        "Browser blocked the automatic original tax invoice print window. Print record was still created.",
      );
      return;
    }
    const itemRows = items
      .map(
        (item) =>
          `<tr>
            <td>
              <strong>${escapeHtml(item.name)}</strong>
              <div class="muted">${escapeHtml(getTicketGroupForItem(item))}</div>
            </td>
            <td style="text-align:center;">${item.quantity}</td>
            <td style="text-align:right;">${formatMoney(item.price)}</td>
            <td style="text-align:right;">${formatMoney(item.price * item.quantity)}</td>
          </tr>`,
      )
      .join("");
    const printedDate = printedAt
      ? new Date(printedAt).toLocaleString("en-US", {
          year: "numeric",
          month: "short",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : formatDateTime();
    printWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>${escapeHtml(invoiceCode)} - ${printLabel}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    body {
      width: 72mm;
      margin: 0 auto;
      font-family: Arial, sans-serif;
      color: #000;
      font-size: 12px;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .title { font-size: 18px; font-weight: 900; }
    .badge {
      display: inline-block;
      border: 1px solid #000;
      border-radius: 999px;
      padding: 3px 14px;
      margin-top: 8px;
      font-weight: 900;
    }
    .copy { margin-top: 8px; font-size: 14px; font-weight: 900; letter-spacing: 0.08em; }
    .line { border-top: 1px dashed #000; margin: 10px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin: 6px 0; }
    .muted { color: #555; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; }
    th { border-bottom: 1px solid #000; padding: 5px 0; text-align: left; }
    td { padding: 5px 0; vertical-align: top; }
    .grand { font-size: 16px; font-weight: 900; }
    .footer { text-align: center; margin-top: 14px; font-size: 11px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="title">Softzeno Demo Restaurant</div>
    <div>Bharatpur, Chitwan, Nepal</div>
    <div>PAN/VAT: PAN-VAT-DEMO</div>
    <div class="badge">Tax Invoice</div>
    <div class="copy">${printLabel}</div>
  </div>
  <div class="line"></div>
  <div class="row"><span>Invoice No</span><strong>${escapeHtml(invoiceCode)}</strong></div>
  <div class="row"><span>Receipt No</span><strong>${escapeHtml(receiptNumber)}</strong></div>
  <div class="row"><span>Order No</span><strong>${escapeHtml(orderNumber)}</strong></div>
  <div class="row"><span>Date</span><strong>${escapeHtml(printedDate)}</strong></div>
  <div class="row"><span>Table</span><strong>${escapeHtml(tableName)}</strong></div>
  <div class="line"></div>
  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th style="text-align:center;">Qty</th>
        <th style="text-align:right;">Rate</th>
        <th style="text-align:right;">Amt</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>
  <div class="line"></div>
  <div class="row"><span>Taxable Gross</span><strong>Rs. ${formatMoney(subtotal)}</strong></div>
  <div class="row"><span>Taxable Amount</span><strong>Rs. ${formatMoney(taxableAmount)}</strong></div>
  <div class="row"><span>VAT 13%</span><strong>Rs. ${formatMoney(vatAmount)}</strong></div>
  <div class="line"></div>
  <div class="row grand"><span>Grand Total</span><span>Rs. ${formatMoney(grandTotal)}</span></div>
  <div class="line"></div>
  <div class="row"><span>Paid Amount</span><strong>Rs. ${formatMoney(paidAmount)}</strong></div>
  <div class="row"><span>Ledger Credit</span><strong>Rs. ${formatMoney(creditAmount)}</strong></div>
  <div class="row"><span>Change Return</span><strong>Rs. ${formatMoney(changeReturn)}</strong></div>
  <div class="row"><span>Print Count</span><strong>${printNumber}</strong></div>
  <div class="row"><span>CBMS Status</span><strong>Pending</strong></div>
  <div class="footer">Thank you!<br/>Powered by Softzeno POS</div>
  <script>
    window.onload = function () {
      window.print();
    };
  <\/script>
</body>
</html>`);
    printWindow.document.close();
  }


  function openReceiptPrintWindow() {
    if (!activeOrder) return;
    const printWindow = window.open("", "_blank", "width=420,height=720");
    if (!printWindow) return;

    const itemRows = placedItems
      .map(
        (item) =>
          `<tr><td><strong>${item.name}</strong></td><td style="text-align:center;">${item.quantity}</td><td style="text-align:right;">${formatMoney(
            item.price * item.quantity
          )}</td></tr>`
      )
      .join("");

    printWindow.document.write(`<!DOCTYPE html><html><head><title>Receipt</title><style>@page{size:80mm auto;margin:4mm}body{width:72mm;margin:0 auto;font-family:Arial,sans-serif;color:#000;font-size:12px}.center{text-align:center}.title{font-size:16px;font-weight:800}.muted{color:#555;font-size:11px}.line{border-top:1px dashed #000;margin:10px 0}table{width:100%;border-collapse:collapse}td{padding:5px 0}.row{display:flex;justify-content:space-between;margin:5px 0}.grand{font-size:15px;font-weight:800}.footer{text-align:center;margin-top:14px;font-size:11px}</style></head><body><div class="center"><div class="title">Softzeno POS</div><div class="muted">Restaurant Bill</div></div><div class="line"></div><p><strong>Bill No:</strong> ${activeOrder.orderNumber}</p><p><strong>Table:</strong> ${activeOrder.table.name}</p><p><strong>Date:</strong> ${formatDateTime()}</p><div class="line"></div><table><tbody>${itemRows}</tbody></table><div class="line"></div><div class="row"><span>Taxable Gross</span><strong>Rs. ${formatMoney(subtotal)}</strong></div><div class="row"><span>Discount</span><strong>- Rs. ${formatMoney(discountAmount)}</strong></div><div class="row"><span>VAT 13%</span><strong>Rs. ${formatMoney(vat)}</strong></div><div class="line"></div><div class="row grand"><span>Grand Total</span><span>Rs. ${formatMoney(grandTotal)}</span></div><div class="footer">Thank you!<br/>Powered by Softzeno POS</div><script>window.onload=function(){window.print()}<\/script></body></html>`);
    printWindow.document.close();
  }

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (isVoidingPlacedItem || isFinalizingPayment || isAddingCustomItem) {
        return;
      }
      if (isSendOrderConfirmOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsSendOrderConfirmOpen(false);
        return;
      }
      if (isBillingOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsBillingOpen(false);
        return;
      }
      if (isCustomItemOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsCustomItemOpen(false);
        return;
      }
      if (isReservationModalOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeReservationModal();
        return;
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [
    isVoidingPlacedItem,
    isFinalizingPayment,
    isAddingCustomItem,
    isSendOrderConfirmOpen,
    isBillingOpen,
    isCustomItemOpen,
    isReservationModalOpen,
    closeReservationModal,
  ]);
  // Esc closes the top-most POS portal only.
  return (
    <div className="w-full min-w-0">
      <div className="relative w-full xl:pr-[440px]">
        <div className="min-w-0">
          {!activeOrder ? <PageHeader loading={apiState.loading} onRefresh={loadPOSData} /> : null}

          {apiState.error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Could not load backend POS data.</p>
                  <p className="mt-1 break-words text-xs opacity-80">{apiState.error}</p>
                </div>
              </div>
            </div>
          )}

          <main className={activeOrder ? "h-[calc(100vh-112px)] min-w-0 overflow-hidden" : "min-w-0 space-y-4"}>
  {!activeOrder ? (
    <>
      <StatsGrid counts={tableCounts} activeFilter={tableFilter} onChange={setTableFilter} />
      <TableGrid
        loading={apiState.loading}
        tables={filteredTables}
        totalTables={tables.length}
        activeTableId={undefined}
        selectedTableId={selectedTablePreview?.id}
        areaOptions={areaOptions}
        areaFilter={areaFilter}
        setAreaFilter={setAreaFilter}
        searchText={searchText}
        setSearchText={setSearchText}
        onPreviewTable={setSelectedTablePreview}
        onStartOrder={selectTable}
      />
    </>
  ) : (
    <OrderPortal
      activeOrder={activeOrder}
      itemSearchRef={itemSearchRef}
      itemSearch={itemSearch}
      setItemSearch={setItemSearch}
      isItemDropdownOpen={isItemDropdownOpen}
      setIsItemDropdownOpen={setIsItemDropdownOpen}
      dropdownItems={dropdownItems}
      menuError={menuError}
      addItem={addItem}
      openCustomItem={() => setIsCustomItemOpen(true)}
      adminLogs={adminLogs}
      closeOrderView={closeOrderView}
      canOpenBilling={canOpenBilling}
      onOpenBilling={openBillingFromFreshBackend}
      canApplyDiscount={activeOrder.table.status !== "Billed" && billablePlacedItems.length > 0}
      discountPercent={activeOrder.discountPercent}
      onOpenDiscount={() => setIsOrderDiscountOpen(true)}
      onOpenVoidItems={openVoidItemsPortal}
      onPrintProvisionalBill={printProvisionalBill}
      onRefreshOrder={refreshActiveOrder}
      onVoidPlacedItem={openVoidPlacedItem}
    />
  )}
</main>
        </div>

        <aside className="fixed bottom-6 right-6 top-[88px] z-40 hidden w-[390px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-300/60 dark:border-white/[0.07] dark:bg-[#0d1117] dark:text-white dark:shadow-black/40 xl:flex">
          <CurrentOrderPanel
            activeOrder={activeOrder}
            previewTable={selectedTablePreview}
                        canSendKOT={canSendKOT}
            isSendingKOT={isSendingKOT}
            canOpenBilling={canOpenBilling}
            onStartOrderFromPreview={() => {
              if (selectedTablePreview) selectTable(selectedTablePreview);
            }}
            onSendKOT={() => setIsSendOrderConfirmOpen(true)}
            onOpenBilling={openBillingFromFreshBackend}
            onOpenVoidItems={openVoidItemsPortal}
            onOpenReserveTable={() => {
              if (selectedTablePreview) openReserveTable(selectedTablePreview);
            }}
            onCancelReservation={() => {
              if (selectedTablePreview) cancelReservation(selectedTablePreview);
            }}
            changeUnplacedQuantity={changeUnplacedQuantity}
            commitUnplacedQuantity={commitUnplacedQuantity}
            quantityInputDrafts={quantityInputDrafts}
            setQuantityInputDrafts={setQuantityInputDrafts}
            removeUnplacedItem={removeUnplacedItem}
          />
        </aside>
      </div>
{isSendOrderConfirmOpen && activeOrder && (
        <SendOrderConfirmModal
          activeOrder={activeOrder}
          isSending={isSendingKOT}
          onClose={() => {
            if (!isSendingKOT) setIsSendOrderConfirmOpen(false);
          }}
          onConfirm={sendKOT}
        />
      )}
      {isOrderDiscountOpen && activeOrder && (
        <OrderDiscountModal
          subtotal={subtotal}
          discountPercent={activeOrder.discountPercent}
          discountAmount={discountAmount}
          onClose={() => setIsOrderDiscountOpen(false)}
          onApplyPercent={(value) => {
            updateActiveOrder((order) => ({ ...order, discountPercent: value }));
            setIsOrderDiscountOpen(false);
          }}
          onClear={() => {
            updateActiveOrder((order) => ({ ...order, discountPercent: 0 }));
            setIsOrderDiscountOpen(false);
          }}
        />
      )}

      

      {isBillingOpen && activeOrder && (

        <BillingPortalComponent
          portalMode={billingPortalMode}
          activeOrder={{ ...activeOrder, placedItems: billablePlacedItems }}
          subtotal={subtotal}
          taxableAmount={taxableAmount}
          vat={vat}
          discountAmount={discountAmount}
          grandTotal={grandTotal}
          paidAmount={paidAmount}
          remainingAmount={remainingAmount}
          changeReturn={changeReturn}
          creditAmount={creditAmount}
          creditLedgerAccounts={creditLedgerAccounts}
          creditLedgerSearch={creditLedgerSearch}
          setCreditLedgerSearch={setCreditLedgerSearch}
          selectedCreditLedger={selectedCreditLedger}
          setSelectedCreditLedger={setSelectedCreditLedger}
          isCreditLedgerLoading={isCreditLedgerLoading}
          creditLedgerError={creditLedgerError}
          creditNote={creditNote}
          setCreditNote={setCreditNote}
          paymentMode={paymentMode}
          setPaymentMode={setPaymentMode}
          paymentAmount={paymentAmount}
          setPaymentAmount={setPaymentAmount}
          addPaymentEntry={addPaymentEntry}
          removePaymentEntry={removePaymentEntry}
          setDiscountPercent={(value) => updateActiveOrder((order) => ({ ...order, discountPercent: value }))}
          completePayment={billingPortalMode === "finalize" ? generateFinalBill : completePayment}
          isFinalizingPayment={isFinalizingPayment}
          onClose={() => setIsBillingOpen(false)}
        />
      )}
      {isProvisionalBillOpen && activeOrder && (
        <BillingPortalComponent
          portalMode="provisional"
          activeOrder={{ ...activeOrder, placedItems: billablePlacedItems }}
          subtotal={subtotal}
          taxableAmount={taxableAmount}
          vat={vat}
          discountAmount={discountAmount}
          grandTotal={grandTotal}
          paidAmount={paidAmount}
          remainingAmount={remainingAmount}
          changeReturn={changeReturn}
          paymentMode={paymentMode}
          setPaymentMode={setPaymentMode}
          paymentAmount={paymentAmount}
          setPaymentAmount={setPaymentAmount}
          addPaymentEntry={addPaymentEntry}
          removePaymentEntry={removePaymentEntry}
          setDiscountPercent={(value) => updateActiveOrder((order) => ({ ...order, discountPercent: value }))}
          completePayment={completePayment}
          isFinalizingPayment={isFinalizingPayment}
          onPrintProvisionalBill={handlePrintProvisionalBill}
          isPrintingProvisionalBill={isPrintingProvisionalBill}
          provisionalPrintNumber={provisionalBillPrintNumber}
          provisionalPrintError={provisionalBillPrintError}
          onClose={() => {
            if (!isPrintingProvisionalBill) setIsProvisionalBillOpen(false);
          }}
        />
      )}

      {finalInvoiceSuccess && (
        <FinalInvoiceSuccessModal
          data={finalInvoiceSuccess}
          onGoToLedger={() => {
            window.location.href = "/ledger";
          }}
          onClose={() => setFinalInvoiceSuccess(null)}
        />
      )}
      {isReservationModalOpen && reservationTable && (
        <ReserveTableModal
          table={reservationTable}
          customerName={reservationCustomerName}
          setCustomerName={setReservationCustomerName}
          phone={reservationPhone}
          setPhone={setReservationPhone}
          guests={reservationGuests}
          setGuests={setReservationGuests}
          hour={reservationHour}
          setHour={setReservationHour}
          minute={reservationMinute}
          setMinute={setReservationMinute}
          period={reservationPeriod}
          setPeriod={setReservationPeriod}
          note={reservationNote}
          setNote={setReservationNote}
          onSave={saveReservation}
          onClose={closeReservationModal}
        />
      )}
            {isCustomItemOpen && (
        <CustomItemModal
          name={customItemName}
          setName={setCustomItemName}
          price={customItemPrice}
          setPrice={setCustomItemPrice}
          quantity={customItemQuantity}
          setQuantity={setCustomItemQuantity}
          ticketType={customTicketType}
          setTicketType={(value) => {
            setCustomTicketType(value);
            setCustomDepartmentName(
              value === "BOT" ? "Bar" : value === "BILLING_ONLY" ? "Counter" : "Kitchen"
            );
          }}
          departmentName={customDepartmentName}
          categoryName={customCategoryName}
          setCategoryName={setCustomCategoryName}
          reason={customReason}
          setReason={setCustomReason}
          note={customNote}
          setNote={setCustomNote}
          isSaving={isAddingCustomItem}
          onAdd={addCustomItem}
          onClose={() => {
            if (!isAddingCustomItem) setIsCustomItemOpen(false);
          }}
        />
      )}
      {isVoidPortalOpen && activeOrder && (
        <VoidPlacedItemsPortal
          activeOrder={activeOrder}
          selections={voidSelections}
          setSelections={setVoidSelections}
          note={voidNote}
          setNote={setVoidNote}
          error={voidError}
          isSaving={isVoidingPlacedItem}
          onClose={closeVoidPlacedItemModal}
          onConfirm={confirmVoidPlacedItem}
        />
      )}
    </div>
  );
}
function FinalInvoiceSuccessModal({
  data,
  onGoToLedger,
  onClose,
}: {
  data: NonNullable<FinalInvoiceSuccessState>;
  onGoToLedger: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 px-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-[28px] border border-emerald-200/70 bg-white p-5 text-slate-950 shadow-2xl shadow-emerald-950/20 dark:border-emerald-400/20 dark:bg-[#101722] dark:text-white">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-lg shadow-emerald-500/25">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-600 dark:text-emerald-300">
                IRD Final Billing
              </p>
              <h3 className="text-xl font-black">Final Tax Invoice Created</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-500 transition hover:bg-slate-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]"
            aria-label="Close invoice success"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/[0.08] dark:bg-white/[0.035]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              Invoice No.
            </span>
            <span className="text-right text-base font-black text-slate-950 dark:text-white">
              {data.invoiceCode}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                Receipt
              </p>
              <p className="mt-1 font-black">{data.receiptNumber}</p>
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                Table / Order
              </p>
              <p className="mt-1 font-black">
                {data.tableName} / {data.orderNumber}
              </p>
            </div>
          </div>
          <div className="my-4 border-t border-slate-200 dark:border-white/[0.08]" />
          <div className="space-y-2 text-sm font-bold">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Cash / QR / Card Paid</span>
              <span>Rs. {formatMoney(data.paidAmount)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Ledger Credit</span>
              <span className={data.creditAmount > 0 ? "text-orange-600 dark:text-orange-300" : ""}>
                Rs. {formatMoney(data.creditAmount)}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Change Return</span>
              <span>Rs. {formatMoney(data.changeReturn)}</span>
            </div>
            <div className="flex justify-between gap-4 rounded-xl bg-emerald-500/10 px-3 py-2 text-base font-black text-emerald-700 dark:text-emerald-200">
              <span>Grand Total</span>
              <span>Rs. {formatMoney(data.grandTotal)}</span>
            </div>
          </div>
        </div>
        <p className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] font-bold leading-5 text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-100">
          Original tax invoice {data.originalPrintLabel} #{data.originalPrintNumber} was printed and recorded automatically from POS. Extra customer copies must be printed only from Billing/Fiscal invoice register.
        </p>
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={onGoToLedger}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.08]"
          >
            <ReceiptText className="h-4 w-4" />
            Ledger
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-600 text-sm font-black text-white transition hover:bg-emerald-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}


function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
function getTicketGroupForItem(item: OrderItem) {
  const selectedTicketType = String(item.ticketType || "").toUpperCase();
  if (selectedTicketType === "BOT") return "BOT";
  if (selectedTicketType === "BILLING_ONLY") return "BILLING_ONLY";
  if (selectedTicketType === "KOT") return "KOT";
  const text = `${item.category || ""} ${item.name || ""}`.toLowerCase();
  if (
    text.includes("bar") ||
    text.includes("beer") ||
    text.includes("wine") ||
    text.includes("whisky") ||
    text.includes("vodka") ||
    text.includes("rum") ||
    text.includes("cocktail") ||
    text.includes("mocktail") ||
    text.includes("coke") ||
    text.includes("soft drink") ||
    text.includes("drink")
  ) {
    return "BOT";
  }
  return "KOT";
}
function SendOrderConfirmModal({
  activeOrder,
  isSending,
  onClose,
  onConfirm,
}: {
  activeOrder: ActiveOrder;
  isSending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const kitchenItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "KOT"
  );
  const barItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "BOT"
  );
  const billingOnlyItems = activeOrder.unplacedItems.filter(
    (item) => getTicketGroupForItem(item) === "BILLING_ONLY"
  );
  const totalQty = activeOrder.unplacedItems.reduce(
    (sum, item) => sum + item.quantity,
    0
  );
  const totalAmount = getItemsTotal(activeOrder.unplacedItems);
  function CompactTicketGroup({
    label,
    type,
    items,
  }: {
    label: string;
    type: "KOT" | "BOT" | "BILLING_ONLY";
    items: OrderItem[];
  }) {
    if (items.length === 0) return null;
    const qty = items.reduce((sum, item) => sum + item.quantity, 0);
    return (
      <section className="rounded-xl border border-slate-200 bg-slate-50/70 dark:border-white/[0.07] dark:bg-white/[0.025]">
        <div className="flex h-9 items-center justify-between border-b border-slate-200 px-3 dark:border-white/[0.06]">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-[0.12em] ${
                type === "KOT"
                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-300"
                  : type === "BOT"
                    ? "bg-violet-500/10 text-violet-600 dark:text-violet-300"
                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
              }`}
            >
              {type}
            </span>
            <span className="text-xs font-black text-slate-900 dark:text-white">
              {label}
            </span>
          </div>
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {items.length} item • {qty} qty
          </span>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-white/[0.05]">
          {items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-[1fr_42px_82px] items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                  {item.name}
                </p>
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-500">
                  {item.category}
                </p>
              </div>
              <p className="text-center text-sm font-black text-slate-950 dark:text-white">
                x{item.quantity}
              </p>
              <p className="text-right text-xs font-bold text-slate-600 dark:text-slate-300">
                Rs. {formatMoney(item.price * item.quantity)}
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/70 px-4 py-6 backdrop-blur-md">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-950/25 dark:border-white/[0.09] dark:bg-[#080d15] dark:text-white dark:shadow-black/70">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-orange-600 dark:text-orange-300">
              Confirm Send Order
            </p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <h2 className="truncate text-lg font-black">
                Send KOT / BOT
              </h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
                {activeOrder.table.name}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-500">
              {activeOrder.orderNumber} • {totalQty} qty • Rs. {formatMoney(totalAmount)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold leading-5 text-amber-800 dark:text-amber-200">
            These items will be locked as placed items and sent to their preparation station.
          </div>
          <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
            <CompactTicketGroup label="Kitchen Ticket" type="KOT" items={kitchenItems} />
            <CompactTicketGroup label="Bar Ticket" type="BOT" items={barItems} />
            <CompactTicketGroup label="Billing Only" type="BILLING_ONLY" items={billingOnlyItems} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSending || activeOrder.unplacedItems.length === 0}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/20 transition hover:bg-orange-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Printer className="h-4 w-4" />
            )}
            {isSending ? "Sending..." : "Send & Print"}
          </button>
        </div>
      </div>
    </div>
  );
}



function VoidPlacedItemsPortal({
  activeOrder,
  selections,
  setSelections,
  note,
  setNote,
  error,
  isSaving,
  onClose,
  onConfirm,
}: {
  activeOrder: ActiveOrder;
  selections: Record<string, number>;
  setSelections: (
    value:
      | Record<string, number>
      | ((current: Record<string, number>) => Record<string, number>)
  ) => void;
  note: string;
  setNote: (value: string) => void;
  error: string;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const cancellableItems = activeOrder.placedItems.filter((item) => !item.isVoided);
  const selectedSummary = cancellableItems.reduce(
    (summary, item) => {
      const selectedQty = Math.min(
        Math.max(Math.floor(Number(selections[item.id] || 0)), 0),
        item.quantity
      );
      if (selectedQty <= 0) return summary;
      return {
        lines: summary.lines + 1,
        quantity: summary.quantity + selectedQty,
        amount: summary.amount + selectedQty * item.price,
      };
    },
    { lines: 0, quantity: 0, amount: 0 }
  );
  const canConfirm = selectedSummary.quantity > 0 && !isSaving;
  function setItemVoidQty(item: OrderItem, quantity: number) {
    setSelections((current) => {
      const safeQuantity = Math.min(
        Math.max(Math.floor(Number(quantity || 0)), 0),
        item.quantity
      );
      const next = { ...current };
      if (safeQuantity <= 0) {
        delete next[item.id];
      } else {
        next[item.id] = safeQuantity;
      }
      return next;
    });
  }
  function toggleItem(item: OrderItem) {
    const selectedQty = selections[item.id] || 0;
    setItemVoidQty(item, selectedQty > 0 ? 0 : 1);
  }
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (confirmOpen) {
        setConfirmOpen(false);
        return;
      }
      if (!isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [confirmOpen, isSaving, onClose]);
  // Esc inside void portal closes nested confirmation first.
  return (
    <div className="fixed inset-0 z-[60000] flex items-center justify-center bg-slate-950/45 px-4 py-5 backdrop-blur-md dark:bg-slate-950/80">
      <div className="relative flex h-[86dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-950/20 dark:border-white/[0.08] dark:bg-[#080d15] dark:text-white dark:shadow-black/70">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-white/[0.07] dark:bg-[#080d15]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-rose-600 dark:text-rose-300">
                Cancel / Void
              </p>
              <div className="mt-1 flex min-w-0 items-center gap-2">
                <h2 className="truncate text-lg font-black leading-none text-slate-950 dark:text-white">
                  Placed Items
                </h2>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  {activeOrder.table.name}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300">
                  {activeOrder.orderNumber}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_300px]">
          <section className="flex min-h-0 flex-col overflow-hidden border-r border-slate-200 dark:border-white/[0.07]">
            <div className="grid shrink-0 grid-cols-[32px_minmax(180px,1fr)_74px_54px_76px_104px] items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-[10px] font-black uppercase tracking-[0.13em] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.035]">
              <span />
              <span>Item</span>
              <span className="text-right">Time</span>
              <span className="text-center">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Void Qty</span>
            </div>
            <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto dark:divide-white/[0.055]">
              {cancellableItems.map((item) => {
                const selectedQty = Math.min(
                  Math.max(Math.floor(Number(selections[item.id] || 0)), 0),
                  item.quantity
                );
                const selected = selectedQty > 0;
                return (
                  <div
                    key={item.id}
                    className={[
                      "grid grid-cols-[32px_minmax(180px,1fr)_74px_54px_76px_104px] items-center px-3 py-2.5 transition",
                      selected
                        ? "bg-rose-50 dark:bg-rose-500/[0.07]"
                        : "hover:bg-slate-50 dark:hover:bg-white/[0.025]",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item)}
                      disabled={isSaving}
                      className={[
                        "grid h-5 w-5 place-items-center rounded-md border transition disabled:opacity-50",
                        selected
                          ? "border-rose-500 bg-rose-600 text-white"
                          : "border-slate-300 bg-white text-transparent hover:border-rose-400 dark:border-white/[0.10] dark:bg-white/[0.035] dark:hover:border-rose-300/60",
                      ].join(" ")}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 pr-3">
                      <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                        {item.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-500">
                        {item.kotNo || "KOT/BOT"} • Rs. {formatMoney(item.price * item.quantity)}
                      </p>
                    </div>
                    <p className="text-right text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {item.placedAt || "-"}
                    </p>
                    <p className="text-center text-sm font-black text-slate-950 dark:text-white">
                      x{item.quantity}
                    </p>
                    <p className="text-right text-sm font-semibold text-slate-700 dark:text-slate-300">
                      {formatMoney(item.price)}
                    </p>
                    <div className="flex justify-end">
                      {item.quantity > 1 ? (
                        <div
                          className={[
                            "inline-flex h-7 items-center overflow-hidden rounded-lg border transition",
                            selected
                              ? "border-rose-300 bg-rose-50 dark:border-rose-400/45 dark:bg-rose-500/[0.08]"
                              : "border-slate-200 bg-white dark:border-white/[0.08] dark:bg-white/[0.035]",
                          ].join(" ")}
                        >
                          <button
                            type="button"
                            onClick={() => setItemVoidQty(item, selectedQty - 1)}
                            disabled={isSaving || selectedQty <= 0}
                            className="grid h-7 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            value={selectedQty > 0 ? String(selectedQty) : ""}
                            inputMode="numeric"
                            onChange={(event) =>
                              setItemVoidQty(item, Number(event.target.value.replace(/\D/g, "")))
                            }
                            onFocus={() => {
                              if (selectedQty <= 0) setItemVoidQty(item, 1);
                            }}
                            disabled={isSaving}
                            placeholder="0"
                            className="h-7 w-8 border-x border-slate-200 bg-transparent text-center text-xs font-black text-slate-950 outline-none placeholder:text-slate-400 dark:border-white/[0.08] dark:text-white dark:placeholder:text-slate-600"
                          />
                          <button
                            type="button"
                            onClick={() => setItemVoidQty(item, selectedQty + 1)}
                            disabled={isSaving || selectedQty >= item.quantity}
                            className="grid h-7 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setItemVoidQty(item, selected ? 0 : 1)}
                          disabled={isSaving}
                          className={[
                            "h-7 rounded-lg px-3 text-xs font-black transition disabled:opacity-50",
                            selected
                              ? "bg-rose-600 text-white"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:text-rose-600 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-300 dark:hover:border-rose-300/60 dark:hover:text-white",
                          ].join(" ")}
                        >
                          {selected ? "1" : "Select"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          <aside className="flex min-h-0 flex-col bg-slate-50 p-4 dark:bg-white/[0.025]">
            <div className="shrink-0">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-500">
                Void Summary
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Lines</p>
                  <p className="mt-0.5 text-base font-black text-slate-950 dark:text-white">{selectedSummary.lines}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Qty</p>
                  <p className="mt-0.5 text-base font-black text-slate-950 dark:text-white">{selectedSummary.quantity}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-black/10">
                  <p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Value</p>
                  <p className="mt-0.5 text-sm font-black text-slate-950 dark:text-white">Rs. {formatMoney(selectedSummary.amount)}</p>
                </div>
              </div>
              {error ? (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold leading-5 text-rose-700 dark:border-rose-400/20 dark:bg-rose-500/[0.08] dark:text-rose-100">
                  {error}
                </div>
              ) : null}
              <label className="mt-4 block">
                <span className="mb-1.5 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-500">
                  Note
                </span>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={isSaving}
                  placeholder="Optional manager/audit note..."
                  rows={4}
                  className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-rose-400 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-white dark:placeholder:text-slate-500"
                />
              </label>
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-400/15 dark:bg-amber-400/[0.06]">
                <p className="text-[11px] font-semibold leading-5 text-amber-800 dark:text-amber-100/80">
                  Selected quantity will be excluded from billing. Partial void keeps remaining quantity active.
                </p>
              </div>
            </div>
            <div className="mt-auto grid shrink-0 grid-cols-2 gap-2 pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={!canConfirm}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-600 text-sm font-black text-white shadow-lg shadow-rose-600/15 transition hover:bg-rose-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-4 w-4" />
                Confirm
              </button>
            </div>
          </aside>
        </div>
        {confirmOpen ? (
          <div className="absolute inset-0 z-[5] flex items-center justify-center bg-slate-950/35 px-4 backdrop-blur-sm dark:bg-black/55">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 shadow-2xl shadow-slate-950/20 dark:border-white/[0.09] dark:bg-[#101722] dark:text-white dark:shadow-black/60">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-rose-600 dark:text-rose-300">
                Confirm Void
              </p>
              <h3 className="mt-1 text-lg font-black">Void selected quantity?</h3>
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-bold text-slate-800 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Lines</span>
                  <span>{selectedSummary.lines}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Qty</span>
                  <span>{selectedSummary.quantity}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Value</span>
                  <span>Rs. {formatMoney(selectedSummary.amount)}</span>
                </div>
              </div>
              <p className="mt-3 text-[12px] font-semibold leading-5 text-slate-500 dark:text-slate-400">
                This will exclude the selected quantity from billing and keep an audit trail.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  disabled={isSaving}
                  className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmOpen(false);
                    onConfirm();
                  }}
                  disabled={isSaving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-600 text-sm font-black text-white transition hover:bg-rose-500 disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Void
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PageHeader({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return (
    <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="mb-3 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-600 ring-1 ring-blue-500/20 dark:text-blue-400">
            <Zap className="h-3 w-3" />
            POS / Billing
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
            Backend data
          </span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">Checkout Counter</h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Select a real backend table, prepare order items, send KOT, and complete billing.
        </p>
      </div>
      <button
        onClick={onRefresh}
        disabled={loading}
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-sm shadow-slate-200/70 transition-all hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-slate-200 dark:shadow-black/20 dark:hover:bg-white/[0.07]">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        Refresh
      </button>
    </div>
  );
}

function StatsGrid({ counts, activeFilter, onChange }: { counts: Record<TableFilter, number>; activeFilter: TableFilter; onChange: (value: TableFilter) => void }) {
  const cards: Array<{ label: string; tag: TableFilter; icon: ReactNode; color: "blue" | "emerald" | "rose" | "amber" }> = [
    { label: "All Tables", tag: "All", icon: <Armchair className="h-4 w-4" />, color: "blue" },
    { label: "Free", tag: "Free", icon: <CheckCircle2 className="h-4 w-4" />, color: "emerald" },
    { label: "Occupied", tag: "Occupied", icon: <Utensils className="h-4 w-4" />, color: "rose" },
    { label: "Reserved", tag: "Reserved", icon: <CalendarClock className="h-4 w-4" />, color: "amber" },
  ];
  const activeCardMap = {
    blue: "border-blue-200 bg-blue-50/90 shadow-blue-100/80 dark:border-blue-400/25 dark:bg-blue-500/[0.045] dark:shadow-[0_0_30px_rgba(59,130,246,0.08)]",
    emerald: "border-emerald-200 bg-emerald-50/90 shadow-emerald-100/80 dark:border-emerald-400/25 dark:bg-emerald-500/[0.045] dark:shadow-[0_0_30px_rgba(16,185,129,0.08)]",
    rose: "border-rose-200 bg-rose-50/90 shadow-rose-100/80 dark:border-rose-400/25 dark:bg-rose-500/[0.045] dark:shadow-[0_0_30px_rgba(244,63,94,0.08)]",
    amber: "border-amber-200 bg-amber-50/90 shadow-amber-100/80 dark:border-amber-400/25 dark:bg-amber-500/[0.045] dark:shadow-[0_0_30px_rgba(245,158,11,0.08)]",
  };
  const iconMap = {
    blue: "bg-blue-50 text-blue-500 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20",
    emerald: "bg-emerald-50 text-emerald-500 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20",
    rose: "bg-rose-50 text-rose-500 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/20",
    amber: "bg-amber-50 text-amber-500 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20",
  };
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {cards.map((card) => {
        const isActive = activeFilter === card.tag;
        return (
          <button
            key={card.tag}
            onClick={() => onChange(card.tag)}
            className={`rounded-xl border p-3.5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] ${
              isActive
                ? activeCardMap[card.color]
                : "border-slate-200 bg-white shadow-slate-200/70 hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.025] dark:shadow-none dark:hover:border-white/[0.11] dark:hover:bg-white/[0.055]"
            }`}
          >
            <div className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${iconMap[card.color]}`}>
              {card.icon}
            </div>
            <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">{counts[card.tag]}</p>
          </button>
        );
      })}
    </div>
  );
}

function TableToolbar({ areaOptions, areaFilter, setAreaFilter, searchText, setSearchText }: { areaOptions: string[]; areaFilter: string; setAreaFilter: (value: string) => void; searchText: string; setSearchText: (value: string) => void }) {
  return (
    <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-xl shadow-slate-200/60 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#05070d]/95 dark:shadow-black/20">
      <div className="grid gap-3 md:grid-cols-[260px_1fr]">
        <label className="relative block">
          <select
            value={areaFilter}
            onChange={(event) => setAreaFilter(event.target.value)}
            className="h-11 w-full appearance-none rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 pr-10 text-sm font-semibold text-slate-100 outline-none transition-colors focus:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-slate-200"
          >
            {areaOptions.map((area, index) => (
              <option key={`${String(area)}-${index}`} value={String(area)}>
                {String(area)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        </label>
        <div className="flex h-11 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 transition-colors focus-within:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.03]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search table, area, seats..."
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
          />
        </div>
      </div>
    </div>
  );
}

function getAreaName(area: unknown, fallback = "Main Area") {
  if (typeof area === "string") {
    const cleaned = area.trim();
    if (!cleaned || cleaned === "") return fallback;
    return cleaned;
  }
  if (area && typeof area === "object") {
    const record = area as Record<string, unknown>;
    const value =
      record.name ??
      record.title ??
      record.label ??
      record.areaName ??
      record.floorName;
    if (typeof value === "string") {
      const cleaned = value.trim();
      if (!cleaned || cleaned === "") return fallback;
      return cleaned;
    }
  }
  return fallback;
}
function getUniqueAreaNames(tables: RestaurantTable[]) {
  return Array.from(
    new Set(
      tables
        .map((table) => getAreaName(table.area))
        .filter((area) => area && area !== "")
    )
  );
}function AreaDropdown({
  value,
  areas,
  onChange,
}: {
  value: string;
  areas: string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = ["All", ...areas.filter((area) => area && area !== "All" && area !== "")];
  const selectedLabel = value === "All" ? "All Areas" : value;
  return (
    <div className="relative w-full sm:w-[240px]">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        className="flex h-10 w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-sm shadow-slate-200/60 transition-all hover:border-blue-300 hover:bg-slate-50 focus:border-blue-400 focus:outline-none dark:border-white/[0.08] dark:bg-white/[0.055] dark:text-slate-100 dark:shadow-none dark:hover:border-white/[0.14] dark:hover:bg-white/[0.075]"
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl shadow-slate-300/50 dark:border-white/[0.10] dark:bg-[#10151d] dark:shadow-black/50">
          <div className="max-h-64 overflow-y-auto pr-1">
            {options.map((area) => {
              const label = area === "All" ? "All Areas" : area;
              const active = value === area;
              return (
                <button
                  key={area}
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange(area);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-all ${
                    active
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white"
                  }`}
                >
                  <span className="truncate">{label}</span>
                  {active ? <CheckCircle2 className="h-4 w-4" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}function TableGrid({
  loading,
  tables,
  totalTables,
  activeTableId,
  selectedTableId,
  areaOptions,
  areaFilter,
  setAreaFilter,
  searchText,
  setSearchText,
  onPreviewTable,
  onStartOrder,
}: {
  loading: boolean;
  tables: RestaurantTable[];
  totalTables: number;
  activeTableId?: string;
  selectedTableId?: string;
  areaOptions: string[];
  areaFilter: string;
  setAreaFilter: (value: string) => void;
  searchText: string;
  setSearchText: (value: string) => void;
  onPreviewTable: (table: RestaurantTable) => void;
  onStartOrder: (table: RestaurantTable) => void;
}) {
  return (
    <div className="rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-xl shadow-slate-200/60 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#05070d]/95 dark:shadow-black/20">
      <div className="mb-4 grid gap-3 px-1 xl:grid-cols-[220px_220px_1fr] xl:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Select Table</h2>
            <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-500 ring-1 ring-blue-500/20">
              {tables.length}/{totalTables}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Backend tables</p>
        </div>
        <label className="relative block">
          <select
            value={areaFilter}
            onChange={(event) => setAreaFilter(event.target.value)}
            className="h-9 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3 pr-10 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-blue-400 dark:border-white/[0.08] dark:bg-white/[0.055] dark:text-slate-100"
          >
            {areaOptions.map((area, index) => (
              <option key={`${String(area)}-${index}`} value={String(area)}>
                {String(area)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        </label>
        <div className="flex h-9 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 transition-colors focus-within:border-blue-400 dark:border-white/[0.08] dark:bg-white/[0.055]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search table, area, seats..."
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500"
          />
        </div>
      </div>
      {loading ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.03] text-center dark:border-white/[0.07] dark:bg-white/[0.02]">
          <Loader2 className="mb-3 h-8 w-8 animate-spin text-blue-500" />
          <p className="font-medium text-slate-400">Loading tables from backend...</p>
        </div>
      ) : tables.length === 0 ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.03] text-center dark:border-white/[0.07] dark:bg-white/[0.02]">
          <Armchair className="mb-3 h-8 w-8 text-slate-300 dark:text-white/20" />
          <p className="font-medium text-slate-400">No backend tables found</p>
          <p className="mt-1 text-xs text-slate-500">Create tables in the Tables module first.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 border-t border-white/[0.08] px-2 pb-5 pt-5 dark:border-white/[0.055] md:grid-cols-2 2xl:grid-cols-3">
          {tables.map((table, index) => (
            <TableCard
              key={`${String(table.id || "table")}-${index}`}
              table={table}
              active={activeTableId === table.id}
              selected={selectedTableId === table.id}
              onPreview={() => onPreviewTable(table)}
              onStartOrder={() => onStartOrder(table)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
function TableCard({ table, active, selected, onPreview, onStartOrder }: { table: RestaurantTable; active: boolean; selected: boolean; onPreview: () => void; onStartOrder: () => void }) {
  const cfg = tableStatusConfig(table.status);
  const isOccupied = table.status === "Occupied";
  const isBilled = table.status === "Billed";
  const isReserved = table.status === "Reserved";
  const runningTotalLabel =
    table.amount && table.amount > 0
      ? `Rs. ${formatMoney(table.amount)}`
      : isBilled
        ? "Awaiting settlement"
        : "Open order";
  const lastOrderLabel = table.lastOrderAtISO ? formatTimeAgo(table.lastOrderAtISO) : "No recent order";
  return (
    <div
      onClick={onPreview}
      role="button"
      tabIndex={0}
      className={`group rounded-xl border p-3.5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 ${cfg.card} ${
        active
          ? "border-blue-400/45 bg-blue-500/[0.045] ring-1 ring-blue-400/45 shadow-[0_0_26px_rgba(59,130,246,0.12)]"
          : selected
            ? "border-cyan-400/45 bg-cyan-500/[0.04] ring-1 ring-cyan-400/45 shadow-[0_0_26px_rgba(34,211,238,0.12)]"
            : ""
      }`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${cfg.icon}`}>
            {isReserved ? <CalendarClock className="h-4 w-4" /> : <Armchair className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-bold text-slate-950 dark:text-white">{table.name}</h3>
            <p className="truncate text-xs text-slate-500 dark:text-slate-500">
              {getAreaName(table.area)} - {table.seats} seats
            </p>
          </div>
        </div>
        <span className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold ${cfg.badge}`}>
          {table.status}
        </span>
      </div>
      <div className="mb-3 rounded-xl border border-slate-200/70 bg-slate-50/90 px-3 py-2.5 shadow-inner shadow-slate-200/50 dark:border-white/[0.055] dark:bg-black/[0.10] dark:shadow-none">
        {isOccupied ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {table.activeOrder || "Running order"}
              </p>
              <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100">{runningTotalLabel}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="flex items-center justify-end gap-1 text-xs font-medium text-slate-400">
                <Clock className="h-3 w-3" />
                {lastOrderLabel}
              </p>
              {table.guests ? (
                <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-slate-500">
                  <Users className="h-3 w-3" />
                  {table.guests}
                </p>
              ) : null}
            </div>
          </div>
        ) : isReserved ? (
          table.reservation ? (
            <div>
              <p className="truncate text-xs font-semibold text-slate-100">
                {table.reservation.customerName}
              </p>
              <p className="mt-1 text-xs font-semibold text-amber-400">
                {formatReservationTime(table.reservation.reservedAt)} - {table.reservation.guests} guests
              </p>
              {table.reservation.customerPhone ? (
                <p className="mt-0.5 truncate text-xs text-slate-500">{table.reservation.customerPhone}</p>
              ) : null}
            </div>
          ) : (
            <p className="text-xs font-medium text-amber-400">Reserved table from backend</p>
          )
        ) : (
          <p className="text-xs font-medium text-emerald-400">Available for new order</p>
        )}
      </div>
      <button
        onClick={(event) => {
          event.stopPropagation();
          onStartOrder();
        }}
        className={`w-full rounded-xl py-2.5 text-xs font-bold tracking-[0.01em] transition-all duration-200 hover:-translate-y-px active:translate-y-0 active:scale-[0.98] ${cfg.button}`}
      >
        {isBilled ? "Settle Bill" : isOccupied ? "Continue" : isReserved ? "Open Table" : "Start Order"}
      </button>
    </div>
  );
}
function CurrentOrderPanel({
  activeOrder,
  previewTable,
  canSendKOT,
  isSendingKOT,
  canOpenBilling,
  onStartOrderFromPreview,
  onSendKOT,
  onOpenBilling,
  onOpenVoidItems,
  onOpenReserveTable,
  onCancelReservation,
  changeUnplacedQuantity,
  commitUnplacedQuantity,
  quantityInputDrafts,
  setQuantityInputDrafts,
  removeUnplacedItem,
}: {
  activeOrder: ActiveOrder | null;
  previewTable: RestaurantTable | null;
  canSendKOT: boolean;
  isSendingKOT: boolean;
  canOpenBilling: boolean;
  onStartOrderFromPreview: () => void;
  onSendKOT: () => void;
  onOpenBilling: () => void;
  onOpenVoidItems: () => void;
  onOpenReserveTable: () => void;
  onCancelReservation: () => void;
  changeUnplacedQuantity: (id: string, direction: "up" | "down") => void;
  commitUnplacedQuantity: (id: string, rawValue: string) => void;
  quantityInputDrafts: Record<string, string>;
  setQuantityInputDrafts: (updater: (current: Record<string, string>) => Record<string, string>) => void;
  removeUnplacedItem: (id: string) => void;
}) {
  const table = activeOrder?.table || previewTable;
  const unplacedItems = activeOrder?.unplacedItems ?? [];
  const placedItems = activeOrder?.placedItems ?? [];
  const unplacedTotal = getItemsTotal(unplacedItems);
  const hasUnplacedItems = unplacedItems.length > 0;
  const hasPlacedItems = placedItems.some((item) => !item.isVoided);
  const isFreeTable = table?.status === "Free";
  const isReservedTable = table?.status === "Reserved";
  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-slate-950 dark:bg-[#0d1117] dark:text-white">
      <div className="shrink-0 border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Current Order
            </p>
            <div className="mt-1 flex min-w-0 items-end gap-2">
              <h2 className="truncate text-xl font-black leading-none tracking-tight text-slate-950 dark:text-white">
                {table ? table.name : "Select table"}
              </h2>
              <p className="truncate pb-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                {activeOrder
                  ? activeOrder.orderNumber
                  : table
                    ? `${table.seats} seats`
                    : ""}
              </p>
            </div>
            <p className="mt-1 truncate text-xs font-medium text-slate-500 dark:text-slate-500">
              {table ? getAreaName(table.area) : "Select a table to start."}
            </p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-600 ring-1 ring-blue-500/20 dark:text-blue-300">
            <ShoppingCart className="h-4 w-4" />
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {!table ? (
          <EmptyState
            icon={<Armchair className="h-7 w-7" />}
            title="No table selected"
            text="Select a table from the table grid."
          />
        ) : !activeOrder ? (
          <div className="space-y-3">
            {isReservedTable && table.reservation ? (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3.5 py-3">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-600 dark:text-amber-300">
                  Reservation
                </p>
                <h3 className="mt-1 truncate text-base font-semibold text-slate-950 dark:text-white">
                  {table.reservation.customerName}
                </h3>
                <p className="mt-0.5 text-xs font-bold text-amber-700 dark:text-amber-200">
                  {formatReservationTime(table.reservation.reservedAt)} • {table.reservation.guests} guests
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.055] px-3.5 py-3">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  Ready for order
                </p>
                <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Start backend draft order for {table.name}.
                </p>
              </div>
            )}
          </div>
        ) : (
          <section className="space-y-1.5">
  <div className="mb-1.5 flex items-end justify-between gap-2">
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
        Unplaced Items
      </p>
      <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-500">
        Waiting to send
      </p>
    </div>

    <div className="text-right">
      <div className="flex items-center justify-end gap-1.5">
        <span className="inline-flex rounded-full bg-orange-500/10 px-1.5 py-0.5 text-[10px] font-bold text-orange-600 ring-1 ring-orange-500/20 dark:text-orange-300">
          {unplacedItems.length}
        </span>
        <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
          Rs. {formatMoney(unplacedTotal)}
        </p>
      </div>
    </div>
  </div>

  {hasUnplacedItems ? (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-white/[0.02]">
      {unplacedItems.map((item, index) => (
        <div
          key={item.id}
          className={`px-3 py-1.5 ${
            index === unplacedItems.length - 1
              ? ""
              : "border-b border-slate-200 dark:border-white/[0.06]"
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-4 text-slate-900 dark:text-white">
                {item.name}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Rs. {formatMoney(item.price)} Ã— {item.quantity}
              </p>
            </div>

            <p className="shrink-0 text-[13px] font-semibold text-slate-900 dark:text-white">
              Rs. {formatMoney(item.price * item.quantity)}
            </p>
          </div>

          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="inline-flex h-6 items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.04]">
              <button
                type="button"
                onClick={() => changeUnplacedQuantity(item.id, "down")}
                className="grid h-6 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                aria-label={`Decrease ${item.name}`}
              >
                <Minus className="h-3 w-3" />
              </button>

              <input
                value={quantityInputDrafts[item.id] ?? String(item.quantity)}
                inputMode="numeric"
                onChange={(event) => {
                  const nextValue = event.target.value.replace(/\D/g, "");
                  setQuantityInputDrafts((current) => ({
                    ...current,
                    [item.id]: nextValue,
                  }));
                }}
                onBlur={() =>
                  commitUnplacedQuantity(
                    item.id,
                    quantityInputDrafts[item.id] ?? String(item.quantity)
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                  if (event.key === "Escape") {
                    setQuantityInputDrafts((current) => {
                      const next = { ...current };
                      delete next[item.id];
                      return next;
                    });
                    event.currentTarget.blur();
                  }
                }}
                className="h-6 w-9 border-x border-slate-200 bg-transparent text-center text-xs font-semibold text-slate-900 outline-none dark:border-white/[0.07] dark:text-white"
                aria-label={`Quantity for ${item.name}`}
              />

              <button
                type="button"
                onClick={() => changeUnplacedQuantity(item.id, "up")}
                className="grid h-6 w-7 place-items-center text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.07]"
                aria-label={`Increase ${item.name}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => removeUnplacedItem(item.id)}
              className="grid h-6 w-6 place-items-center rounded-lg border border-rose-500/20 bg-rose-500/8 text-rose-500 transition hover:bg-rose-500/15 dark:text-rose-300"
              aria-label={`Remove ${item.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      ))}
    </div>
  ) : (
    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center dark:border-white/[0.08] dark:bg-white/[0.025]">
      <ShoppingCart className="mx-auto h-5 w-5 text-slate-300 dark:text-white/20" />
      <p className="mt-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
        No unplaced items
      </p>
      <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-500">
        Add items from the order portal.
      </p>
    </div>
  )}
</section>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-white/[0.07] dark:bg-[#0d1117]">
        {table && !activeOrder ? (
          <>
            <button
              type="button"
              onClick={onStartOrderFromPreview}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-black text-white shadow-lg shadow-blue-600/15 transition hover:bg-blue-500 active:scale-[0.985]"
            >
              <ShoppingCart className="h-4 w-4" />
              {isReservedTable ? "Open Table" : "Start Order"}
            </button>
            {isFreeTable ? (
              <button
                type="button"
                onClick={onOpenReserveTable}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 text-sm font-black text-amber-700 transition hover:bg-amber-500/15 active:scale-[0.985] dark:text-amber-200"
              >
                <CalendarClock className="h-4 w-4" />
                Reserve Table
              </button>
            ) : null}
            {isReservedTable ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenReserveTable}
                  className="h-11 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 active:scale-[0.985] dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={onCancelReservation}
                  className="h-11 rounded-xl border border-rose-500/20 bg-rose-500/10 text-sm font-black text-rose-600 transition hover:bg-rose-500/15 active:scale-[0.985] dark:text-rose-200"
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        {activeOrder ? (
          <div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onSendKOT}
                disabled={!canSendKOT || isSendingKOT}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-black text-white shadow-lg shadow-orange-600/15 transition hover:bg-orange-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSendingKOT ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                {isSendingKOT ? "Sending..." : "Send Order"}
              </button>
              <button
                type="button"
                onClick={onOpenBilling}
                disabled={!canOpenBilling}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-black text-white shadow-lg shadow-violet-600/15 transition hover:bg-violet-500 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <CreditCard className="h-4 w-4" />
                {activeOrder.table.status === "Billed" ? "Settle Bill" : "Billing"}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
function OrderDiscountModal({
  subtotal,
  discountPercent,
  discountAmount,
  onClose,
  onApplyPercent,
  onClear,
}: {
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  onClose: () => void;
  onApplyPercent: (value: number) => void;
  onClear: () => void;
}) {
  const [percentDraft, setPercentDraft] = useState(String(discountPercent || 0));
  const [amountDraft, setAmountDraft] = useState(formatMoney(discountAmount || 0));
  const maxAmount = Math.max(Number(subtotal || 0), 0);
  useEffect(() => {
    setPercentDraft(String(discountPercent || 0));
    setAmountDraft(formatMoney(discountAmount || 0));
  }, [discountPercent, discountAmount]);
  function clean(value: string) {
    return value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
  }
  function setFromPercent(value: string) {
    const cleanValue = clean(value);
    const parsed = Number(cleanValue);
    const safePercent = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 100) : 0;
    setPercentDraft(cleanValue);
    setAmountDraft(formatMoney((maxAmount * safePercent) / 100));
  }
  function setFromAmount(value: string) {
    const cleanValue = clean(value);
    const parsed = Number(cleanValue);
    const safeAmount = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), maxAmount) : 0;
    const nextPercent = maxAmount > 0 ? (safeAmount / maxAmount) * 100 : 0;
    setAmountDraft(cleanValue);
    setPercentDraft(String(Number(nextPercent.toFixed(2))));
  }
  function apply() {
    const parsed = Number(clean(percentDraft));
    const safePercent = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 100) : 0;
    onApplyPercent(Number(safePercent.toFixed(2)));
  }
  return (
    <div className="fixed inset-0 z-[65000] flex items-center justify-center bg-slate-950/60 px-4 backdrop-blur-sm">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl dark:border-white/[0.08] dark:bg-[#0d1117] dark:text-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600 dark:text-blue-300">
              Order Action
            </p>
            <h3 className="mt-0.5 text-base font-black">Apply Discount</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 px-4 py-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-slate-500 dark:text-slate-400">Taxable Gross</span>
              <span>Rs. {formatMoney(maxAmount)}</span>
            </div>
            <div className="mt-1 flex justify-between text-xs font-bold">
              <span className="text-slate-500 dark:text-slate-400">Discount</span>
              <span>- Rs. {formatMoney(discountAmount)}</span>
            </div>
          </div>
          <label>
            <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              Discount %
            </span>
            <input
              value={percentDraft}
              inputMode="decimal"
              onChange={(event) => setFromPercent(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") apply();
                if (event.key === "Escape") onClose();
              }}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black outline-none focus:border-blue-400 dark:border-white/[0.08] dark:bg-black/20 dark:text-white"
            />
          </label>
          <label>
            <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              Discount Amount
            </span>
            <input
              value={amountDraft}
              inputMode="decimal"
              onChange={(event) => setFromAmount(event.target.value)}
              onBlur={() => setAmountDraft(formatMoney(Math.min(Math.max(Number(clean(amountDraft)) || 0, 0), maxAmount)))}
              onKeyDown={(event) => {
                if (event.key === "Enter") apply();
                if (event.key === "Escape") onClose();
              }}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black outline-none focus:border-blue-400 dark:border-white/[0.08] dark:bg-black/20 dark:text-white"
            />
          </label>
        </div>
        <div className="grid grid-cols-[1fr_1fr] gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.07]">
          <button
            type="button"
            onClick={onClear}
            className="h-10 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-700 transition hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={apply}
            className="h-10 rounded-xl bg-blue-600 text-xs font-black text-white transition hover:bg-blue-500"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
function PlacedOrderList({ placedItems }: { placedItems: OrderItem[] }) {
  const totalQty = placedItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = getItemsTotal(placedItems);

  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.055]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-950 dark:text-white">Placed Orders</h2>
          <p className="mt-0.5 text-xs text-slate-400">KOT-sent items for this table.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-white/[0.05] dark:text-slate-300">{totalQty} qty</span>
          <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">Rs. {formatMoney(totalAmount)}</span>
        </div>
      </div>

      {placedItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.03] py-10 text-center dark:border-white/[0.07] dark:bg-white/[0.02]">
          <ReceiptText className="mb-2 h-7 w-7 text-slate-300 dark:text-white/20" />
          <p className="text-sm font-medium text-slate-400">No placed orders yet</p>
          <p className="mt-0.5 text-xs text-slate-500">Send Order to lock items for billing.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.06] dark:border-white/[0.05]">
          <div className="hidden grid-cols-[1fr_60px_90px_110px_100px] gap-3 bg-white/[0.03] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:bg-white/[0.02] dark:text-slate-500 sm:grid">
            <span>Item</span>
            <span>Qty</span>
            <span>Rate</span>
            <span>Amount</span>
            <span>KOT</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
            {placedItems.map((item, index) => (
              <div key={`${item.id}-${item.kotNo}-${index}`} className="grid gap-2 px-4 py-3 text-sm transition-colors hover:bg-white/[0.03] dark:hover:bg-white/[0.02] sm:grid-cols-[1fr_60px_90px_110px_100px] sm:items-center">
                <div>
                  <p className="truncate font-medium text-slate-950 dark:text-white">{item.name}</p>
                  <p className="text-xs text-slate-400 sm:hidden">
                    {item.quantity} x Rs. {formatMoney(item.price)}
                  </p>
                </div>
                <p className="hidden text-slate-700 dark:text-slate-200 sm:block">x{item.quantity}</p>
                <p className="hidden text-slate-400 sm:block">Rs. {formatMoney(item.price)}</p>
                <p className="hidden font-semibold text-slate-950 dark:text-white sm:block">Rs. {formatMoney(item.price * item.quantity)}</p>
                <p className="text-xs font-medium text-blue-500 dark:text-blue-400">{item.kotNo}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function BillingPortal({ activeOrder, subtotal, taxableAmount, vat, discountAmount, grandTotal, paidAmount, remainingAmount, changeReturn, paymentMode, setPaymentMode, paymentAmount, setPaymentAmount, addPaymentEntry, removePaymentEntry, setDiscountPercent, completePayment, onClose }: { activeOrder: ActiveOrder; subtotal: number; taxableAmount: number; vat: number; discountAmount: number; grandTotal: number; paidAmount: number; remainingAmount: number; changeReturn: number; paymentMode: PaymentMode; setPaymentMode: (value: PaymentMode) => void; paymentAmount: string; setPaymentAmount: (value: string) => void; addPaymentEntry: () => void; removePaymentEntry: (id: string) => void; setDiscountPercent: (value: number) => void; completePayment: () => void; onClose: () => void }) {
  const paymentAmountNumber = Number(paymentAmount) || 0;
  const qrOrCardOverRemaining = paymentMode !== "Cash" && paymentAmountNumber > remainingAmount;

  return (
    <div className="fixed inset-0 z-[95] bg-white/[0.055] text-slate-900 dark:bg-[#0d1117] dark:text-white">
      <div className="flex h-[100dvh] flex-col">
        <header className="shrink-0 border-b border-slate-200 dark:border-white/[0.06] bg-white/[0.055] px-5 py-4 dark:border-slate-200 dark:border-white/[0.06] dark:bg-[#0d1117]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-400">Payment Portal</p>
              <h2 className="mt-1 text-2xl font-bold">Billing</h2>
              <p className="mt-0.5 text-sm text-slate-400">
                {activeOrder.table.name} - #{activeOrder.orderNumber} - {formatDateTime()}
              </p>
            </div>
            <button onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:bg-slate-100 dark:border-white/[0.07] dark:bg-white/[0.055] dark:hover:bg-white/[0.07]">
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
                <h3 className="mb-3 font-semibold text-slate-950 dark:text-white">Items</h3>
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.06] dark:border-white/[0.05]">
                  {activeOrder.placedItems.map((item, index) => (
                    <div key={`${item.id}-${index}`} className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.06] px-4 py-3 last:border-b-0 dark:border-white/[0.05]">
                      <div>
                        <p className="text-sm font-semibold text-slate-950 dark:text-white">{item.name}</p>
                        <p className="text-xs text-slate-400">x{item.quantity} - Rs. {formatMoney(item.price)}</p>
                      </div>
                      <p className="shrink-0 text-sm font-bold">Rs. {formatMoney(item.price * item.quantity)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
                <h3 className="mb-3 font-semibold text-slate-950 dark:text-white">Discount</h3>
                <input
                  type="text"
                  inputMode="decimal"
                  value={String(activeOrder.discountPercent)}
                  onChange={(event) => {
                    const value = Number(cleanDecimalInput(event.target.value));
                    setDiscountPercent(Number.isNaN(value) ? 0 : Math.min(Math.max(value, 0), 100));
                  }}
                  className="h-10 w-32 rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm font-semibold text-slate-900 outline-none transition-colors focus:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-white"
                />
              </div>

              <BillSummary subtotal={subtotal} taxableAmount={taxableAmount} vat={vat} discountPercent={activeOrder.discountPercent} discountAmount={discountAmount} grandTotal={grandTotal} />
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
                <h3 className="mb-3 font-semibold text-slate-950 dark:text-white">Payment</h3>
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <AmountCard label="Grand Total" value={grandTotal} color="blue" />
                  <AmountCard label="Remaining" value={remainingAmount} color={remainingAmount > 0 ? "amber" : "emerald"} />
                </div>

                {activeOrder.paymentEntries.length > 0 && (
                  <div className="mb-4 space-y-2">
                    {activeOrder.paymentEntries.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/[0.06] bg-white/[0.03] px-3 py-2.5 dark:border-white/[0.05] dark:bg-white/[0.03]">
                        <div>
                          <p className="text-sm font-medium text-slate-950 dark:text-white">{entry.mode}</p>
                          <p className="text-xs text-slate-400">
                            Used Rs. {formatMoney(entry.amount)}{entry.receivedAmount ? ` - Received Rs. ${formatMoney(entry.receivedAmount)}` : ""}
                          </p>
                        </div>
                        <button onClick={() => removePaymentEntry(entry.id)} className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {remainingAmount > 0 && (
                  <div className="space-y-3 rounded-xl border border-slate-200 dark:border-white/[0.06] bg-white/[0.03] p-4 dark:border-white/[0.05] dark:bg-white/[0.03]">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={paymentAmount}
                      onChange={(event) => setPaymentAmount(cleanDecimalInput(event.target.value))}
                      placeholder="Enter amount"
                      className={`h-10 w-full rounded-xl border px-3 text-sm font-semibold outline-none transition-colors ${
                        qrOrCardOverRemaining
                          ? "border-red-400 text-red-600"
                          : "border-white/[0.08] bg-white/[0.055] text-slate-900 focus:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-white"
                      }`}
                    />
                    <div className="flex gap-1 rounded-xl border border-white/[0.08] bg-white/[0.055] p-1 dark:border-white/[0.07] dark:bg-white/[0.055]">
                      {(["Cash", "QR", "Card"] as PaymentMode[]).map((mode) => (
                        <button key={mode} type="button" onClick={() => setPaymentMode(mode)} className={`flex-1 rounded-lg py-2 text-xs font-bold transition-all ${paymentMode === mode ? "bg-blue-500 text-slate-950 dark:text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:text-slate-400"}`}>
                          {mode}
                        </button>
                      ))}
                    </div>
                    {qrOrCardOverRemaining && <p className="text-xs text-red-500">QR/Card cannot exceed remaining amount. Use Cash for overpayment.</p>}
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setPaymentAmount(String(remainingAmount))} className="h-10 rounded-xl border border-white/[0.08] bg-white/[0.055] text-sm font-semibold text-slate-700 transition-all hover:bg-white/[0.03] dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-slate-200">
                        Fill Remaining
                      </button>
                      <button type="button" onClick={addPaymentEntry} disabled={!paymentAmountNumber || qrOrCardOverRemaining} className="h-10 rounded-xl bg-blue-500 text-sm font-semibold text-slate-950 dark:text-white transition-all hover:bg-blue-600 disabled:opacity-40">
                        Add Payment
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <AmountCard label="Paid" value={paidAmount} color="emerald" compact />
                  <AmountCard label="Remaining" value={remainingAmount} color="amber" compact />
                  <AmountCard label="Change" value={changeReturn} color="blue" compact />
                </div>
              </div>
            </div>
          </div>
        </div>

        <footer className="shrink-0 border-t border-slate-200 dark:border-white/[0.06] bg-white/[0.055] px-5 py-4 dark:border-slate-200 dark:border-white/[0.06] dark:bg-[#0d1117]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 dark:bg-white/[0.05] dark:text-slate-300">Covered: Rs. {formatMoney(paidAmount)}</span>
              <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 dark:bg-white/[0.05] dark:text-slate-300">Remaining: Rs. {formatMoney(remainingAmount)}</span>
            </div>
            <button disabled={remainingAmount > 0} onClick={completePayment} className="rounded-xl bg-gradient-to-r from-violet-500 to-blue-500 px-6 py-3 text-sm font-semibold text-slate-950 dark:text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40">
              Complete Payment
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function BillSummary({ subtotal, taxableAmount, vat, discountPercent, discountAmount, grandTotal }: { subtotal: number; taxableAmount: number; vat: number; discountPercent: number; discountAmount: number; grandTotal: number }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
      <h3 className="mb-3 font-semibold text-slate-950 dark:text-white">Bill Summary</h3>
      <div className="space-y-2 text-sm">
        {[
          ["Taxable Gross", `Rs. ${formatMoney(subtotal)}`],
          [`Discount ${discountPercent}%`, `- Rs. ${formatMoney(discountAmount)}`],
          ["Taxable Amount", `Rs. ${formatMoney(taxableAmount)}`],
          ["VAT 13%", `Rs. ${formatMoney(vat)}`],
        ].map(([label, value]) => (
          <div key={label} className="flex items-center justify-between">
            <span className="text-slate-400">{label}</span>
            <span className="font-medium text-slate-950 dark:text-white">{value}</span>
          </div>
        ))}
        <div className="mt-3 flex items-center justify-between border-t border-slate-200 dark:border-white/[0.06] pt-3 dark:border-slate-200 dark:border-white/[0.06]">
          <span className="font-semibold text-slate-950 dark:text-white">Grand Total</span>
          <span className="text-xl font-bold text-slate-950 dark:text-white">Rs. {formatMoney(grandTotal)}</span>
        </div>
      </div>
    </div>
  );
}

function AmountCard({ label, value, color, compact = false }: { label: string; value: number; color: "blue" | "emerald" | "amber"; compact?: boolean }) {
  const classes = {
    blue: "border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-400",
    emerald: "border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400",
    amber: "border-amber-100 bg-amber-50 text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400",
  };

  return (
    <div className={`rounded-xl border p-${compact ? "2.5" : "3"} ${classes[color]}`}>
      <p className="text-[10px] font-medium uppercase tracking-wider">{label}</p>
      <p className={`${compact ? "text-sm" : "text-base"} mt-0.5 font-bold text-slate-950 dark:text-white`}>Rs. {formatMoney(value)}</p>
    </div>
  );
}

function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.03] p-6 text-center dark:border-slate-200 dark:border-white/[0.06] dark:bg-white/[0.02]">
      <div className="text-slate-300 dark:text-white/20">{icon}</div>
      <p className="mt-2.5 text-sm font-medium text-slate-400">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{text}</p>
    </div>
  );
}

function Modal({ children, onClose, maxWidth = "max-w-md" }: { children: ReactNode; onClose: () => void; maxWidth?: string }) {
  return (
    <div className="fixed inset-0 z-[120]">
      <button aria-label="Close modal" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-md-sm dark:bg-black/80" />
      <div className={`absolute left-1/2 top-1/2 flex max-h-[92vh] w-[94%] ${maxWidth} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.055] text-slate-900 shadow-2xl shadow-black/20 dark:border-white/[0.07] dark:bg-[#0d1117] dark:text-white dark:shadow-black/60`}>
        {children}
      </div>
    </div>
  );
}

function ReserveTableModal({
  table,
  customerName,
  setCustomerName,
  phone,
  setPhone,
  guests,
  setGuests,
  hour,
  setHour,
  minute,
  setMinute,
  period,
  setPeriod,
  note,
  setNote,
  onSave,
  onClose,
}: {
  table: RestaurantTable;
  customerName: string;
  setCustomerName: (value: string) => void;
  phone: string;
  setPhone: (value: string) => void;
  guests: string;
  setGuests: (value: string) => void;
  hour: string;
  setHour: (value: string) => void;
  minute: string;
  setMinute: (value: string) => void;
  period: "AM" | "PM";
  setPeriod: (value: "AM" | "PM") => void;
  note: string;
  setNote: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const cleanName = customerName.trim();
  const cleanPhone = phone.replace(/\D/g, "").slice(0, 10);
  const guestCount = Number(guests || 0);
  const maxGuests = Math.max(Number(table.seats || 0), 0);
  const canSave =
    cleanName.length >= 2 &&
    cleanPhone.length === 10 &&
    guestCount >= 1 &&
    guestCount <= maxGuests;
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onClose]);
  // Esc closes reservation modal.
  return (
    <Modal onClose={onClose} maxWidth="max-w-4xl">
      <div className="border-b border-slate-200 dark:border-white/[0.06] px-6 pb-5 pt-6 dark:border-slate-200 dark:border-white/[0.06]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-500">Reserve Table</p>
            <h2 className="mt-2 text-2xl font-bold text-slate-950 dark:text-white">{table.name}</h2>
            <p className="mt-1 text-sm text-slate-400">
              {getAreaName(table.area)} - {table.seats} seats
            </p>
          </div>
          <button onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:bg-slate-100 dark:border-white/[0.07] dark:bg-white/[0.055] dark:hover:bg-white/[0.07]">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="space-y-5 p-6">
        <div>
          <FieldInput label="Customer Name" value={customerName} onChange={setCustomerName} placeholder="Enter customer name" />
          {cleanName.length > 0 && cleanName.length < 2 ? (
            <p className="mt-1 text-xs text-red-400">Minimum 2 characters required.</p>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldInput
            label="Phone Number"
            value={phone}
            onChange={(value) => setPhone(value.replace(/\D/g, "").slice(0, 10))}
            placeholder="Enter 10 digit phone number"
            inputMode="tel"
          />
          <FieldInput
            label="Guest Count"
            value={guests}
            onChange={(value) => {
              const onlyDigits = value.replace(/\D/g, "");
              const nextGuests = Number(onlyDigits || 0);
              const maxSeats = Math.max(Number(table.seats || 0), 0);
              if (!onlyDigits) {
                setGuests("");
                return;
              }
              setGuests(String(Math.min(nextGuests, maxSeats)));
            }}
            placeholder={String(Math.max(Number(table.seats || 0), 0))}
            inputMode="numeric"
          />
        </div>
        <div className="rounded-xl border border-amber-500/15 bg-amber-500/[0.04] p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-amber-400">Reservation Time</h3>
            <span className="rounded-lg bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-400">
              {hour}:{minute} {period}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_160px]">
            <FieldInput label="Hour" value={hour} onChange={(value) => setHour(value.replace(/\D/g, "").slice(0, 2))} placeholder="07" inputMode="numeric" />
            <FieldInput label="Minute" value={minute} onChange={(value) => setMinute(value.replace(/\D/g, "").slice(0, 2))} placeholder="00" inputMode="numeric" />
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-400">Period</span>
              <div className="grid h-10 grid-cols-2 rounded-xl border border-white/[0.08] bg-white/[0.055] p-1 dark:border-white/[0.07] dark:bg-white/[0.055]">
                {(["AM", "PM"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPeriod(item)}
                    className={`rounded-lg text-xs font-bold transition-all ${
                      period === item ? "bg-amber-500 text-slate-950 dark:text-white" : "text-slate-500 hover:text-slate-200"
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </label>
          </div>
        </div>
        <FieldInput label="Note (optional)" value={note} onChange={setNote} placeholder="Booking note or special request..." />
      </div>
      <div className="grid grid-cols-2 gap-3 border-t border-slate-200 dark:border-white/[0.06] px-6 py-5 dark:border-slate-200 dark:border-white/[0.06]">
        <button onClick={onClose} className="rounded-xl border border-white/[0.08] bg-white/[0.055] px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-white/[0.03] dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-slate-200 dark:hover:bg-white/[0.07]">
          Cancel
        </button>
        <button onClick={onSave} disabled={!canSave} className="rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-bold text-slate-950 dark:text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40">
          {canSave ? "Save Reservation" : "Complete Required Details"}
        </button>
      </div>
    </Modal>
  );
}
function CustomItemModal({
  name,
  setName,
  price,
  setPrice,
  quantity,
  setQuantity,
  ticketType,
  setTicketType,
  departmentName,
  categoryName,
  setCategoryName,
  reason,
  setReason,
  note,
  setNote,
  isSaving,
  onAdd,
  onClose,
}: {
  name: string;
  setName: (value: string) => void;
  price: string;
  setPrice: (value: string) => void;
  quantity: string;
  setQuantity: (value: string) => void;
  ticketType: "KOT" | "BOT" | "BILLING_ONLY";
  setTicketType: (value: "KOT" | "BOT" | "BILLING_ONLY") => void;
  departmentName: string;
  categoryName: string;
  setCategoryName: (value: string) => void;
  reason: string;
  setReason: (value: string) => void;
  note: string;
  setNote: (value: string) => void;
  isSaving: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!categoryName.trim()) setCategoryName("Custom");
    if (!reason.trim() || reason === "Other") setReason("Manual item");
  }, [categoryName, reason, setCategoryName, setReason]);
  const quantityNumber = Math.floor(Number(quantity || 1));
  const priceNumber = Number(price || 0);
  const canAdd =
    name.trim().length >= 2 &&
    Number.isFinite(priceNumber) &&
    priceNumber > 0 &&
    Number.isFinite(quantityNumber) &&
    quantityNumber >= 1 &&
    !isSaving;
  const ticketOptions: Array<{
    value: "KOT" | "BOT" | "BILLING_ONLY";
    label: string;
    description: string;
  }> = [
    { value: "KOT", label: "KOT", description: "Kitchen" },
    { value: "BOT", label: "BOT", description: "Bar" },
    { value: "BILLING_ONLY", label: "Billing", description: "No prep" },
  ];
  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === "input" ||
        tagName === "textarea" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [isSaving, onClose]);
  // Esc closes custom item modal.
  return (
    <Modal onClose={onClose} maxWidth="max-w-lg">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-white/[0.06]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-blue-500 dark:text-blue-300">
              Custom Item
            </p>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <h2 className="truncate text-lg font-black">
                Manual Order Item
              </h2>
              <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-black text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                {departmentName}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_105px_74px]">
          <FieldInput
            label="Item"
            value={name}
            onChange={setName}
            placeholder="e.g. Extra Sauce"
          />
          <FieldInput
            label="Price"
            value={price}
            onChange={(value) => setPrice(cleanDecimalInput(value))}
            placeholder="100"
            inputMode="decimal"
          />
          <FieldInput
            label="Qty"
            value={quantity}
            onChange={(value) =>
              setQuantity(value.replace(/\D/g, "").slice(0, 3))
            }
            placeholder="1"
            inputMode="numeric"
          />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-white/[0.025]">
          <div className="grid grid-cols-3 gap-1">
            {ticketOptions.map((option) => {
              const active = ticketType === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setTicketType(option.value);
                    setCategoryName("Custom");
                    setReason("Manual item");
                  }}
                  disabled={isSaving}
                  className={[
                    "rounded-lg px-2.5 py-2 text-left transition active:scale-[0.985] disabled:opacity-50",
                    active
                      ? "bg-blue-600 text-white shadow-sm shadow-blue-600/20"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.07] dark:hover:text-white",
                  ].join(" ")}
                >
                  <span className="block text-xs font-black">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold opacity-75">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-slate-400">
            Note
          </span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={isSaving}
            placeholder="Optional preparation or audit note..."
            rows={2}
            className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-blue-400 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-slate-500"
          />
        </label>
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-500">
          KOT/BOT prints after Send Order. Billing items do not create prep ticket.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3 dark:border-white/[0.06]">
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="h-10 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.07] dark:bg-white/[0.045] dark:text-slate-200 dark:hover:bg-white/[0.07]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onAdd}
          disabled={!canAdd}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-black text-white transition hover:bg-blue-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {isSaving ? "Adding..." : "Add Item"}
        </button>
      </div>
    </Modal>
  );
}

function ReadOnlyInfo({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-slate-400">
        {label}
      </span>
      <div className="flex h-10 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700 dark:border-white/[0.07] dark:bg-white/[0.035] dark:text-slate-200">
        {value}
      </div>
    </div>
  );
}

function FieldInput({ label, value, onChange, placeholder, inputMode = "text" }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; inputMode?: "text" | "numeric" | "decimal" | "tel" }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-400">{label}</span>
      <input
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.055] px-3 text-sm text-slate-950 dark:text-white outline-none transition-colors placeholder:text-slate-400 focus:border-blue-400 dark:border-white/[0.07] dark:bg-white/[0.055] text-slate-950 dark:text-white placeholder:text-slate-500"
      />
    </label>
  );
}

function AdminLogSection({ adminLogs }: { adminLogs: AdminLog[] }) {
  return (
    <div className="mt-4 rounded-xl border border-white/[0.08] bg-white/[0.055] p-4 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.055]">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-slate-950 dark:text-white">Activity Log</h2>
          <p className="mt-0.5 text-xs text-slate-400">Frontend activity trail</p>
        </div>
        <span className="rounded-lg border border-amber-100 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400">{adminLogs.length}</span>
      </div>
      <div className="space-y-2">
        {adminLogs.map((log) => (
          <div key={log.id} className="rounded-xl border border-slate-200 dark:border-white/[0.06] bg-white/[0.03] px-4 py-3 dark:border-white/[0.05] dark:bg-white/[0.02]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-slate-950 dark:text-white">{log.title}</p>
                <p className="mt-0.5 break-words text-xs text-slate-400">{log.message}</p>
              </div>
              <span className="shrink-0 text-[10px] text-slate-400">{log.time}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}