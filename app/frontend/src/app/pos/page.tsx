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

type TableStatus = "Free" | "Occupied" | "Reserved";
type TableFilter = "All" | TableStatus;
type KotStatus = "Not Sent" | "Sent to Kitchen";
type PaymentMode = "Cash" | "QR" | "Card";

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
};

type OrderItem = MenuItem & {
  quantity: number;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
};

type PaymentEntry = {
  id: string;
  mode: PaymentMode;
  amount: number;
  receivedAmount?: number;
  changeReturn?: number;
};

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
  menuItemId?: string;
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
    category?: { name?: string };
    categoryName?: string;
    department?: { name?: string };
  };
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

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  "http://localhost:5000";

const SOFTZENO_TOKEN_KEYS = [
  "softzeno_access_token",
  "accessToken",
  "token",
  "authToken",
];

function getAuthToken() {
  if (typeof window === "undefined") return "";

  for (const key of SOFTZENO_TOKEN_KEYS) {
    const token = localStorage.getItem(key);
    if (token) return token;
  }

  return "";
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();

  const response = await fetch(`${API_BASE_URL.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");

    if (response.status === 401) {
      throw new Error(
        token
          ? "Unauthorized. Your login session may be expired. Please logout and login again."
          : "Unauthorized. No login token found in browser storage. Please login again."
      );
    }

    throw new Error(text || `${response.status} ${response.statusText}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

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
  if (clean.includes("occup") || clean.includes("busy")) return "Occupied";
  if (clean.includes("reserv") || clean.includes("book")) return "Reserved";
  return "Free";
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
    status: amount && amount > 0 ? "Occupied" : normalizeStatus(table.status),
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
function getTicketNumberForOrderItem(order: BackendOrder, orderItemId?: string) {
  if (!orderItemId) return undefined;
  const ticket = order.productionTickets?.find((productionTicket) =>
    productionTicket.items?.some((ticketItem) => ticketItem.orderItemId === orderItemId || ticketItem.orderItem?.id === orderItemId)
  );
  return ticket?.ticketNumber ? `KOT-${ticket.ticketNumber}` : "KOT";
}
function normalizeBackendOrderItem(item: BackendOrderItem, order?: BackendOrder): OrderItem {
  const quantity = Number(item.quantity ?? 1) || 1;
  const unitPrice =
    numberFromBackend(item.unitPrice) ||
    numberFromBackend(item.menuItem?.price) ||
    (quantity > 0 ? numberFromBackend(item.totalPrice) / quantity : 0);
  const status = String(item.status || "").toUpperCase();
  const isSent = status.includes("SENT") || status.includes("KITCHEN") || status.includes("PRODUCTION");
  return {
    id: String(item.id || item.menuItemId || crypto.randomUUID()),
    name: String(item.menuItem?.name || "Menu Item"),
    category: String(item.menuItem?.category?.name || item.menuItem?.categoryName || item.menuItem?.department?.name || "Menu"),
    price: unitPrice,
    quantity,
    kotNo: isSent ? getTicketNumberForOrderItem(order || {}, item.id) : undefined,
    placedAt: isSent ? formatTime() : undefined,
    placedAtISO: isSent ? String(item.updatedAt || item.createdAt || new Date().toISOString()) : undefined,
  };
}
function normalizeBackendOrderToActiveOrder(order: BackendOrder, fallbackTable: RestaurantTable): ActiveOrder {
  const backendItems = Array.isArray(order.items) ? order.items : [];
  const unplacedItems = backendItems
    .filter((item) => String(item.status || "").toUpperCase().includes("PENDING"))
    .map((item) => normalizeBackendOrderItem(item, order));
  const placedItems = backendItems
    .filter((item) => !String(item.status || "").toUpperCase().includes("PENDING"))
    .map((item) => normalizeBackendOrderItem(item, order));
  const totalAmount = getItemsTotal([...unplacedItems, ...placedItems]);
  const orderNumber = getBackendOrderNumber(order);
  const latestISO = String(order.updatedAt || order.createdAt || "") || undefined;
  return {
    backendOrderId: String(order.id || ""),
    orderNumber,
    table: {
      ...fallbackTable,
      status: placedItems.length > 0 || String(order.status || "").toUpperCase().includes("SENT") ? "Occupied" : fallbackTable.status,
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
  return roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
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
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("Cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [customItemName, setCustomItemName] = useState("");
  const [customItemPrice, setCustomItemPrice] = useState("");
  const [isCustomItemOpen, setIsCustomItemOpen] = useState(false);
  const itemSearchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    loadPOSData();
  }, []);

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
        apiRequest<unknown>("/floor-areas").catch(() => []),
        apiRequest<unknown>("/tables"),
        apiRequest<unknown>("/tables/reservations/today").catch(() => []),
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
        if (reservation && reservation.status === "RESERVED") {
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
      const menuResponse = await apiRequest<unknown>("/menu/items");
      const items = toArray<Record<string, unknown>>(menuResponse)
        .map(normalizeMenuItem)
        .filter((item) => item.name && item.price > 0);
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
  const paymentEntries = activeOrder?.paymentEntries ?? [];
  const grossTotal = getItemsTotal(placedItems);
  const subtotal = roundMoney(grossTotal / 1.13);
  const discountPercent = activeOrder?.discountPercent ?? 0;
  const discountAmount = roundMoney((subtotal * discountPercent) / 100);
  const taxableAmount = roundMoney(Math.max(subtotal - discountAmount, 0));
  const vat = roundMoney(taxableAmount * 0.13);
  const grandTotal = roundMoney(taxableAmount + vat);
  const paidAmount = roundMoney(paymentEntries.reduce((sum, entry) => sum + entry.amount, 0));
  const remainingAmount = roundMoney(Math.max(grandTotal - paidAmount, 0));
  const changeReturn = roundMoney(paymentEntries.reduce((sum, entry) => sum + (entry.changeReturn || 0), 0));
  const canSendKOT = Boolean(activeOrder && unplacedItems.length > 0);
  const canOpenBilling = Boolean(activeOrder && placedItems.length > 0);

  function addAdminLog(title: string, message: string) {
    setAdminLogs((current) => [{ id: createId("LOG"), title, message, time: formatTime() }, ...current].slice(0, 8));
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
        ? await apiRequest<TableReservation>(`/tables/reservations/${existingReservationId}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : await apiRequest<TableReservation>(`/tables/${reservationTable.id}/reservations`, {
            method: "POST",
            body: JSON.stringify(payload),
          });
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
      await apiRequest(`/tables/reservations/${table.reservation.id}/cancel`, {
        method: "PATCH",
      });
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
    const isOccupied = table.status === "Occupied";
    setSelectedTablePreview(table);
    setPaymentAmount("");
    setPaymentMode("Cash");
    setItemSearch("");
    setIsItemDropdownOpen(false);
    try {
      if (isOccupied) {
        const openOrdersResponse = await apiRequest<unknown>("/orders/open");
        const openOrders = toArray<BackendOrder>(openOrdersResponse);
        const existingOrder = openOrders.find((order) => {
          const tableId = String(order.tableId || order.table?.id || "");
          const orderNumber = getBackendOrderNumber(order);
          return tableId === table.id || orderNumber === table.activeOrder || String(order.id || "") === table.activeOrder;
        });
        if (existingOrder) {
          setActiveOrder(normalizeBackendOrderToActiveOrder(existingOrder, table));
          return;
        }
      }
      const createdOrder = await apiRequest<BackendOrder>("/orders", {
        method: "POST",
        body: JSON.stringify({ tableId: table.id }),
      });
      setActiveOrder(normalizeBackendOrderToActiveOrder(createdOrder, table));
      // Do not reload table status here. Start Order is only unplaced mode; table becomes Occupied after KOT.
    } catch (error) {
      addAdminLog(
        "Order load failed",
        error instanceof Error ? error.message : "Could not load/create backend order."
      );
    }
  }
  function closeOrderView() {
    setActiveOrder(null);
    setPaymentAmount("");
    setPaymentMode("Cash");
    setIsBillingOpen(false);
  }

  async function addItem(item: MenuItem) {
    if (!activeOrder?.backendOrderId) return;
    if (item.category === "Custom" || item.id.startsWith("CUSTOM")) {
      addAdminLog("Custom item blocked", "Custom items need a backend endpoint before they can be used in backend-only POS.");
      return;
    }
    try {
      const backendItem = await apiRequest<BackendOrderItem>(`/orders/${activeOrder.backendOrderId}/items`, {
        method: "POST",
        body: JSON.stringify({ menuItemId: item.id, quantity: 1 }),
      });
      const nextItem = normalizeBackendOrderItem(backendItem);
      updateActiveOrder((order) => {
        const exists = order.unplacedItems.find((orderItem) => orderItem.id === nextItem.id);
        return {
          ...order,
          kotStatus: "Not Sent",
          unplacedItems: exists
            ? order.unplacedItems.map((orderItem) =>
                orderItem.id === nextItem.id ? { ...orderItem, quantity: nextItem.quantity } : orderItem
              )
            : [...order.unplacedItems, nextItem],
        };
      });
    } catch (error) {
      addAdminLog("Item add failed", error instanceof Error ? error.message : "Could not add item to backend order.");
    }
  }
  function addCustomItem() {
    const name = customItemName.trim();
    const price = Number(customItemPrice);
    if (!name || !price || price <= 0) return;
    addItem({ id: createId("CUSTOM"), name, category: "Custom", price, tag: "Custom" });
    setCustomItemName("");
    setCustomItemPrice("");
    setIsCustomItemOpen(false);
  }

  function changeUnplacedQuantity(id: string, direction: "up" | "down") {
    updateActiveOrder((order) => ({
      ...order,
      unplacedItems: order.unplacedItems
        .map((item) =>
          item.id === id ? { ...item, quantity: direction === "up" ? item.quantity + 1 : item.quantity - 1 } : item
        )
        .filter((item) => item.quantity > 0),
    }));
  }

  function removeUnplacedItem(id: string) {
    updateActiveOrder((order) => ({ ...order, unplacedItems: order.unplacedItems.filter((item) => item.id !== id) }));
  }

  async function sendKOT() {
    if (!activeOrder || activeOrder.unplacedItems.length === 0) return;
    const orderBeforeSend = activeOrder;
    if (!orderBeforeSend.backendOrderId) {
      addAdminLog("KOT failed", "Backend order ID is missing. Refresh POS and try again.");
      window.alert("KOT failed: Backend order ID is missing. Refresh POS and try again.");
      return;
    }
    try {
      await apiRequest(`/orders/${orderBeforeSend.backendOrderId}/send-to-production`, {
        method: "POST",
      });
      const refreshedOrder = await apiRequest<BackendOrder>(
        `/orders/${orderBeforeSend.backendOrderId}`
      );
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
      window.alert(`KOT failed: ${message}`);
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
        await apiRequest(candidate.path, { method: candidate.method, body });
        return;
      } catch {
        // Some backends do not expose table-status mutation yet. The frontend stays usable.
      }
    }
  }

  function addPaymentEntry() {
    if (!activeOrder) return;
    const amount = Number(paymentAmount);
    if (!amount || amount <= 0 || remainingAmount <= 0) return;
    if (paymentMode !== "Cash" && amount > remainingAmount) return;

    const usedAmount = paymentMode === "Cash" ? Math.min(amount, remainingAmount) : amount;
    const entry: PaymentEntry = {
      id: createId("PAY"),
      mode: paymentMode,
      amount: roundMoney(usedAmount),
      receivedAmount: paymentMode === "Cash" ? roundMoney(amount) : undefined,
      changeReturn: paymentMode === "Cash" ? roundMoney(Math.max(amount - remainingAmount, 0)) : 0,
    };

    updateActiveOrder((order) => ({ ...order, paymentEntries: [...order.paymentEntries, entry] }));
    setPaymentAmount("");
  }

  function removePaymentEntry(id: string) {
    updateActiveOrder((order) => ({ ...order, paymentEntries: order.paymentEntries.filter((entry) => entry.id !== id) }));
  }

  async function completePayment() {
    if (!activeOrder || remainingAmount > 0 || placedItems.length === 0) return;
    if (!activeOrder.backendOrderId) {
      addAdminLog("Payment blocked", "Backend order ID is missing. Refresh POS and try again.");
      return;
    }
    if (activeOrder.discountPercent > 0) {
      addAdminLog(
        "Payment blocked",
        "Discount payment is not connected to fiscal backend yet. Remove discount before finalizing payment."
      );
      return;
    }
    if (activeOrder.paymentEntries.length === 0) {
      addAdminLog("Payment blocked", "Add at least one payment entry before finalizing.");
      return;
    }
    const hasDigitalPaymentWithoutReference = activeOrder.paymentEntries.some(
      (entry) => entry.mode === "QR" || entry.mode === "Card"
    );
    if (hasDigitalPaymentWithoutReference) {
      addAdminLog(
        "Payment blocked",
        "QR/Card payments need reference number support before production finalization. Use Cash for now."
      );
      return;
    }
    const paidTable = activeOrder.table;
    const paymentParts = activeOrder.paymentEntries.map((entry) => ({
      method: entry.mode,
      amount: entry.mode === "Cash" ? entry.receivedAmount ?? entry.amount : entry.amount,
    }));
    try {
      const result = await apiRequest<{
        payment?: {
          id?: string;
          receiptNumber?: string;
          taxInvoiceId?: string | null;
          amount?: string | number;
          receivedAmount?: string | number | null;
          changeReturn?: string | number | null;
        };
        invoice?: {
          id?: string;
          invoiceCode?: string;
          grandTotal?: string | number;
        };
        order?: BackendOrder;
      }>("/billing/orders/" + activeOrder.backendOrderId + "/pay", {
        method: "POST",
        body: JSON.stringify({
          parts: paymentParts,
          note: "POS IRD-ready payment finalization",
        }),
      });
      const invoiceCode = result.invoice?.invoiceCode || "final invoice";
      const receiptNumber = result.payment?.receiptNumber || "payment receipt";
      addAdminLog(
        "Payment finalized",
        paidTable.name +
          " - " +
          invoiceCode +
          " created with " +
          receiptNumber +
          ". Order, inventory, payment and tax invoice finalized together."
      );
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
            : table
        )
      );
      closeOrderView();
      await loadPOSData();
    } catch (error) {
      addAdminLog(
        "Payment failed",
        error instanceof Error
          ? error.message
          : "Could not finalize payment. Make sure KOT tickets, inventory stock, cash drawer and fiscal setup are valid."
      );
    }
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

    printWindow.document.write(`<!DOCTYPE html><html><head><title>Receipt</title><style>@page{size:80mm auto;margin:4mm}body{width:72mm;margin:0 auto;font-family:Arial,sans-serif;color:#000;font-size:12px}.center{text-align:center}.title{font-size:16px;font-weight:800}.muted{color:#555;font-size:11px}.line{border-top:1px dashed #000;margin:10px 0}table{width:100%;border-collapse:collapse}td{padding:5px 0}.row{display:flex;justify-content:space-between;margin:5px 0}.grand{font-size:15px;font-weight:800}.footer{text-align:center;margin-top:14px;font-size:11px}</style></head><body><div class="center"><div class="title">Softzeno POS</div><div class="muted">Restaurant Bill</div></div><div class="line"></div><p><strong>Bill No:</strong> ${activeOrder.orderNumber}</p><p><strong>Table:</strong> ${activeOrder.table.name}</p><p><strong>Date:</strong> ${formatDateTime()}</p><div class="line"></div><table><tbody>${itemRows}</tbody></table><div class="line"></div><div class="row"><span>Subtotal</span><strong>Rs. ${formatMoney(subtotal)}</strong></div><div class="row"><span>Discount</span><strong>- Rs. ${formatMoney(discountAmount)}</strong></div><div class="row"><span>VAT 13%</span><strong>Rs. ${formatMoney(vat)}</strong></div><div class="line"></div><div class="row grand"><span>Grand Total</span><span>Rs. ${formatMoney(grandTotal)}</span></div><div class="footer">Thank you!<br/>Powered by Softzeno POS</div><script>window.onload=function(){window.print()}<\/script></body></html>`);
    printWindow.document.close();
  }

  return (
    <div className="w-full min-w-0">
      <div className="relative w-full xl:pr-[440px]">
        <div className="min-w-0">
          {!activeOrder ? <PageHeader loading={apiState.loading} onRefresh={loadPOSData} /> : null}

          {apiState.error && (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Could not load backend POS data.</p>
                  <p className="mt-1 break-words text-xs opacity-80">{apiState.error}</p>
                </div>
              </div>
            </div>
          )}

          <main className="min-w-0 space-y-4">
  {!activeOrder ? (
    <>
      <StatsGrid counts={tableCounts} activeFilter={tableFilter} onChange={setTableFilter} />
      <TableGrid
        loading={apiState.loading}
        tables={filteredTables}
        totalTables={tables.length}
        activeTableId={activeOrder?.table.id}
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
    />
  )}
</main>
        </div>

        <aside className="fixed bottom-6 right-6 top-[88px] z-40 hidden w-[390px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl shadow-slate-300/60 dark:border-white/[0.07] dark:bg-[#0d1117] dark:text-white dark:shadow-black/40 xl:flex">
          <CurrentOrderPanel
            activeOrder={activeOrder}
            previewTable={selectedTablePreview}
            canSendKOT={canSendKOT}
            canOpenBilling={canOpenBilling}
            onStartOrderFromPreview={() => {
              if (selectedTablePreview) selectTable(selectedTablePreview);
            }}
            onSendKOT={sendKOT}
            onOpenBilling={() => setIsBillingOpen(true)}
            onOpenReserveTable={() => {
              if (selectedTablePreview) openReserveTable(selectedTablePreview);
            }}
            onCancelReservation={() => {
              if (selectedTablePreview) cancelReservation(selectedTablePreview);
            }}
            changeUnplacedQuantity={changeUnplacedQuantity}
            removeUnplacedItem={removeUnplacedItem}
          />
        </aside>
      </div>

      {activeOrder && (
        <button
          onClick={() => setIsBillingOpen(true)}
          disabled={!canOpenBilling}
          className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-2.5 rounded-2xl bg-blue-500 px-4 py-3 font-semibold text-slate-950 dark:text-white shadow-xl shadow-blue-500/30 transition-all hover:bg-blue-600 active:scale-[0.98] disabled:opacity-50 xl:hidden"
        >
          <ShoppingCart className="h-5 w-5" />
          Current Order
        </button>
      )}

      {isBillingOpen && activeOrder && (
        <BillingPortalComponent
          activeOrder={activeOrder}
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
          onClose={() => setIsBillingOpen(false)}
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
          onAdd={addCustomItem}
          onClose={() => setIsCustomItemOpen(false)}
        />
      )}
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
            className={`rounded-2xl border p-3.5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] ${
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
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl shadow-slate-300/50 dark:border-white/[0.10] dark:bg-[#10151d] dark:shadow-black/50">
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
  const isReserved = table.status === "Reserved";
  const runningTotalLabel = table.amount && table.amount > 0 ? `Rs. ${formatMoney(table.amount)}` : "Open order";
  const lastOrderLabel = table.lastOrderAtISO ? formatTimeAgo(table.lastOrderAtISO) : "No recent order";
  return (
    <div
      onClick={onPreview}
      role="button"
      tabIndex={0}
      className={`group rounded-2xl border p-3.5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 ${cfg.card} ${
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
        {isOccupied ? "Continue" : isReserved ? "Open Table" : "Start Order"}
      </button>
    </div>
  );
}
function CurrentOrderPanel({
  activeOrder,
  previewTable,
  canSendKOT,
  canOpenBilling,
  onStartOrderFromPreview,
  onSendKOT,
  onOpenBilling,
  onOpenReserveTable,
  onCancelReservation,
  changeUnplacedQuantity,
  removeUnplacedItem,
}: {
  activeOrder: ActiveOrder | null;
  previewTable: RestaurantTable | null;
  canSendKOT: boolean;
  canOpenBilling: boolean;
  onStartOrderFromPreview: () => void;
  onSendKOT: () => void;
  onOpenBilling: () => void;
  onOpenReserveTable: () => void;
  onCancelReservation: () => void;
  changeUnplacedQuantity: (id: string, direction: "up" | "down") => void;
  removeUnplacedItem: (id: string) => void;
}) {
  const table = activeOrder?.table || previewTable;
  const unplacedItems = activeOrder?.unplacedItems ?? [];
  const placedItems = activeOrder?.placedItems ?? [];
  const unplacedTotal = getItemsTotal(unplacedItems);
  const placedTotal = getItemsTotal(placedItems);
  const hasUnplacedItems = unplacedItems.length > 0;
  const hasPlacedItems = placedItems.length > 0;
  const isFreeTable = table?.status === "Free";
  const isReservedTable = table?.status === "Reserved";
  const isOccupiedTable = table?.status === "Occupied" || Boolean(activeOrder && hasPlacedItems);
  return (
    <>
      <div className="shrink-0 border-b border-slate-200 px-3 py-3 dark:border-white/[0.06]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">Current Order</h2>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {table ? table.name : "Select a backend table"}
            </p>
          </div>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-500 ring-1 ring-blue-500/20 dark:text-blue-400">
            <ShoppingCart className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${activeOrder?.kotStatus ? kotStatusConfig(activeOrder.kotStatus) : kotStatusConfig("Not Sent")}`}>
            {activeOrder?.kotStatus || "Not Sent"}
          </span>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {hasUnplacedItems ? `${unplacedItems.length} unplaced` : "0 unplaced"}
          </span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!table ? (
          <EmptyState
            icon={<Armchair className="h-8 w-8" />}
            title="No active order"
            text="Select a table to view details."
          />
        ) : isReservedTable && table.reservation && !activeOrder ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-slate-950 dark:border-amber-500/20 dark:bg-amber-500/[0.045] dark:text-white">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-500 dark:text-amber-400">
              Reservation
            </p>
            <h3 className="mt-3 text-lg font-bold">{table.reservation.customerName}</h3>
            <p className="mt-2 text-sm font-semibold text-amber-600 dark:text-amber-300">
              {formatReservationTime(table.reservation.reservedAt)} - {table.reservation.guests} guests
            </p>
            {table.reservation.customerPhone ? (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {table.reservation.customerPhone}
              </p>
            ) : null}
          </div>
        ) : activeOrder ? (
          <div className="space-y-2">
            <div className="rounded-2xl border border-orange-200 bg-orange-50/60 px-3 py-2.5 text-slate-950 dark:border-orange-500/15 dark:bg-orange-500/[0.03] dark:text-white">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-orange-500 dark:text-orange-400">
                    Unplaced Items
                  </p>
                  <h3 className="mt-1.5 text-lg font-bold">
                    {hasUnplacedItems ? "Ready for KOT" : "No unplaced items"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {hasUnplacedItems ? "Items waiting for kitchen/bar." : "Search menu items to add here."}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg bg-orange-500/10 px-2.5 py-1 text-[11px] font-bold text-orange-500 ring-1 ring-orange-500/20">
                  Rs. {formatMoney(unplacedTotal)}
                </span>
              </div>
            </div>
            {hasUnplacedItems ? (
              <div className="space-y-2">
                {unplacedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm shadow-slate-200/50 dark:border-white/[0.055] dark:bg-white/[0.022] dark:shadow-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-bold text-slate-950 dark:text-white">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Rs. {formatMoney(item.price)} Qty {item.quantity}
                        </p>
                      </div>
                      <p className="shrink-0 text-[13px] font-bold text-slate-950 dark:text-white">
                        Rs. {formatMoney(item.price * item.quantity)}
                      </p>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => changeUnplacedQuantity(item.id, "down")}
                          className="grid h-7 w-7 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 dark:border-white/[0.06] dark:bg-white/[0.045] dark:text-slate-300"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-7 text-center text-sm font-bold text-slate-950 dark:text-white">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => changeUnplacedQuantity(item.id, "up")}
                          className="grid h-7 w-7 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 dark:border-white/[0.06] dark:bg-white/[0.045] dark:text-slate-300"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        onClick={() => removeUnplacedItem(item.id)}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-red-200 bg-red-50 text-red-500 transition hover:bg-red-100 dark:border-red-500/20 dark:bg-red-500/10"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center dark:border-white/[0.07] dark:bg-white/[0.02]">
                <ShoppingCart className="mx-auto h-8 w-8 text-slate-300 dark:text-white/20" />
                <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No unplaced items
                </p>
                <p className="mt-1 text-xs text-slate-500">Add items from the order portal.</p>
              </div>
            )}
            {hasPlacedItems ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-500/15 dark:bg-emerald-500/[0.03]">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-400">
                  Already Sent
                </p>
                <p className="mt-1 text-sm font-bold text-slate-950 dark:text-white">
                  {placedItems.length} item{placedItems.length === 1 ? "" : "s"} Rs. {formatMoney(placedTotal)}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  View KOT details in the middle placed-order section.
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center text-slate-950 dark:border-emerald-500/15 dark:bg-emerald-500/[0.035] dark:text-white">
            <ReceiptText className="mx-auto h-7 w-7 text-emerald-500 dark:text-emerald-400" />
            <p className="mt-3 text-sm font-semibold">Ready for order</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Start a new backend order for {table.name}.
            </p>
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-2 border-t border-slate-200 px-3 py-3 dark:border-white/[0.06]">
        {table && !activeOrder ? (
          <>
            <button
              onClick={onStartOrderFromPreview}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-500 bg-blue-500 py-2.5 text-sm font-bold text-white shadow-sm shadow-blue-200/70 transition hover:bg-blue-600 active:scale-[0.985] dark:border-cyan-400/35 dark:bg-cyan-500/[0.17] dark:text-cyan-100"
            >
              <ShoppingCart className="h-4 w-4" />
              {isReservedTable ? "Open Table" : "Start Order"}
            </button>
            {isFreeTable ? (
              <button
                onClick={onOpenReserveTable}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 py-2.5 text-sm font-bold text-amber-700 shadow-sm shadow-amber-100/70 transition hover:bg-amber-100 active:scale-[0.985] dark:border-amber-400/35 dark:bg-amber-500/[0.18] dark:text-amber-100"
              >
                <CalendarClock className="h-4 w-4" />
                Reserve Table
              </button>
            ) : null}
            {isReservedTable ? (
              <>
                <button
                  onClick={onOpenReserveTable}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 active:scale-[0.985] dark:border-white/[0.10] dark:bg-white/[0.075] dark:text-slate-100"
                >
                  Edit Reservation
                </button>
                <button
                  onClick={onCancelReservation}
                  className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-sm font-bold text-rose-600 shadow-sm shadow-rose-100/70 transition hover:bg-rose-100 active:scale-[0.985] dark:border-rose-400/35 dark:bg-rose-500/[0.16] dark:text-rose-100"
                >
                  Cancel Reservation
                </button>
              </>
            ) : null}
          </>
        ) : null}
        {activeOrder && canSendKOT ? (
          <button
            onClick={onSendKOT}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-orange-400/40 bg-orange-500/90 py-2.5 text-sm font-bold text-white shadow-sm shadow-orange-500/10 transition hover:bg-orange-500 active:scale-[0.985] dark:border-orange-400/35 dark:bg-orange-500/[0.20] dark:text-orange-100"
          >
            <Printer className="h-4 w-4" />
            Send to KOT
          </button>
        ) : null}
        {isOccupiedTable && canOpenBilling ? (
          <button
            onClick={onOpenBilling}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/90 py-2.5 text-sm font-bold text-white shadow-sm shadow-violet-500/10 transition hover:bg-violet-500 active:scale-[0.985] dark:border-violet-400/35 dark:bg-violet-500/[0.17] dark:text-violet-100"
          >
            <CreditCard className="h-4 w-4" />
            Billing
          </button>
        ) : null}
      </div>
    </>
  );
}

function PlacedOrderList({ placedItems }: { placedItems: OrderItem[] }) {
  const totalQty = placedItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = getItemsTotal(placedItems);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.055]">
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
          <p className="mt-0.5 text-xs text-slate-500">Send KOT to lock items for billing.</p>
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
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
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

              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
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
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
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
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 dark:border-white/[0.07] dark:bg-white/[0.055]">
      <h3 className="mb-3 font-semibold text-slate-950 dark:text-white">Bill Summary</h3>
      <div className="space-y-2 text-sm">
        {[
          ["Subtotal", `Rs. ${formatMoney(subtotal)}`],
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
      <div className={`absolute left-1/2 top-1/2 flex max-h-[92vh] w-[94%] ${maxWidth} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.055] text-slate-900 shadow-2xl shadow-black/20 dark:border-white/[0.07] dark:bg-[#0d1117] dark:text-white dark:shadow-black/60`}>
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
          <button onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:bg-slate-100 dark:border-white/[0.07] dark:bg-white/[0.055] dark:hover:bg-white/[0.07]">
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
        <div className="rounded-2xl border border-amber-500/15 bg-amber-500/[0.04] p-4">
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
        <button onClick={onClose} className="rounded-2xl border border-white/[0.08] bg-white/[0.055] px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-white/[0.03] dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-slate-200 dark:hover:bg-white/[0.07]">
          Cancel
        </button>
        <button onClick={onSave} disabled={!canSave} className="rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-bold text-slate-950 dark:text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40">
          {canSave ? "Save Reservation" : "Complete Required Details"}
        </button>
      </div>
    </Modal>
  );
}
function CustomItemModal({ name, setName, price, setPrice, onAdd, onClose }: { name: string; setName: (value: string) => void; price: string; setPrice: (value: string) => void; onAdd: () => void; onClose: () => void }) {
  const canAdd = name.trim() !== "" && Number(price) > 0;

  return (
    <Modal onClose={onClose}>
      <div className="border-b border-slate-200 dark:border-white/[0.06] px-5 pb-4 pt-5 dark:border-slate-200 dark:border-white/[0.06]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-400">Custom Item</p>
            <h2 className="mt-1 text-xl font-bold">Add Custom Item</h2>
            <p className="mt-0.5 text-sm text-slate-400">Temporary item for this order.</p>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:bg-slate-100 dark:border-white/[0.07] dark:bg-white/[0.055] dark:hover:bg-white/[0.07]">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="space-y-3 p-5">
        <FieldInput label="Item Name" value={name} onChange={setName} placeholder="e.g. Extra Sauce" />
        <FieldInput label="Price (Rs.)" value={price} onChange={(value) => setPrice(cleanDecimalInput(value))} placeholder="100" inputMode="decimal" />
      </div>
      <div className="grid grid-cols-2 gap-3 border-t border-slate-200 dark:border-white/[0.06] px-5 py-4 dark:border-slate-200 dark:border-white/[0.06]">
        <button onClick={onClose} className="rounded-xl border border-white/[0.08] bg-white/[0.055] px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-white/[0.03] dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-slate-200 dark:hover:bg-white/[0.07]">
          Cancel
        </button>
        <button onClick={onAdd} disabled={!canAdd} className="rounded-xl bg-blue-500 px-4 py-2.5 text-sm font-semibold text-slate-950 dark:text-white transition-all active:scale-[0.98] disabled:opacity-40">
          Add Item
        </button>
      </div>
    </Modal>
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
    <div className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.055] p-4 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.055]">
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

